// Point d'entrée de l'interface : navigation entre les vues, bandeau de mise à jour.

import {
  h,
  button,
  uiIcon,
  confirmDialog,
  toast,
  appContext,
  errorMessage,
  logEntry,
  unexpectedErrorToast,
} from './lib/dom.js';
import { reportProblemDialog } from './components/report-dialog.js';
import { state, loadAll, on, api } from './lib/state.js';
import * as library from './views/library.js';
import * as generator from './views/generator.js';
import * as editor from './views/editor.js';
import * as settingsView from './views/settings.js';

const VIEWS = {
  library: { module: library, label: 'Mes CV', icon: 'files' },
  editor: { module: editor, label: 'CV de référence', icon: 'edit' },
  settings: { module: settingsView, label: 'Paramètres', icon: 'settings' },
  generator: { module: generator, parent: 'library' },
};

let current = { name: null, unmount: null };
const viewHost = document.getElementById('view');
const nav = document.getElementById('nav');
const updateBanner = document.getElementById('update-banner');

/* -- Erreurs non prévues ------------------------------------------------ */
// Notées dans le journal, puis signalées par un message sans trace technique (détails copiables).
// Une même erreur répétée en boucle n'affiche qu'un message toutes les 5 secondes.
let lastUnexpected = { text: '', at: 0 };
function unexpected(kind, failure) {
  const detail = failure?.stack || `${failure?.message || failure || 'erreur inconnue'}`;
  logEntry('error', kind, detail);
  const now = Date.now();
  if (detail === lastUnexpected.text && now - lastUnexpected.at < 5000) return;
  lastUnexpected = { text: detail, at: now };
  unexpectedErrorToast(detail);
}
window.addEventListener('error', (event) => unexpected('erreur', event.error || event.message));
window.addEventListener('unhandledrejection', (event) => unexpected('promesse', event.reason));
// Erreur non prévue du processus principal : déjà notée dans le journal par celui-ci.
window.studio?.onUnexpectedError?.((failure) => unexpectedErrorToast(failure?.detail || failure?.message));

/* -- Garde des modifications non enregistrées ------------------------ */
function setDirty(viewName, dirty) {
  if (dirty) state.dirtyGuards.add(viewName);
  else state.dirtyGuards.delete(viewName);
  document
    .querySelectorAll('.nav-item')
    .forEach((item) => item.classList.toggle('has-changes', state.dirtyGuards.has(item.dataset.view)));
}

window.addEventListener('beforeunload', (event) => {
  if (state.dirtyGuards.size) {
    event.preventDefault();
    event.returnValue = '';
  }
});

async function navigate(name, params = {}) {
  if (current.name && state.dirtyGuards.has(current.name) && current.name !== name) {
    const ok = await confirmDialog({
      title: 'Quitter sans enregistrer ?',
      message: 'Les modifications en cours seront perdues.',
      confirmLabel: 'Quitter sans enregistrer',
      danger: true,
    });
    if (!ok) return;
    setDirty(current.name, false);
  }
  current.unmount?.();
  viewHost.replaceChildren();
  viewHost.className = `view view--${name}`;
  const view = VIEWS[name];
  current = { name, unmount: null };
  current.unmount =
    view.module.mount(viewHost, params, {
      navigate,
      setDirty: (dirty) => setDirty(name, dirty),
    }) || null;
  const active = view.parent || name;
  document
    .querySelectorAll('.nav-item')
    .forEach((item) => item.classList.toggle('is-active', item.dataset.view === active));
}

function renderNav() {
  nav.replaceChildren(
    ...Object.entries(VIEWS)
      .filter(([, view]) => view.label)
      .map(([name, view]) =>
        h(
          'button',
          { type: 'button', class: 'nav-item', dataset: { view: name }, onClick: () => navigate(name) },
          uiIcon(view.icon, 18),
          h('span', {}, view.label),
          h('span', { class: 'nav-dot', title: 'Modifications non enregistrées' }),
        ),
      ),
  );
}

/* -- Mises à jour ------------------------------------------------------ */
function renderUpdateBanner(status) {
  const visible = ['available', 'downloading', 'downloaded'].includes(status?.state);
  updateBanner.hidden = !visible;
  if (!visible) return;
  updateBanner.replaceChildren(
    ...[
      uiIcon('refresh', 16),
      h('span', {}, settingsView.describeUpdate(status)),
      status.state === 'downloaded'
        ? h(
            'button',
            { type: 'button', class: 'btn btn--primary btn--small', onClick: () => api.installUpdate() },
            'Redémarrer et installer',
          )
        : null,
    ].filter(Boolean),
  );
}

/* -- Thème de l'application ------------------------------------------ */
function applyAppTheme() {
  const theme = state.settings?.appTheme;
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.appTheme = theme;
  else delete document.documentElement.dataset.appTheme;
}

async function start() {
  try {
    await loadAll();
  } catch (error) {
    logEntry('error', 'chargement', error?.stack || error);
    viewHost.replaceChildren(
      h(
        'div',
        { class: 'empty empty--large' },
        h('p', {}, `Chargement impossible : ${errorMessage(error)}`),
        h(
          'p',
          { class: 'row row--wrap' },
          button('Ouvrir le journal', { icon: 'doc', size: 'small', onClick: () => api.openLog() }),
          button('Signaler un problème', { icon: 'help', size: 'small', onClick: () => reportProblemDialog() }),
        ),
      ),
    );
    return;
  }
  appContext.version = state.info.version;
  applyAppTheme();
  on('settings', applyAppTheme);
  document.getElementById('app-version').textContent = `v${state.info.version}`;
  renderNav();
  renderUpdateBanner(state.update);
  on('update', (status) => {
    renderUpdateBanner(status);
    if (status.state === 'downloaded') toast(`Mise à jour ${status.version} téléchargée`);
  });
  const initial = new URLSearchParams(location.search).get('view');
  navigate(VIEWS[initial] ? initial : 'library');
  if (state.sync.notice === 'gist-retired')
    toast('La synchronisation par Gist n’existe plus : connectez ce poste à votre compte dans les paramètres.', {
      duration: 9000,
    });
  window.cvStudio = { navigate }; // utilisé par les captures d'écran automatiques
}

start();
