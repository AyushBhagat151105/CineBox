# 🛰️ Federated Media Aggregator & Stream Resolution Engine

Mobile source paths are relative to `apps/mobile/`. Run shell commands from the repository root.

CineBox implements a decentralized, fault-tolerant **Federated Media Aggregator** that decouples catalog ingestion from direct video playback. Instead of relying on a single brittle backend, CineBox federates multiple independent scrapers, bypasses multi-stage obfuscation gates, verifies stream reachability via preflight range probing, and seamlessly cascades across fallback mirrors.

---

## 🏛️ System Architecture

```mermaid
flowchart TD
    UserQuery(["🔍 User Search: 'Interstellar'"])
    
    subgraph Discovery ["1. Dynamic Gateway Router"]
        RouterHosts["🌐 Host Router Pool<br/>suncdn.org • topapii.com • pingora.fyi"]
        Formula["⏱️ Time-Based Seed Calculation<br/>v = 1000000*Y + 10000*M + 100*D + H + 1"]
        ActiveDomain["🛰️ Active Live Origin<br/>Base64 Decode 'data.c' (15m Cache)"]
    end

    subgraph Federation ["2. Concurrent Search & Ingestion"]
        Aggregator["⚡ AggregatorService.searchAll()"]
        HDHub4u["🛰️ HDHub4u Provider<br/>Bollywood & Hollywood Dual Audio"]
        FourKHub["💎 4KHDHub Provider<br/>2160p UHD Remux & Dolby Vision"]
    end

    subgraph Normalization ["3. Deduplication & Metadata Fusion"]
        Normalizer["🧹 Title & Year Normalizer<br/>normalizeTitleKey(title, year)"]
        UnifiedItem["📦 Unified Presentation Model<br/>Merged Posters • Multi-Provider Badges"]
    end

    subgraph Resolution ["4. Multi-Stage Stream Deobfuscation"]
        ReleaseQueue["📋 Release Candidate Queue<br/>Sorted: 2160p ➔ 1080p ➔ 720p"]
        GreenMotors["🔐 GreenMotors 4-Step Cipher<br/>Base64 ➔ Base64 ➔ ROT13 ➔ Base64 ➔ JSON"]
        HubCloud["☁️ HubCloud CDN Bridge<br/>Token Extraction • Form Automation"]
        PixelDrain["⚡ PixelDrain 10Gbps CDN<br/>Direct API Download Translation"]
    end

    subgraph Preflight ["5. Preflight Probe & Fallback Cascade"]
        Probe{"🔍 probeStream()<br/>Is Direct Video & Healthy?"}
        Filter["🛡️ Ad / Interstitial Rejector<br/>Drops HTML, PHP, login gates, phishing"]
        R2Probe["☁️ HTTP Range Probe<br/>GET bytes=0-10 (Detects 206 Seekable & 403)"]
        NextCandidate["⏭️ Fallback to Next Candidate Release"]
        VLCPlay["🎬 Launch Built-in Media3 or External Player"]
    end

    UserQuery --> Aggregator
    Aggregator --> Discovery
    Discovery --> ActiveDomain
    ActiveDomain --> HDHub4u
    Aggregator --> FourKHub
    HDHub4u --> Normalizer
    FourKHub --> Normalizer
    Normalizer --> UnifiedItem
    UnifiedItem --> ReleaseQueue
    ReleaseQueue --> GreenMotors
    ReleaseQueue --> HubCloud
    ReleaseQueue --> PixelDrain
    GreenMotors --> Probe
    HubCloud --> Probe
    PixelDrain --> Probe
    Probe -- "Ad / Interstitial Page" --> Filter --> NextCandidate
    Probe -- "Cloudflare R2" --> R2Probe
    R2Probe -- "200/206 OK" --> VLCPlay
    R2Probe -- "403 Expired" --> NextCandidate
    Probe -- "Direct Stream (.mkv / .mp4)" --> VLCPlay
    NextCandidate --> ReleaseQueue
```

---

### 🖥️ Terminal Flow Diagram

```text
 ╔══════════════════════════════════════════════════════════════════════════════════════════════╗
 ║                              CINEBOX FEDERATED AGGREGATOR                                    ║
 ╚══════════════════════════════════════════════════════════════════════════════════════════════╝
                                                │
                                                ▼ [ User Search Query ]
 ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
 │ 1. DYNAMIC GATEWAY ROUTER (Anti-DMCA Domain Discovery)                                       │
 │    • Probes: suncdn.org/host/, points.topapii.com/host/, dns.pingora.fyi/v2/host             │
 │    • Time-Seed: v = 1000000*Y + 10000*M + 100*D + H + 1                                     │
 │    • Unpacks Base64 payload (data.c) ──► Resolves live origin (e.g. https://new10.hdhub4u.cl)│
 └──────────────────────────────────────┬───────────────────────────────────────────────────────┘
                                        │
                                        ▼
 ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
 │ 2. PARALLEL CONCURRENT HARVESTING                                                            │
 │    Promise.all([                                                                             │
 │      HDHub4uProvider.search("Oppenheimer"),      // Bollywood / Hollywood Dual Audio         │
 │      FourKHdHubProvider.search("Oppenheimer")    // 4K UHD Remux, Dolby Vision, DTS-HD       │
 │    ])                                                                                        │
 └──────────────────────────────────────┬───────────────────────────────────────────────────────┘
                                        │
                                        ▼
 ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
 │ 3. DEDUPLICATION & PRESENTATION FUSION                                                       │
 │    • Normalize key: title.toLowerCase().replace(/[^a-z0-9]/g, '') + "_" + year               │
 │    • Merges duplicate entries into 1 unified card with badges: ['hdhub4u', 'fourkhdhub']     │
 │    • Combines highest resolution posters, ratings, and plot summaries                        │
 └──────────────────────────────────────┬───────────────────────────────────────────────────────┘
                                        │
                                        ▼ [ User Taps "Play" / "Select Stream" ]
 ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
 │ 4. QUALITY-SORTED RELEASE CASCADE                                                            │
 │    Candidate 1: 4K UHD (2160p) Remux • DTS-HD MA 5.1 • 28.4 GB                               │
 │    Candidate 2: 1080p BluRay • Dolby Atmos • 6.2 GB                                          │
 │    Candidate 3: 720p WebRip • AAC 2.0 • 1.4 GB                                               │
 └──────────────────────────────────────┬───────────────────────────────────────────────────────┘
                                        │
                                        ▼
 ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
 │ 5. DEOBFUSCATION & RESOLVER PIPELINE                                                         │
 │    • GreenMotors 4-Step Cipher: Base64 ➔ Base64 ➔ ROT13 ➔ Base64 ➔ JSON ➔ Base64(o)          │
 │    • HubCloud CDN: Automated form submission, token extraction, and stream link extraction   │
 │    • PixelDrain: Translates file locker page to 10Gbps direct API endpoint                   │
 └──────────────────────────────────────┬───────────────────────────────────────────────────────┘
                                        │
                                        ▼
 ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
 │ 6. PRE-FLIGHT VALIDATION & ACTIVE RANGE PROBE                                                │
 │    • Rejects intermediate landing pages (cryptonewz, snvhost, login.php, .html)              │
 │    • Probes direct streams with HTTP Range (Range: bytes=0-10)                               │
 │    • 200/206 OK  ──► Validated stream handed to Built-in Media3 or External Player           │
 │    • 403/404 ERR ──► Automatically discards candidate & falls back to next release in queue  │
 └──────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 🧩 Deep-Dive: Core Subsystems

### 1. Dynamic Anti-DMCA Gateway Discovery (`packages/core/src/providers/hdhub4u/domain.ts`)

Because free streaming indexing domains are subject to frequent ISP DNS poisoning and DMCA domain seizures, CineBox avoids hardcoding static endpoints. Instead, it utilizes an automated host router pool:

```typescript
const ROUTER_HOSTS = [
  'https://h4.suncdn.org/host/',
  'https://points.topapii.com/host/',
  'https://ml.theapii.org/host/',
  'https://dns.pingora.fyi/v2/host',
  'https://cdn.hub4u.cloud/host/',
];
```

#### The Time-Seed Formula
To prevent upstream cache caching and ensure coordinated domain updates with the website's gateway:
```typescript
const d = new Date();
const v =
  1000000 * d.getUTCFullYear() +
  10000 * (d.getUTCMonth() + 1) +
  100 * d.getUTCDate() +
  d.getUTCHours() +
  1;
```
The router endpoint returns a JSON payload containing an encrypted string `data.c`:
1. CineBox decodes the Base64 ciphertext: `decodeBase64(data.c)` ➔ `https://new10.hdhub4u.cl/?utm=mn1`.
2. The URL origin is parsed: `new URL(decoded).origin` ➔ `https://new10.hdhub4u.cl`.
3. The active domain is cached in memory with a **15-minute TTL** (`PROBE_TTL = 15 * 60 * 1000`).

---

### 2. Federated Search & Deduplication Engine (`packages/core/src/providers/aggregator.ts`)

When a user searches for a movie or TV show, queries are broadcast concurrently across all registered providers using `Promise.all`:

```typescript
const searchPromises = Array.from(this.providers.values()).map(async (p) => {
  try {
    return await p.search(query);
  } catch (err) {
    console.warn(`[Aggregator] Provider ${p.name} search failed:`, err);
    return [];
  }
});
```

#### Deduplication & Identity Normalization
Multiple providers often index the exact same film with slight differences in capitalization, punctuation, or regional formatting:
- *Provider A*: `"Dune: Part Two (2024) [Dual Audio] [Hindi + Eng]"`
- *Provider B*: `"Dune Part 2 2024 2160p UHD Remux"`

The aggregator normalizes both titles to a canonical dictionary key:
```typescript
private normalizeTitleKey(title: string, year?: number): string {
  const cleanTitle = title
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
  return `${cleanTitle}_${year || ''}`;
}
```
If two items match the normalized key:
- They are merged into a single `CatalogItem`.
- Their provider IDs are combined into `availableProviders: ['hdhub4u', 'fourkhdhub']`.
- The highest quality poster artwork and description are preserved.

---

### 3. Deobfuscation & Cipher Unpacking (`packages/core/src/providers/hdhub4u/resolver.ts`)

Many file hosts wrap their direct CDN stream URLs behind multi-stage JavaScript obfuscators and ad-shorteners. CineBox includes native decryptors to unpack these payloads on the client without opening ad redirects:

#### GreenMotors 4-Step Cipher Unpacker
GreenMotors wraps stream endpoints in nested layers of Base64 and ROT13 substitutions:
```text
Raw Payload ➔ Base64 Decode ➔ Base64 Decode ➔ ROT13 Decrypt ➔ Base64 Decode ➔ JSON.parse() ➔ Base64 Decode (json.o) ➔ Direct CDN URL
```

Implementation:
```typescript
function rot13(str: string): string {
  return str.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

export function decodeGreenmotorsPayload(payload: string): string | null {
  const s1 = decodeBase64(payload);
  const s2 = decodeBase64(s1);
  const s3 = rot13(s2);
  const s4 = decodeBase64(s3);
  const json = JSON.parse(s4);
  if (json && json.o) {
    const target = decodeBase64(json.o);
    return target.startsWith('http') ? target : null;
  }
  return null;
}
```

#### HubCloud Token & Form Automation
1. CineBox issues an HTTP request to the HubCloud file link.
2. Extracts hidden anti-bot form tokens (`_token`, `time`, `action`).
3. Sends an automated form POST to simulate the user clicking "Generate Download Link".
4. Parses the resulting HTML with `node-html-parser` to extract the high-speed CDN endpoint.

#### PixelDrain 10Gbps Direct Resolver
PixelDrain URLs (`https://pixeldrain.com/u/{id}`) require transformation into direct streaming endpoints with user-agent headers:
```typescript
const directUrl = `https://pixeldrain.com/api/file/${fileId}?download`;
```

---

### 4. Intelligent Preflight Validation & Fallback Queue (`probeStream`)

A major flaw in traditional streaming apps is attempting to play dead links, expired presigned tokens, or interstitial landing pages, resulting in black screens or endless spinners in the video player.

CineBox implements an active **Pre-flight Probe** before launching playback:

#### 1. Blacklist Interstitial & Phishing Landing Pages
Rejects ad networks, URL shorteners, and fake login gates immediately without making outbound network requests:
```typescript
if (
  lower.includes('cryptonewz.online') ||
  lower.includes('snvhost.com') ||
  lower.includes('greenmotors.') ||
  lower.includes('login.php') ||
  lower.endsWith('.html') ||
  lower.endsWith('.php')
) {
  return { isHealthy: false, isSeekable: false, status: 0 };
}
```

#### 2. Range Seekability & Dead-Token Detection
Sends a lightweight aborted `fetch` range probe (`Range: bytes=0-10` with a `3.5s` timeout) to detect `206 Partial Content` / `content-range` support while discarding expired `403` / `404` URLs and non-timeout network failures:
```typescript
const probeRes = await fetch(url, {
  method: 'GET',
  headers: { 'User-Agent': BROWSER_UA, Range: 'bytes=0-10', ...(headers || {}) },
  signal: controller.signal,
});
```

#### 3. Seamless Auto-Fallback Cascade (`resolveWithFallback`)
When a user requests playback:
1. Releases are prioritized by quality preference and resolution tier.
2. The Aggregator attempts Candidate 1:
   - Resolves stream link.
   - Runs `probeStream()`.
   - If healthy & seekable ➔ Starts playback in Built-in Media3 or the selected External Player! 🎬
3. If Candidate 1 fails (403 expired, broken server, or bad redirect):
   - Logs a warning and advances to Candidate 2 without user intervention.
   - Repeats down the queue until a verified, working stream plays.

---

## 📊 Provider Capability Comparison Matrix

| Feature | HDHub4u | 4KHDHub | DudeFilms | ZoroTV (Anime) |
| :--- | :---: | :---: | :---: | :---: |
| **Primary Focus** | Bollywood, South Hindi Dubbed, Hollywood | 4K UHD, HDR10+, Dolby Vision Remuxes | Gujarati Cinema | Anime (Sub, Eng Dub, hybrid Hindi merge) |
| **Max Resolution** | 1080p FHD | **2160p (4K UHD)** | 1080p FHD | 1080p Adaptive HLS |
| **Multichannel Audio** | 5.1 Dolby Digital Plus | **DTS-HD MA 7.1 / Dolby Atmos** | Stereo / 5.1 | Japanese Sub, Eng Dub (+ Hindi MKV merge) |
| **Domain Resilience** | Active Dynamic Gateway Router | Mirror-Aware Domain Config | `dudefilms.to` Gateway Resolver | AniList metadata + dynamic `e1-player.min.js` crypto |
| **Authentication** | None (HTML Scraper) | None (HTML Scraper) | None (HTML Scraper) | None (AniList GraphQL + MegaPlay) |
| **Resolvers Supported** | HubCloud, PixelDrain, GDrive | Fast Cloudflare R2, PixelDrain, 10Gbps CDN | GDFlix Instant DL | MegaPlay HLS + `.vtt` subs + OP/ED timestamps |
| **Preflight Probing** | Range `bytes=1-1` Validation | Range `bytes=1-1` & Token Verification | Range `bytes=1-1` Validation | HLS `.m3u8` / `mpegurl` probe |
| **Offline Download** | Yes (progressive file) | Yes (progressive file) | Yes (progressive file) | Streaming only for HLS (Hindi MKV downloadable) |

---

## 🛠️ Testing the Aggregator Locally

You can test upstream scrapers, domain discovery, and stream resolvers from the command line:

```bash
bun run --cwd apps/mobile scripts/test_providers.ts
```

This script queries active gateway endpoints, resolves candidate releases, runs preflight verification, and logs latency and status codes directly to the terminal.
