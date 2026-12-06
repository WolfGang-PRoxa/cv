[Français](README.fr.md)

# CV Studio

Windows desktop app to maintain a **reference CV** and generate **variants** of it: each generated CV reuses the base while hiding some elements (a section, a job, a contact detail, a detail window…). CVs export to PDF or to a standalone HTML page, with animations and light / dark mode.

The app interface is in French; labels below are given in English, with the French label in quotes where it helps.

![CV Studio icon](build/icon.png)

## Features

### My CVs

- List of generated CVs, with a live preview.
- Export to **PDF** (A4, print layout) or to a standalone **HTML page**, opened in the browser.
- Rename, duplicate, delete.
- **Publish to GitHub**: the “Publier” button creates a GitHub release holding the CV’s PDF and HTML page, with a title, a tag (`cv-<name>-v<n>`, suggested automatically) and an optional description. Each CV’s releases are listed with their files, can be reloaded from GitHub (“Actualiser”) or deleted. A badge flags a CV changed since its last release.
- CVs created before a change to the base are flagged and can be updated in one click: the base content is taken over, and hidden elements and texts edited in the CV are kept.

### New CV

- Name and personal notes (recipient, job offer…).
- Tree of every element of the reference CV: an unchecked box hides the element and everything inside it.
- The pencil next to an element opens its texts (titles, dates, descriptions…), which can be changed in this CV only: the reference CV does not change, and “Reprendre le texte de référence” brings the original back.
- Search filter in the tree and instant preview of the result.

### Reference CV (editor)

- **Structure**: header, then three zones (top of page, main column, side column). Blocks move by drag and drop, including from one zone to another. They can be added, duplicated and deleted.
- **Block types**: timeline section (education, experience), free box, link card, certification box, banner.
- **Content**: forms generated for each block. Entry lists are reordered by drag and drop. Icon picker and image chooser are built in.
- **Detail windows**: each box can open a detail window, freely composed (projects, logo tiles, information panels, cards with a timeline or sub-cards, score, image, notes…).
- **Animations**: card entrance, section reveal (fade, zoom, slide or none), durations, 3D tilt following the mouse, hover effects, opening of detail windows. Each block can choose its own reveal animation.
- **Preview**: rendered at the width of a real screen (desktop, laptop, tablet, mobile), in light or dark mode. “Select” mode opens the element clicked in the preview directly in the form.
- Undo / redo (Ctrl+Z, Ctrl+Y) and save (Ctrl+S). Each save creates a new version of the base.

### Text formatting

In long text fields:

- `**text**` shows the text in bold;
- a line break is kept in the CV.

### Settings

- **Automatic updates** (on by default): at launch, the app checks GitHub releases, downloads the new version in the background and installs it on exit. A button also lets you restart right away to install it.
- **Sync between computers**: the reference CV and generated CVs show up automatically on each of your computers. Three choices:
  - _Off_ (default): data stays on the computer;
  - _GitHub or Google account_: sign-in in the browser with a GitHub or Google account to the CV Studio sync service (`cv.romainpiau.dev`, a Cloudflare Worker: see [cloudflare/README.md](cloudflare/README.md)). The service only reads the account identity, then revokes the access it got at once; no access to repositories, emails or files is requested. A GitHub account and a Google account can lead to the same sync account (“Add a Google account”, or GitHub, in the same card). The computer gets its own key, kept encrypted by Windows. Upload three seconds after each save, download at launch, when returning to the window and every ten minutes. The service refuses an upload that would overwrite a version sent meanwhile by another computer: the app then merges again. Data is kept by the service without end-to-end encryption. A CV changed on two computers between two syncs is kept twice; for the reference CV, the app asks which version to keep and saves the other one in the app folder;
  - _Synced folder_: data is saved in a chosen folder (OneDrive, Dropbox, Google Drive…) that this service syncs. A folder that already holds data (created on another computer) is used as is; otherwise the computer’s data is copied into it. A change made elsewhere is reloaded at once;

  Settings (window, theme, token) stay specific to each computer. The “GitHub, encrypted” mode (secret Gist, versions 0.5 and 0.6) was removed in 0.7.0: a computer that used it switches to “Off”, keeps its data and shows a message inviting it to sign in to an account.

- **Shortcuts**: creates a “CV Studio” shortcut on the Desktop and in the Start menu. For each location, the app shows what it finds and acts accordingly:
  - no shortcut: “Créer le raccourci” (create) button;
  - valid shortcut (including under another name, or in a Start menu subfolder): it is reported and nothing is recreated; it can be shown in Explorer or moved to the Recycle Bin;
  - broken shortcut, or one pointing to an old copy of the app: “Réparer” (repair) button, which points it to the current install;
  - a “CV Studio.lnk” file that opens another program: replaced only after confirmation.

  Shortcuts use the installer’s names, so uninstalling removes them too. Their state is read again each time you come back to the app (shortcut deleted from Explorer, for example).

- **Window at launch**: large window (maximized, default) or custom size and position. The custom setting is made in a frame that shows the screens to scale: the window rectangle moves and resizes there with the mouse (or the keyboard: arrows, Shift for a bigger step, Alt to resize). Four fields (width, height, X, Y) allow precise values. If the saved position is no longer visible (screen unplugged), the window opens maximized.
- **Publish to GitHub**: target repository (the app’s own by default) and sign-in. The app uses the saved personal token (encrypted by Windows, never sent to the interface), otherwise GitHub CLI’s (`gh auth login`). A fine-grained token limited to the repository, with the “Contents” permission in read and write, is enough.
- **Appearance**: app theme (follow Windows, light or dark).
- **Data**: open the data folder, export and import the base as JSON, restore the original base.
- **Help**: open the error log or its folder, and “Signaler un problème” (report a problem), which opens a pre-filled issue on this repository (see “Error log” below).

## Installation

1. Download `CV-Studio-Setup-<version>.exe` from the [Releases](https://github.com/WolfGang-PRoxa/cv/releases/latest) page.
2. Run the installer. Since the app is not signed, Windows SmartScreen shows a warning: choose “More info” then “Run anyway”.

The app is installed for the current user, without administrator rights.

## Updating

At launch, the app checks GitHub releases, downloads the new version in the background and installs it on exit (or right away with “Redémarrer et installer”, restart and install). This can be turned off in the settings; you then just download and run the new installer from the [Releases](https://github.com/WolfGang-PRoxa/cv/releases/latest) page. What changed in each version is described in the [CHANGELOG](CHANGELOG.md).

## Data

Data is saved in `%APPDATA%\CV Studio` (the base and CVs can be placed in a synced folder, see “Sync between computers”):

| File              | Content                                                                              |
| ----------------- | ------------------------------------------------------------------------------------ |
| `base.json`       | Reference CV (with its version number)                                               |
| `cvs/<id>.json`   | Generated CVs: name, notes, hidden elements, edited texts and a snapshot of the base |
| `settings.json`   | App settings (specific to the computer)                                              |
| `sync-state.json` | State of the last remote sync (fingerprints of the elements)                         |

On first launch, the base is initialized with a fictional sample CV (Camille Martin) shipped with the app. To start from your own CV, use “Importer une base (JSON)” (import a base) in the settings. No personal data ships in the app or in this public repository. Uninstalling keeps this folder.

A generated CV keeps a copy of the base as it was when it was created: changing the base does not change a CV already sent. Updating from the base is done on request, CV by CV.

### Error log

The app writes its log to `%APPDATA%\CV Studio\logs\cv.log`, never to the synced folder. Each line holds the date, the level (`ERROR`, `WARN`, `INFO`), the app version and the part of the app concerned, for example `2026-12-06 14:05:09 ERROR v0.9.0 [commande export:pdf] …`. Past 1 MB, `cv.log` becomes `cv.1.log`, then `cv.2.log`; older lines are deleted. Tokens, authorization headers, encrypted values (`enc:…`), sensitive URL parameters (`code`, `state`, `token`…) and the user's home folder (replaced by `%USERPROFILE%`) are masked before anything is written.

Error messages for a real failure offer “Copier les détails” (copy details) and “Ouvrir le journal” (open the log). “Signaler un problème” in Settings › Help opens the GitHub “New issue” page of this repository, pre-filled with the version, Windows, the description and, if the box is ticked, the last 50 lines of the log: it only remains to review and submit it.

## Development

Requirements: Node.js 22 or later.

```bash
npm ci             # dependencies, without changing package-lock.json
npm start          # runs the app in development mode
npm run format     # formats all the code with Prettier
npm run lint       # analyzes the code with ESLint
npm run check      # Prettier (check), ESLint, then scripts/check.mjs: syntax, ids, rendering, hiding
npm test           # unit tests (node --test, test/ folder)
npm run dist       # builds the installer in dist/ without publishing it
```

GitHub CI (`.github/workflows/ci.yml`) runs `npm run check` and `npm test` on every push and on every pull request. Releases have their own workflow (see below).

### Publishing a version

Releases are built and published by GitHub Actions (`.github/workflows/release.yml`) when a `vX.Y.Z` tag is pushed. Nothing is built on the PC, and publishing a version needs neither a GitHub token nor GitHub CLI.

1. Bump `version` in `package.json` (`X.Y.Z` format, the only source of the number: automatic updates compare it).
2. Move the `[Unreleased]` entries to a new `## [X.Y.Z] - YYYY-MM-DD` section in `CHANGELOG.md` and `CHANGELOG.fr.md`.
3. Commit and push to `main`.
4. Run the release script:

   ```bash
   npm ci             # only if dependencies changed since the last install
   npm run release
   ```

5. Follow the “Release” workflow in the repository’s [Actions tab](https://github.com/WolfGang-PRoxa/cv/actions/workflows/release.yml).

`npm run release` (`scripts/release.mjs`) builds nothing: it checks that the branch is `main`, that there are no local changes and that `main` is neither behind nor ahead of GitHub, that the version is in `X.Y.Z` format, that both changelogs have an entry for it, and that the `vX.Y.Z` tag exists neither locally nor on GitHub. It then runs `npm run check` and `npm test`, creates the annotated `vX.Y.Z` tag, pushes it and prints the link to the workflow.

The workflow then:

- checks that the tag matches `package.json` and points to a commit of `main`, then runs `npm ci`, `npm run check` and `npm test` on Windows;
- takes the release notes from both changelogs (`scripts/changelog-notes.mjs`: English, then French);
- builds the installer with electron-builder, without publishing it;
- in a separate job, the only one allowed to write to the repository, creates the `vX.Y.Z` release as a draft with the installer, its block map (`.blockmap`, for differential updates) and `latest.yml`, which installed apps read, then publishes it and marks it “Latest”;
- checks that the three files are on the release and not empty.

`npm run dist` still builds an installer in `dist/` to test it on the PC.

If the workflow fails:

1. Fix the problem, commit and push to `main`.
2. Delete the tag on GitHub and locally:

   ```bash
   git push --delete origin vX.Y.Z
   git tag -d vX.Y.Z
   ```

3. If a draft release `vX.Y.Z` was created, delete it on the repository’s Releases page.
4. Run `npm run release` again.

### CV releases and app updates

CVs are published in the same repository as the app. Automatic updates read the release marked “Latest” on GitHub; so that a CV release never replaces it:

- CV tags start with `cv-` (never `v<version>`);
- each CV release is created with `make_latest: false`. It is first created as a draft, the files are attached, then it is published; if something fails, the draft is deleted.

A new app version published by the release workflow becomes “Latest” again as usual. Each CV release description holds an invisible marker (`<!-- cv-studio {"cvId":…} -->`) that links it to the CV in the app.

### Project structure

```
src/
  main/                 Electron main process
    main.js             Window, communication with the interface
    storage.js          Reading and writing data
    exporter.js         PDF, HTML, JSON exports
    updater.js          Automatic updates (electron-updater)
    logger.js           Error log (%APPDATA%\CV Studio\logs)
    log-core.js         Log lines, rotation and masking of secrets (tested)
    github.js           Publishing CVs as GitHub releases
    sync.js             Sync between computers (account or folder)
    sync-service.js     Sync service client and browser sign-in (tested)
    sync-crypto.js      Encryption of synced data (checked by check.mjs)
    window-bounds.js    Window size and position at launch
    shortcuts.js        Desktop and Start menu shortcuts
    shortcut-rules.js   Detection of an existing shortcut (checked by check.mjs and tests)
    preload.cjs         Secure bridge to the interface
  renderer/             App interface
    app.js              Navigation between views
    views/              My CVs, generation, editor, settings
    components/         Preview, forms, window position frame
    lib/                Interface utilities, shared state
  shared/github-tags.js Rules for CV release tags
  shared/report.js      Pre-filled GitHub issue for “Signaler un problème” (tested)
  shared/sync-merge.js  Three-way merge for sync (checked by check.mjs and tests)
  shared/cv/            CV engine, shared by the interface and the exports
    schema.js           Block and component types, editable fields
    render.js           HTML generation for a CV
    icons.js            Icon and logo library
    sample-cv.json      Fictional sample CV shipped with the app
    template/           Stylesheet and script embedded in each CV
cloudflare/             cv.romainpiau.dev sync service (Cloudflare Worker, see its README)
scripts/check.mjs       Automatic checks
scripts/release.mjs     Publishing a version: checks, then pushes the vX.Y.Z tag
scripts/changelog-notes.mjs  Release notes taken from both changelogs
test/                   Unit tests (node --test)
build/                  App icon
.github/workflows/      CI (checks and tests on every push) and release (vX.Y.Z tags)
```

### How the CV engine works

A CV is described by data (see `sample-cv.json`): a header, then blocks spread over three zones. Each element that can be hidden has a unique id. `render.js` produces a standalone HTML page, leaving out hidden elements. The schema (`schema.js`) describes each block and component type; the editor derives its forms from it automatically, and the generator its element tree. Adding a block type therefore means declaring it in the schema and writing its rendering.

## License

CV Studio is released under the [MIT](LICENSE) license.

## Credits

The IntelliJ IDEA and GIMP logos come from [Simple Icons](https://simpleicons.org) (CC0 license). Other software logos are simplified drawings. Trademarks belong to their respective owners.
