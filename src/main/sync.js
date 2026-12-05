// Synchronisation des données (base et CV générés) entre les postes d'un même utilisateur.
//
// Trois modes, au choix dans les paramètres :
// - « cloud » : connexion avec un compte GitHub ou Google au service de synchronisation
//   de CV Studio (Worker Cloudflare, cv.romainpiau.dev ; code dans cloudflare/). Le
//   service garde la dernière version de chaque élément et refuse un envoi qui
//   écraserait une version arrivée entre-temps d'un autre poste.
// - « folder » : la base et les CV sont enregistrés dans un dossier choisi par
//   l'utilisateur (OneDrive, Dropbox…), que son service de stockage synchronise.
//   L'application surveille le dossier et recharge les données modifiées ailleurs.
// - « gist » : les données sont chiffrées (AES-256-GCM, clé tirée d'un mot de passe)
//   puis envoyées dans un Gist secret du compte GitHub de l'utilisateur. GitHub ne
//   reçoit que des données illisibles ; le mot de passe ne quitte jamais le poste.
// Modes « cloud » et « gist » : envoi quelques secondes après chaque enregistrement,
// récupération au lancement, au retour sur la fenêtre et toutes les dix minutes.
//
// Les paramètres (fenêtre, thème, jeton…) restent propres à chaque poste.

import { app, dialog, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as storage from './storage.js';
import { networkMessage, request, resolveToken } from './github.js';
import { deriveKey, fileNameFor, hashValue, KDF, newSalt, open, seal } from './sync-crypto.js';
import { createClient, DEFAULT_SERVICE, PROVIDERS, ServiceError, signIn } from './sync-service.js';
import { planSync } from '../shared/sync-merge.js';

const MANIFEST = 'cv-studio-sync.json';
const DESCRIPTION = 'CV Studio — données synchronisées (chiffrées)';
const PUSH_DELAY = 3000;
const FOCUS_INTERVAL = 30 * 1000;
const PERIODIC_INTERVAL = 10 * 60 * 1000;
// Adresse du service remplaçable en développement seulement (service local : npm run dev dans cloudflare/).
const SERVICE = (!app.isPackaged && process.env.CV_STUDIO_SYNC_URL) || DEFAULT_SERVICE;
/** Modes où les données partent sur un service distant (envoi différé, synchronisation périodique). */
const REMOTE_MODES = new Set(['cloud', 'gist']);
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
  const { sync } = await storage.readSettings();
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
  } else if (sync.mode === 'gist' && sync.gistId && sync.key) {
    setStatus({ mode: 'gist', login: sync.login || null });
    startPeriodic(); // première synchronisation lancée une fois la fenêtre chargée (main.js)
  } else if (sync.mode === 'cloud' && sync.token) {
    setStatus({ mode: 'cloud', login: sync.login || null, provider: sync.provider || null });
    startPeriodic();
  }
}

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

/* -- Mode « Gist secret chiffré » ------------------------------------ */

async function requireToken() {
  const { token } = await resolveToken();
  if (!token)
    throw new Error(
      'aucun jeton GitHub : en enregistrer un dans « Publication sur GitHub », ou se connecter avec GitHub CLI (gh auth login).',
    );
  return token;
}

function gistError(error) {
  if (error?.status === 404 || error?.status === 403) {
    return 'le jeton GitHub n’a pas accès aux Gists. Pour un jeton à accès précis, ajouter la permission de compte « Gists » en lecture et écriture.';
  }
  return networkMessage(error);
}

async function findGist(token) {
  for (let page = 1; page <= 10; page += 1) {
    const gists = await request(token, 'GET', `/gists?per_page=100&page=${page}`);
    const found = gists.find((gist) => gist.files?.[MANIFEST]);
    // La liste ne donne pas le contenu des fichiers : le Gist complet est relu.
    if (found) return request(token, 'GET', `/gists/${found.id}`);
    if (gists.length < 100) return null;
  }
  return null;
}

async function fileContent(token, file) {
  if (!file.truncated && typeof file.content === 'string') return file.content;
  // Fichier volumineux : le contenu complet est lu à son adresse brute.
  const response = await fetch(file.raw_url, {
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': `CV-Studio/${app.getVersion()}` },
  });
  if (!response.ok) throw new Error(`lecture du Gist impossible (${response.status}).`);
  return response.text();
}

/**
 * Active la synchronisation par Gist. Si le compte possède déjà un Gist CV Studio
 * (créé sur un autre poste), le mot de passe doit être le même : il est vérifié.
 */
export async function enableGist(passphrase) {
  const secret = String(passphrase || '');
  if (secret.length < 8) throw new Error('le mot de passe doit contenir au moins 8 caractères.');
  let token;
  let login;
  let gist;
  try {
    token = await requireToken();
    login = (await request(token, 'GET', '/user'))?.login || null;
    gist = await findGist(token);
  } catch (error) {
    throw new Error(gistError(error), { cause: error });
  }
  let salt;
  let key;
  if (gist) {
    const manifest = JSON.parse(await fileContent(token, gist.files[MANIFEST]));
    salt = manifest.salt;
    key = await deriveKey(secret, salt, manifest.kdf || KDF);
    try {
      open(key, manifest.check);
    } catch {
      throw new Error('ce mot de passe ne correspond pas à celui choisi sur vos autres postes.');
    }
  } else {
    salt = newSalt();
    key = await deriveKey(secret, salt);
    const manifest = { app: 'CV Studio', format: 1, kdf: KDF, salt, check: seal(key, { check: 'cv-studio' }) };
    try {
      gist = await request(token, 'POST', '/gists', {
        body: {
          description: DESCRIPTION,
          public: false,
          files: { [MANIFEST]: { content: JSON.stringify(manifest, null, 2) } },
        },
      });
    } catch (error) {
      throw new Error(gistError(error), { cause: error });
    }
  }
  // Retour éventuel du mode dossier : les données redeviennent celles du dossier de l'application.
  if (status.mode === 'folder') await leaveFolder();
  await stopRemote();
  await storage.writeSettings({
    sync: { ...(await leaveCloud()), mode: 'gist', folder: '', gistId: gist.id, salt, key: await protect(key), login },
  });
  setStatus({
    mode: 'gist',
    login,
    provider: null,
    folder: '',
    state: 'idle',
    error: null,
    errorCode: null,
    lastSync: null,
  });
  startPeriodic();
  await syncNow();
  return status;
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
    },
  });
  setStatus({
    mode: 'cloud',
    login,
    provider,
    folder: '',
    state: 'idle',
    error: null,
    errorCode: null,
    lastSync: null,
  });
  startPeriodic();
  await syncNow();
  return status;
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
  const engine =
    sync.mode === 'gist' && sync.gistId ? gistSync : sync.mode === 'cloud' && sync.token ? cloudSync : null;
  if (!engine) return;
  setStatus({ state: 'syncing', error: null, errorCode: null });
  try {
    const changedLocally = await engine(sync);
    setStatus({ state: 'ok', lastSync: new Date().toISOString(), error: null, errorCode: null });
    if (changedLocally) dataChanged();
  } catch (error) {
    const message =
      error?.code === 'BAD_KEY' || error instanceof ServiceError
        ? error.message
        : sync.mode === 'gist'
          ? gistError(error)
          : networkMessage(error);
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

/* -- Synchronisation par Gist ---------------------------------------- */

async function gistSync(sync) {
  const token = await requireToken();
  const key = await reveal(sync.key);
  const saved = (await storage.readSyncState()) || {};
  const synced = saved.gistId === sync.gistId ? saved.items || {} : {};

  // Données locales.
  const { items: localItems, pristine } = await storage.readSyncItems();
  const local = Object.fromEntries(Object.entries(localItems).map(([itemKey, value]) => [itemKey, hashValue(value)]));

  // Données distantes : déchiffrées seulement si le Gist a changé depuis la dernière synchronisation.
  const gist = await request(token, 'GET', `/gists/${sync.gistId}`).catch((error) => {
    if (error?.status === 404)
      throw new Error(
        'Gist de synchronisation introuvable (supprimé ?) : désactiver puis réactiver la synchronisation.',
      );
    throw error;
  });
  const version = gist.history?.[0]?.version || null;
  const remoteValues = {};
  let remote;
  if (version && version === saved.version && saved.gistId === sync.gistId) {
    remote = { ...synced };
  } else {
    remote = {};
    for (const [name, file] of Object.entries(gist.files || {})) {
      if (name === MANIFEST || !name.endsWith('.enc')) continue;
      const entry = open(key, await fileContent(token, file));
      if (!entry?.value || !SYNC_KEY.test(entry.key)) continue;
      remoteValues[entry.key] = entry.value;
      remote[entry.key] = hashValue(entry.value);
    }
  }

  const files = {};
  const merged = { ...remote };
  const changedLocally = await applyPlan(planSync({ local, remote, synced, pristine }), {
    localItems,
    getRemote: async (itemKey) => remoteValues[itemKey],
    push: async (itemKey, value) => {
      files[fileNameFor(key, itemKey)] = { content: seal(key, { key: itemKey, value }) };
      merged[itemKey] = hashValue(value);
    },
    removeRemote: async (itemKey) => {
      files[fileNameFor(key, itemKey)] = null;
      delete merged[itemKey];
    },
  });

  let newVersion = version;
  if (Object.keys(files).length) {
    const updated = await request(token, 'PATCH', `/gists/${sync.gistId}`, { body: { files } });
    newVersion = updated?.history?.[0]?.version || null;
  }
  await storage.writeSyncState({ gistId: sync.gistId, version: newVersion, items: merged });
  return changedLocally;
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
