# CineBox desktop preview

The desktop branch is `codex/desktop`. Phase 1 landed on local `main` at `1ccf778`. The desktop branch adds a Windows and Linux x64 preview. No public release is implied by a local build.

## Run from the repository root

Use Bun 1.4.0 and Node 26.12.1. Install VLC 3 with its HTTP interface. Linux requires the vlc command on PATH. Windows checks the standard VideoLAN folders in Program Files and then PATH. The first Electron launch downloads the binary pinned by the desktop manifest.

```sh
bun install --frozen-lockfile
bun run dev:desktop
```

Restart the desktop command after changing code. Home uses the mobile spotlight and ten curated feeds. Sagas supports release order and chronological order. Series displays seasons and available episodes from the release list. Choose an episode to play it or expand Sources to pick a specific release. Anime groups episodes by arc when the dataset has that title. The second Naruto arc starts at episode 68. Hide filler preserves absolute numbering.

CineBox launches VLC in a separate native window. Use VLC for fullscreen, audio tracks and subtitles. The desktop window offers pause, seek and stop. Open file also supports local videos. Continue watching shows elapsed time and duration for up to 30 recent items. Local files reopen directly. For online titles, open the card and select Resume. Playback data stays in the Electron profile. There is no account sync or automatic desktop updater.

## Code ownership

- `packages/core` contains the four existing providers, catalog and media types, anime data, parsers and portable playback utilities. Update the anime dataset with `bun run --cwd packages/core scripts/update-anime-arcs.mjs`. The Android player, downloads, state and APK updater stay in `apps/mobile`.
- `apps/desktop/src/main.ts` serves packaged files through the cinebox scheme and validates IPC senders. The native picker grants access to one file. The sandboxed renderer cannot pass an arbitrary disk path or provider URL to the main process.
- `library.ts` owns provider lookup, session-local source IDs and atomic timeline.json writes. Each title, season and episode has its own saved position. The file includes local paths and watch history. Never attach a real profile to a bug report.
- `catalog.ts` groups available releases and selects the anime provider when search merges multiple providers. `Details.tsx` requests anime sources only when selected. Compare with `apps/mobile/app/details.tsx` when changing the guide. Home and saga data live in `packages/core/src/services`.
- `native.ts` launches VLC with a per-session password on loopback and reads playback status every half second. `Player.tsx` displays that state. No video element or embedded web player is used. Provider support depends on VLC handling the supplied stream, headers and subtitles.
- `apps/site` selects published desktop prereleases independently from the Android latest-release API.

## Build and verify

Run one command at a time. On the original machine, restrict builds to one CPU with `taskset -c 0 nice -n 15`. Never overlap Gradle, Metro, packaging or typechecks. Use CI for Android release assembly.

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

The fixture is a public-domain countdown leader already credited in the site assets. The smoke harness uses a temporary profile, fixture season data and a stub file picker. It runs real VLC with dummy audio and video outputs. It tests selecting season 2 episode 68, playback, seek, pause, stop, the progress bar and reopening the file. Repeat with `CINEBOX_ASAR=release/linux-unpacked/resources/app.asar` to exercise the packaged application code.

For Linux use a host with rpm, libcrypt.so.1 and the Electron runtime dependencies. Fedora 44 may need libxcrypt-compat. On Windows use the NSIS command. Run these from `apps/desktop` after building.

```sh
bun run package --linux AppImage --x64
bun run package --linux deb --x64 --prepackaged release/linux-unpacked
bun run package --linux rpm --x64 --prepackaged release/linux-unpacked
# Windows
bun run package --win nsis --x64
```

Installers go into the ignored `apps/desktop/release` directory. Each Linux package reuses the same unpacked app. Use `sha256sum *.exe *.AppImage *.deb *.rpm > SHA256SUMS` from the output directory when all formats are present.

## Release procedure

Manual dispatch of the Desktop packages workflow uploads CI artifacts only. A matching `desktop-v<version>` tag builds both platforms and prepares a draft prerelease. Review the package contents, signatures and checksums before publishing. Configure WINDOWS_CERTIFICATE and WINDOWS_CERTIFICATE_PASSWORD in protected GitHub secrets for Windows signing. Never include certificate data in repository files.

Keep desktop previews marked as prereleases and excluded from latest. Android clients depend on the latest stable release containing an APK. The website hides incomplete desktop sets. Keep the last known good preview available for rollback. Stable desktop releases require a release channel that protects existing Android clients.

Before publishing, test clean install, upgrade, saved progress, uninstall, shortcuts, subtitles and audio on Windows, Debian/Ubuntu and Fedora. Validate real provider playback on authorized content, including network interruption. Check mobile launch, TV focus and update lookup on devices. Do not use the Android release workflow as a smoke test because it publishes.

## Handoff on 2026-12-21

Local main contains Phase 1. Continue desktop work on `codex/desktop`. No branch or installer has been published. Version 0.2.0 replaces the original 0.1.0 browser player. Install VLC separately for Windows and AppImage. DEB and RPM declare VLC as a dependency.

### Live catalog checks

On Fedora, the headless Electron run loaded ten home shelves and 40 sagas. Open Marvel Cinematic Universe and select Iron Man to check the release list. Open Pride and Prejudice from the series shelf and expand Episode 1 to check 1080p and 720p options. Results change with provider availability.

In Anime, open Naruto. Check four illustrated arcs and 67 episodes in the first arc. Expand Sources on episodes 1 and 68 in their respective arcs. Both returned Japanese subbed and English dubbed options. One earlier lookup returned no results. The app retries an empty anime lookup once and offers manual retry. Listing sources does not verify playback from a live provider.

### Release gates

Run the checks above serially. The original workstation experienced memory pressure when Metro and Gradle ran together. Use one Metro worker and avoid local Gradle release builds. Verify Windows installation on a Windows runner. The Linux Electron smoke test against a Windows archive cannot verify native Windows behavior. Keep previews unsigned and unpublished until the signing and distribution checks above are complete.
