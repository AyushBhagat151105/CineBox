# 📝 Changelog

All notable changes to the **CineBox** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Planned
- **Multi-Server Provider Expansion**: Additional anime and international movie scrapers.

---

## [v2.8.2] - 2027-01-01

### Fixed
- **Sample clip exclusion** — Excluded `[SAMPLE]` and sample clip entries across HDHub4u, 4KHDHub, and DudeFilms release parsers while keeping genuine movie titles containing the word "Sample".
- **Release ranking & fallback** — Demoted any remaining sample or sizeless entries below sized full prints in `sortReleasesByPreference` so `Watch Now` and mirror failover do not pick short clips.
- **Release label isolation** — Ignored linkless `[Soon]` / `Coming Soon` headings in HDHub4u and prevented stale heading context from bleeding onto subsequent prints.

### Release notes
- This release includes Desktop Beta v0.5.2. Music remains disabled on mobile, TV and desktop.

---

## [v2.8.1] - 2026-12-28

### Fixed
- **Android TV navigation** — Sagas and Saga details now show a visible focus outline on cards, filters, search and actions. Returning from a title restores focus to the previous selection.
- **Android audio selection** — The player lets Media3 choose among tracks in the preferred language based on the current audio output. Manual track selection remains available.
- **Audio track labels** — The player shows the reported channel count and marks missing channel information as unknown instead of assuming stereo.

### Release notes
- This release includes Desktop Beta v0.5.1. Music remains disabled on mobile, TV and desktop.

---

## [v2.8.0] - 2026-12-25

### Added
- **DeadToons & AniDisk Integration (Mobile & Desktop)**: Added independent DeadToons lookup and AniDisk embedded server selection (**EarnVids** and **Hydrax**) alongside ZoroTV, with server availability checks and browser fallback. Added landscape-ready `AniDiskPlayer` with Fit/Fill toggle on mobile.
- **Exact Page & Source Sharing**: Added share buttons on title pages, release rows, and AniDisk servers for both mobile and desktop (`cinebox://share?ref=` deep links + desktop single-instance protocol handler), plus pasting CineBox share URLs directly into Search.
- **Dedicated Share Landing Page (`apps/site`)**: Updated `cine-box-aggregator.vercel.app/?share=` to replace the marketing hero with a dedicated share card showing real poster, title, year, episode/source badges, `Open in CineBox`, `Copy link`, and Android/desktop install links (AniList lookup for anime; exact-match Cinemeta lookup for movies/series).
- **Sequel Navigation**: Added direct `Next series` links for multi-season AniList entries (for example, Captain Tsubasa 2018 -> Junior Youth Arc).

### Fixed
- **Panchayat Season 4 Playback**: Updated the HDHub4u/HubCloud resolver to handle the new file-search redirect page and fixed desktop episode fallback, restoring S4E7 and S4E8 1080p playback.
- **Captain Tsubasa (2018) Matching & Audio**: Prevented ZoroTV search from matching wrong remakes/specials, deduplicated repeated queries, preserved AniList's full 52-episode and 39-episode lists when Zoro has no match, and fixed 4KHDHub bilingual (Hindi + Japanese) lookup for both Captain Tsubasa (2018) arcs.
- **Search Ranking & Intent Filters**: Added shared `rankSearch`, `searchTerms`, and title-based `matchesIntent` so exact matches rank first, unrelated titles are excluded, and language/4K filters no longer infer metadata from provider names. Added an `Anime` search filter pill.
- **Shared Source Scoping**: Scoped the mobile `Shared source unavailable` notice and both mobile/desktop `Shared` AniDisk badges to the matching `season` and `episode`.
- **Faster, Stall-Safe Mobile OTA Updates**: Switched the Android APK updater to reuse CineBox's IPv4-first parallel HTTP 206 downloader (`createVideoDownload`) with `Accept-Encoding: identity`, `updateInfo.apkSizeBytes` fallback progress, 250ms–450ms throttling, MB/s speed display, a 45s zero-byte stall watchdog, `Cancel`, and `Retry` / `Open in Browser` error recovery while preserving SHA-256 and exact-size verification.

---

## [v2.7.0] - 2026-12-21

### Added
- **Turborepo Monorepo & Shared Core (`packages/core`)**: Reorganized the repo into Bun workspaces (`apps/mobile`, `apps/desktop`, `apps/site`, `packages/core`) with a single root `bun.lock` and Turborepo task pipeline.
- **Desktop Preview (`@cinebox/desktop` v0.3.0)**: Electron + React + Vite desktop app with native VLC playback (seek, pause, stop, `Referer`/`User-Agent` headers, HTTPS subtitles), mobile home spotlight + 10 curated shelves, sagas, release-backed seasons/episodes, anime arc cards, filler toggle, and persistent `timeline.json` progress. Packaged as `.exe` (NSIS), `.AppImage`, `.deb`, and `.rpm` via isolated `desktop-v*` draft prereleases.
- **Attack on Titan Arcs**: Added 6 Attack on Titan season entries (`16498`, `20958`, `99147`, `104578`, `110277`, `131681`) to `anime-arcs.json` and `update-anime-arcs.mjs` with AniList artwork (17 shows total).
- **Mixed Movie + Series Anime Sagas**: Added 6 curated anime sagas (`attack-on-titan`, `one-piece`, `demon-slayer`, `jujutsu-kaisen`, `naruto`, `dragon-ball`) to `collections.json` (46 total) with direct `anilistId` -> `zorotv` routing, an `Anime` filter pill on mobile, and cron preservation in `update-collections.mjs`.

### Fixed
- **One Piece Anime vs. Live-Action Routing**: Filtered `ZorotvProvider.fetchHindiReleases` by premiere year and release-level live-action markers so `ONE PIECE (2023)` Netflix streams never leak into anime `al:21` S1E1. Promoted `zorotv` as primary provider when `deduplicateCatalog` merges matching anime series so mobile and desktop both open anime arcs.
- **Desktop CI (`desktop.yml`)**: Restricted `--ozone-platform=headless` to Linux runners and declared `vlc` dependency for DEB/RPM packages.

### Changed
- **License**: Relicensed CineBox from dual `MIT OR Apache-2.0` to `GPL-3.0-only` (removed `LICENSE-APACHE`, added `"license": "GPL-3.0-only"` in `package.json`, added Third-Party Notices in `README.md`, and updated web/policy docs).

---

## [v2.6.0] - 2026-12-20

### Added
- **Dedicated Anime Support (`zorotv` + Hybrid Hindi Merge)**:
  - Added `ZorotvProvider` (`src/providers/zorotv/client.ts`) powered by AniList GraphQL discovery/metadata (`src/services/anime.ts`) and `zorotv.com.in` -> `megaplay.buzz` Sub & English Dub HLS streams with dynamic `e1-player.min.js` AES-256-CBC + 90s HMAC CDN token signing and header-authenticated `.vtt` subtitles.
  - Added best-effort **Hindi / Multi Audio** hybrid merging from `HDHub4u` / `4KHDHub` by title/synonyms (filtering out live-action Netflix remakes) so anime shows offer `All Audio` / `Sub` / `Eng Dub` / `Hindi` pills with downloadable progressive MKV releases for Hindi/Dual prints.
  - Added curated `assets/data/anime-arcs.json` and `scripts/update-anime-arcs.mjs` covering 11 long-running anime (82 arcs, 82 official TMDB `image.tmdb.org/t/p/w500/` arc posters, AnimeFillerList canon/mixed/filler tags, and 50-episode chunk fallback).
  - Added portrait **Arc Poster Cards**, `Filler`/`Mixed` badges, `Hide filler` toggle, lazy per-episode loading, and `Stream only` label for HLS releases in `app/details.tsx`.
  - Added **Anime** section on Home (`app/(tabs)/index.tsx`, `animeTrending` in `src/services/recommendations.ts`, included in **Pick for me**) and dedicated **Anime** category tab in Discover (`app/(tabs)/discover.tsx`).
  - Added native HLS playback (`androidx.media3:media3-exoplayer-hls:1.9.0` in `modules/cinebox-player/android/build.gradle`), HLS preflight/download guards, floating **Skip Intro / Skip Outro** button with AniSkip fallback, and lazy **Next Ep / Up Next** playback across arcs preserving audio preference (`app/player.tsx`, `PlayerHudOverlay.tsx`).
- **17 New Sagas (40 Universes, 340 Titles)**: Expanded **Sagas** in `assets/data/collections.json` and `scripts/update-collections.mjs` with Resident Evil, The Walking Dead Universe (7 TV series), Final Destination, Evil Dead (including Ash vs Evil Dead), Wrong Turn, Saw, Scream, Insidious, A Quiet Place, Alien, Predator, Terminator, Mad Max, Planet of the Apes, Jason Bourne, Dhoom, and Krrish.
- **Parallel Android Video Downloads**: Downloads Android videos using parallel HTTP range connections with safe resume and automatic single-connection fallback when servers do not support ranges.

### Changed
- **Documentation Cleanup**: Removed stale `cinebox-banner.png`/`.svg` and hardcoded `v2.0.6` references from `README.md`; updated `docs/PROVIDERS.md` and `docs/VLC_PLAYER.md`.

### Fixed
- **Sagas Background Artwork**: Fixed saga cards (`app/(tabs)/collections.tsx`) and hero banners (`app/collection.tsx`) displaying the first movie's portrait poster instead of a widescreen background. `scripts/update-collections.mjs` now resolves true 16:9 `image.tmdb.org/t/p/w1280/` backdrops via Cinemeta `moviedb_id`, and both screens prefer `backdropUrl` with `onError` fallback to `posterUrl`.
- **Sagas Season Selection & Premiere Order**: Kept individual seasons selectable for multi-season shows, restored premiere dates in release order, and fixed episode progress tracking.

---

## [v2.5.1] - 2026-12-20

### Fixed
- **Stream playback** now skips mirrors that return tiny files or common error pages, so CineBox can try another source before opening the player.
- **Offline downloads** now check the HTTP response and file size before showing “Ready offline” or sending a completion notification.
- **Library recovery** moves previously completed downloads smaller than 64 KB to Failed on startup. Tap **Retry** to request a fresh link when the original release is available.

---

## [v2.5.0] - 2026-12-19

### Added
- **Sagas (Franchise Universes) Tab**: Added a dedicated keyless **Sagas** tab (`app/(tabs)/collections.tsx`) and timeline screen (`app/collection.tsx`) covering 23 universes and 235 titles (MCU, DC Universe, Dark Knight, X-Men, Harry Potter & Wizarding World, James Bond 007, Star Wars, Middle-earth, Fast & Furious, Mission: Impossible, John Wick, Jurassic, Pirates, Matrix, Transformers, Dune, Conjuring, YRF Spy, Cop Universe, Maddock Horror-Comedy, LCU, Baahubali, and K.G.F).
- **Series Inside Universes**: Included 29 canon TV series across MCU, DC, Star Wars, Middle-earth, John Wick, and Dune with `All`, `Movies`, and `Series` filter pills and blue `Series` badges.
- **Release & Timeline Ordering with Progress Tracking**: Added `Release order` / `Timeline order` toggles where timelines differ, local `watchHistory` completion bars with `Next:` recommendations, batched Pingora stream-ready checks, and live fallback search on tap.
- **Auto-Updating Collections Pipeline**: Added `scripts/update-collections.mjs` and weekly GitHub Action `.github/workflows/update-collections.yml` powered by Wikidata SPARQL, Cinemeta metadata, and Pingora/TMDB artwork, with bundled offline fallback (`assets/data/collections.json`), `12h` AsyncStorage caching, and on-demand live Wikidata search for unlisted franchises.
- **Home "Pick for me" Shuffle**: Added a subtle gold **Pick for me** chip in the Home quick-filter bar and `PickForMeModal` to pick a random title from already-loaded shelves and watchlist without repeating recent picks.
- **Unified Brand Mark & ESLint Script**: Extracted reusable `CineBoxMark` SVG across Home, `TVSidebar`, and `AnimatedSplashOverlay`; added `eslint.config.js` and `npm run lint` (`expo lint`).
- **Automated Tests**: Added `tests/audit-fixes.test.ts` and `tests/collections.test.ts`.

### Changed
- **5-Tab Floating Dock & Settings Access**: Placed **Sagas** in the 5-tab phone dock (`Home · Discover · Sagas · Search · Library`), moved **Settings** to the top-right gear button on Home, and kept all 6 destinations in `TVSidebar` for tablets (`width >= 641`) and Android TV.
- **UI System & Plain Copy**: Unified pill radii and borders in `GlowingCapsule` and `Search`, added semantic theme aliases (`accent`, `accentMuted`, `onAccent`, `dockSurface`), shortened Library KPIs (`Used`, `Free`, `Queue`, `Offline`) to stay single-line, redirected `favorites.tsx` to Library's `Saved` tab, gated the Settings Media3 badge on `isBuiltinPlayerAvailable()`, and replaced technical jargon across Settings and Player HUD (`Mirrors & Speed`, friendly errors).
- **Predictive Back Config**: Enabled `android.predictiveBackGestureEnabled` in `app.json` (synced on next CNG/prebuild).

### Fixed
- **Playback Router Crash After Activity Recreation**: Replaced global `router` import in `src/services/vlc.ts` with a context-bound `useRouter()` registered from `app/_layout.tsx` (identity-checked cleanup), fixing `"The imperative router is unavailable before the first render has finished."` after Android config/font-scale recreations in Expo Router SDK 58.
- **Mistagged Pingora IMDb Matches (`Loki` -> `ECHO`, etc.)**: Added `scorePingoraTitleMatch()` validation in `matchImdbIdsToPingora()` and the collections generator, fixing 7 mistagged titles (`Loki`, `Spider-Man: No Way Home`, `Thor: Love and Thunder`, `Thor: The Dark World`, `Die Another Day`, `The Man with the Golden Gun`, and `Bhediya`).
- **Settings Bottom Dock Alignment**: Evenly spaced all 5 dock icons across the floating pill in `app/(tabs)/_layout.tsx` when `Settings` is active (`activeVisibleIndex === -1`) instead of bunching them left.
- **Blank Collection Artwork on Android**: Switched `collections.json` and the generator to prefer Pingora/TMDB artwork (`image.tmdb.org` first) with live fallback after confirming `metahub.space` failed to render on Android 16.
- **Feed Deduplication, Release Merging & Print Tags**: Fixed `normalizeTitleKey()` (`cleanDisplayTitle` + year/edition stripping) so duplicate cards merge across Search and Discover; tightened `releaseTags.ts` regexes (`DV`, `HDR`, `10BIT`, `HD`, `SD`, `WEB-DL`) and added `parseSizeBytes()` + `isDualAudioRelease()`; expanded `buildReleaseMergeKey()`; fixed doubled HDHub4u print labels, blank `WATCH ONLiNE` cards, `1080p UHD` mislabeling, `complete` single-movie skips, and normalized mirror-set dedupe across HDHub4u, 4KHDHub, and DudeFilms.
- **Recommendations, Downloads, Store & Navigation**: Dropped `titleOnlyKey` collision for remakes and stopped IMDb shelf reshuffling in `recommendations.ts`; fixed `SeasonDownloadModal` grouping and false Hindi `Dual Audio`, honest unknown-size UI in `DownloadConfirmModal`, `enqueueSeason()` duplicate skipping and `inferVideoExtension()` in `downloader.ts`, isolated AsyncStorage parsing and provider-scoped keys in `useAppStore`, episode-scoped dismiss in `ContinueWatchingCard`, Home shelf/chip routing and Hero error alerts, Discover genre param/pagination/refresh preservation, and Details `Dual Audio`, title-level `IMAX`, stale `paramResumeSeconds`, and `44×44` floating buttons.
- **Player, Modals & Trailer**: Closed drawer on manual mirror-switch failure, excluded system-bar edge zones from vertical swipe, fixed `source.title` on Next Episode and word-boundary codec regex in `app/player.tsx`; added responsive `maxHeight` and inline subtitle URL validation in `TrackSelectorModal`; used `insets.top`, landscape clamp, and lazy lookup in `TrailerPlayer`.

---

## [v2.4.1] - 2026-12-19

### Fixed
- **Movie availability** — Details now offers **Retry Streams** when a provider request fails. A failed connection leaves time to try another address, and a working backup can still open the movie when the first stream fails.
- **Playback and seeking** — CineBox checks whether a server can serve the requested part of a video before enabling seeking. The player keeps more recent video in memory so a 10-second rewind can stay within the buffer. If playback stalls during startup or a 10-second skip, the player can switch to another stream or offer Retry.
- **Home and Details loading** — Home shows available sections while IMDb and Gujarati feeds load. Details shows available releases without waiting for optional movie information.

### Changed
- **Android releases** — The build now pins Node.js, Bun, and the Android NDK. Before publishing, it checks that one APK includes phone and Android TV launchers, supports both 32-bit and 64-bit ARM devices, and works without a touchscreen.

---

## [v2.4.0] - 2026-12-17

### Added
- **DudeFilms Gujarati Provider & Feeds**: Added `DudeFilmsProvider` scoped to Gujarati cinema (`cat=225`) with dynamic `dudefilms.to` domain resolution, `gdflix.vip` Instant DL fallback, Home `Gujarati Cinema` shelf, and Discover `Gujarati` tab.
- **Auto-Cataloging Home Spotlight & Top Rated on IMDb**: Replaced static `Resume watching` hero with an auto-rotating, swipeable editorial spotlight deck across `Top Rated on IMDb`, `Binge-worthy series`, `Latest releases`, `Trending cinema`, `4K Ultra HD`, and `Gujarati Cinema`, plus direct quick-play on Hero `Watch Now`.
- **Full IMDb/Wikidata Cast & Crew**: Expanded `castImages` (`fetchTitleCredits`) via Wikidata SPARQL (`wdt:P345`), Cinemeta metadata, Wikimedia Commons `imageinfo` (`thumburl`), and Wikipedia `pageimages` fallback to display full cast lists and Director/Creator portraits.

### Changed
- **Source-Invisible UI & Unified Print Merging**: Merged duplicate releases across providers with distinct trait badges (`Edition`, `Codec`, `Audio`, `Language`, `Size`, `DS4K`, `10-Bit`, `60fps`, `HQ`, `Uncut`), stripped provider labels across Home/Discover/Search/Details/Player, neutralized CDN `sourceLabel`, and unified Settings gateway health diagnostics.
- **Premium Cards, Animated Floating Dock & Theatrical Hero**: Added GPU-composited `FloatingPillTabBar` (`translateX` + `opacity` at 60/120fps with `detachInactiveScreens={isTV}` and `freezeOnBlur: isTV`), converted `TVSidebar` into a top TV pill rail, removed heavy card borders, and added CineBox SVG brand mark in the Home header.
- **Movie & Series Details Redesign**: Rebuilt `app/details.tsx` for phone, tablet, and TV with taller hero artwork (`autoPlayInline = false` and modal-only trailer playback), glass metadata pills, single-row CTA bar, inline Movie `ReleasePrintCard`s, and redesigned `EpisodeRow` cards.

### Fixed
- **DS4K/S4K Movie Classification & Multi-Print Context**: Prevented `DS4K` and `S4K` movie titles from being misclassified as `Series`, stripped resolution spam from `cleanDisplayTitle`, and preserved HDHub4u block heading context (`releaseName`) so same-resolution `1080p` prints show distinct specs.
- **Hero Artwork Blank-Flash Fallback**: Kept already-loaded poster artwork rendered underneath in `TrailerPlayer` until backdrop upgrade decodes cleanly, added `3500ms` stall/error fallback across `backdropUrl`, `posterUrl`, `fallbackPosterUrl`, `paramPosterUrl`, and Metahub via `buildHeroImageCandidates`, and switched Details hero overlays to edge-only scrims.
- **Continue Watching Deduplication**: Deduplicated Home `Continue watching` to one active card per show (`selectContinueWatchingItems`) and cleared full show history entries on dismiss.
- **TV D-Pad Focus Highlights**: Added visible focus rings and card borders across Hero CTAs, spotlight `<`/`>` arrows, `GlowingCapsule` primary buttons, and `ReleasePrintCard` actions (`Play`, download, `Offline`, `Retry`).

---

## [v2.3.1] - 2026-12-08

### Added
- **Cancelable Stream Resolution & Live Progress**: Added `AbortController` cancellation and per-mirror status updates (`onStatus`) across `AggregatorService.resolveWithFallback`, `DetailsScreen`, and `PlayerScreen`.
- **Cross-Provider Mirror Preservation**: Preserved merged `providerIds` across deduplicated search/discover items so `DetailsScreen` can fetch releases from all matched providers concurrently.
- **Library Queue Controls**: Added pull-to-refresh, Pause All, Resume All, and Retry Failed actions in `DownloadsScreen`, plus TV-focusable Remove controls on `ContinueWatchingCard` and Next Episode continuation prompts when an episode finishes.

### Changed
- **Native 4K Buffering & HTTP Range Stability**: Updated `DefaultLoadControl` to prioritize time thresholds (`setPrioritizeTimeOverSizeThresholds(true)`) with tuned low-memory/standard buffer targets and shorter back buffers, reduced `RingPrefetchReader` worker/slot pressure, added transient range-slot retries, capped `allowLinearSkip` at 2 MB, and aligned `probeStream` onto `streamClient` (`HTTP_1_1`).
- **Home Cold-Start & Resolver Latency**: Decoupled Cinemeta/Pingora matching from slower HTML category scrapes, added in-flight deduplication and `@cinebox_home_feeds_v1` stale-while-revalidate caching, routed provider HTML fetches through IPv4-first OkHttp (`fetchHtmlText`), added a 3.5s grace timeout once a seekable mirror is verified, and bounded `PageHtmlCache` and `TrailerService` caches (with 24h negative caching).
- **UI Rendering & Startup Performance**: Removed unused `SpaceMono` font blocking, gated `AnimatedSplashOverlay` on store hydration (`isLoaded`), isolated volatile 400ms download progress into `useAppStore.downloadProgress` to stop global card re-renders, removed `<Image key={uri}>` remounts and inline `onFocus` closures, isolated `HeroShowcase` and `GestureFeedbackOverlay`, virtualized `DetailsScreen` episode/release lists, and skipped redundant `setDisplayPositionSec` updates while the player HUD is hidden.
- **Build & APK Hygiene**: Disabled unused GIF Fresco support (`expo.gif.enabled=false`).

### Fixed
- **3-Button Android Navigation Bar Overlap**: Respected `useSafeAreaInsets().bottom` in `app/(tabs)/_layout.tsx` so the bottom tab bar clears Android system navigation buttons under edge-to-edge mode.
- **TV D-Pad Timeline Scrubbing**: Checked `R.id.react_test_id` instead of `View.tag` in `MainActivity.kt` so `testID="cinebox-player-timeline"` intercepts D-Pad Left/Right scrubbing.
- **Player Exit Audio Leak & PiP Race**: Paused/released playback immediately on Back/hardware back and guarded `AppState` auto-pause during PiP entry.
- **HTTP 200 Sub-Slot Corruption & History Key Wipes**: Rejected non-206 responses on `seq > 0` range slots before writing bytes, and fixed `useAppStore` watch-history matching when `season` is undefined on single-season series.
- **Details, Discover, Search & Favorites Edge Cases**: Reset stale `DetailsScreen` params, fixed 480p/720p IMAX false positives, stopped `DiscoverScreen` duplicate-page `onEndReached` loops, added Search debounce pending feedback, and fixed `Favorites` wide-layout padding and back navigation.

---

## [v2.3.0] - 2026-12-06

### Added
- **Screening Room Redesign & Brand Identity**: Replaced the dark-blue circuit UI with the warm charcoal (`#171a20`) and projector gold (`#f6c752`) palette across Home, Discover, Search, Vault/Downloads, Details, Settings, Player HUD, and modals.
- **App Icon & Android TV Launcher Banner**: Shipped new geometric Screening Box C launcher icons (rounded, circular adaptive safe zone, Material You monochrome mask), splash assets, and Android TV launcher banners (`drawable/tv_banner.png`, `drawable-xhdpi/tv_banner.png`).
- **Open Catalog Recommendations & Visual Home Shelves**: Paired keyless Cinemeta catalogs (`Trending cinema`, `Binge-worthy series`, `Action & thrillers`, `Sci-Fi & mind-bending`) with batch IMDb playable lookup (`search.pingora.fyi`) and strict cross-shelf deduplication so cards do not repeat across Home rows, backed by widescreen 16:9 `Continue watching` stills.
- **Unindexed Stream Byte Seeking**: Upgraded `SameStreamExtractors` to compute proportional HTTP 206 byte offsets and resynchronize `MatroskaExtractor` to the next `Cluster` (`0x1F43B675`) header so skips and timeline scrubs on unindexed MKV streams play from the target timestamp instead of resetting to `00:00`.

### Changed
- **Ad-Free Production Experience (Mobile & TV)**: Disabled sponsor ad prompts and skipped mounting `RewardedAdModal` across both mobile and TV public production builds until the ad flow is reworked, while keeping in-app GitHub release updates active.
- **High-Bitrate 4K Streaming & Hardware Rendering**: Switched `CineBoxPlayerView` to zero-copy hardware `SurfaceView`, added IPv4-prioritized DNS and a 6-worker parallel HTTP/1.1 `4MB` Range prefetcher (`ConnectionPool(24)` + `10` read-ahead slots, `3` workers / `5` slots on low-RAM TVs) in `CineBoxHttpDataSource`, and raised `DefaultLoadControl` buffers to eliminate 4K rebuffering stalls.
- **Distinct Discover Categories & Clean Overviews**: Fixed `4k` and `series` category routing on `4KHDHub` in `aggregator.ts`, stripped SEO placeholder text in HDHub4u descriptions, and added multi-tier poster fallback in `MovieCard` and Home Hero.

### Fixed
- **Playback Options Bottom Sheet Scroll**: Isolated `SheetModalShell` swipe-down pan gesture strictly to the top grab handle (`handleWrap`) so the `Playback options` release list and filter pills scroll smoothly on touch devices.
- **Fire TV / Low-RAM UI Smoothness & Focus Contrast**: Virtualized Home shelves, added native `resizeMethod="resize"` and `fadeDuration={0}` image decoding with TMDB `w342` downsizing, removed expensive GPU `blurRadius` and per-card SVG/spring focus animations (`50th percentile` frame duration down from `750ms` to `21–26ms` on Fire TV), tightened TV Hero focus rings/auto-scroll, and prevented premature `"Seek unavailable"` badges during initial stream buffering.
- **Search History & Typing Flicker**: Stopped `SearchScreen` from saving partial debounce keystrokes into `searchHistory`, unified recent search pills with inline remove buttons, added `keyboardShouldPersistTaps="handled"`, and moved the re-query spinner inline.
- **Home Edge Spacing & Series Resume**: Added `useSafeAreaInsets()` top offset on mobile Home, fixed orphan bullet dots in Hero metadata, and targeted the exact in-progress season and episode when opening Series from Continue Watching.

---

## [v2.2.1] - 2026-12-06

### Changed
- The built-in Android player keeps more of the movie buffered ahead after a seek. On low-memory devices such as Fire TV Stick, the forward buffer target is now 15–30 seconds. The player retains two seconds behind the playhead and keeps the existing memory limits.
- After a stall, playback now targets eight seconds of buffered video before resuming, up from two. This can trade a longer pause for fewer interruptions.
- Android playback diagnostics now record HTTP response codes, requested byte offsets, bytes delivered, and buffered time to help investigate stalls.

---

## [v2.2.0] - 2026-12-04

### Added
- Android TV and Fire TV now play without sponsor prompts. Public phone builds retain their existing sponsor flow.
- The built-in player now has a remote-controlled timeline. Focus the timeline, hold Left or Right to preview a timestamp, then press Select to jump or Back to cancel.

### Fixed
- The player can seek within finite, unindexed movies on the same stream, including when a server ignores HTTP range requests. Distant jumps on sequential streams may take longer.
- TV playback controls hide during playback and can be reopened with Select. Home carousel items stay in place during remote navigation, and returning from Details restores poster focus.
- Search discards stale responses and cancels the queued search when a query is submitted from the keyboard.
- The updater selects the versioned release APK and verifies its exact size and SHA-256 before installation. Release CI verifies the APK signer and publishes a checksum.

---

## [v2.1.0] - 2026-11-30

### 🚀 Highlights
- **60fps Native Media3 + Jellyfin FFmpeg Player**:
  - Added embedded Android `CineBoxPlayer` (`modules/cinebox-player`) powered by Media3 ExoPlayer `1.9.0` and `media3-ffmpeg-decoder` for DTS, DTS-HD, TrueHD, AC-3, E-AC-3, FLAC, and Opus playback.
  - Added `CineBoxHttpDataSource` backed by a shared OkHttp HTTP/2 connection pool with fast fail on non-seekable byte offsets, `TextureView` surface resizing, `DefaultLoadControl` memory caps, MKV Cues seek auto-recovery, and transient `403` / `5xx` retries for Cloudflare Google Drive workers.
- **Parallel Multi-Mirror Stream Resolver & OOM Crash Fix**:
  - Replaced sequential mirror resolution with concurrent multi-mirror unpacking (`resolveMirrorsInParallel`), priority scoring prioritizing direct Cloudflare R2 (`score=0`) ahead of Workers (`score=1`) and PixelDrain (`score=2`), HTML error detection, `?link=` unwrapping, and 60s request-coalescing `PageHtmlCache`.
  - Moved Android stream Range probing and bounded text fetches onto a native OkHttp coroutine bridge (`probeStream` / `fetchText` in `CineBoxPlayerModule`), eliminating Expo Fetch `OutOfMemoryError` crashes on multi-gigabyte `HTTP 200` streams.
- **Luminous Circuit UI & Assets Revamp**:
  - Updated Home (`HeroSpotlightCarousel`, genre/category filtering), Details, Search, Favorites, Downloads, Settings, Privacy, Modals, TV Sidebar, animated splash overlay, launcher icons, and `README.md` banner.
- **Test Coverage**:
  - Expanded `bun test` suite to 40 passing tests covering mirror scoring, `?link=` unwrapping, seekability-first failover, caching, and native bridge delegation.

---

## [v2.0.6] - 2026-11-11

### 🚀 Highlights
- **Android TV & 10-Foot UI Focus Traps Elimination**:
  - **Focusable Modal Controls**: Converted all interactive buttons in `UpdateModal`, `RewardedAdModal`, and `SeasonDownloadModal` to `Pressable focusable={true}` with initial `hasTVPreferredFocus={true}` and glowing focus rings (`#ffffff` borders and scale feedback), completely eliminating TV remote lockups.
  - **TV Sidebar History Fix**: Replaced `router.push` with `router.replace` on tab transitions to prevent remote `BACK` button from looping through historical tab clicks; removed sticky home preferred focus so focus flows naturally to content.
  - **Details Initial Focus**: Initial focus defaults directly to the primary Quick Play / Resume button instead of the floating Back icon in the top-left corner; added visual D-pad focus states to the Season Bulk Download button.
  - **TV Settings Focus**: Added remote D-pad focus support and outlines to Player selection (VLC, MX Player, Just Player, System Chooser), skip duration options (5s, 10s, 15s, 30s), Update Checker, and Clear History.
- **Android Scoped Storage Directory Creation Fix**:
  - Added native `@ReactMethod fun ensureDirectory` in `PlayerLauncherModule.kt` using `File.mkdirs()` directly, eliminating Expo FileSystem's `canWrite()` `IOException` on clean installs where `/storage/emulated/0/Download/CineBox` did not yet exist.
- **Download Byte Resumption & Storage Optimization**:
  - Fixed byte retention in `downloader.ts` by persisting and passing `item.resumeData` to `createDownloadResumable`, allowing paused downloads to resume from existing byte offsets rather than restarting from 0.
  - Implemented deterministic notification ID hashing based on item IDs to prevent series episode notifications from overwriting each other in the Android system shade.
  - Added stale APK cache cleanup in `updater.ts` before downloading updates, preventing storage leaks.
- **Lean Native Bundling & Performance**:
  - Removed dead dependencies (`expo-video`, `react-native-web-webview`, `lucide-react-native`) and deleted obsolete store `usePlayerStore.ts`, stripping unused native ExoPlayer/Media3 overhead.
- **Unit Test Suite**:
  - Introduced fast unit test suite with `bun test` covering season/episode parsing, title sanitization, stream URL encoding, and GreenMotors payload decoding.

---

## [v2.0.5] - 2026-11-02

### 🚀 Highlights
- **TV Series Bulk Queue Downloading**:
  - **Sequential Step-by-Step Queue**: Queue entire TV series seasons with single-concurrency (`1 by 1`) sequential downloading, avoiding bandwidth congestion and server timeouts.
  - **Season Editions Clustering**: Automatically clusters individual episode releases into unified season editions (e.g., 4K REMUX, 4K HDR/DV, 1080p REMUX, 1080p WEB-DL, 1080p HEVC) with per-episode and total estimated size calculation.
  - **Just-In-Time (JIT) Stream Resolution**: Resolves fresh direct Google CDN mirrors right when each episode begins downloading, avoiding link expiration.
- **Background Downloads with CPU WakeLock**:
  - Automatically acquires `PARTIAL_WAKE_LOCK` to keep network and CPU alive at full 13 MB/s+ speeds even when the app is minimized or the screen is locked.
- **Live Android System Notifications**:
  - Real-time ongoing notification in Android status shade displaying progress bar, download speed (MB/s), remaining ETA, and queue count.
  - Dedicated auto-canceling completion notifications upon episode completion.
- **Permanent File Deletion & MediaStore Sync**:
  - Native filesystem removal combined with ContentResolver deletion from `MediaStore.Video`, `MediaStore.Downloads`, and `MediaStore.Files`.
  - Immediate `MediaScannerConnection` refresh so deleted media files vanish from external File Managers (Samsung My Files, Google Files) instantly.
- **Native VLC Intent Playback**:
  - Clean `Intent.ACTION_VIEW` stream handoff matching MovieBox-TUI for native timeline scrubbing and gesture skipping.

---

## [v2.0.1] - 2026-11-02

### 🚀 Highlights
- **10Gbps Google CDN Stream Resolver Fix**:
  - **Lightweight Range Probing**: Swapped heavy full-body `client.get` probes with native lightweight `fetch` sending `Range: bytes=0-10`, eliminating multi-gigabyte memory buffering and timeout failures.
  - **Prioritized Fast Servers**: Promoted `pixel.hubcloud.ist` and 10Gbps server links ahead of dead Cloudflare R2 mirrors (403 Forbidden).
  - **Direct Google CDN Extraction**: Unwraps high-speed `video-downloads.googleusercontent.com` direct video links, unlocking unthrottled 13 MB/s+ download and streaming speeds.
  - **VLC Playback Buffering Fix**: Eliminates constant loading spinner and playback stutter in VLC by preventing fallback to throttled 1 MB/s PixelDrain mirrors.

---

## [v2.0.0] - 2026-11-02

### 🚀 Highlights
- **Background Download Manager & Scoped Storage**:
  - **Resumable Downloads**: Background downloads with pause, resume, cancel, speed throttling, and remaining time calculation.
  - **Public Downloads Directory**: Saves media files directly to `/storage/emulated/0/Download/CineBox/` so files are accessible to external media players and file managers.
  - **Automatic Legacy Migration**: Automatically moves older files downloaded to internal sandboxes into the public `Download/CineBox` folder without user intervention.
  - **Android 13+ Scoped Storage Permissions**: Added runtime permission requests for `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, and `READ_MEDIA_IMAGES` alongside legacy storage permissions.
- **Offline Playback & Seamless Resume**:
  - **Offline Priority in Continue Watching**: Tapping a downloaded movie or episode in Continue Watching instantly launches the local file with saved progress, bypassing network scraping and avoiding offline timeouts.
  - **Offline Corner Badges**: Displays green `[⬇ OFFLINE]` indicators on Continue Watching cards, Movie poster cards, and the Details screen.
  - **Android FileProvider & Content URIs**: Converts file paths to secure `content://` URIs via `FileProvider` to avoid `FileUriExposedException` when handing off files to external players.
  - **VLC Title Overlay Fixes**: Supplies `item_title`, `title`, and `android.intent.extra.TITLE` intent extras so VLC overlay never displays "Unknown".
- **Local Search History**:
  - **Interactive Search Chips**: Recent searches stored locally with quick-tap re-search and individual or bulk deletion.

---

## [v1.1.1] - 2026-10-31

### 🚀 Highlights
- **In-App Package Installer Fix**:
  - **Permission Declaration**: Added `<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES"/>` and Android 11+ `<queries>` package archive filters to prevent Android OS (API 26-35) from silently dropping installer intents.
  - **Persistent Installation Modal**: Fixed premature modal auto-dismissal; replaced with an interactive **"Ready to Install"** state with direct installation retry.
  - **Permission Settings Shortcut**: Added a one-tap shortcut to open Android's **"Install unknown apps"** settings (`android.settings.MANAGE_UNKNOWN_APP_SOURCES`) if installation is blocked.
  - **Local APK Caching**: Added file verification to avoid redundant 65MB re-downloads when an APK was already fetched.

---

## [v1.1.0] - 2026-10-31

### 🚀 Highlights
- **Android TV & Amazon FireStick Support**:
  - **Leanback Launcher Integration**: Added Android TV Leanback launcher intent filter with custom 16:9 widescreen TV banner (`tv_banner.png`).
  - **Universal Multi-ABI Build**: Added 32-bit `armeabi-v7a` alongside 64-bit `arm64-v8a` to ensure single universal APK runs seamlessly on budget TV sticks (Fire TV Stick Lite) and modern phones/TVs.
  - **10-Foot Leanback UI**: Replaced unreachable bottom navigation on TV with a vertical left sidebar (`TVSidebar`) featuring balanced top/bottom D-Pad raycast candidates and auto-focus.
  - **Widescreen Poster Aspect Ratio**: Fixed vertically distorted movie cards across 5 widescreen columns by enforcing a strict 2:3 cinematic poster ratio.
  - **Full Remote D-Pad Navigation & Visual Feedback**: High-contrast glowing focus states (2.5px white border, scale enhancement, glowing shadow) on category pills, genre filters, season tabs, episode chips, and stream release cards.
  - **Low-RAM (1GB) Performance Optimization**: Bypassed heavy YouTube iframe WebView instantiation on TV sticks to prevent memory exhaustion and UI thread freezing.
- **Open Source Licensing & Community Infrastructure**:
  - Dual-licensed project under **Apache 2.0** (`LICENSE-APACHE`) and **MIT** (`LICENSE`).
  - Added structured GitHub Issue templates (`bug_report.md`, `feature_request.md`, `stream_issue.md`, `config.yml`) and `CONTRIBUTING.md`.

---

## [v1.0.1] - 2026-10-31

### 🚀 Highlights
- **VLC Native Engine Migration**: Switched from internal React Native video player to **Native VLC for Android** via intent dispatch (`org.videolan.vlc`). Unlocks hardware-accelerated **4K HDR**, **DTS-HD Master Audio 5.1/7.1**, **Dolby Atmos**, and multi-language audio switching.
- **Federated Media Aggregator**: Multi-source parallel indexing across **4KHDHub**, **HDHub4u**, and **MovieBox** with automatic deduplication, GreenMotors 4-step cipher unpacking, and HubCloud/PixelDrain stream resolving.
- **Preflight Stream Validation**: Active HTTP range probing (`bytes=0-0`) and Cloudflare R2 token verification to eliminate dead mirrors before dispatching to VLC.
- **Over-The-Air (OTA) APK Updates**: Automated in-app GitHub Releases checker with background streaming download and native Android package installation.
- **Chrome Custom Tabs Sponsor Flow**: Sandboxed Monetag sponsor intermissions preventing `intent://` redirect crashes and black screens.
- **Ad-Free Developer Configuration**: Added compile-time flag to bypass ad modals for local and test builds.
- **Privacy & Legal Shields**: Added exhaustive safe harbor documentation (`DISCLAIMER.md`, `PRIVACY_POLICY.md`, and in-app privacy UI) establishing non-hosting intermediary protections and zero telemetry.

### 🐛 Fixes & Improvements
- Fixed CI/CD Android build failures in `.github/workflows/release.yml` by resolving pre-installed runner NDK (`$ANDROID_NDK_ROOT`) via dynamic `-PndkVersion`.
- Tracked native `android/` directory in git without build caches or local wrapper bloat.
- Eliminated redundant `package-lock.json` to standardize exclusively on `bun.lock`.
- Added dynamic version resolution in in-app settings via `expo-constants`.

---

## [v1.0.0] - 2026-10-28

### 🌟 Initial Release
- Initial release of CineBox client for Android built on Expo SDK 58 and React Native 0.88.
- Grid-based cinematic catalog UI with search, filtering, and detail screens.
- Local bookmarking and watch progress tracking powered by `@react-native-async-storage/async-storage`.
- Basic media playback and streaming resolution infrastructure.
