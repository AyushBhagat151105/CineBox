# CineBox Phase 1 handoff

Historical checkpoint from `4d0bc47`. Phase 1 was merged into local `main` at `1ccf778`. The user subsequently approved desktop development on `codex/desktop`. See [the current desktop handoff](DESKTOP.md) for the later phases. Check `git status -sb` and both staged and unstaged diffs first. Preserve local changes. Do not publish, tag, push or regenerate Android.

## Scope

Use Bun 1.4.0 workspaces and Turborepo. Move Expo 58 including its tracked Gradle project, local Media3 module, routes, tests, scripts and assets into apps/mobile. Move the Vite download site into apps/site. Keep one root lockfile and preserve mobile TypeScript 6 and site TypeScript 7. Update release automation, collection updates, Vercel, contributor commands and ignores. Never commit environment values, local SDK settings, generated APKs or signing credentials.

## Baseline

Version 2.6.0. Bun tests 134 passed and 1 skipped. Phone updater 5 passed and 1 skipped. TypeScript passed. Expo lint had 54 errors and 17 warnings. Site production build passed. The existing release APK certificate matched the fingerprint pinned in .github/workflows/release.yml. No devices were attached. Compare diagnostics by rule and file, not counts alone.

## Current state

Phase 1 is implemented on the branch. No desktop app or shared package has been created. The root owns Bun 1.4.0, Turbo 2.11.4, the hoisted linker and the only lockfile. Apps use their own TypeScript versions. The site stays on Vite 8.3.5. ESLint 9.39.5 and eslint-config-expo 58.0.4 were present locally but missing from the old manifest, so both are now explicit mobile development dependencies.

The existing local environment, SDK settings and Android project moved with the app. A pre-migration APK at the repository root is an old artifact. New APK scripts write under apps/mobile. Vercel configuration assumes the repository root. The Android workflow still uses v* tags and the existing certificate fingerprint. The collections job writes apps/mobile/assets/data/collections.json.

## Verified locally

- Before and after the move, the ARM64 Gradle debug APK built successfully. The local cinebox-player Gradle tasks ran.
- A disposable checkout without existing dependencies passed the frozen install, both typechecks, mobile tests, phone updater tests, filtered site production build and Metro Android export. The Vite output hashes matched the original build.
- All 71 lint diagnostics matched the baseline after normalizing paths and whitespace. Lint still exits with status 1. Keep that failure visible.
- In the disposable copy, release notes for v2.6.0 were extracted from the root changelog. The patch command updated mobile package.json, app.json and Gradle to 2.6.1 and code 22. The real app remains 2.6.0 and code 21. Bun 1.4.0 accepted the frozen install after the test bump but retained the old workspace version in lockfile metadata. The release workflow reads the mobile manifest.
- Tavily authentication failed during documentation lookup. No Expo or React Native runtime APIs were changed.

## Resume safely

**Do not repeat the concurrent builds.** Metro export and Gradle release ran together on a 14 GiB machine. Available memory dropped below 700 MiB and swap nearly filled. The session crashed during native release compilation. Both jobs stopped. The disposable checkout and bundle were removed. Do not rerun release locally without the user's agreement.

Review `git diff HEAD --stat` and `git diff HEAD --check`. If rechecking, run each command separately from the repository root and wait for completion. Skip already verified work unless relevant files change.

```sh
bun install --frozen-lockfile
bun run typecheck --concurrency=1
bun run test
(cd apps/mobile && CINEBOX_TEST_DEVICE=phone bun test tests/tv-update.test.ts)
bun run lint
bun run build --filter=@cinebox/site
```

## Outstanding verification

1. Use an isolated CI build without publishing to check release assembly, both ARM ABIs, phone and TV launchers, optional touchscreen and the certificate fingerprint. The current release workflow publishes even on manual dispatch. Do not trigger it for a smoke test.
2. Confirm Vercel uses the repository root and check a preview. The production site build passed locally. No remote settings were changed.
3. Check collections refresh in a disposable checkout and confirm only the intended JSON changes. Do not dispatch the scheduled workflow for testing because it pushes changes.
4. On a phone and TV, verify launch, remote navigation, playback, seeking, Back, and update lookup before release. No hardware was attached.

## Later work

The original next step was to prove packaged Windows and Linux playback before extracting shared TypeScript or building desktop screens. Evaluate Electron and mpv with real playback samples. Target EXE, AppImage, DEB and RPM. Desktop releases must not displace the latest APK. The original plan is in ~/Documents/CineBox-desktop-plan.md on the author's machine.
