[English](CHANGELOG.md)

# Journal des modifications

Toutes les modifications notables de CV Studio sont décrites dans ce fichier.

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), et le projet respecte le [versionnage sémantique](https://semver.org/lang/fr/spec/v2.0.0.html). Le numéro de version se trouve uniquement dans `package.json`, et chaque release porte le tag `vX.Y.Z`.

## [Unreleased]

## [0.9.0] - 2026-12-06

### Ajouts

- Journal des erreurs : `%APPDATA%\CV Studio\logs\cv.log`, une ligne par événement avec la date, le niveau et la version de l'application, rotation à 1 Mo sur 3 fichiers (`cv.log`, `cv.1.log`, `cv.2.log`). Il note le lancement, les erreurs non prévues du processus principal et de la fenêtre, chaque commande en échec (enregistrement, export, synchronisation, publication GitHub, mises à jour) et chaque message d'erreur affiché. Les jetons, en-têtes d'autorisation, valeurs chiffrées, paramètres sensibles des adresses et le dossier personnel de l'utilisateur sont masqués avant l'écriture. Le journal reste toujours sur le poste, même quand les données sont dans un dossier synchronisé.
- Les messages d'erreur d'un vrai échec proposent « Copier les détails » (message, version, date, détail technique) et « Ouvrir le journal ». Une erreur non prévue affiche un message simple avec les mêmes boutons au lieu d'une boîte technique ; si la fenêtre plante, l'application propose de la recharger.
- Paramètres › Aide : ouverture du journal ou de son dossier, et « Signaler un problème », qui ouvre une issue GitHub déjà remplie (version, Windows, description et, au choix, les 50 dernières lignes du journal). Aucun compte n'est nécessaire dans l'application.

## [0.8.0] - 2026-12-05

### Ajouts

- Un seul compte de synchronisation pour GitHub et Google : dans Paramètres › Synchronisation entre postes, « Ajouter un compte Google » (ou GitHub) relie l'autre compte au même compte de synchronisation, et chacun des deux connecte alors aux mêmes données sur n'importe quel poste. Un compte relié peut être retiré (jamais le dernier). Un compte qui mène déjà à un autre compte de synchronisation contenant des données ne peut pas être ajouté.

## [0.7.0] - 2026-12-05

### Ajouts

- Synchronisation avec un compte GitHub ou Google : nouveau choix « Compte GitHub ou Google » dans Paramètres › Synchronisation entre postes. La connexion se fait dans le navigateur ; le CV de référence et les CV générés passent ensuite par le service de synchronisation de CV Studio (`cv.romainpiau.dev`), sans mot de passe à retenir. Le service ne lit que l'identité du compte et refuse un envoi qui écraserait une version arrivée entre-temps d'un autre poste. « Changer de compte » et « Se reconnecter » sont proposés dans la même carte. Le mode « Dossier synchronisé » reste disponible.
- Textes modifiables dans un CV généré : dans « Nouveau CV » et « Modifier le contenu », le crayon à côté d'un élément ouvre ses textes (titres, dates, descriptions…), modifiés dans ce CV seulement. Le CV de référence ne change pas, un élément modifié porte la mention « modifié », « Reprendre le texte de référence » rétablit l'original, et « Mettre à jour depuis la base » garde les textes modifiés.
- Dossier `cloudflare/` : le Worker du service de synchronisation (comptes GitHub et Google, contenus dans R2, liste des éléments dans D1, 100 Mo par compte, administration), avec ses tests.

### Suppressions

- Synchronisation « GitHub, chiffré » (Gist secret protégé par un mot de passe). Un poste qui l'utilisait passe en « Désactivée », garde toutes ses données et affiche un message, dans les paramètres et au lancement, qui l'invite à se connecter avec un compte GitHub ou Google. Le Gist n'est pas supprimé du compte GitHub.

## [0.6.1] - 2026-12-05

### Améliorations

- Les images ajoutées à un CV (photo et autres champs image) peuvent désormais peser jusqu'à 10 Mo au lieu de 4 Mo.

### Corrections

- Sans photo, l'en-tête du CV ne tasse plus le nom dans la colonne de la photo : les coordonnées restaient dans la colonne du milieu et chevauchaient le nom. L'en-tête retire désormais la colonne de la photo, à l'écran, sur petit écran et à l'impression.

## [0.6.0] - 2026-11-27

### Ajouts

- Licence MIT.
- README en anglais (`README.md`), avec la version française dans `README.fr.md`.
- Journal des modifications en anglais (`CHANGELOG.md`) et en français (`CHANGELOG.fr.md`).
- Prettier et ESLint, lancés par `npm run check` avant les vérifications existantes ; scripts `npm run format` et `npm run lint`.
- Tests unitaires (`npm test`, `node --test`) pour la détection des raccourcis, les tags des releases de CV et la fusion de la synchronisation.
- CI GitHub qui lance `npm run check` et `npm test` à chaque push et sur chaque pull request.
- Les releases sont construites et publiées par GitHub Actions à l'envoi d'un tag `vX.Y.Z` (`.github/workflows/release.yml`), avec des notes de version tirées des deux journaux des modifications (`scripts/changelog-notes.mjs`).

### Améliorations

- Tout le code est mis en forme avec Prettier.
- Les erreurs réseau renvoyées par la publication GitHub et la synchronisation conservent l'erreur d'origine comme cause.
- `npm run release` ne construit plus l'installeur et n'a plus besoin de GitHub CLI : il vérifie la version, les deux journaux des modifications et le tag, lance les vérifications et les tests, puis crée et envoie le tag `vX.Y.Z`.
- Prettier accepte les fins de ligne Windows (`endOfLine: auto`) : `npm run check` passe sur une copie du dépôt sous Windows.

### Suppressions

- Code inutilisé dans le rendu des CV.

## [0.5.0] - 2026-11-09

Première version décrite dans ce journal : elle résume ce que fait l'application à ce stade.

### Ajouts

- Éditeur du CV de référence : en-tête et trois zones (haut de page, colonne principale, colonne latérale), blocs déplacés par glisser-déposer, types de blocs (rubrique chronologique, encadré libre, carte lien, encadré de certification, bandeau), formulaires générés, fenêtres détaillées, animations, aperçu à la largeur de vrais écrans en mode jour ou nuit, annuler / rétablir et enregistrements versionnés.
- CV générés : arbre des éléments de la base à masquer, notes, aperçu en direct, mise à jour depuis une base plus récente en conservant les éléments masqués.
- Exports PDF (A4) et page HTML autonome.
- Publication d'un CV en release GitHub (PDF et page HTML, tags `cv-<nom>-v<n>`, jamais marquée « Latest »).
- Synchronisation entre postes, au choix dans les paramètres : dossier synchronisé (OneDrive, Dropbox…) ou Gist GitHub secret chiffré par un mot de passe (AES-256-GCM, scrypt), avec fusion à trois versions.
- Raccourcis Bureau et menu Démarrer : détection, création, réparation et remplacement.
- Taille et position de la fenêtre au lancement, réglées dans un cadre des écrans à l'échelle.
- Mises à jour automatiques depuis les releases GitHub (electron-updater), et script `npm run release` qui publie et vérifie une release.
- CV d'exemple fictif (Camille Martin) livré avec l'application : aucune donnée personnelle n'est livrée dans l'application ni dans le dépôt.
