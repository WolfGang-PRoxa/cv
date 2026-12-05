// Client du service de synchronisation de CV Studio (Worker Cloudflare, cv.romainpiau.dev ; code dans cloudflare/).
// Aucune dépendance à Electron : testable seul.
//
// Connexion : CV Studio ouvre un petit serveur local (127.0.0.1, port libre) le temps de la connexion, puis ouvre
// dans le navigateur la page de connexion du service, qui renvoie vers GitHub ou Google. Le service revient sur ce
// serveur local avec un code à usage unique et le nonce de la demande ; le code est échangé contre la clé du poste.

import crypto from 'node:crypto';
import http from 'node:http';

export const DEFAULT_SERVICE = 'https://cv.romainpiau.dev';
export const PROVIDERS = { github: 'GitHub', google: 'Google' };
const LOCAL_PATH = '/cv-studio/retour';
const SIGN_IN_TIMEOUT = 10 * 60 * 1000;

/** Erreur du service. `code` : 'offline', 'signin' (poste déconnecté), 'conflict', 'blocked', 'quota', 'size'… */
export class ServiceError extends Error {
  constructor(message, { status = 0, code = '', cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ServiceError';
    this.status = status;
    this.code = code;
  }
}

/** Empreinte SHA-256 d'un texte (celle d'un élément : son JSON, comme hashValue). */
export const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

export function createClient({ base = DEFAULT_SERVICE, token = '', userAgent = 'CV-Studio', fetchImpl = fetch } = {}) {
  async function call(method, path, { json, body, text = false } = {}) {
    const headers = { 'User-Agent': userAgent, Accept: text ? '*/*' : 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (json !== undefined) headers['Content-Type'] = 'application/json';
    else if (body !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8';
    let response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method,
        headers,
        body: json !== undefined ? JSON.stringify(json) : body,
      });
    } catch (error) {
      throw new ServiceError('service de synchronisation injoignable (pas de connexion Internet ?).', {
        code: 'offline',
        cause: error,
      });
    }
    if (response.ok) return text ? response.text() : response.json();
    const answer = await response.json().catch(() => ({}));
    const code = answer.code || (response.status === 401 ? 'signin' : response.status === 409 ? 'conflict' : '') || '';
    const message =
      code === 'signin'
        ? 'ce poste a été déconnecté du service de synchronisation : se reconnecter dans les paramètres.'
        : answer.error
          ? String(answer.error).replace(/\.$/, '') + '.'
          : `le service de synchronisation a répondu ${response.status}.`;
    // Même forme que les autres messages de l'application (« Synchronisation impossible : … »).
    const lower = /^\p{Lu}(\p{Ll}|['’])/u.test(message) ? message.charAt(0).toLowerCase() + message.slice(1) : message;
    throw new ServiceError(lower, {
      status: response.status,
      code,
    });
  }

  return {
    health: () => call('GET', '/v1/health'),
    exchange: (code, nonce) => call('POST', '/v1/auth/exchange', { json: { code, nonce } }),
    /** Compte : { account, identities: [{ id, provider, name }], quota, used, devices }. */
    account: () => call('GET', '/v1/account'),
    /** Page de connexion qui ajoute une autre identité (GitHub ou Google) au compte : { url }. */
    linkStart: (request) => call('POST', '/v1/auth/link', { json: request }),
    unlink: (id) => call('DELETE', `/v1/identities/${encodeURIComponent(id)}`),
    logout: () => call('POST', '/v1/auth/logout'),
    removeDevice: (id) => call('DELETE', `/v1/devices/${encodeURIComponent(id)}`),
    /** Éléments du compte : { version, items: [{ key, hash, size, version, modified }] }. */
    items: () => call('GET', '/v1/items'),
    /** Valeur d'un élément, vérifiée par son empreinte. */
    async read(hash) {
      const text = await call('GET', `/v1/blobs/${hash}`, { text: true });
      if (sha256(text) !== hash) throw new ServiceError('contenu reçu altéré : réessayer plus tard.');
      return JSON.parse(text);
    },
    /** Envoie un élément ; `base` : empreinte actuelle sur le service selon ce poste ('' : absent). Renvoie l'empreinte. */
    async write(key, base, value) {
      const text = JSON.stringify(value);
      const hash = sha256(text);
      const query = new URLSearchParams({ key, base: base || '', hash });
      await call('PUT', `/v1/items?${query}`, { body: text });
      return hash;
    },
    remove: (key, base) => call('DELETE', `/v1/items?${new URLSearchParams({ key, base })}`),
  };
}

function resultPage(ok, text) {
  const title = ok ? 'Connexion réussie' : 'Connexion impossible';
  const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>CV Studio</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef3f8;color:#17263a;
font:16px system-ui,'Segoe UI',sans-serif}main{max-width:32rem;margin:24px;padding:28px 32px;border-radius:18px;background:#fff;
box-shadow:0 12px 40px rgba(21,59,120,.12)}h1{margin:0 0 12px;color:${ok ? '#153b78' : '#b42318'};font-size:1.3rem}
p{margin:0;line-height:1.5}</style><main><h1>${title}</h1><p>${escape(text)}</p></main></html>`;
}

/**
 * Connexion avec GitHub ou Google. `openUrl(url)` ouvre la page de connexion dans le navigateur.
 * Renvoie { token, account: { id, identity, provider, name }, device: { id, name } }. `signal` permet d'abandonner.
 * Avec `token` (clé d'un poste déjà connecté), le compte GitHub ou Google choisi est ajouté au compte de ce poste :
 * renvoie alors { linked: true, account, identities }.
 */
export function signIn({
  base = DEFAULT_SERVICE,
  provider,
  device,
  choose = false,
  token = '',
  openUrl,
  signal,
  fetchImpl,
}) {
  if (!PROVIDERS[provider]) return Promise.reject(new ServiceError('fournisseur de connexion inconnu.'));
  const nonce = crypto.randomBytes(24).toString('base64url');
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== LOCAL_PATH) {
        res.writeHead(404).end();
        return;
      }
      const sameNonce =
        url.searchParams.get('nonce')?.length === nonce.length &&
        crypto.timingSafeEqual(Buffer.from(url.searchParams.get('nonce')), Buffer.from(nonce));
      const code = url.searchParams.get('code');
      if (!sameNonce || !code || settled) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(resultPage(false, 'Cette connexion ne vient pas de CV Studio, ou elle a expiré : relancez-la.'));
        return;
      }
      createClient({ base, token, fetchImpl })
        .exchange(code, nonce)
        .then((result) => {
          const who = `${PROVIDERS[provider]} ${result.account?.name || ''}`.trim();
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            resultPage(
              true,
              result.linked
                ? `Le compte ${who} permet maintenant lui aussi de se connecter à votre compte CV Studio. Vous pouvez fermer cet onglet et revenir dans CV Studio.`
                : `Ce poste est connecté avec le compte ${who}. Vous pouvez fermer cet onglet et revenir dans CV Studio.`,
            ),
          );
          finish(null, result);
        })
        .catch((error) => {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(resultPage(false, `La connexion a échoué : ${error.message}`));
          finish(error);
        });
    });

    function finish(error, result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      // Laisse partir la page de résultat avant de fermer le serveur.
      setTimeout(() => server.close(), 1000).unref?.();
      if (error) reject(error);
      else resolve(result);
    }
    const onAbort = () => finish(new ServiceError('connexion annulée.', { code: 'cancelled' }));
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort);
    timer = setTimeout(
      () => finish(new ServiceError('connexion expirée : relancer la connexion.', { code: 'cancelled' })),
      SIGN_IN_TIMEOUT,
    );
    timer.unref?.();

    server.on('error', (error) => finish(new ServiceError(`connexion impossible : ${error.message}`)));
    server.listen(0, '127.0.0.1', async () => {
      const port = server.address().port;
      let url;
      if (token) {
        try {
          ({ url } = await createClient({ base, token, fetchImpl }).linkStart({ provider, port, nonce, device }));
        } catch (error) {
          finish(error);
          return;
        }
      } else {
        const query = new URLSearchParams({ provider, port: String(port), nonce, device });
        if (choose) query.set('choose', '1');
        url = `${base}/v1/auth/login?${query}`;
      }
      try {
        await openUrl(url);
      } catch (error) {
        finish(new ServiceError(`impossible d'ouvrir le navigateur : ${error.message}`));
      }
    });
  });
}
