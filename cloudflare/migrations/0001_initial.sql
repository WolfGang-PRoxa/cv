-- Synchronisation des données de CV Studio

-- Un compte par compte GitHub ou Google (id : « github:<numéro> » ou « google:<sub> », qui ne changent jamais)
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,                  -- login GitHub ou adresse Google, pour l'affichage
  created TEXT NOT NULL,
  seen TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,  -- compteur des changements du compte
  quota INTEGER,                       -- octets ; null : DEFAULT_QUOTA
  blocked TEXT                         -- raison du blocage, ou null
);

-- Postes connectés : la clé remise au poste n'est gardée que sous forme d'empreinte SHA-256
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created TEXT NOT NULL,
  seen TEXT NOT NULL
);
CREATE INDEX devices_account ON devices (account);

-- Codes de connexion à usage unique (5 minutes) : échangés par CV Studio contre la clé du poste
CREATE TABLE sign_ins (
  code TEXT PRIMARY KEY,               -- empreinte du code
  nonce TEXT NOT NULL,
  token TEXT NOT NULL,
  account TEXT NOT NULL,
  device TEXT NOT NULL,
  expire TEXT NOT NULL
);

-- Éléments synchronisés : « base » (CV de référence) et « cv:<id> » (CV générés)
CREATE TABLE items (
  account TEXT NOT NULL,
  key TEXT NOT NULL,
  hash TEXT NOT NULL,                  -- SHA-256 du JSON de l'élément
  size INTEGER NOT NULL,
  version INTEGER NOT NULL,
  modified TEXT NOT NULL,
  device TEXT,
  PRIMARY KEY (account, key)
);

-- Contenus rangés dans R2 (c/<compte>/<empreinte>) ; orphan : date depuis laquelle plus aucun élément ne s'en sert
CREATE TABLE contents (
  account TEXT NOT NULL,
  hash TEXT NOT NULL,
  size INTEGER NOT NULL,
  orphan TEXT,
  PRIMARY KEY (account, hash)
);
CREATE INDEX contents_orphans ON contents (orphan);
