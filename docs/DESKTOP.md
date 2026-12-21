# CineBox Desktop (Beta)

CineBox Desktop (`apps/desktop`, version `0.4.0`) is the Windows and Linux x64 desktop app merged on `main`. It is marked **Beta** because playback currently launches an external **VLC 3** window instead of a built-in native in-app player.

## Run from the repository root

Use Bun 1.4.0 and Node 26.12.1. Install VLC 3 with its HTTP interface. Linux requires `vlc` on `PATH` (DEB and RPM declare `vlc` as a dependency). Windows checks VideoLAN folders in `Program Files` and then `PATH`.

```sh
bun install --frozen-lockfile
bun run dev:desktop
```

Home mirrors mobile's spotlight and ten curated shelves. Sagas includes 46 universes (including 6 mixed movie+series anime sagas routed straight to ZoroTV). Series shows release-backed seasons and episodes. Anime shows arc cards (17 shows including One Piece, Naruto, and Attack on Titan), filler filtering, and absolute numbering.

CineBox controls VLC over a per-session password-protected loopback HTTP interface. Use VLC for fullscreen, audio tracks, and subtitles; use the desktop window for pause, seek, and stop. Local files (`Open file`) and up to 30 recent titles save per-episode progress atomically in `userData/timeline.json`.

## Code ownership

- `packages/core` — shared providers (`hdhub4u`, `fourkhdhub`, `dudefilms`, `zorotv`, `aggregator`), `home` feeds, `anime` arcs/dataset, `collections` sagas/dataset, types, and parsers.
- `apps/desktop/src/main.ts` — sandboxed Electron window (`icon: join(__dirname, 'icon.png')`), `cinebox://` asset handler, validated IPC handlers, and updater wiring.
- `apps/desktop/src/updater.ts` — checks GitHub Releases for unified `v*` releases (and legacy `desktop-v*` tags), extracts the version from `CineBox-Desktop-<version>-*`, enforces an HTTPS GitHub host allowlist, verifies `SHA256SUMS`, and updates automatically (AppImage replace + relaunch, Windows NSIS launch + quit, DEB/RPM reveal in file manager).
- `apps/desktop/src/library.ts` — provider lookup, session-local source IDs, and atomic `timeline.json` persistence.
- `apps/desktop/src/native.ts` — VLC launcher and loopback HTTP status poller.
- `apps/desktop/build/` — rounded-square multi-size Linux PNG icons (`16`–`1024`) and 7-size Windows `icon.ico`. `build` copies `256x256.png` to `dist/icon.png`.
- `apps/site` — reads unified `v*` releases (or legacy `desktop-v*` previews) and displays Android APK plus Desktop Beta installers together.

## Build and verify

Run heavy checks sequentially from the root (`--concurrency=1`):

```sh
bun run typecheck --concurrency=1
bun run test --concurrency=1
bun run lint --concurrency=1
bun run build:desktop
bun run build --filter=@cinebox/site
cd apps/desktop
node ../../node_modules/electron/install.js
bunx electron --ozone-platform=headless --disable-gpu tests/playback.cjs ../site/public/assets/countdown-leader-technicolor-corporation.mp4
```

On Ubuntu 24.04 runners, pass `--no-sandbox` for headless Electron smoke tests (handled automatically in `.github/workflows/release.yml` and `.github/workflows/desktop.yml`).

Package installers locally from `apps/desktop`:

```sh
bun run package --linux AppImage --x64
bun run package --linux deb --x64 --prepackaged release/linux-unpacked
bun run package --linux rpm --x64 --prepackaged release/linux-unpacked
# Windows
bun run package --win nsis --x64
```

Generate checksums inside `apps/desktop/release/` with `sha256sum *.exe *.AppImage *.deb *.rpm > SHA256SUMS`.

## Unified release pipeline

Push a `v*` tag to run `.github/workflows/release.yml`:

1. `build-android` builds, verifies, and publishes `CineBox-v<version>.apk` + `.sha256` to the single GitHub Release (`latest`).
2. `build-desktop` runs in parallel on `ubuntu-24.04` and `windows-latest`, verifies native VLC playback pre- and post-package, and builds `.AppImage`, `.deb`, `.rpm`, and `.exe`.
3. `attach-desktop` generates `SHA256SUMS` and uploads all 5 desktop Beta assets onto the **same `v*` release**.

Android OTA (`apps/mobile/src/services/updater.ts`) strictly selects `CineBox-${tagName}.apk` on `/releases/latest`, so desktop Beta assets never interfere with Android updates.

`.github/workflows/desktop.yml` is now `workflow_dispatch`-only for standalone desktop CI artifact checks (no separate `desktop-v*` draft releases).

Configure `WINDOWS_CERTIFICATE` and `WINDOWS_CERTIFICATE_PASSWORD` in GitHub secrets to sign Windows builds. Until then, Windows installers are unsigned Beta builds.

## Remaining Beta goals

- Replace external VLC launch with an embedded native player inside the Electron window (libmpv/libvlc or equivalent).
- Verify signed Windows installs, upgrades, and uninstalls on native Windows hardware.
- Verify DEB/RPM upgrades across Ubuntu, Debian, and Fedora with saved `timeline.json`.
