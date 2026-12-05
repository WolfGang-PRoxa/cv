import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createClient, ServiceError, sha256, signIn } from '../src/main/sync-service.js';

/** Faux service : `routes['METHOD /chemin']` renvoie { status, body }. */
function fakeFetch(routes, calls = []) {
  return async (url, init = {}) => {
    const { pathname, search } = new URL(url);
    calls.push({ method: init.method, path: pathname + search, headers: init.headers, body: init.body });
    const route = routes[`${init.method} ${pathname}`];
    if (!route) return new Response(JSON.stringify({ error: 'Adresse inconnue.' }), { status: 404 });
    const { status = 200, body } = typeof route === 'function' ? route(init) : route;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  };
}

describe('client du service de synchronisation', () => {
  it('envoie un élément avec son empreinte et la clé du poste', async () => {
    const calls = [];
    const client = createClient({
      base: 'https://service.test',
      token: 'cle-du-poste',
      fetchImpl: fakeFetch({ 'PUT /v1/items': { body: { ok: true } } }, calls),
    });
    const value = { name: 'CV', photo: 'data:image/png;base64,AAAA' };
    const hash = await client.write('cv:abc', '', value);
    assert.equal(hash, sha256(JSON.stringify(value)));
    const query = new URLSearchParams(calls[0].path.split('?')[1]);
    assert.deepEqual(Object.fromEntries(query), { key: 'cv:abc', base: '', hash });
    assert.equal(calls[0].headers.Authorization, 'Bearer cle-du-poste');
    assert.equal(calls[0].body, JSON.stringify(value));
  });

  it('vérifie le contenu lu par son empreinte', async () => {
    const text = JSON.stringify({ id: 'x' });
    const good = sha256(text);
    const client = createClient({
      base: 'https://service.test',
      fetchImpl: fakeFetch({ [`GET /v1/blobs/${good}`]: { body: text } }),
    });
    assert.deepEqual(await client.read(good), { id: 'x' });
    const bad = 'f'.repeat(64);
    const altered = createClient({
      base: 'https://service.test',
      fetchImpl: fakeFetch({ [`GET /v1/blobs/${bad}`]: { body: text } }),
    });
    await assert.rejects(altered.read(bad), /altéré/);
  });

  it('traduit les réponses du service en erreurs', async () => {
    const client = createClient({
      base: 'https://service.test',
      fetchImpl: fakeFetch({
        'GET /v1/items': { status: 401, body: { error: 'Ce poste a été déconnecté.', code: 'signin' } },
        'PUT /v1/items': { status: 409, body: { error: 'Cet élément a changé.', code: 'conflict' } },
        'DELETE /v1/items': { status: 413, body: { error: "L'espace est plein.", code: 'quota' } },
      }),
    });
    await assert.rejects(client.items(), (e) => e instanceof ServiceError && e.code === 'signin');
    await assert.rejects(client.write('base', '', {}), (e) => e.code === 'conflict' && e.status === 409);
    await assert.rejects(
      client.remove('base', 'a'.repeat(64)),
      (e) => e.code === 'quota' && /^l'espace/.test(e.message),
    );
    const offline = createClient({
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    });
    await assert.rejects(offline.health(), (e) => e.code === 'offline');
  });
});

describe('connexion par le navigateur', () => {
  it('reçoit le code sur le serveur local et l’échange contre la clé du poste', async () => {
    const exchanged = [];
    const fetchImpl = fakeFetch({
      'POST /v1/auth/exchange': (init) => {
        exchanged.push(JSON.parse(init.body));
        return {
          body: {
            token: 'cle',
            account: { id: 'google:42', provider: 'google', name: 'personne@example.com' },
            device: { id: 'd1', name: 'PC' },
          },
        };
      },
    });
    let page;
    const result = await signIn({
      base: 'https://service.test',
      provider: 'google',
      device: 'PC',
      fetchImpl,
      // Le « navigateur » : le service renverrait vers le serveur local avec un code et le nonce reçu.
      openUrl: async (url) => {
        const login = new URL(url);
        assert.equal(login.pathname, '/v1/auth/login');
        assert.equal(login.searchParams.get('provider'), 'google');
        const back = new URL(`http://127.0.0.1:${login.searchParams.get('port')}/cv-studio/retour`);
        // Un retour avec un autre nonce est refusé.
        const forged = await fetch(`${back}?code=x&nonce=${'a'.repeat(32)}`);
        assert.equal(forged.status, 400);
        back.searchParams.set('code', 'code-unique');
        back.searchParams.set('nonce', login.searchParams.get('nonce'));
        setTimeout(async () => {
          page = await (await fetch(back)).text();
        });
      },
    });
    assert.equal(result.token, 'cle');
    assert.equal(result.account.name, 'personne@example.com');
    assert.equal(exchanged.length, 1);
    assert.equal(exchanged[0].code, 'code-unique');
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.match(page, /Connexion réussie/);
  });

  it('peut être annulée', async () => {
    const controller = new AbortController();
    const pending = signIn({
      base: 'https://service.test',
      provider: 'github',
      device: 'PC',
      openUrl: async () => controller.abort(),
      signal: controller.signal,
    });
    await assert.rejects(pending, (e) => e.code === 'cancelled');
  });
});
