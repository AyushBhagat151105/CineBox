# CineBox desktop preview

The desktop branch is `codex/desktop`. Phase 1 landed on local `main` at `1ccf778`. The desktop branch adds a Windows and Linux x64 preview. No public release is implied by a local build.

## Run from the repository root

Use Bun 1.4.0 and Node 26.12.1. The first Electron launch downloads the binary pinned by the desktop manifest.

```sh
bun install --frozen-lockfile
bun run dev:desktop
```

The desktop command builds the app and launches Electron. Restart after code changes. Search the catalog or choose a category, then open a title and select a release. For series, choose season and episode first. Open file plays local MP4, M4V and WebM files. Reopen the same file to resume. Online titles with saved progress appear under Continue watching.

Space toggles play, Left and Right seek, F toggles fullscreen, M toggles mute and Escape returns from playback. Native controls expose volume and available WebVTT tracks. Progress and the last 30 resolved catalog items stay in the local Electron profile. There is no account sync or automatic desktop updater.

## Code ownership

- `packages/core` contains the four existing providers, catalog and media types, anime data, parsers and portable playback utilities. Update the anime dataset with `bun run --cwd packages/core scripts/update-anime-arcs.mjs`. The Android player, downloads, state and APK updater stay in `apps/mobile`.
- `apps/desktop/src/main.ts` serves packaged files through the cinebox scheme and validates IPC senders. The native picker grants access to one file. The sandboxed renderer cannot pass an arbitrary disk path or provider URL to the main process.
- `library.ts` owns provider lookup and resolution. Source IDs are session-local. Direct streams use the main process with range requests. HLS uses hls.js in the renderer and requires compatible browser access. Some servers require headers or CORS behavior that the renderer cannot provide.
- `Player.tsx` owns embedded video, saved positions and shortcuts. The first release uses Electron codecs. MKV, surround output, advanced audio track selection and broad codec support remain unverified. Do not promise Android Media3 parity.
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

The fixture is a public-domain countdown leader already credited in the site assets. The smoke harness uses a temporary profile and replaces the native picker. Repeat with `CINEBOX_ASAR=release/linux-unpacked/resources/app.asar` to exercise the packaged application code.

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

The working branch is `codex/desktop`. Local main contains the Phase 1 migration. Desktop work has separate commits for the player, shared core, browsing and resume, packaging, website links, and smoke tests. Neither branch has been pushed. Do not assume the remote repository contains these changes.

Verified on Fedora x86_64 with sequential, CPU-limited jobs.

- Frozen install, all four typechecks, desktop and website production builds, and a local Vite preview passed. Bun reported 138 passed, 1 skipped, 0 failed. Phone updater checks separately reported 5 passed, 1 skipped.
- Android Metro development export passed with one worker and bytecode disabled. The earlier debug APK predates the core extraction. No Gradle release build was attempted in this phase.
- Mobile lint still fails with 54 existing errors and 15 warnings. Comparing normalized diagnostics found no new issues. Two old warnings left mobile scope when code moved. Expo lint does not cover the new desktop and core packages.
- Shared provider search returned three matching titles for Nosferatu. Another query returned nine results with no exact title match. Provider availability and relevance vary. End-to-end playback from a live provider remains unverified.
- The packaged Linux and Windows app archives both passed the Linux Electron smoke harness using mocked episode data and a real MP4. It tested episode selection, play, pause, seek, back and resume. Local WebM playback also passed. The headless host did not provide audio output. Running a Windows archive under Linux Electron does not verify the Windows installer or native Windows runtime.
- Generated four unsigned 0.1.0 preview artifacts under apps/desktop/release. Verified all four SHA-256 entries, NSIS archive integrity, RPM digests and metadata, DEB contents and the AppImage application archive against the tested Linux archive. Windows packaging used Wine on Fedora. Two Wine setup processes stalled and were stopped before the packager completed. Prefer Windows CI for release candidates.
- The GitHub workflow has not been run. Native installation, upgrade, removal, signing, device checks and public distribution remain outstanding. Keep downloads hidden until a complete preview is reviewed. Avoid running multiple builds together on the original workstation.
