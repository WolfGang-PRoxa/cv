// Synchronisation des données (base et CV générés) entre les postes d'un même utilisateur.
//
// Deux modes, au choix dans les paramètres :
// - « cloud » : connexion avec un compte GitHub ou Google au service de synchronisation
//   de CV Studio (Worker Cloudflare, cv.romainpiau.dev ; code dans cloudflare/). Le
//   service garde la dernière version de chaque élément et refuse un envoi qui
//   écraserait une version arrivée entre-temps d'un autre poste.
// - « folder » : la base et les CV sont enregistrés dans un dossier choisi par
//   l'utilisateur (OneDrive, Dropbox…), que son service de stockage synchronise.
//   L'application surveille le dossier et recharge les données modifiées ailleurs.
// Mode « cloud » : envoi quelques secondes après chaque enregistrement, récupération au
// lancement, au retour sur la fenêtre et toutes les dix minutes.
//
// Le mode « gist » (Gist secret chiffré, versions 0.5 et 0.6) n'existe plus depuis la 0.7.0 :
// un poste qui l'utilisait passe en « désactivée », garde ses données et voit un message qui
// l'invite à se connecter à un compte (le Gist reste dans son compte GitHub).
//
// Les paramètres (fenêtre, thème, jeton…) restent propres à chaque poste.

import { app, dialog, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as storage from './storage.js';
import * as log from './logger.js';
import { networkMessage } from './github.js';
import { createClient, DEFAULT_SERVICE, PROVIDERS, ServiceError, sha256, signIn } from './sync-service.js';
import { planSync } from '../shared/sync-merge.js';

const PUSH_DELAY = 3000;
const FOCUS_INTERVAL = 30 * 1000;
const PERIODIC_INTERVAL = 10 * 60 * 1000;
// Adresse du service remplaçable en développement seulement (service local : npm run dev dans cloudflare/).
const SERVICE = (!app.isPackaged && process.env.CV_STUDIO_SYNC_URL) || DEFAULT_SERVICE;
/** Modes où les données partent sur un service distant (envoi différé, synchronisation périodique). */
const REMOTE_MODES = new Set(['cloud']);
const SYNC_KEY = /^(base|cv:[\w-]+)$/;

let getWindow = () => null;
let status = {
  mode: 'off',
  state: 'idle',
  lastSync: null,
  error: null,
  errorCode: null,
  login: null,
  provider: null,
  folder: '',
  notice: null, // 'gist-retired' : ce poste utilisait le mode Gist, retiré en 0.7.0
};
let pushTimer = null;
let periodicTimer = null;
let watcher = null;
let lastFocusSync = 0;
let running = Promise.resolve();
let pendingSignIn = null; // connexion en cours dans le navigateur (AbortController)

/* -- État ------------------------------------------------------------- */

function setStatus(patch) {
  status = { ...status, ...patch };
  getWindow()?.webContents.send('sync:status', status);
}

/** Boîte de dialogue rattachée à la fenêtre si elle existe. */
function showDialog(kind, options) {
  const win = getWindow();
  return win ? dialog[kind](win, options) : dialog[kind](options);
}

function dataChanged() {
  getWindow()?.webContents.send('sync:data-changed');
}

export function getStatus() {
  return status;
}

/** Démarrage : rétablit le mode enregistré. */
export async function init(windowGetter) {
  getWindow = windowGetter;
  let { sync } = await storage.readSettings();
  if (sync.mode === 'gist') sync = await retireGist();
  if (sync.gistRetired) setStatus({ notice: 'gist-retired' });
  if (sync.mode === 'folder' && sync.folder) {
    if (fs.existsSync(sync.folder)) {
      storage.setDataRoot(sync.folder);
      startWatcher(sync.folder);
      setStatus({ mode: 'folder', folder: sync.folder, state: 'ok', error: null });
    } else {
      // Dossier indisponible (disque débranché, service arrêté) : les données locales sont utilisées.
      setStatus({
        mode: 'folder',
        folder: sync.folder,
        state: 'error',
        error: `dossier introuvable : ${sync.folder}. Les données de ce poste sont utilisées en attendant.`,
      });
    }
  } else if (sync.mode === 'cloud' && sync.token) {
    setStatus({ mode: 'cloud', login: sync.login || null, provider: sync.provider || null });
    startPeriodic(); // première synchronisation lancée une fois la fenêtre chargée (main.js)
  }
}

/** Poste encore réglé sur le mode Gist (0.5, 0.6) : synchronisation désactivée, données gardées. */
async function retireGist() {
  await storage.writeSyncState(null);
  const next = await storage.writeSettings({
    sync: { mode: 'off', gistId: '', salt: '', key: '', login: '', gistRetired: true },
  });
  return next.sync;
}

/** Le message sur le retrait du mode Gist ne s'affiche plus. */
export async function dismissNotice() {
  await storage.writeSettings({ sync: { gistRetired: false } });
  setStatus({ notice: null });
  return status;
}

/** Empreinte stable d'un contenu JSON (celle que calcule aussi le service : SHA-256 de son JSON). */
const hashValue = (value) => sha256(JSON.stringify(value));

/* -- Protection de la clé sur le poste ------------------------------ */

async function protect(buffer) {
  return (await safeStorage.isAsyncEncryptionAvailable())
    ? `enc:${(await safeStorage.encryptStringAsync(buffer.toString('base64'))).toString('base64')}`
    : `raw:${buffer.toString('base64')}`;
}

async function reveal(stored) {
  if (stored?.startsWith('enc:'))
    return Buffer.from((await safeStorage.decryptStringAsync(Buffer.from(stored.slice(4), 'base64'))).result, 'base64');
  if (stored?.startsWith('raw:')) return Buffer.from(stored.slice(4), 'base64');
  throw new Error('clé de synchronisation absente : réactiver la synchronisation.');
}

/* -- Mode « dossier synchronisé » ------------------------------------ */

function startWatcher(folder) {
  stopWatcher();
  let timer = null;
  try {
    watcher = fs.watch(folder, { recursive: true }, (_event, name) => {
      if (name && /\.tmp$/.test(String(name))) return;
      clearTimeout(timer);
      timer = setTimeout(dataChanged, 800);
    });
    watcher.on('error', () => stopWatcher());
  } catch {
    watcher = null; // surveillance impossible : les données sont relues au prochain lancement
  }
}

function stopWatcher() {
  watcher?.close();
  watcher = null;
}

/**
 * Choix du dossier synchronisé. Un dossier qui contient déjà des données (créées sur
 * un autre poste) est utilisé tel quel ; sinon les données de ce poste y sont copiées.
 */
export async function chooseFolder() {
  const result = await showDialog('showOpenDialog', {
    title: 'Dossier de données synchronisé',
    buttonLabel: 'Utiliser ce dossier',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true, status };
  const folder = result.filePaths[0];
  const current = storage.getDataDir();
  const existing = await storage.hasDataIn(folder);
  if (existing && path.resolve(folder) !== path.resolve(current)) {
    const choice = await showDialog('showMessageBox', {
      type: 'question',
      buttons: ['Utiliser les données du dossier', 'Annuler'],
      defaultId: 0,
      cancelId: 1,
      title: 'Données déjà présentes',
      message: 'Ce dossier contient déjà des données CV Studio, sans doute venues d’un autre poste.',
      detail:
        'L’application les utilisera. Les données actuelles de ce poste restent dans le dossier de l’application et réapparaissent si la synchronisation est désactivée.',
    });
    if (choice.response !== 0) return { canceled: true, status };
  } else if (!existing) {
    await storage.copyData(current, folder);
  }
  await stopRemote();
  await storage.writeSettings({ sync: { ...(await leaveCloud()), mode: 'folder', folder } });
  storage.setDataRoot(folder);
  startWatcher(folder);
  setStatus({
    mode: 'folder',
    folder,
    state: 'ok',
    error: null,
    errorCode: null,
    login: null,
    provider: null,
    lastSync: null,
  });
  dataChanged();
  return { canceled: false, adopted: existing, status };
}

/* -- Mode « compte GitHub ou Google » (service cv.romainpiau.dev) ---- */

const serviceClient = (token = '') =>
  createClient({ base: SERVICE, token, userAgent: `CV-Studio/${app.getVersion()}` });

/** Fournisseurs de connexion proposés par le service (null : service injoignable). */
export async function cloudProviders() {
  try {
    const health = await serviceClient().health();
    return (health.providers || []).filter((provider) => PROVIDERS[provider]);
  } catch {
    return null;
  }
}

/**
 * Connexion avec GitHub ou Google dans le navigateur, puis première synchronisation. Les données
 * déjà présentes sur le service (envoyées par un autre poste) sont fusionnées avec celles du poste.
 */
export async function enableCloud(provider, { choose = false } = {}) {
  if (!PROVIDERS[provider]) throw new Error('fournisseur de connexion inconnu.');
  pendingSignIn?.abort();
  const controller = new AbortController();
  pendingSignIn = controller;
  let result;
  try {
    result = await signIn({
      base: SERVICE,
      provider,
      device: os.hostname(),
      choose,
      openUrl: (url) => shell.openExternal(url),
      signal: controller.signal,
    });
  } finally {
    if (pendingSignIn === controller) pendingSignIn = null;
  }
  if (status.mode === 'folder') await leaveFolder();
  await stopRemote();
  const cleared = await leaveCloud();
  const login = result.account?.name || null;
  await storage.writeSettings({
    sync: {
      ...cleared,
      mode: 'cloud',
      folder: '',
      token: await protect(Buffer.from(String(result.token), 'utf8')),
      account: String(result.account?.id || ''),
      provider,
      login,
      gistRetired: false,
    },
  });
  setStatus({
    mode: 'cloud',
    login,
    provider,
    folder: '',
    notice: null,
    state: 'idle',
    error: null,
    errorCode: null,
    lastSync: null,
  });
  startPeriodic();
  await syncNow();
  return status;
}

/** Client du service avec la clé de ce poste (erreur si le poste n'est pas connecté). */
async function connectedClient() {
  const { sync } = await storage.readSettings();
  if (sync.mode !== 'cloud' || !sync.token) throw new Error('ce poste n’est pas connecté au service.');
  return serviceClient((await reveal(sync.token)).toString('utf8'));
}

/** Compte du service : identités (GitHub, Google) qui y mènent, espace utilisé, postes connectés. */
export async function cloudAccount() {
  return (await connectedClient()).account();
}

/**
 * Ajoute un compte GitHub ou Google au compte de ce poste (connexion dans le navigateur) : il permettra
 * ensuite de se connecter au même compte. Renvoie le compte à jour.
 */
export async function linkProvider(provider) {
  if (!PROVIDERS[provider]) throw new Error('fournisseur de connexion inconnu.');
  const client = await connectedClient();
  const { sync } = await storage.readSettings();
  pendingSignIn?.abort();
  const controller = new AbortController();
  pendingSignIn = controller;
  try {
    await signIn({
      base: SERVICE,
      provider,
      device: os.hostname(),
      token: (await reveal(sync.token)).toString('utf8'),
      openUrl: (url) => shell.openExternal(url),
      signal: controller.signal,
    });
  } finally {
    if (pendingSignIn === controller) pendingSignIn = null;
  }
  return client.account();
}

/** Retire une identité du compte (le service garde toujours la dernière). Renvoie le compte à jour. */
export async function unlinkIdentity(id) {
  return (await connectedClient()).unlink(String(id));
}

/** Abandonne la connexion en cours dans le navigateur. */
export function cancelSignIn() {
  pendingSignIn?.abort();
  pendingSignIn = null;
  return status;
}

/**
 * Déconnecte ce poste du service (sans attendre plus de quelques secondes s'il est injoignable)
 * et renvoie les réglages à effacer.
 */
async function leaveCloud() {
  const { sync } = await storage.readSettings();
  if (sync.token) {
    try {
      const token = (await reveal(sync.token)).toString('utf8');
      await Promise.race([serviceClient(token).logout(), new Promise((resolve) => setTimeout(resolve, 5000))]);
    } catch {
      // Hors ligne ou déjà déconnecté : la clé est oubliée de toute façon.
    }
  }
  return { token: '', account: '', provider: '', login: '', gistId: '', salt: '', key: '' };
}

/** Arrête les envois et oublie l'état de la dernière synchronisation distante. */
async function stopRemote() {
  stopPeriodic();
  clearTimeout(pushTimer);
  pushTimer = null;
  await storage.writeSyncState(null);
}

async function leaveFolder() {
  stopWatcher();
  const folder = storage.getDataDir();
  storage.setDataRoot(null);
  // Les données du dossier sont recopiées sur ce poste : rien n'est perdu en quittant ce mode.
  if (folder && fs.existsSync(folder) && path.resolve(folder) !== path.resolve(storage.getAppDataDir())) {
    await storage.copyData(folder, storage.getAppDataDir());
  }
}

/** Désactive la synchronisation sur ce poste (les données restent sur le poste). */
export async function disable() {
  cancelSignIn();
  if (status.mode === 'folder') await leaveFolder();
  await stopRemote();
  await storage.writeSettings({ sync: { ...(await leaveCloud()), mode: 'off', folder: '' } });
  setStatus({
    mode: 'off',
    folder: '',
    state: 'idle',
    error: null,
    errorCode: null,
    login: null,
    provider: null,
    lastSync: null,
  });
  dataChanged();
  return status;
}

/* -- Déclencheurs ----------------------------------------------------- */

/** Une donnée a été enregistrée sur ce poste : envoi différé. */
export function notifyLocalChange() {
  if (!REMOTE_MODES.has(status.mode)) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => syncNow(), PUSH_DELAY);
}

export function notifyFocus() {
  if (status.mode === 'folder') {
    dataChanged();
    return;
  }
  if (!REMOTE_MODES.has(status.mode) || Date.now() - lastFocusSync < FOCUS_INTERVAL) return;
  lastFocusSync = Date.now();
  syncNow();
}

function startPeriodic() {
  stopPeriodic();
  periodicTimer = setInterval(() => syncNow(), PERIODIC_INTERVAL);
}

function stopPeriodic() {
  clearInterval(periodicTimer);
  periodicTimer = null;
}

/** Envoie immédiatement les modifications en attente (fermeture de l'application). */
export async function flush() {
  if (!REMOTE_MODES.has(status.mode) || !pushTimer) return;
  clearTimeout(pushTimer);
  pushTimer = null;
  await syncNow().catch(() => {});
}

/** Synchronisation complète ; les appels successifs sont exécutés l'un après l'autre. */
export function syncNow() {
  running = running.then(runSync, runSync);
  return running.then(() => status);
}

async function runSync() {
  pushTimer = null;
  const { sync } = await storage.readSettings();
  if (sync.mode !== 'cloud' || !sync.token) return;
  setStatus({ state: 'syncing', error: null, errorCode: null });
  try {
    const changedLocally = await cloudSync(sync);
    setStatus({ state: 'ok', lastSync: new Date().toISOString(), error: null, errorCode: null });
    if (changedLocally) dataChanged();
  } catch (error) {
    const message = error instanceof ServiceError ? error.message : networkMessage(error);
    log.warn('synchro', message, error instanceof ServiceError ? `(code ${error.code || '?'})` : error);
    setStatus({ state: 'error', error: message, errorCode: error?.code || null });
  }
}

/**
 * Applique le plan de synchronisation (voir planSync). `getRemote(key)` lit la valeur distante,
 * `push(key, value)` l'envoie, `removeRemote(key)` la supprime. Renvoie true si des données de
 * ce poste ont changé. Rien n'est jamais perdu : un CV modifié sur deux postes est dédoublé, et
 * la version écartée du CV de référence est enregistrée à part.
 */
async function applyPlan(plan, { localItems, getRemote, push, removeRemote }) {
  let changedLocally = false;
  for (const [itemKey, action] of Object.entries(plan)) {
    if (action === 'push') await push(itemKey, localItems[itemKey]);
    else if (action === 'delete-remote') await removeRemote(itemKey);
    else if (action === 'pull') {
      await storage.writeSyncItem(itemKey, await getRemote(itemKey));
      changedLocally = true;
    } else if (action === 'delete-local') {
      await storage.writeSyncItem(itemKey, null);
      changedLocally = true;
    } else if (action === 'conflict') {
      changedLocally = true;
      const remoteValue = await getRemote(itemKey);
      if (itemKey === 'base') {
        if (await keepLocalBase(localItems.base, remoteValue)) await push('base', localItems.base);
        else await storage.writeSyncItem('base', remoteValue);
      } else {
        // CV modifié sur deux postes : la version distante garde sa place, la version
        // de ce poste est conservée à côté, sous un nouveau nom. Rien n'est écrasé.
        await storage.writeSyncItem(itemKey, remoteValue);
        const copy = conflictCopy(localItems[itemKey]);
        const copyKey = `cv:${copy.id}`;
        await storage.writeSyncItem(copyKey, copy);
        await push(copyKey, copy);
      }
    }
  }
  return changedLocally;
}

/* -- Synchronisation par le service (compte GitHub ou Google) --------- */

async function cloudSync(sync) {
  const client = serviceClient((await reveal(sync.token)).toString('utf8'));
  let changedLocally = false;
  // Un envoi refusé (409) signifie qu'un autre poste vient d'écrire : le plan est refait avec ses données.
  for (let pass = 0; pass < 3; pass += 1) {
    const { changed, retry } = await cloudPass(client, sync);
    changedLocally ||= changed;
    if (!retry) return changedLocally;
  }
  throw new Error(
    'les données changent en même temps sur un autre poste : nouvel essai à la prochaine synchronisation.',
  );
}

async function cloudPass(client, sync) {
  const scope = `cloud:${sync.account || ''}`;
  const saved = (await storage.readSyncState()) || {};
  const synced = saved.scope === scope ? saved.items || {} : {};
  const { items: localItems, pristine } = await storage.readSyncItems();
  const local = Object.fromEntries(Object.entries(localItems).map(([itemKey, value]) => [itemKey, hashValue(value)]));
  const index = await client.items();
  const remote = Object.fromEntries(
    (index.items || []).filter((item) => SYNC_KEY.test(item.key)).map((item) => [item.key, item.hash]),
  );

  const merged = { ...remote };
  let retry = false;
  const guard = async (task) => {
    try {
      await task();
    } catch (error) {
      if (error?.code !== 'conflict') throw error;
      retry = true;
    }
  };
  const changed = await applyPlan(planSync({ local, remote, synced, pristine }), {
    localItems,
    getRemote: (itemKey) => client.read(remote[itemKey]),
    push: (itemKey, value) =>
      guard(async () => {
        merged[itemKey] = await client.write(itemKey, remote[itemKey] || '', value);
      }),
    removeRemote: (itemKey) =>
      guard(async () => {
        await client.remove(itemKey, remote[itemKey]);
        delete merged[itemKey];
      }),
  });
  await storage.writeSyncState({ scope, items: merged });
  return { changed, retry };
}

function conflictCopy(cv) {
  const suffix = Date.now().toString(36);
  return {
    ...cv,
    id: `${String(cv.id).replace(/[^\w-]/g, '')}-${suffix}`,
    name: `${cv.name || 'CV'} (copie de ${os.hostname()})`,
    releases: [],
  };
}

async function keepLocalBase(localBase, remoteBase) {
  const when = (value) => (value?.savedAt ? new Date(value.savedAt).toLocaleString('fr-FR') : 'date inconnue');
  const choice = await showDialog('showMessageBox', {
    type: 'question',
    buttons: ['Garder la version de ce poste', 'Garder la version de l’autre poste'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: 'CV de référence modifié sur deux postes',
    message: 'Le CV de référence a été modifié sur ce poste et sur un autre depuis la dernière synchronisation.',
    detail: `Ce poste : version ${localBase?.revision || '?'}, enregistrée le ${when(localBase)}.\nAutre poste : version ${remoteBase?.revision || '?'}, enregistrée le ${when(remoteBase)}.\n\nLa version écartée est enregistrée dans le dossier de l’application (base-ecartee-….json).`,
  });
  const keepLocal = choice.response === 0;
  const discarded = keepLocal ? remoteBase : localBase;
  const file = path.join(
    storage.getAppDataDir(),
    `base-ecartee-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  );
  await fs.promises.writeFile(file, JSON.stringify(discarded, null, 2), 'utf8');
  return keepLocal;
}
