# 🏗️ CineBox System Architecture

Mobile source paths are relative to `apps/mobile/`. Run shell commands from the repository root.

CineBox is an open-source, high-performance mobile & Android TV cinema client engineered with **Expo SDK 58**, **React Native 0.88**, **Zustand**, **Jetpack Media3 + Jellyfin FFmpeg**, and an **External Player Intent Bridge**.

---

## 🏛️ High-Level Component Topology

```mermaid
graph TD
    subgraph UI ["📱 User Interface (Expo Router)"]
        Home["Home Tab"]
        Search["Search & Filters"]
        Details["Media Details & Dubs"]
        PlayerUI["60fps Player Screen<br/>(RNGH v3 + Reanimated v4)"]
        Settings["Settings & Downloads"]
    end

    subgraph State ["🧠 Unidirectional State Management"]
        Store["Zustand App Store<br/>(History • Favorites • Downloads • Player Prefs)"]
        Storage[("@react-native-async-storage<br/>Local Persistent Cache")]
    end

    subgraph Engine ["🛰️ Federated Aggregation Bus"]
        Aggregator["Parallel Aggregator & Deduplicator"]
        HDHub["HDHub4u Anti-DMCA Prober"]
        K4Hub["4KHDHub 2160p Scraper"]
    end

    subgraph Playback ["🎬 Hybrid Playback & Intermission"]
        Ads["Monetag Sponsor Bridge<br/>(Chrome Custom Tabs)"]
        Media3["Built-in Media3 ExpoView<br/>(SurfaceView + Jellyfin FFmpeg + PiP)"]
        ExtBridge["External Player Intent Bridge<br/>(VLC / MX / Just / mpv + Sidecar)"]
    end

    subgraph Maintenance ["🚀 CI/CD & Distribution"]
        Updater["GitHub Releases In-App OTA Updater"]
    end

    UI --> Store
    Store <--> Storage
    UI --> Aggregator
    Aggregator --> HDHub
    Aggregator --> K4Hub
    UI --> Ads
    Ads --> PlayerUI
    PlayerUI --> Media3
    Ads --> ExtBridge
    ExtBridge -. "AppState Return" .-> Store
    Settings --> Updater
```

---

## 🧩 Core Subsystems

### 1. Federated Provider Aggregation Layer (`packages/core/src/providers/`)
The media engine decouples catalog indexing from direct video streaming:
- **Asynchronous Parallel Search**: Queries broadcast concurrently across active sources (`HDHub4u`, `4KHDHub`).
- **Deduplication Engine**: Media records with identical canonical titles and release years are unified into a single rich presentation model.
- **Probe & Failover**: Before playback, CineBox conducts preflight range requests (`Range: bytes=0-10`) to detect HTTP 206 seekable mirrors and reject unreachable or landing-page URLs.

### 2. Hybrid 60fps Media3 Player & External Bridge (`modules/cinebox-player/`, `app/player.tsx`, `src/services/vlc.ts`)
CineBox defaults to an in-process custom Jetpack Media3 `ExpoView` backed by `SurfaceView` and the Jellyfin FFmpeg extension (`org.jellyfin.media3:media3-ffmpeg-decoder`), with external player fallback:
- **Wide Audio & HDR Support**: Hardware video decode via `SurfaceView` paired with software FFmpeg audio decoding for AC3, EAC3, DTS, TrueHD, and dual-audio tracks (`preferredLanguage` auto-matching).
- **60fps Gesture & HUD Layer**: `react-native-gesture-handler` v3 worklets + `react-native-reanimated` v4 drive smooth scrub bars, brightness/volume swipes, double-tap seek, pinch zoom, PiP, and Android TV D-Pad controls without JS-thread stalls.
- **External Player Intent Bridge**: Supports one-tap handoff to VLC, MX Player, Just Player, mpv, or System Chooser (`PlayerLauncherModule.kt`), reconciling elapsed watch time via `AppState` sidecar when returning to CineBox.

### 3. Monetization & Ad Network (`src/services/ads.ts`)
- **Direct Chrome Custom Tab Routing**: Eliminates black screens and Android intent redirection bugs (`intent://`) caused by mobile ad scripts by launching offers via `expo-web-browser`.
- **User Safety Guardrails**: Displays clear security warnings informing users that ads are third-party sponsor offers requiring zero downloads or permissions.

### 4. Over-The-Air (OTA) Release Updater (`src/services/updater.ts`)
- **Direct GitHub Releases Interrogation**: Checks `api.github.com/repos/AyushBhagat151105/CineBox/releases/latest`.
- **SemVer Comparison & Progress Tracking**: Compares SemVer against the local build. If an update is available, streams the release APK directly to the app's cache directory and triggers the native package installer intent.

### 5. Desktop Client (Beta) (`apps/desktop/`)
- **Electron + React + Vite** consuming `packages/core` directly for providers, home feeds, anime arcs, sagas, and pure utilities.
- **External VLC Playback (`src/native.ts`)**: Currently Beta because playback runs in a separate VLC 3 window controlled via loopback HTTP rather than a built-in native player.
- **Desktop Auto-Updater (`src/updater.ts`)**: Reads unified `v*` GitHub Releases (same release as Android APK), verifies `SHA256SUMS` over HTTPS GitHub hosts, and applies updates per platform.

---

## 💾 Persistence & Storage Model

All persistent data is stored offline on the user's device using `@react-native-async-storage/async-storage`:

| Key | Purpose | Format |
| :--- | :--- | :--- |
| `@cinebox_history` | Playback timestamps, duration, episode & completion flags | JSON Array of `WatchHistoryItem` |
| `@cinebox_favorites` | Bookmarked movies and television series | JSON Array of `FavoriteItem` |
| `@cinebox_downloads` | Active, queued, paused, and completed offline downloads | JSON Array of `DownloadItem` |
| `@cinebox_search_history` | Recent search queries | JSON Array of `SearchHistoryItem` |
| `@cinebox_preferred_player` | Active playback engine preference | `'builtin' \| 'vlc' \| 'mx' \| 'just' \| 'mpv' \| 'ask'` |
| `@cinebox_preferred_quality` | Preferred quality sorting | `'auto' \| '4k' \| '1080p' \| '720p'` |
| `@cinebox_preferred_language` | Preferred default audio track matching | `'hindi' \| 'english' \| 'original'` |
| `@cinebox_skip_seconds` | Double-tap / D-Pad seek step (5s, 10s, 15s, 30s) | Number string |
| `@cinebox_gestures_enabled` | Enable swipe brightness/volume & tap gestures | `'true' \| 'false'` |
| `@cinebox_auto_failover` | Automatic mirror switching on stream failure | `'true' \| 'false'` |
| `@cinebox_ad_unlocked_until` | Sponsor reward session cooldown timestamp | Numeric ms string |
| `@cinebox_trailers` | Cached trailer YouTube metadata | JSON Object |
