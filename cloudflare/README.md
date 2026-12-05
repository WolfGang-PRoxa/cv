[Français](README.fr.md)

# CV Studio sync service

The service that carries the reference CV and generated CVs from one computer to another: a Cloudflare Worker (`cv-sync`) on `cv.romainpiau.dev`, with an R2 bucket for contents and a D1 database for accounts, computers and the item list. The CV Studio side is in `src/main/sync-service.js` (client, browser sign-in) and `src/main/sync.js` (“GitHub or Google account” mode).

## How it works

- **Sign-in with GitHub or Google**: CV Studio opens a small local server (`127.0.0.1`, free port) for the duration of the sign-in, then opens `/v1/auth/login?provider=github|google` in the browser, which redirects to the provider’s authorization page. GitHub (OAuth App without any permission) or Google (`openid email` scope) comes back to `/v1/auth/callback/<provider>`: the service reads the account identity, revokes the access it got at once, then redirects to the local server (`http://127.0.0.1:<port>/cv-studio/retour`) with a one-time code. CV Studio exchanges it (`POST /v1/auth/exchange`) for the computer’s key. The service only keeps a SHA-256 fingerprint of that key; the computer keeps it in its settings, encrypted by Windows.
- **Accounts**: an account has one or more identities, a GitHub account (`github:<number>`) and a Google account (`google:<id>`), each leading to the same data. The first sign-in creates the account (random id). From a connected computer, “Add a Google account” (or GitHub) runs the same browser sign-in, started by `POST /v1/auth/link` with the computer’s key; the identity is attached only when that computer exchanges the code (with its key again), so a leaked sign-in link cannot attach someone else’s account. If the identity already leads to another account, that account is merged in when it holds no data (its identities and computers move over), otherwise the link is refused. `DELETE /v1/identities/<id>` removes an identity, never the last one. Accounts created before version 1.1.0 of the service keep their id (that of their first identity).
- **Items**: the base (`base`) and each generated CV (`cv:<id>`), as JSON. Each content is stored in R2 under its SHA-256 fingerprint (`c/<account>/<fingerprint>`), and D1 keeps the list (key, fingerprint, size, version). CV Studio reads the list (`GET /v1/items`), runs the three-way merge (`src/shared/sync-merge.js`), then uploads or downloads what changed.
- **Never overwritten by mistake**: an upload (`PUT /v1/items`) or a deletion gives the fingerprint the computer started from (`base`). If the item changed on the service meanwhile, the answer is `409`, and CV Studio merges again with the new version (a CV changed on two computers is duplicated; for the reference CV, the app asks which version to keep).
- **Cleanup**: a content no longer used (item deleted or replaced) is erased from R2 and D1 after 30 days (daily cron).
- **Limits**: 100 MB per account by default (`DEFAULT_QUOTA`), 20 MB per item (`MAX_SIZE`). A 10 MB image weighs about 13.5 MB in a CV’s JSON. An account can be blocked or given another quota (see “Administration”).

## Deployment

Requirements: a Cloudflare account where the `romainpiau.dev` zone is set up, and Node.js 22.

1. Dependencies and Cloudflare sign-in:

   ```sh
   cd cloudflare
   npm ci
   npx wrangler login
   ```

2. Storage:

   ```sh
   npx wrangler r2 bucket create cv-studio-data
   npx wrangler d1 create cv-sync
   ```

   Copy the `database_id` shown by the second command into `wrangler.toml`.

3. Database tables: `npm run migrate` (applies `migrations/` to the D1 database).

4. Sign-in signing secret (a long random value), then deploy:

   ```sh
   npx wrangler secret put STATE_SECRET
   npm run deploy
   ```

   A random value: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. The `cv.romainpiau.dev` domain is created by the deployment. Check: `https://cv.romainpiau.dev/v1/health` answers `{"service":"cv-sync",…,"ok":true,"providers":[]}`.

5. **Sign-in with GitHub**: create an OAuth App (github.com › Settings › Developer settings › OAuth Apps › New OAuth App):
   - Application name: `CV Studio`
   - Homepage URL: `https://cv.romainpiau.dev`
   - Authorization callback URL: `https://cv.romainpiau.dev/v1/auth/callback/github`

   Then generate a **client secret** and save both values:

   ```sh
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   ```

6. **Sign-in with Google**: in the [Google Cloud console](https://console.cloud.google.com/), create a project (for example `CV Studio`), then:
   - _Google Auth Platform › Branding_: app name `CV Studio`, support email, authorized domain `romainpiau.dev`;
   - _Audience_: “External” type, then **Publish app** (“In production” status) so that any Google account can sign in. The `openid email` scope is not sensitive: no verification by Google is required;
   - _Clients › Create client_: “Web application” type, authorized redirect URI `https://cv.romainpiau.dev/v1/auth/callback/google`.

   Save the client ID and secret:

   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```

   Each provider shows up in CV Studio as soon as its ID and secret are saved (`/v1/health` lists them in `providers`): no new deployment is needed.

## Administration

With the `ADMIN_TOKEN` secret (optional: without it, the administration routes are closed):

```sh
npx wrangler secret put ADMIN_TOKEN
# Accounts (id, identities), used space and number of computers
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://cv.romainpiau.dev/v1/admin/accounts
# Block an account (null unblocks it)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"blocked":"Reason shown in CV Studio"}' https://cv.romainpiau.dev/v1/admin/accounts/<account>
# Another quota, in bytes (null: back to the default quota)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"quota":1073741824}' https://cv.romainpiau.dev/v1/admin/accounts/<account>
```

## Development

```sh
cd cloudflare
npm ci
npx wrangler d1 migrations apply cv-sync --local
npm run dev          # local service on http://localhost:8787
npm run typecheck
npm test
```

For local tests, a `.dev.vars` file (never committed) gives the secrets and turns on test sign-in (`TEST=1`): providers that are not configured then sign in a test account directly, without GitHub or Google, and `/v1/test/login?id=<n>` returns a test computer’s key. Both shortcuts exist only there.

```ini
TEST=1
STATE_SECRET=a-local-value
ADMIN_TOKEN=a-local-value
```

CV Studio talks to another address with `CV_STUDIO_SYNC_URL` (for example `http://localhost:8787`), in development only (`npm start`).
