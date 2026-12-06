// Journal de l'application : %APPDATA%\CV Studio\logs\cv.log (jamais dans le dossier synchronisé).
// Chaque ligne porte la date, le niveau et la version ; rotation à 1 Mo sur 3 fichiers ;
// les secrets et le dossier personnel sont masqués avant l'écriture (voir log-core.js).

import { app } from 'electron';
import os from 'node:os';
import path from 'node:path';

import { createLogFile, describe, formatLine, redact } from './log-core.js';

let logFile = null;
let home = '';

/** Prépare le journal ; à appeler dès que le dossier userData est fixé. */
export function initLogger() {
  home = os.homedir();
  logFile = createLogFile({ dir: path.join(app.getPath('userData'), 'logs') });
  info(
    'app',
    `Démarrage de CV Studio ${app.getVersion()} (${app.isPackaged ? 'installée' : 'développement'}) — ` +
      `${os.version()} ${os.release()} ${process.arch}, Electron ${process.versions.electron}`,
  );
}

export const clean = (text) => redact(text, { home });

function write(level, scope, args) {
  const message = clean(args.map(describe).join(' '));
  const line = formatLine({ level, version: app.getVersion(), scope, message });
  if (!app.isPackaged) (level === 'INFO' ? process.stdout : process.stderr).write(line);
  logFile?.write(line);
}

export const info = (scope, ...args) => write('INFO', scope, args);
export const warn = (scope, ...args) => write('WARN', scope, args);
export const error = (scope, ...args) => write('ERROR', scope, args);

/** Entrée envoyée par la fenêtre : niveau et partie de l'application contrôlés. */
export function writeFromRenderer(level, scope, message) {
  const known = { error, warn, info };
  const target = known[String(level)] || info;
  target(`fenêtre${scope ? `:${String(scope).slice(0, 40)}` : ''}`, String(message ?? '').slice(0, 8000));
}

export function getLogFile() {
  return logFile?.file || path.join(app.getPath('userData'), 'logs', 'cv.log');
}

export function getLogDir() {
  return path.dirname(getLogFile());
}

/** Dernières lignes du journal (déjà sans secrets), pour un signalement. */
export function tail(count = 50) {
  return logFile ? logFile.tail(count).map(clean) : [];
}
