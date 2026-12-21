# CineBox Mobile UI/UX Revamp (Luminous Circuit Theater Edition)

Mobile source paths are relative to `apps/mobile/`. Run shell commands from the repository root.

> **Design Source of Truth**: [`docs/design.md`](./design.md) — **Luminous Circuit Theater** (`#05060f` midnight canvas, `#d8ecf8 → #98c0ef` frost headings, `36px` glowing capsules, ruled eyebrows, cool upper-rim glass cards, orthogonal circuit hairlines).  
> **Scope**: Mobile-first (`390px` portrait + landscape 60fps player) mapped directly to `app/` and `src/`.  
> **Status**: Blueprint draft for review — **no `.tsx` files edited yet**.

---

## 0. Color, Surface & Typography Tokens (`src/constants/theme.ts`)

| Role | Token | Value | Mobile Usage |
|---|---|---|---|
| Canvas | `canvas` | `#05060f` | Continuous app background (`_layout.tsx` + all screens) |
| Feature Tile | `tile` | `#070811` (`rgba(186,214,247,0.01)`) | Poster cards, mirror rows, inactive tiles |
| Luminous Glass | `glass` | `#090a14` (`rgba(186,207,247,0.02)`) | Bottom sheets, modals, KPI cards (`1px` top upper rim) |
| Blue Wash / Active | `wash` | `#10121d` (`rgba(186,214,247,0.06)`) | **Glowing Capsule** pills (`Play`, active filters, tab bar pill) |
| Hairline Edge | `edge` | `#1b1e2a` (`rgba(186,207,247,0.12)`) | `1px` structural borders + circuit divider lines |
| Cool Upper Rim | `upperRim` | `rgba(216,236,248,0.20)` | Top border highlight on glass panels & capsules (no heavy drop shadows) |
| Frost Headings | `headingLight → headingBlue` | `#d8ecf8 → #98c0ef` | Hero title, section titles, sheet titles (with faint cool glow) |
| Ice Action Ink | `actionInk` | `#d1e4fa` | Capsule text labels & compact `14px`–`16px` action icons |
| Periwinkle Glint | `buttonGlow` | `#c2ccff` | Active focus perimeter, active scrubber dot, focused card ring |
| Body / Muted | `quote / body / muted` | `#c7d3ea` / `#9da7ba` / `#81899b` | Metadata, synopsis, muted subtitles, ruled eyebrow labels |
| Demo / Player Highlight | `demoPurple` | `#663af3` | Player scrubber fill / active buffered track highlight only (never on nav) |

**Fonts (`design.md` Rule)**:
- Display / Sheet / Section headings: **`Manrope`** (fallback for `aeonikPro`, weight `500`, normal tracking).
- Labels / Capsules / Body: **`Inter`** (fallback for `Untitled Sans`, weight `400`, `-0.01em` only on hero subtitle, `tabular-nums` for timers & GB).

**Strict Rules Applied**:
- **Zero opaque red billboards or heavy glow shadows**: Replace red blocks with **36px Glowing Capsules** (`#10121d` fill, `rgba(186,215,247,0.16)` border, `#d1e4fa` ink, `#c2ccff` perimeter highlight).
- **Ruled Eyebrows**: Section dividers use sentence-case muted text flanked by fading `1px` hairlines (`─── Continue watching ───`), never uppercase pill boxes.

---

## 1. Point A — Mobile Shell & Bottom Tab Bar (`app/(tabs)/_layout.tsx`)

```
MOBILE STACK FLOW
(tabs) Root (#05060f)
 ├── Home (index.tsx) ────▶ Details (/details) ──▶ Player (/player, Landscape)
 ├── Search (search.tsx) ─▶ Details (/details) ──▶ Player (/player)
 ├── Vault (downloads + watchlist) ───────────────▶ Player (/player)
 └── Settings (settings.tsx) ─▶ Privacy (/privacy)

TRANSLUCENT LUMINOUS TAB BAR (64px + safe bottom inset, #070811, 1px top #1b1e2a)
┌─────────────────────────────────────────────┐
│   [🎬]        [🔍]        [⬇]        [⚙]    │
│   Home       Search      Vault     Settings │
│  (glint)                                    │  <- Active tab: #10121d capsule + #c2ccff glint
└─────────────────────────────────────────────┘
```

---

## 2. Point B — Home / Discover (`app/(tabs)/index.tsx`)

**UX & Data Upgrades**:
- Replaces current cluttered 5-band top fold with the **Spotlit Product Fan** hero: centered front movie card framed inside subtle orthogonal circuit hairlines (`1px #1b1e2a` + corner registration dots) with adjacent left/right poster peeks receding into `#05060f`.
- **Latest & Hot Drops** (`provider-only` fix): Replaces duplicate `trending`/`all` queries with dynamic `String(new Date().getFullYear())` queries, honors selected `genre`, and ranks multi-provider matches (`availableProviders.length > 1`) + highest rating first.

```
PORTRAIT PHONE (390px) · #05060f CANVAS
┌───────────────────────────────────────────┐
│  •─────── CINEBOX ────────•          [⚙]  │  <- Sparse top utility row + corner dot
│    (All)   (Movies)   (Series)            │  <- 36px Glowing Capsules (#10121d wash)
├───────────────────────────────────────────┤
│     · ─ ─ ─ ┬ ─ ─ ─ ─ ─ ─ ─ ┬ ─ ─ ─ ·     │  <- Subtle circuit construction lattice
│   ┌───┐ ┌───────────────────────┐ ┌───┐   │
│   │P  │ │   SPOTLIGHT POSTER    │ │  P│   │  <- 3-panel Spotlit Fan (center frontmost,
│   │e  │ │  (cool overhead glow  │ │  e│   │     side posters tilted/dimmed into dark)
│   │e  │ │   + #05060f bottom    │ │  e│   │
│   │k  │ │   fade scrim)         │ │  k│   │
│   │   │ │                       │ │   │   │
│   └───┘ │  Dune: Part Two       │ └───┘   │  <- #d8ecf8 → #98c0ef Manrope 500 title
│         │  2024 · 4K · Hindi/En │         │  <- #9da7ba cool body gray (-0.01em)
│         └───────────────────────┘         │
│       ( ▶ Play )       ( + Vault )        │  <- 36px Glowing Capsules (#d1e4fa ink)
│                                           │
│  ───────── Continue watching ──────────   │  <- Ruled Eyebrow (sentence case, fading)
│  ┌──────────────────┐ ┌──────────────────┐│
│  │ [Frame]      58% │ │ [Frame]      35% ││  <- #070811 tile, upper rim 1px #1b1e2a
│  │ ███████░░░░░░░░░ │ │ ████░░░░░░░░░░░░ ││  <- Periwinkle #c2ccff scaleX bar
│  │ Dune: Part Two   │ │ Tokyo Nocturne   ││
│  │ 1h 09m remaining │ │ S02 E04 · 22m    ││
│  └──────────────────┘ └──────────────────┘│
│                                           │
│  ────────── Latest & hot drops ─────────  │  <- Multi-provider + current-year ranked
│  ┌───────────┐ ┌───────────┐ ┌───────────┐│
│  │      [4K] │ │    [1080] │ │      [4K] ││  <- Max 1 frosted mini pill (#10121d)
│  │           │ │           │ │           ││
│  └───────────┘ └───────────┘ └───────────┘│
│   Oppenheimer   Arrival       Metropolis  │
└───────────────────────────────────────────┘
```

---

## 3. Point C — Search & Filter Hub (`app/(tabs)/search.tsx`)

- **Luminous Glass search capsule** (`#090a14`, top hairline `rgba(216,236,248,0.2)`, `#c2ccff` glint when focused).
- Wires **`Type`** (`All / Movies / Series`) + **`Genre`** pills cleanly in thumb zone.
- Clean 3-column `#070811` poster grid with `16px` radius and 1 quality pill max.

```
PORTRAIT PHONE (390px)
┌───────────────────────────────────────────┐
│ ┌───────────────────────────────────────┐ │
│ │ 🔍  Search titles, directors, dubs [×]│ │  <- #090a14 glass bar, #c2ccff focus edge
│ └───────────────────────────────────────┘ │
│  (All)  (Movies)  (Series)                │  <- Glowing Capsules (36px height)
│  (All genres) (Sci-Fi) (Action) (Anime)   │
│                                           │
│  ────────── Recent queries ─────────────  │  <- Ruled Eyebrow
│  (4K Dual Audio)  (Villeneuve)  (Hindi)   │  <- #10121d pills
│                                           │
│  ────────── Matching releases ──────────  │
│  ┌───────────┐ ┌───────────┐ ┌───────────┐│
│  │      [4K] │ │    [1080] │ │      [4K] ││  <- 16px rounded Feature Glass tiles
│  │           │ │           │ │           ││
│  └───────────┘ └───────────┘ └───────────┘│
│   Dune Pt 2     Arrival       Blade Run.  │
│   2024 · 2h46m  2016 · 1h56m  2017 · 2h44m│
└───────────────────────────────────────────┘
```

---

## 4. Point D — Title Details & Sources (`app/details.tsx`)

**Key UX Fixes**:
- Compact `200px` backdrop/trailer frame keeps **Frost Title + Wired `Director / Stars / Dubs` + Glowing `▶ Play` & `↓ Save` capsules** inside the first fold on `390px` phones.
- Sources sit inside clean **`#090a14` Luminous Glass cards** with bright upper rim & corner dot ticks — zero stacked "badge soup".

```
PORTRAIT PHONE (390px)
┌───────────────────────────────────────────┐
│ ( ← )                          (🔖)  ( ↗ )│  <- 36px Glowing Capsule buttons
│ ┌───────────────────────────────────────┐ │
│ │       COMPACT TRAILER FRAME (200px)   │ │
│ │           ( ▶ Watch trailer )         │ │
│ └───────────────────────────────────────┘ │
│                                           │
│  Dune: Part Two                           │  <- #d8ecf8 → #98c0ef Manrope 500
│  2024 · 2h 46m · Sci-Fi / Drama           │  <- #9da7ba
│  Dir: Denis Villeneuve · Stars: Chalamet  │  <- Previously unrendered metadata wired
│  Audio: Hindi · English · Tamil           │
│                                           │
│  ( ▶ Play 4K Ready )      ( ↓ Save File ) │  <- Dual Glowing Capsules (#d1e4fa ink)
│                                           │
│  "Paul Atreides unites with Chani..." ›   │  <- 2 lines clamped, tap to expand
│                                           │
│  ───────── Sources & mirrors ───────────  │  <- Ruled Eyebrow
│  (Season 1) (Season 2)       (↓ Season 2) │
│  (All)  (4K)  (1080p)  (720p)             │
│                                           │
│  ┌─────────────────────────────────────┐  │
│  │· 2160p IMAX Hybrid · Atmos 7.1     ·│  │  <- Luminous Glass (#090a14 + top rim)
│  │  9.8 GB · 4KHDHub · Dual Audio      │  │     tiny corner registration dots
│  │                      (▶ Play) ( ↓ ) │  │
│  └─────────────────────────────────────┘  │
│  ┌─────────────────────────────────────┐  │
│  │· 1080p HEVC · AAC 5.1              ·│  │
│  │  3.1 GB · HDHub4u · Direct HTTP 206 │  │
│  └─────────────────────────────────────┘  │
└───────────────────────────────────────────┘
```

---

## 5. Point E — 60fps Landscape Player (`app/player.tsx`)

**Key Engine & Design Integration**:
- Built around `CineBoxPlayerView` (`SurfaceView` + Jellyfin FFmpeg).
- Uses **`#663af3` (`--color-demo-purple`) + `#c2ccff` glint** strictly inside the **instrument HUD scrubber** (`scaleX` GPU track + buffered track) per `design.md` ("saturated color confined to product demonstrations").
- Edge worklet swipes (Left = Brightness meter, Right = Volume meter) use translucent `#090a14` glass rails.

```
LANDSCAPE MOBILE FULLSCREEN PLAYER (#05060f letterbox)
┌─────────────────────────────────────────────────────────────────────────┐
│ (←) Dune: Part Two · 4K HEVC (FFmpeg EAC-3)           (🔒Lock) (Fit16:9)│
│                                                                         │
│  ┌─┐                                                               ┌─┐  │
│  │☀│                                                               │🔊│  │
│  │█│  (Left drag:     ( -10s )     ( ⏸ )     ( +10s )  Right drag: │█│  │
│  │░│   Brightness)                                         Volume) │█│  │
│  └─┘                                                               └─┘  │
│                                                                         │
│                  ┌──────────────────────────────────┐                   │
│                  │ Power over spice is power all.   │  <- #090a14 glass │
│                  └──────────────────────────────────┘     +#d8ecf8 text │
│                            ( 00:56:14 )                                 │
│  00:56:14 ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓●─────────────────────────── 02:46:00   │
│           (#663af3 demo highlight + #c2ccff thumb glint · scaleX GPU)   │
│                                                                         │
│  (🎧 Audio: Hindi 5.1)  (💬 Subtitles)  (⚡ Mirrors 5)  (1.0x Speed)    │
└─────────────────────────────────────────────────────────────────────────┘

TRACK & MIRROR GLASS SHEET (Luminous Glass #090a14, 28px corner radius)
┌──────────────────────────────┐
│· Audio tracks (FFmpeg)   [×]·│
├──────────────────────────────┤
│ [✓ Hindi · EAC-3 5.1]       │  <- #10121d wash + #c2ccff glint border
│   English · TrueHD 7.1       │
│   English · Commentary 2.0   │
│   (+ Load Local .SRT File)   │  <- Subtitles tab
└──────────────────────────────┘
```

---

## 6. Point F — Vault: Offline & Watchlist (`app/(tabs)/downloads.tsx`, `favorites.tsx`)

- **Instrument-style Storage Panel**: 2x2 connected schematic grid with corner registration dots showing `Vault used`, `Phone free`, `Active speed`, `Verified offline` (`tabular-nums`).
- **GPU `scaleX` progress track**: `#c2ccff` (active), `#3FC07A` (completed), `#F2637B` (expired/retry).

```
PORTRAIT PHONE (390px)
┌───────────────────────────────────────────┐
│ Vault                            (Manage) │
├─────────────────────┬─────────────────────┤
│· Vault used        ·│· Phone free        ·│  <- Connected circuit schematic grid
│  20.7 GB            │  114.2 GB           │     #070811 + #1b1e2a hairlines
├─────────────────────┼─────────────────────┤
│· Active queue      ·│· Ready offline     ·│
│  2 · 14.2 MB/s      │  2 files verified   │
└─────────────────────┴─────────────────────┘
  (All 6)   (Offline 2)   (Queue 3)   (Saved)

  ───────── Active & saved files ──────────   <- Ruled Eyebrow
┌───────────────────────────────────────────┐
│· [Thumb] Dune: Part Two       [Completed]·│
│          2160p · 9.8 GB · 4KHDHub         │
│          ██████████████████████████ 100%  │  <- GPU scaleX
│                        ( ▶ Play )  ( 🗑 ) │  <- Glowing Capsules
└───────────────────────────────────────────┘
┌───────────────────────────────────────────┐
│· [Thumb] Tokyo Nocturne S2E4    [64% · ↓]·│
│          2.3/3.6 GB · 14.2 MB/s · 01:34   │
│          █████████████████░░░░░░░░░       │  <- #c2ccff glint fill
│                         ( ⏸ Pause ) ( × ) │
└───────────────────────────────────────────┘
```

---

## 7. Point G — Settings & Glass Sheets (`app/(tabs)/settings.tsx`, Modals)

- **Settings**: Circuit-grouped `#090a14` glass cards with **Glowing Capsule selectors**:
  - `Playback engine`: Default player (`CineBox 60fps | Ask | VLC | MX | mpv`), Preferred Audio, **Preferred Stream Quality** (`Auto | 4K | 1080p | 720p` wired!).
  - `Gestures & network`: Seek step (`5s | 10s | 15s | 30s`), Edge swipes `[ON]`, Silent auto-failover `[ON]`.
  - `Gateways & OTA`: HDHub4u gateway status + `(Re-probe)`, OTA Updates, Clear Watch History, Privacy (`app/privacy.tsx`).
- **4 Unified Glass Bottom Sheets** (`28px` top corner radius, `#090a14` fill, cool upper rim highlight `rgba(216,236,248,0.2)`, RNGH swipe-to-dismiss — replaces system `Alert.alert`):
  1. `DownloadConfirmModal.tsx` — File size vs phone free schematic + `(Save to Vault)` capsule.
  2. `SeasonDownloadModal.tsx` — Checklist + `(Select all)` + total GB calculation + `(Queue batch)`.
  3. `RewardedAdModal.tsx` — Single clean glass sheet with countdown progress glint (no chained modals).
  4. `UpdateModal.tsx` — Release version in `#d8ecf8 → #98c0ef` gradient + changelog + `scaleX` APK downloader.

---

## 8. Point Z — Motion & Mobile Performance Contract (`reanimated` 4.7 + `RNGH v3`)

- **Glass Panel Easing**: `cubic-bezier(0.6, 0.6, 0, 1)` (`450ms` for sheets/drawers; `220ms` crisp cubic-out for quick HUD toggle).
- **UI-Thread Progress Bars**: Every download row and `PlayerSeekBar.tsx` uses `transform: [{ scaleX }]` (`transformOrigin: 'left'`) — zero JS-thread width jumps.
- **No Dropped Frames**: Zero heavy exterior `shadowRadius` or stacked `BlurView` inside scroll lists; light comes from **`1px` upper-rim inset lines (`#1b1e2a` / `rgba(216,236,248,0.2)`)**.
- **6-Item Stagger Cap**: Entry animations only run on the top 6 items; scrolling past 100+ search items stays locked at 60fps.
