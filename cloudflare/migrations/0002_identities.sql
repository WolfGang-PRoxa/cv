-- Un compte, plusieurs méthodes de connexion : un compte GitHub et un compte Google peuvent mener au même compte
-- du service. Les comptes créés désormais reçoivent un identifiant aléatoire ; ceux d'avant gardent le leur
-- (« github:<numéro> » ou « google:<sub> »), qui devient aussi leur première identité.

CREATE TABLE identities (
  id TEXT PRIMARY KEY,                 -- « github:<numéro> » ou « google:<sub> » (ne changent jamais)
  account TEXT NOT NULL,
  name TEXT NOT NULL,                  -- login GitHub ou adresse Google, pour l'affichage
  created TEXT NOT NULL,
  seen TEXT NOT NULL
);
CREATE INDEX identities_account ON identities (account);

INSERT INTO identities (id, account, name, created, seen) SELECT id, id, name, created, seen FROM accounts;

-- Identité qui a servi à la connexion ; pour une liaison (« Lier un compte… »), token et device sont vides et
-- l'identité n'est rattachée au compte qu'à l'échange du code, par le poste déjà connecté.
ALTER TABLE sign_ins ADD COLUMN identity TEXT;
ALTER TABLE sign_ins ADD COLUMN identity_name TEXT;
