# Pressdock (desktop)

**Pressdock by thereadscope** — offline-first desktop app (Windows first, macOS + Linux) that manages WordPress plugin
data through the [Pressdock Connector](../readme.txt) REST API (`pressdock/v1`, see [`../docs/api-contract.md`](../docs/api-contract.md)).

Stack: Tauri 2 · React 19 · TypeScript · Vite · Tailwind 4 · TanStack Table + Virtual · react-i18next (English + বাংলা).
App identifier: `com.thereadscope.pressdock`. Architecture and data flow: [ARCHITECTURE.md](ARCHITECTURE.md).

**Status (step 1):** sites, per-site SQLite, schema-driven grid/form UI, local create/edit/delete with outbox.
**Not yet:** the sync engine (`src/sync/` is an interface stub) — records are only local for now.

## Prerequisites

* Node 20+ and npm
* Rust (stable) — https://rustup.rs
* Windows: *Visual Studio Build Tools* with **Desktop development with C++**, and WebView2 (preinstalled on Win 11)
* macOS: Xcode command line tools · Linux: `webkit2gtk-4.1`, `libsecret-1-dev`, `librsvg2-dev`, `libssl-dev`, `build-essential` (see Tauri prerequisites)

## Develop

```powershell
cd desktop
npm install
npm run tauri dev      # desktop app (SQLite, keychain, HTTP plugin)
npm run dev            # UI only, in a browser at http://127.0.0.1:1420
```

The browser mode uses `sql.js` (SQLite in WASM) and keeps data in `localStorage` and the password in `sessionStorage`.
It exists for UI work/tests only; the real app stores the password in the OS keychain. In dev builds the entity toolbar
has a **+50k demo** button to test grid virtualization.

## Test & build

```powershell
npm test               # migrations, outbox/transaction rules, SQL escaping, validation (vitest, real SQLite)
npm run build          # type-check + production web bundle in dist/
npm run tauri build    # installers (msi/nsis, dmg, deb/AppImage) in src-tauri/target/release/bundle
cd src-tauri; cargo check
```

### End-to-end tests

`e2e/` drives the web build (`vite build --mode web`, CSP included) in Chromium against a real WordPress that runs
this checkout's plugin: connect, pull, edit, create, a conflict, undo, and typing in a form while a sync finishes.
CI runs them in `.github/workflows/e2e.yml`.

```bash
bash e2e/site/setup.sh     # fresh WordPress + database, writes e2e/.site.json (needs php, MySQL, WP-CLI)
npx playwright install chromium
npm run e2e                # starts the web build on :4173 and PHP's server on :8098
```

The checkout folder must be named `pressdock`: the test site loads plugins from its parent folder. Settings are
environment variables, listed at the top of `e2e/site/setup.sh` (`E2E_DB_HOST`, `E2E_WP_PATH`, …; set the same
`E2E_WP_PATH` for `npm run e2e`). On Windows, where WP-CLI cannot unpack WordPress, set `E2E_WP_CORE` to an
existing WordPress folder to copy, and `WP_CLI="php path/to/wp-cli.phar"`.

### Connect to a test WordPress

1. Install and activate the Pressdock Connector (and, for the bundled adapters, Hejazer Kafela).
2. In Pressdock: **Connect a site** → the site address (or the *Connect link* from the plugin's dashboard).
3. **Create password in WordPress** opens the approval page → approve, copy the password, paste it with the username → **Connect**.
   The Connector requires HTTPS; for local hosts enable *Allow HTTP on local development hosts* in Pressdock → Settings (or set `WP_ENVIRONMENT_TYPE` to `local`).

### Sample shop

The welcome screen (no site saved) also offers a sample shop. `src/sites/demo.ts` runs the in-memory connector the
engine tests use and keeps its state in the demo site's own database, so editing, sync, conflicts and undo work
offline and nothing is sent anywhere. It starts with two waiting edits, one of which conflicts on the first sync.

## Web app (https://app.thereadscope.com/)

The same app is published as a static web app at **`https://app.thereadscope.com/`** by
`.github/workflows/pages.yml` (GitHub Pages, on every push to `main` that touches `desktop/`).

**Why its own subdomain:** browser storage (localStorage, IndexedDB) is per origin. On
`<user>.github.io/<repo>/` every project of that GitHub user shares one origin, and under
`thereadscope.com/pressdock` every WordPress plugin script on that site would; either could read the
site databases and a remembered Application Password. `app.thereadscope.com` serves only this app.

* One-time setup:
  1. DNS for `thereadscope.com`: `CNAME app → itsmanzur.github.io`.
  2. GitHub → repository **Settings → Pages**: Source **GitHub Actions**, Custom domain
     `app.thereadscope.com`, **Enforce HTTPS**. (With an Actions deployment no `CNAME` file is needed.)
  The old `itsmanzur.github.io/pressdock/` address then redirects to the new domain.
* Build: `npx vite build --mode web --outDir dist-pages` (served at the root), then
  `npx vite preview --outDir dist-pages`. `--mode web` adds a strict **Content-Security-Policy** meta tag
  (see `vite.config.ts`); the Tauri and dev builds do not get it, because Tauri talks to its core over `ipc:`
  and Vite's dev client needs inline scripts. `frame-ancestors` cannot be set from a meta tag and GitHub Pages
  cannot send custom headers, so clickjacking protection would need a host that can (e.g. a CDN in front).
* `PRESSDOCK_BASE=/sub/path/` builds a copy for a sub-path, if ever needed.
* Storage: each site database is a SQLite snapshot in IndexedDB; settings in localStorage. Passwords stay in
  sessionStorage (this tab) unless the user ticks **Remember the password on this device** (then localStorage).
* Only one tab may run the app at a time (Web Locks), so two tabs never overwrite each other's snapshot.
* `public/sw.js` caches the app shell for offline start; it never intercepts requests to WordPress sites.
* The WordPress dashboard's **Open web app** button links to `#connect?url=…&user=…`; the fragment never reaches
  the server, and the app removes it from the address bar after reading it.
* An HTTPS-hosted page cannot call an `http://` site (mixed content): use the site's `https://` address, or the
  desktop app / a local build for local development sites.

## Release & auto-update

Installed apps look for updates (Settings → Updates) at
`https://github.com/itsmanzur/pressdock/releases/latest/download/latest.json` and install only bundles signed with the
private key that belongs to the public key in `tauri.conf.json`.

One-time setup: GitHub → **Settings → Secrets and variables → Actions** → repository secret
`TAURI_SIGNING_PRIVATE_KEY` = the content of `~/.pressdock/updater.key` (its password is empty). Keep a backup of that
file in a password manager: **without it, installed apps can never be updated again**. Never commit it.

To release:

1. Set the new version in `package.json` (`npm version X.Y.Z --no-git-tag-version`) and `src-tauri/tauri.conf.json`; commit and push.
2. `git tag desktop-vX.Y.Z` and `git push origin desktop-vX.Y.Z`. `.github/workflows/desktop-release.yml` builds, signs and
   fills a **draft** release, then checks `latest.json`.
3. Try an installer from the draft, edit the notes, then **Publish** with *Set as the latest release*.

The updater reads the repository's *latest* release, so any other release in this repository (such as the WordPress
plugin) must be published without *Set as the latest release*.

The installers are not code-signed yet: Windows SmartScreen and macOS Gatekeeper warn on first install
(macOS builds are only ad-hoc signed).

## Import / export / bulk edit

* **Import** (grid toolbar → Import): CSV or XLSX (SheetJS) → column mapping (auto-match by key or label, Bengali
  headers and digits supported, mapping templates saved per site + entity) → mode (create / update / upsert, matched by
  remote ID, UUID or a chosen field) → preview with per-row validation → rows become local records + outbox ops.
  Nothing reaches the site until the next sync. Relation columns match by ID, UUID, name or a chosen field; ambiguous
  matches are errors. Parsing and validation run in a Web Worker (main-thread fallback) and are chunked, so 10k+ rows
  do not freeze the UI.
* **Export**: current grid view (filters, sort, visible columns), all records, or an import template
  (headers, example row and, in XLSX, an Instructions sheet). CSV is UTF-8 with BOM; "ID"/"UUID" columns make an
  export re-importable as an update.
* **Bulk edit** (select rows): set a value, find & replace in text fields, or clear a field, with a before/after
  preview; bulk delete shows the exact count first.

## Layout of local data

* Settings and the site list: `pressdock-settings.json` (plugin-store; **no secrets**).
* One database per site: `site-<id>.db` in the app config directory
  (`entities`, `records`, `outbox`, `sync_log`, plus `media_pending` for files chosen offline).
* Application Passwords: OS keychain, service `com.thereadscope.pressdock`, account `site:<id>`.

## Backup & restore

* **Back up** (Sites → a site's card → Back up): one `.pdbackup` file with that site's local database — records,
  unsent changes, sync cursors and history — encrypted with a password you choose (PBKDF2-SHA-256, 600k iterations →
  AES-256-GCM, gzip inside; the file header is authenticated too). The Application Password is **never** included.
* **Restore** (Sites → Restore backup, or the welcome screen): pick the file, enter its password, check the summary.
  The backup becomes a new site entry. If a site with the same address and username is already on this device, it is
  replaced (its stored Application Password moves over; you are asked first if it has unsent changes). Otherwise the
  app asks for the Application Password once, then syncs as usual. A file from a newer app version is refused.
* Unsent changes in a backup go out with the next sync; the normal conflict rules apply if the site changed since.

## Lost devices

When an administrator uses *Remove & erase* in the Connector, the site answers `pdock_device_wipe` (see
`../docs/api-contract.md`). The app then deletes that site's database contents, password and entry, and reports back.
It asks for the open site every 30 seconds, and for the other saved sites on start, when coming online and every hour.
Only sites with a stored password can be asked; exported files are never touched, and this is not a forensic wipe.

## Known limitations

* HTTPS uses the operating system's TLS (Schannel, Secure Transport, OpenSSL). A self-signed certificate works once it is
  trusted in the OS; there is no option to skip verification. On macOS this means TLS 1.2 at most.
* Relation cells show `#id`; the form picker shows record labels from local data.
* Media files chosen offline are stored in `media_pending` and uploaded by the sync engine.
* The save dialog, keychain, SQLite and sync are verified in the Windows app; the macOS and Linux builds have not been run yet.
* XLSX reading is in-memory: very large workbooks (hundreds of thousands of rows) may need a lot of RAM.
