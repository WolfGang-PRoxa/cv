[Français](CHANGELOG.fr.md)

# Changelog

All notable changes to CV Studio are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The version number lives in `package.json` only, and each release is tagged `vX.Y.Z`.

## [Unreleased]

## [0.9.0] - 2026-12-06

### Added

- Error log: `%APPDATA%\CV Studio\logs\cv.log`, one line per event with date, level and app version, rotated at 1 MB over 3 files (`cv.log`, `cv.1.log`, `cv.2.log`). It records the launch, unexpected errors of the main process and of the window, every failed command (save, export, sync, GitHub publishing, updates) and every error message shown. Tokens, authorization headers, encrypted values, sensitive URL parameters and the user's home folder are masked before writing. The log always stays on the computer, even when data lives in a synced folder.
- Error messages for a real failure now offer “Copier les détails” (copy details: message, version, date, technical detail) and “Ouvrir le journal” (open the log). An unexpected error shows a plain message with the same buttons instead of a technical dialog; if the window crashes, the app offers to reload it.
- Settings › Help: open the log or its folder, and “Signaler un problème” (report a problem), which opens a pre-filled GitHub issue (version, Windows, description and, if chosen, the last 50 log lines). No account is needed in the app.

## [0.8.0] - 2026-12-05

### Added

- One sync account for GitHub and Google: in Settings › Sync between computers, “Add a Google account” (or GitHub) links the other account to the same sync account, so either one signs in to the same data on any computer. A linked account can be removed (never the last one). An account that already leads to another sync account holding data cannot be added.

## [0.7.0] - 2026-12-05

### Added

- Sync with a GitHub or Google account: new “GitHub or Google account” choice in Settings › Sync between computers. Sign-in happens in the browser; the reference CV and generated CVs then go through the CV Studio sync service (`cv.romainpiau.dev`), with no password to remember. The service only reads the account identity and refuses an upload that would overwrite a version sent meanwhile by another computer. “Change account” and “Sign in again” are offered in the same card. The “Synced folder” mode stays available.
- Edit texts in a generated CV: in New CV and Edit content, the pencil next to an element opens its texts (titles, dates, descriptions…), changed in that CV only. The reference CV does not change, an edited element is marked “edited”, “Use the reference text” brings the original back, and “Update from the base” keeps the edited texts.
- `cloudflare/` folder: the sync service Worker (GitHub and Google accounts, contents in R2, item list in D1, 100 MB per account, administration), with its tests.

### Removed

- “GitHub, encrypted” sync (secret Gist protected by a password). A computer that used it switches to “Off”, keeps all its data and shows a message, in Settings and at launch, inviting it to sign in with a GitHub or Google account. The Gist is not deleted from the GitHub account.

## [0.6.1] - 2026-12-05

### Changed

- Images added to a CV (photo and other image fields) can now weigh up to 10 MB instead of 4 MB.

### Fixed

- Without a photo, the CV header no longer squeezes the name into the photo column: the contact details stayed in the middle column and overlapped the name. The header now drops the photo column, on screen, on small screens and in print.

## [0.6.0] - 2026-11-27

### Added

- MIT license.
- English README (`README.md`), with the French version in `README.fr.md`.
- Changelog in English (`CHANGELOG.md`) and French (`CHANGELOG.fr.md`).
- Prettier and ESLint, run by `npm run check` before the existing checks; `npm run format` and `npm run lint` scripts.
- Unit tests (`npm test`, `node --test`) for shortcut detection, CV release tags and the sync merge.
- GitHub CI running `npm run check` and `npm test` on every push and pull request.
- Releases are built and published by GitHub Actions when a `vX.Y.Z` tag is pushed (`.github/workflows/release.yml`), with release notes taken from both changelogs (`scripts/changelog-notes.mjs`).

### Changed

- All the code is formatted with Prettier.
- Network errors re-thrown by GitHub publishing and sync keep the original error as their cause.
- `npm run release` no longer builds the installer nor needs GitHub CLI: it checks the version, both changelogs and the tag, runs the checks and tests, then creates and pushes the `vX.Y.Z` tag.
- Prettier accepts Windows line endings (`endOfLine: auto`), so `npm run check` passes on a Windows checkout.

### Removed

- Unused code in the CV renderer.

## [0.5.0] - 2026-11-09

First version described in this changelog: it sums up what the app does at this point.

### Added

- Reference CV editor: header and three zones (top, main column, side column), blocks moved by drag and drop, block types (timeline section, free box, link card, certification box, banner), generated forms, detail windows, animations, preview at real screen widths in light or dark mode, undo / redo and versioned saves.
- Generated CVs: tree of the base’s elements to hide, notes, live preview, update from a newer base while keeping hidden elements.
- PDF (A4) and standalone HTML exports.
- Publishing a CV as a GitHub release (PDF and HTML page, `cv-<name>-v<n>` tags, never marked “Latest”).
- Sync between computers, chosen in the settings: synced folder (OneDrive, Dropbox…) or secret GitHub Gist encrypted with a password (AES-256-GCM, scrypt), with a three-way merge.
- Desktop and Start menu shortcuts: detection, creation, repair and replacement.
- Window size and position at launch, set in a to-scale frame of the screens.
- Automatic updates from GitHub releases (electron-updater), and a `npm run release` script that publishes and verifies a release.
- Fictional sample CV (Camille Martin) shipped with the app: no personal data ships in the app or the repository.
