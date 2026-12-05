[English](README.md)

# Service de synchronisation de CV Studio

Le service qui fait passer le CV de référence et les CV générés d'un poste à l'autre : un Worker Cloudflare (`cv-sync`) sur `cv.romainpiau.dev`, avec un bucket R2 pour les contenus et une base D1 pour les comptes, les postes et la liste des éléments. Le côté CV Studio est dans `src/main/sync-service.js` (client, connexion par le navigateur) et `src/main/sync.js` (mode « Compte GitHub ou Google »).

## Fonctionnement

- **Connexion avec GitHub ou Google** : CV Studio ouvre un petit serveur local (`127.0.0.1`, port libre) le temps de la connexion, puis ouvre `/v1/auth/login?provider=github|google` dans le navigateur, qui renvoie vers la page d'autorisation du fournisseur. GitHub (OAuth App sans aucune permission) ou Google (portée `openid email`) revient sur `/v1/auth/callback/<fournisseur>` : le service lit l'identité du compte, révoque aussitôt l'accès obtenu, puis redirige vers le serveur local (`http://127.0.0.1:<port>/cv-studio/retour`) avec un code à usage unique. CV Studio l'échange (`POST /v1/auth/exchange`) contre la clé du poste. Le service ne garde qu'une empreinte SHA-256 de cette clé ; le poste la garde dans ses paramètres, chiffrée par Windows.
- **Comptes** : un compte a une ou plusieurs identités, un compte GitHub (`github:<numéro>`) et un compte Google (`google:<identifiant>`), qui mènent chacune aux mêmes données. La première connexion crée le compte (identifiant aléatoire). Depuis un poste connecté, « Ajouter un compte Google » (ou GitHub) passe par la même connexion dans le navigateur, lancée par `POST /v1/auth/link` avec la clé du poste ; l'identité n'est rattachée qu'à l'échange du code par ce poste (de nouveau avec sa clé) : un lien de connexion intercepté ne permet pas d'ajouter le compte de quelqu'un d'autre. Si l'identité mène déjà à un autre compte, celui-ci est fondu dans le compte s'il ne contient aucune donnée (ses identités et ses postes passent au compte) ; sinon, la liaison est refusée. `DELETE /v1/identities/<id>` retire une identité, jamais la dernière. Les comptes créés avant la version 1.1.0 du service gardent leur identifiant (celui de leur première identité).
- **Éléments** : la base (`base`) et chaque CV généré (`cv:<id>`), sous forme de JSON. Chaque contenu est rangé dans R2 sous son empreinte SHA-256 (`c/<compte>/<empreinte>`), et D1 tient la liste (clé, empreinte, taille, version). CV Studio lit la liste (`GET /v1/items`), fait la fusion à trois versions (`src/shared/sync-merge.js`), puis envoie ou récupère ce qui a changé.
- **Jamais d'écrasement par erreur** : un envoi (`PUT /v1/items`) ou une suppression donne l'empreinte dont le poste est parti (`base`). Si l'élément a changé sur le service entre-temps, la réponse est `409`, et CV Studio refait la fusion avec la nouvelle version (un CV modifié sur deux postes est dédoublé ; pour le CV de référence, l'application demande quelle version garder).
- **Nettoyage** : un contenu qui ne sert plus (élément supprimé ou remplacé) est effacé de R2 et de D1 après 30 jours (cron quotidien).
- **Limites** : 100 Mo par compte par défaut (`DEFAULT_QUOTA`), 20 Mo par élément (`MAX_SIZE`). Une image de 10 Mo pèse environ 13,5 Mo dans le JSON d'un CV. Un compte peut être bloqué ou recevoir un autre quota (voir « Administration »).

## Déploiement

Prérequis : un compte Cloudflare où la zone `romainpiau.dev` est configurée, et Node.js 22.

1. Dépendances et connexion à Cloudflare :

   ```sh
   cd cloudflare
   npm ci
   npx wrangler login
   ```

2. Stockage :

   ```sh
   npx wrangler r2 bucket create cv-studio-data
   npx wrangler d1 create cv-sync
   ```

   Copier le `database_id` affiché par la seconde commande dans `wrangler.toml`.

3. Tables de la base : `npm run migrate` (applique `migrations/` à la base D1).

4. Secret de signature des connexions (une longue valeur aléatoire), puis mise en ligne :

   ```sh
   npx wrangler secret put STATE_SECRET
   npm run deploy
   ```

   Une valeur aléatoire : `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Le domaine `cv.romainpiau.dev` est créé avec la mise en ligne. Vérification : `https://cv.romainpiau.dev/v1/health` répond `{"service":"cv-sync",…,"ok":true,"providers":[]}`.

5. **Connexion avec GitHub** : créer une OAuth App (github.com › Settings › Developer settings › OAuth Apps › New OAuth App) :
   - Application name : `CV Studio`
   - Homepage URL : `https://cv.romainpiau.dev`
   - Authorization callback URL : `https://cv.romainpiau.dev/v1/auth/callback/github`

   Puis générer un **client secret** et enregistrer les deux valeurs :

   ```sh
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   ```

6. **Connexion avec Google** : dans la [console Google Cloud](https://console.cloud.google.com/), créer un projet (par exemple `CV Studio`), puis :
   - _Google Auth Platform › Branding_ : nom de l'application `CV Studio`, adresse d'assistance, domaine autorisé `romainpiau.dev` ;
   - _Audience_ : type « Externe », puis **Publier l'application** (statut « En production ») pour que tout compte Google puisse se connecter. La portée `openid email` n'est pas sensible : aucune validation par Google n'est demandée ;
   - _Clients › Créer un client_ : type « Application Web », URI de redirection autorisé `https://cv.romainpiau.dev/v1/auth/callback/google`.

   Enregistrer l'identifiant et le code secret du client :

   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```

   Chaque fournisseur apparaît dans CV Studio dès que son identifiant et son secret sont enregistrés (`/v1/health` les liste dans `providers`) : aucune nouvelle mise en ligne n'est nécessaire.

## Administration

Avec le secret `ADMIN_TOKEN` (facultatif : sans lui, les routes d'administration sont fermées) :

```sh
npx wrangler secret put ADMIN_TOKEN
# Comptes (identifiant, identités), espace utilisé et nombre de postes
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://cv.romainpiau.dev/v1/admin/accounts
# Bloquer un compte (null le débloque)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"blocked":"Raison affichée dans CV Studio"}' https://cv.romainpiau.dev/v1/admin/accounts/<compte>
# Autre quota, en octets (null : retour au quota par défaut)
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"quota":1073741824}' https://cv.romainpiau.dev/v1/admin/accounts/<compte>
```

## Développement

```sh
cd cloudflare
npm ci
npx wrangler d1 migrations apply cv-sync --local
npm run dev          # service local sur http://localhost:8787
npm run typecheck
npm test
```

Pour les essais en local, un fichier `.dev.vars` (jamais commité) donne les secrets et active la connexion d'essai (`TEST=1`) : les fournisseurs non configurés connectent alors directement un compte d'essai, sans passer par GitHub ni Google, et `/v1/test/login?id=<n>` renvoie la clé d'un poste d'essai. Ces deux raccourcis n'existent que là.

```ini
TEST=1
STATE_SECRET=une-valeur-locale
ADMIN_TOKEN=une-valeur-locale
```

CV Studio parle à une autre adresse avec `CV_STUDIO_SYNC_URL` (par exemple `http://localhost:8787`), en développement seulement (`npm start`).
