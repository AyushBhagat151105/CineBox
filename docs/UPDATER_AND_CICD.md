# 🚀 Over-The-Air (OTA) Updater & CI/CD Pipeline

CineBox includes an integrated In-App Over-The-Air (OTA) APK Updater and an automated GitHub Actions CI/CD release pipeline.

---

## 📲 In-App OTA Updater Architecture (`apps/mobile/src/services/updater.ts`)

```mermaid
sequenceDiagram
    autonumber
    actor User as User / App Launch
    participant App as CineBox Client
    participant GH as GitHub Releases API
    participant FS as Expo FileSystem
    participant Android as PackageInstaller Intent

    User->>App: Launch App or Tap "Check for Updates"
    App->>GH: GET /repos/AyushBhagat151105/CineBox/releases/latest
    GH-->>App: Return Release Meta (tag_name: v1.0.1, asset_url)
    
    alt New Version Available (v1.0.1 > installed v1.0.0)
        App->>User: Display UpdateModal (Changelog, Size, Download button)
        User->>App: Tap "Download & Install Update"
        App->>FS: createDownloadResumable(asset_url, cacheDirectory)
        loop Download Streaming
            FS-->>App: Progress Event (bytesWritten / totalBytes)
            App-->>User: Animate Progress Bar (0% ➔ 100%)
        end
        FS-->>App: APK File Ready in Cache
        App->>Android: startActivityAsync(ACTION_VIEW, mime: application/vnd.android.package-archive)
        Android->>User: Prompt "Do you want to update this app?"
    else Already Latest
        App-->>User: "Up to Date" Confirmation
    end
```

### Monotonic Versioning
Android strictly forbids installing an APK over an existing installation if the `versionCode` is lower than or equal to the current one.
- `versionCode` (Integer): Incremented on every single build (`1`, `2`, `3`, ...).
- `versionName` (String): Follows Semantic Versioning (`1.0.0`, `1.0.1`, `1.1.0`).

### Automated Version Bump Script (`apps/mobile/scripts/bump.js`)
To prevent mismatched version strings, run:
```bash
bun run bump:patch   # e.g., 1.0.1 -> 1.0.2 (versionCode: 2 -> 3)
bun run bump:minor   # e.g., 1.0.1 -> 1.1.0 (versionCode: 2 -> 3)
bun run bump:major   # e.g., 1.0.1 -> 2.0.0 (versionCode: 2 -> 3)
```
This synchronously updates:
1. `apps/mobile/package.json` (`version`)
2. `apps/mobile/app.json` (`expo.version`, `expo.android.versionCode`)
3. `apps/mobile/android/app/build.gradle` (`versionCode`, `versionName`)

---

## ⚙️ GitHub Actions CI/CD Workflow (`.github/workflows/release.yml`)

The release pipeline triggers whenever a new Git tag matching `v*` is pushed:

```bash
git tag v1.0.1
git push origin v1.0.1
```

### Pipeline Steps:
1. **Runner Environment**: Spins up `ubuntu-latest`.
2. **Runtime Toolchains**:
   - `actions/setup-node@v4` (Node 26.12.1)
   - `oven-sh/setup-bun@v2` (Bun 1.4.0)
   - `actions/setup-java@v4` (Zulu OpenJDK 17)
   - `android-actions/setup-android@v3` with `packages: 'platform-tools'` and NDK 27.1.12297006
3. **Dependency Installation**: `bun install --frozen-lockfile`.
4. **Compilation**:
   ```bash
   cd apps/mobile/android && EXPO_PUBLIC_ENABLE_ADS=true ./gradlew assembleRelease -PcineboxLegacySigner=true -PreactNativeArchitectures=arm64-v8a,armeabi-v7a -PndkVersion=27.1.12297006
   ```
5. **Asset Staging**: Checks both ARM architectures, the phone and TV launchers, and optional touchscreen support. Copies `app-release.apk` to `output/CineBox-${TAG_NAME}.apk`.
6. **Publishing**: Uses `softprops/action-gh-release@v2` with `secrets.GITHUB_TOKEN` to generate release notes and publish the APK asset to GitHub Releases.

### Unified Release Pipeline (Android + Desktop Beta)
Each `v*` release tag in `.github/workflows/release.yml` publishes **one single GitHub Release** containing:
- `CineBox-v<version>.apk` + `CineBox-v<version>.apk.sha256` (Android phone & TV)
- `CineBox-Desktop-<desktop-version>-x64.exe`, `.AppImage`, `.deb`, `.rpm`, and `SHA256SUMS` (Windows & Linux Desktop **Beta**)

Android OTA (`apps/mobile/src/services/updater.ts`) strictly matches `a.name === 'CineBox-' + tagName + '.apk'` on `/releases/latest`, so attaching desktop Beta assets on the same release is completely safe for existing Android clients.

Desktop auto-update (`apps/desktop/src/updater.ts`) reads unified `v*` releases (and legacy `desktop-v*` tags), extracts the desktop version from `CineBox-Desktop-<version>-*`, enforces an HTTPS GitHub host allowlist, and verifies `SHA256SUMS` before updating (AppImage atomic replace + relaunch, Windows NSIS launch + quit, DEB/RPM reveal in file manager).

### Device checks before tagging

Build the public APK above and install it with `adb install -r apps/mobile/android/app/build/outputs/apk/release/app-release.apk` on a matching signed installation. Use the same APK on phone and Android TV. Confirm that Home loads, a movie opens, repeated 10-second skips resume playback in both directions, and Back returns to Details. On TV, use the remote for navigation. Verify a failed lookup offers Retry. Record the devices and results before pushing the release tag. The hosted workflow checks packaging and runs mocked tests. It cannot exercise a physical device.
