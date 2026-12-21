# 🎬 Hybrid 60fps Media3 Player & External Player Bridge

Mobile source paths are relative to `apps/mobile/`. Run shell commands from the repository root.

CineBox pairs an in-app **Jetpack Media3 + Jellyfin FFmpeg** player (`modules/cinebox-player/`) with a fallback **External Player Intent Bridge** (`src/services/vlc.ts` + `PlayerLauncherModule.kt`) for VLC, MX Player, Just Player, and mpv.

---

## 💡 Hybrid Architecture: Built-In Media3 + External Fallback

An earlier embedded player attempt suffered frame drops due to JS-thread `PanResponder` touch handling, aggressive storage writes during playback, and missing multichannel audio decoders. CineBox resolves this with:

| Layer | Implementation | Benefit |
| :--- | :--- | :--- |
| **Video Surface** | `SurfaceView` inside `AspectRatioFrameLayout` | Zero GPU compositor copy overhead (smooth 60fps HDR & 4K) |
| **Audio Decoders** | `DefaultRenderersFactory` (`EXTENSION_RENDERER_MODE_ON`) + `org.jellyfin.media3:media3-ffmpeg-decoder` | Decodes DTS, DTS-HD, TrueHD, AC3, EAC3, and multi-track MKV audio in-app |
| **Track & Subtitles** | Media3 `Tracks` inspection + `SubtitleView` + `MediaItem.SubtitleConfiguration` | Live audio/subtitle switching and external SRT/VTT/ASS subtitle sideloading with HTTP header forwarding |
| **HLS & Anime Controls** | `media3-exoplayer-hls:1.9.0` + `PlayerHudOverlay` skip button + AniSkip fallback | Adaptive `.m3u8` playback, floating Skip Intro/Outro pill, and lazy Next Ep / Up Next across arcs |
| **Touch Gestures** | `react-native-gesture-handler` v3 + `react-native-worklets` / `react-native-reanimated` v4 | Worklet-driven scrubbing, double-tap seek, brightness/volume swipes, pinch zoom |
| **TV & PiP** | Android Picture-in-Picture `RemoteAction`s + `dispatchKeyEvent` hardware media keys | Seamless Android TV D-Pad seeking and floating PiP mini-player |
| **External Fallback** | Native intent launcher for VLC, MX Player, Just Player, mpv, or System Chooser | Instant fallback via `vlcService.launchExternalPlayer(...)` |

---

## 📡 In-App Media3 Module (`modules/cinebox-player/`)

- **`CineBoxPlayerView.kt`**: Manages `ExoPlayer` with HTTP header injection, extractor codecs sniffing, low-RAM TV `DefaultLoadControl` tuning, `preferredLanguage` automatic audio track matching, and 200ms progress callbacks.
- **`CineBoxPlayerModule.kt`**: Exposes `CineBoxPlayer` view properties/commands (`seekTo`, `setPlaying`, `selectAudioTrack`, `selectSubtitleTrack`, `loadExternalSubtitle`, `setResizeMode`, `setPlaybackSpeed`) plus module utilities (`setKeepScreenOn`, `setWindowBrightness`, `getSystemVolume`, `setSystemVolume`, `enterPictureInPicture`).
- **`CineBoxPipBridge.kt` & `MainActivity.kt`**: Coordinates Android PiP auto-enter, rewind/play-pause/forward remote actions, and hardware media key dispatch.

---

## 📡 External Player Intent Protocol (`src/services/vlc.ts` & `PlayerLauncherModule.kt`)

When configured in Settings or triggered as a fallback from the in-app player error screen, `PlayerLauncherModule.playVideoWithOptions(...)` dispatches `android.intent.action.VIEW` with:

```kotlin
putExtra("title", title)
if (resumeSeconds > 0) {
  putExtra("position", resumeSeconds * 1000) // Milliseconds for VLC / MX / generic players
  putExtra("from_start", false)
}
```

Supported targets declared in `AndroidManifest.xml` `<queries>`:
- **VLC for Android** (`org.videolan.vlc`)
- **MX Player / Pro** (`com.mxtech.videoplayer.ad`, `com.mxtech.videoplayer.pro`)
- **Just (Video) Player** (`com.brouken.player`)
- **mpv-android** (`is.xyz.mpv`)
- **System Chooser** (`ask` — unconstrained `video/*` chooser)

---

## ⏱️ Watch History Synchronization

- **In-App Player (`app/player.tsx`)**: Updates Zustand in-memory progress cleanly and throttles `AsyncStorage` commits to every **10 seconds**, plus immediate flushes on pause, track change, unmount, or backgrounding.
- **External Players (`src/services/vlc.ts`)**: Uses an `AppState` (`background -> active`) sidecar listener comparing `(Date.now() - startTime)` against `resumeSeconds`, preserving accumulated progress accurately without resetting progress back to zero on short exits.
- **Auto Completion**: Items past **90%** completion (or playback ended in-app) are marked `completed: true` automatically.
