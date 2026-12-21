# 🎬 CineBox

> **The Next-Generation Cinematic Streaming & Federated Media Aggregator for Android, Google TV & Desktop (Beta)**

[![Release](https://img.shields.io/github/v/release/AyushBhagat151105/CineBox?color=98c0ef&label=Latest%20Release&style=for-the-badge&logo=android&logoColor=05060f)](https://github.com/AyushBhagat151105/CineBox/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/AyushBhagat151105/CineBox/release.yml?style=for-the-badge&label=CI%2FCD%20Build&color=3fc07a)](https://github.com/AyushBhagat151105/CineBox/actions)
[![React Native](https://img.shields.io/badge/React%20Native-0.88.0-d8ecf8?style=for-the-badge&logo=react&logoColor=05060f)](https://reactnative.dev/)
[![Expo SDK](https://img.shields.io/badge/Expo%20SDK-58.0-10121d?style=for-the-badge&logo=expo&logoColor=d8ecf8)](https://expo.dev/)
[![Desktop Beta](https://img.shields.io/badge/Desktop-Beta%20(Win%20%2F%20Linux)-d4af37?style=for-the-badge&logo=electron&logoColor=05060f)](docs/DESKTOP.md)
[![Player](https://img.shields.io/badge/Player-Media3%20%2B%20FFmpeg-663af3?style=for-the-badge&logo=android&logoColor=white)](docs/VLC_PLAYER.md)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-98c0ef?style=for-the-badge)](LICENSE)

[![Download APK](https://img.shields.io/badge/Download-Latest_APK-98c0ef?style=for-the-badge&logo=android&logoColor=05060f)](https://github.com/AyushBhagat151105/CineBox/releases/latest)
[![Official Website](https://img.shields.io/badge/Website-cine--box--aggregator.vercel.app-10121d?style=for-the-badge&logo=vercel&logoColor=d8ecf8)](https://cine-box-aggregator.vercel.app)
[![Documentation](https://img.shields.io/badge/Explore-Documentation-1b1e2a?style=for-the-badge&logo=bookstack&logoColor=d1e4fa)](#-documentation-index)

---

## 📖 Table of Contents

- [Overview](#-overview)
- [Key Features](#-key-features)
- [Architecture & Data Flow](#-architecture--data-flow)
- [Codec & Audio Capability Matrix](#-codec--audio-capability-matrix)
- [Documentation Index](#-documentation-index)
- [Configuration](#-configuration)
- [Quick Start & Development](#-quick-start)
- [CI/CD & In-App OTA Updates](#-cicd--in-app-ota-updates)
- [Legal, Privacy & Non-Hosting Disclaimer](#-legal-privacy--non-hosting-disclaimer)
- [Contributing](#-contributing)
- [Changelog](#-changelog)
- [License](#-license)

---

## 🌟 Overview

> 🌐 **Official Website**: [https://cine-box-aggregator.vercel.app](https://cine-box-aggregator.vercel.app) · **Latest Release**: [GitHub Releases](https://github.com/AyushBhagat151105/CineBox/releases/latest)

**CineBox** is a high-performance media streaming and catalog aggregation application for **Android phones, Android TV / Google TV, Fire TV**, and now **Windows & Linux Desktop (Beta)**.

> **Desktop Beta note:** The desktop app (`@cinebox/desktop`) shares the same catalog, anime arcs, sagas, and watch-progress tracking via `packages/core`, plus SHA-256 verified auto-updates. It is marked **Beta** because playback currently opens an external **VLC 3** window instead of a built-in native in-app player.

Traditional mobile streaming clients either rely on stock `ExoPlayer` builds that go silent on **DTS-HD MA / TrueHD / AC-3** tracks or offload every click to an external app. CineBox pairs a **Federated Multi-Source Catalog Aggregator (HDHub4u, 4KHDHub, DudeFilms, and ZoroTV + AniList)** with an **in-app 60fps Jetpack Media3 + Jellyfin FFmpeg player** (including native HLS playback and one-tap fallback to VLC, MX Player, Just Player, or mpv), delivering hardware HDR playback, live audio/subtitle switching, Skip Intro/Outro, swipe gestures, PiP, and Android TV D-Pad navigation natively inside the app.

---

## ✨ Key Features

### 1. 🛰️ Federated Multi-Catalog Aggregation
- **HDHub4u Anti-DMCA Gateway Router**: Dynamically probes live redirect gateways (`h4.suncdn.org/host/`, `points.topapii.com/host/`, `dns.pingora.fyi/v2/host`) to circumvent ISP blocking and domain takedowns.
- **4KHDHub 2160p Remux Engine**: Scrapes and indexes high-bitrate 4K UHD, HDR10, and Dolby Vision releases with embedded DTS-HD and Dolby Atmos audio tags.
- **DudeFilms Gujarati Catalog**: Dedicated regional provider for Gujarati cinema with dynamic domain discovery.
- **Anime Support (ZoroTV + AniList + Hindi Merge)**: Keyless AniList discovery (Home **Anime** shelf + Discover **Anime** tab), `zorotv.com.in` -> `megaplay.buzz` Sub & English Dub HLS streams with `.vtt` subtitles and dynamic token signing, plus year-matched Hindi/Multi MKV releases from HDHub4u/4KHDHub (blocking live-action remakes). Includes **Arc Poster Cards** (17 shows including One Piece, Naruto, and Attack on Titan), AnimeFillerList canon/mixed/filler badges with `Hide filler`, **Skip Intro / Skip Outro** (with AniSkip fallback), and lazy **Next Ep / Up Next** across arcs.
- **Sagas (Franchise Universes)**: 46 curated universes including 6 mixed movie+series anime sagas (`Attack on Titan`, `One Piece`, `Demon Slayer`, `Jujutsu Kaisen`, `Naruto & Boruto`, `Dragon Ball`) with release/timeline ordering, watch-progress tracking, direct ZoroTV routing for anime entries, and live Wikidata search.
- **Deduplication & Preflight Probing**: Runs concurrent range preflight probes (`Range: bytes=1-1`, plus HLS `.m3u8` validation) to verify healthy streams, reject tiny error payloads, and auto-failover across backup sources.

### 2. 🎬 60fps Built-in Media3 + FFmpeg Player & External Fallback
- **SurfaceView + Jellyfin FFmpeg**: Renders hardware-decoded 4K HEVC/HDR via `SurfaceView` paired with `org.jellyfin.media3:media3-ffmpeg-decoder` for **DTS, DTS-HD, TrueHD, AC3, and EAC3** tracks.
- **UI-Thread Gestures & HUD**: Built on `react-native-gesture-handler` v3 worklets and `react-native-reanimated` v4 for smooth scrubbers, double-tap seek, left/right brightness & volume swipes, pinch-to-fit, Picture-in-Picture, and Android TV D-Pad controls.
- **Live Audio, Subtitle & Sideloading**: Switch multi-language embedded audio tracks, select or sideload SRT/VTT/ASS subtitles, auto-match preferred audio language, play HLS (`.m3u8`) anime streams with **Skip Intro / Skip Outro**, and trigger automatic Up Next episode countdowns (including lazy episode loading across anime arcs).
- **External Player Bridge & Sidecar**: Optionally launch or fail over to **VLC, MX Player, Just Player, mpv, or System Chooser** via native Android Intent with `AppState` watch-progress reconciliation.

### 3. 🚀 Over-The-Air (OTA) APK Updates
- **In-App GitHub Releases Interrogation**: Checks `api.github.com/repos/.../releases/latest` for new releases upon startup and via Settings.
- **Seamless Streaming Download**: Streams the latest APK directly to device cache with a real-time progress indicator and immediately prompts the native Android Package Installer.
- **Monotonic Version Protection**: Built-in `bump.js` tooling enforces monotonically increasing `versionCode` values (`1, 2, 3...`) to guarantee flawless in-place upgrades without data loss.

### 4. 💎 Sponsor Monetization & Native Custom Tabs
- **Native Chrome Custom Tabs**: Solves Android `intent://` redirect crashes and black screens caused by mobile ad scripts by launching Monetag sponsor offers via `expo-web-browser`.
- **User Safety Advisories**: Prominent in-app security banners remind users that external ads are sponsor offers—no file downloads, APK installations, or browser permissions are ever required.

---

## 🏛️ Architecture & Data Flow

```mermaid
flowchart TD
    User(["🎬 User Tap: Play / Resume"])
    
    subgraph Sourcing ["🛰️ Federated Media Layer"]
        Engine["⚡ Multi-Source Aggregator<br/>HDHub4u Gateway • 4KHDHub Scraper"]
        Resolver["🔍 Stream Resolvers & Preflight<br/>HubCloud CDN • PixelDrain 10Gbps • bytes=0-10 Probe"]
    end

    subgraph Intermission ["💎 Access Control"]
        AdModal["📢 Rewarded Sponsor Modal<br/>Chrome Custom Tabs • 25s Countdown • Safety Alerts"]
    end

    subgraph MediaPlayback ["🎬 Hybrid Playback Engine"]
        Media3Player["🎞️ Built-in Media3 + FFmpeg Player<br/>SurfaceView 60fps • RNGH v3 • Audio/Sub Picker • PiP"]
        ExtIntent["🚀 External Player Fallback<br/>VLC / MX / Just / mpv Intent + Offset (ms)"]
    end

    subgraph Persistence ["💾 Watch Progress Sync"]
        Sidecar["⏱️ In-App Progress + AppState Sidecar<br/>Throttled Storage Sync & 90% Auto-Complete"]
    end

    User --> Engine
    Engine --> Resolver
    Resolver --> AdModal
    AdModal -- "Unlocked" --> Media3Player
    AdModal -. "External Mode" .-> ExtIntent
    Media3Player --> Sidecar
    ExtIntent -. "Back to CineBox" .-> Sidecar
```

---

## 📊 Codec & Audio Capability Matrix

| Feature / Codec | Stock ExoPlayer / RN Video | CineBox Built-in Media3 + FFmpeg / VLC |
| :--- | :---: | :---: |
| **DTS / DTS-HD & AC-3 / EAC-3** | ❌ Silent / Unsupported | ✅ **Jellyfin FFmpeg Extension / VLC** |
| **10-bit HEVC (H.265) 4K UHD** | ⚠️ TextureView Jitter | ✅ **SurfaceView Zero-Copy + Hardware Decode** |
| **Multi-Language Audio Selector** | ⚠️ Often Unexposed | ✅ **In-App Track Drawer & Language Auto-Match** |
| **Subtitles** | ❌ Limited | ✅ **Embedded + External SRT/VTT/ASS Sideload** |
| **Touch & TV Controls** | ⚠️ JS PanResponder Lag | ✅ **Worklet Swipe/Scrub + PiP + D-Pad Seek** |

---

## 📚 Documentation Index

Comprehensive technical documentation is maintained under the [`docs/`](docs/) directory:

- 🏛️ **[System Architecture](docs/ARCHITECTURE.md)**: Subsystem boundaries, unidirectional state flow, and persistence keys.
- 🛰️ **[Federated Providers](docs/PROVIDERS.md)**: Anti-DMCA domain probing, cipher unpacking, and preflight range probing.
- 🎬 **[Hybrid Media3 & VLC Engine](docs/VLC_PLAYER.md)**: Custom `ExpoView` Media3 + FFmpeg architecture, external intent specs, and history sync.
- 🖥️ **[Desktop App (Beta)](docs/DESKTOP.md)**: Electron desktop app for Windows & Linux (`.exe`, `.AppImage`, `.deb`, `.rpm`), VLC integration, icons, and SHA-256 auto-updates.
- 💎 **[Monetization Architecture](docs/MONETIZATION.md)**: Monetag Chrome Custom Tabs, countdown timer logic, and safety advisories.
- 🚀 **[OTA Updater & CI/CD](docs/UPDATER_AND_CICD.md)**: GitHub Releases workflow, version bump scripts, and in-app streaming installation.

---

## ⚙️ Configuration

CineBox supports environment configuration via `apps/mobile/.env`:

```bash
# Copy template
cp -n apps/mobile/.env.example apps/mobile/.env
```

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `EXPO_PUBLIC_MONETAG_ZONE_ID` | `12155691` | Publisher Zone ID for Monetag SmartLinks. |
| `EXPO_PUBLIC_MONETAG_DIRECT_URL` | `https://uplcm.com/4/12155691` | Sponsor SmartLink offer URL. |

---

## 🛠️ Quick Start

### Prerequisites
- [Bun](https://bun.sh/) (v1.4.0) and Node.js (CI uses 26.12.1)
- [Android Studio & Android SDK](https://developer.android.com/studio) (API 34+)
- OpenJDK 17 (Zulu or Temurin)

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/AyushBhagat151105/CineBox.git
cd CineBox
bun install --frozen-lockfile
```

### Workspace commands

Run commands from the repository root. Bun installs the apps and shared core from one lockfile. Turborepo runs the tasks declared by each app.

| Command | Purpose |
| --- | --- |
| `bun start` | Start Expo in `apps/mobile` |
| `bun run dev:site` | Start the download site in `apps/site` |
| `bun run dev:desktop` | Build and launch the [desktop app (Beta)](docs/DESKTOP.md) |
| `bun run build:desktop` | Bundle the Electron app |
| `bun run dev` | Start Expo, the site and the desktop app together on a capable machine |
| `bun run typecheck` | Check all workspaces |
| `bun run test` | Run tests across all workspaces |
| `bun run lint` | Run Expo lint |
| `bun run build` | Build the desktop app and download site |

Existing checkouts may need to move ignored files. Place the mobile `.env` under `apps/mobile/` and Android SDK settings under `apps/mobile/android/local.properties`. Keep local signing files with Android. Set the Vercel project root to the repository root.

### 2. Verify Federated Media Providers
Run the provider integration test script to verify that upstream scrapers and resolvers are functional:
```bash
bun run --cwd apps/mobile scripts/test_providers.ts
```

### 3. Launch Development Server
```bash
bun start
```
Press `a` to run on a connected Android device or emulator.

### 4. Build Release APK Locally
```bash
# Includes 32-bit and 64-bit ARM support, including Fire TV devices
bun run build:apk
bun run install:apk
```
The compiled APK will be output to `apps/mobile/CineBox-release.apk`.

---

## 🔄 CI/CD & In-App OTA Updates

CineBox uses a single unified GitHub Actions release pipeline (`.github/workflows/release.yml`) triggered by `v*` tags. Each release contains **both** the Android APK and the **Desktop (Beta)** installers (`.exe`, `.AppImage`, `.deb`, `.rpm`, `SHA256SUMS`) under one Releases entry.

- Android clients read `/releases/latest` and strictly match `CineBox-${tagName}.apk`, so attaching desktop Beta assets does not affect Android OTA updates.
- Desktop clients check unified `v*` releases (and legacy `desktop-v*` tags), verify `SHA256SUMS`, and update AppImage in place, launch the verified Windows installer, or reveal DEB/RPM in the file manager.

### Releasing an Update in 3 Commands:
```bash
# 1. Bump version and increment Android versionCode monotonically
bun run bump:patch    # e.g., v1.0.1 -> v1.0.2

# 2. Commit and tag release
git commit -am "chore(release): bump version to v1.0.2"
git tag v1.0.2

# 3. Push to trigger GitHub Actions APK build
git push origin main --tags
```
Once the cloud workflow finishes, the APK is published, and all installed CineBox clients automatically detect the update on next launch!

---

## ⚖️ Legal, Privacy & Non-Hosting Disclaimer

- **Zero-Hosting Policy**: CineBox does not host, store, stream, or distribute any media files or copyright-protected content on any servers.
- **Client-Side Indexer**: CineBox functions strictly as a client-side search aggregator and user-agent intent launcher. It indexes publicly available metadata from third-party websites across the open web.
- **Third-Party External Links**: All streaming links and sponsor offers are retrieved dynamically from external providers. The developers of CineBox hold no liability or responsibility for third-party hosting servers, advertisements, or content availability.

For comprehensive legal terms, DMCA safe harbor declarations, and data protection policies, refer to:
- ⚖️ **[Legal Disclaimer & Safe Harbor Notice](DISCLAIMER.md)**
- 🛡️ **[Privacy Policy & Zero-Telemetry Guarantee](PRIVACY_POLICY.md)**

---

## 🤝 Contributing

Contributions, bug reports, and provider enhancements are warmly welcomed! Please read our **[Contributing Guidelines](CONTRIBUTING.md)** before opening issues or pull requests.

---

## 📝 Changelog

Detailed release notes and version history are recorded in **[CHANGELOG.md](CHANGELOG.md)**.

---

## 📄 License

CineBox is free and open-source software licensed under the **[GNU General Public License v3.0 (GPL-3.0-only)](LICENSE)**.

Modified versions and forks distributed to others must also remain open source under GPL-3.0.

### Third-Party Notices
- **Jetpack Media3** (`androidx.media3:*`) — Apache License 2.0.
- **Jellyfin Media3 FFmpeg Decoder** (`org.jellyfin.media3:media3-ffmpeg-decoder`) — GPL/LGPL-compatible wrapper bundling FFmpeg audio decoders.
- **Expo / React Native** and dependencies — respective open-source licenses in `node_modules/`.

---

*Crafted with precision for cinema connoisseurs worldwide.*
