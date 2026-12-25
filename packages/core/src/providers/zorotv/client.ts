import CryptoJS from 'crypto-js';
import { parse } from 'node-html-parser';
import { MediaProvider } from '../base';
import {
  aniListMediaToCatalogItem,
  buildAnimeSeasons,
  fetchAniListById,
  fetchAniListFeed,
  getAnimeArcsEntry,
  getPreferredAnimeTitle,
  searchAniList,
  stripAniListHtml,
  type AniListMedia,
} from '../../services/anime';
import { decodeBase64 } from '../../utils/base64';
import { cleanDisplayTitle } from '../../utils/title';
import type {
  CatalogItem,
  MediaDetails,
  PlaybackSource,
  Release,
  SkipInterval,
  SubtitleOption,
} from '../../types/models';

const ZOROTV_BASE = 'https://zorotv.com.in';
const MEGAPLAY_BASE = 'https://megaplay.buzz';
const MEGAPLAY_PLAYER_JS = `${MEGAPLAY_BASE}/lib/e1-player.min.js`;
const BROWSER_UA =
  'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const CONFIG_TTL_MS = 30 * 60_000;
const REQUEST_TIMEOUT_MS = 12_000;

export interface MegaPlayCryptoConfig {
  encKey: string;
  encIv: string;
  tokenSecret: string;
  tokenTtlSec: number;
}

export interface ZoroEpisodeLink {
  number: number;
  url: string;
}

export interface ZoroServerOption {
  label: string;
  type: 'sub' | 'dub';
  epId: string;
  embedUrl: string;
}

let cachedCryptoConfig: { fetchedAt: number; config: MegaPlayCryptoConfig } | null = null;
const slugCache = new Map<number, string>();
const episodeMapCache = new Map<string, Map<number, string>>();

function toPaddedWordArray(str: string, byteLen: number): CryptoJS.lib.WordArray {
  const utf8Hex = CryptoJS.enc.Utf8.parse(str).toString(CryptoJS.enc.Hex);
  const targetHexLen = byteLen * 2;
  const padded = utf8Hex.slice(0, targetHexLen).padEnd(targetHexLen, '0');
  return CryptoJS.enc.Hex.parse(padded);
}

function toBase64Url(wordArray: CryptoJS.lib.WordArray): string {
  return wordArray
    .toString(CryptoJS.enc.Base64)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): string {
  const norm = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4;
  return pad ? norm + '='.repeat(4 - pad) : norm;
}

export function parseMegaPlayCryptoConfig(jsText: string): MegaPlayCryptoConfig | null {
  const encKey = jsText.match(/SOURCE_ENC_KEY\s*=\s*"([^"]+)"/)?.[1];
  const encIv = jsText.match(/SOURCE_ENC_IV\s*=\s*"([^"]+)"/)?.[1];
  const tokenSecret = jsText.match(/CDN_TOKEN_SECRET\s*=\s*"([^"]+)"/)?.[1];
  const ttlRaw = jsText.match(/CDN_TOKEN_TTL_SEC\s*=\s*(\d+)/)?.[1];
  if (!encKey || !encIv || !tokenSecret) return null;
  const parsedTtl = ttlRaw ? Number.parseInt(ttlRaw, 10) : 90;
  return {
    encKey,
    encIv,
    tokenSecret,
    tokenTtlSec: Number.isFinite(parsedTtl) && parsedTtl > 0 ? parsedTtl : 90,
  };
}

export function decryptMegaPlayEnc(enc: string, config: MegaPlayCryptoConfig): { file: string } | null {
  try {
    const key = toPaddedWordArray(config.encKey, 32);
    const iv = toPaddedWordArray(config.encIv, 16);
    const ciphertext = CryptoJS.enc.Base64.parse(fromBase64Url(enc.trim()));
    const cipherParams = CryptoJS.lib.CipherParams.create({ ciphertext });
    const decrypted = CryptoJS.AES.decrypt(cipherParams, key, {
      iv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    });
    const text = decrypted.toString(CryptoJS.enc.Utf8);
    if (!text) return null;
    const parsed = JSON.parse(text) as { file?: unknown };
    return typeof parsed?.file === 'string' && parsed.file.startsWith('http')
      ? { file: parsed.file }
      : null;
  } catch {
    return null;
  }
}

export function signMegaPlayStreamUrl(
  rawFile: string,
  audioType: 'sub' | 'dub',
  config: MegaPlayCryptoConfig,
  nowSec = Math.floor(Date.now() / 1000)
): string {
  let url = rawFile;
  if (/\/master\.m3u8(?:\?|$)/i.test(url) && !/[?&]t=/.test(url)) {
    url += `${url.includes('?') ? '&' : '?'}t=${audioType}`;
  }
  const pathMatch = url.match(/\/([a-f0-9]{32})\/([a-f0-9]{32})\//i);
  if (!pathMatch || !config.tokenSecret) return url;
  const pathKey = `${pathMatch[1].toLowerCase()}/${pathMatch[2].toLowerCase()}`;
  const payload = `${nowSec + config.tokenTtlSec}|${pathKey}`;
  const payloadWA = CryptoJS.enc.Utf8.parse(payload);
  const sigWA = CryptoJS.HmacSHA256(payload, config.tokenSecret);
  const token = `${toBase64Url(payloadWA)}.${toBase64Url(sigWA)}`;
  return `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
}

async function fetchText(url: string, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<string> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA, ...headers },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function getMegaPlayCryptoConfig(forceRefresh = false, signal?: AbortSignal): Promise<MegaPlayCryptoConfig> {
  if (!forceRefresh && cachedCryptoConfig && Date.now() - cachedCryptoConfig.fetchedAt < CONFIG_TTL_MS) {
    return cachedCryptoConfig.config;
  }
  const js = await fetchText(MEGAPLAY_PLAYER_JS, { Referer: `${MEGAPLAY_BASE}/` }, signal);
  const config = parseMegaPlayCryptoConfig(js);
  if (!config) throw new Error('Could not parse MegaPlay stream config');
  cachedCryptoConfig = { fetchedAt: Date.now(), config };
  return config;
}

function normalizeMatchText(raw: string): string {
  return cleanDisplayTitle(raw)
    .toLowerCase()
    .replace(/\b(?:tv|series|the|anime|shippuuden)\b/g, (m) => (m === 'shippuuden' ? 'shippuden' : ' '))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function scoreZoroSearchCandidate(
  candidateTitle: string,
  candidateSlug: string,
  expectedTitles: string[],
  format?: string | null
): number {
  const edition = candidateTitle.match(/\b(?:19|20)\d{2}\b/)?.[0];
  const years = expectedTitles.join(' ').match(/\b(?:19|20)\d{2}\b/g);
  if (edition && years && !years.includes(edition)) return 0;
  const candNorm = normalizeMatchText(candidateTitle);
  const slugNorm = normalizeMatchText(candidateSlug.replace(/-/g, ' '));
  let best = 0;
  for (const expected of expectedTitles) {
    const expNorm = normalizeMatchText(expected);
    if (!expNorm) continue;
    let score = 0;
    if (candNorm === expNorm || slugNorm === expNorm) score = 120;
    else if (candNorm.includes(expNorm) || expNorm.includes(candNorm)) score = 70;
    else {
      const ew = expNorm.split(/\s+/).filter(Boolean);
      const cw = new Set(candNorm.split(/\s+/).filter(Boolean));
      const hits = ew.filter((w) => cw.has(w)).length;
      if (ew.length > 0 && hits > 0) score = Math.round((hits / new Set([...ew, ...cw]).size) * 60);
    }
    if (score > best) best = score;
  }
  if (best === 0) return 0;

  const isTv = format !== 'MOVIE' && format !== 'OVA' && format !== 'SPECIAL';
  if (isTv && /\b(?:movie|film|ova|special|recap|spin off|chronicle)\b/i.test(candidateTitle)) {
    return 0;
  }
  if (best > 0 && /\b(?:season 2|2nd season|part 2|cour 2)\b/i.test(candidateTitle)) {
    const expectsS2 = expectedTitles.some((t) => /\b(?:season 2|2nd season|2|part 2|ii)\b/i.test(t));
    if (!expectsS2) best -= 35;
  }
  return best;
}

export function parseZoroSearchResults(html: string): { title: string; slug: string; url: string }[] {
  const root = parse(html);
  const seen = new Set<string>();
  const results: { title: string; slug: string; url: string }[] = [];
  for (const a of root.querySelectorAll('a[href*="/anime/"]')) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/\/anime\/([^/?#]+)\/?$/);
    if (!m) continue;
    const slug = m[1];
    if (seen.has(slug)) continue;
    const title = (a.getAttribute('title') || a.textContent || '').trim();
    if (!title) continue;
    seen.add(slug);
    results.push({ title, slug, url: href.startsWith('http') ? href : `${ZOROTV_BASE}/anime/${slug}/` });
  }
  return results;
}

export function parseZoroEpisodeList(html: string): ZoroEpisodeLink[] {
  const map = new Map<number, string>();
  const re = /<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*class="[^"]*\bep-item\b[^"]*"[^>]*data-number="(\d+(?:\.\d+)?)"/gi;
  for (const m of html.matchAll(re)) {
    const num = Number.parseFloat(m[2]);
    if (Number.isFinite(num) && Number.isInteger(num) && num > 0 && !map.has(num)) {
      map.set(num, m[1]);
    }
  }
  if (map.size === 0) {
    const fallbackRe = /href="(https?:\/\/[^"]*-episode-(\d+)\/?)"/gi;
    for (const m of html.matchAll(fallbackRe)) {
      const num = Number.parseInt(m[2], 10);
      if (Number.isFinite(num) && num > 0 && !map.has(num)) {
        map.set(num, m[1]);
      }
    }
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([number, url]) => ({ number, url }));
}

export function parseZoroEpisodeServers(html: string): ZoroServerOption[] {
  const options: ZoroServerOption[] = [];
  const seen = new Set<string>();
  const pushOption = (rawType: string, epId: string, label: string) => {
    const type: 'sub' | 'dub' = rawType.toLowerCase() === 'dub' ? 'dub' : 'sub';
    const key = `${type}:${epId}`;
    if (!epId || seen.has(key)) return;
    seen.add(key);
    options.push({
      label,
      type,
      epId,
      embedUrl: `${MEGAPLAY_BASE}/stream/s-2/${epId}/${type}`,
    });
  };

  for (const m of html.matchAll(/class="wn-btn[^"]*"[^>]*data-hash="([^"]+)"[^>]*>([^<]+)</gi)) {
    try {
      const decoded = decodeBase64(m[1]);
      const epMatch = decoded.match(/[?&]ep=(\d+)/i);
      const typeMatch = decoded.match(/[?&]type=(sub|dub)/i);
      if (!epMatch) continue;
      const labelText = m[2].trim();
      const inferredType = typeMatch?.[1] || (/dub/i.test(labelText) ? 'dub' : 'sub');
      pushOption(inferredType, epMatch[1], labelText || (inferredType === 'dub' ? 'HD-DUB' : 'HD-SUB'));
    } catch {}
  }

  const iframeMatch = html.match(/gogo-player\.php\?ep=(\d+)(?:&amp;|&)type=(sub|dub)/i);
  if (iframeMatch) {
    const epId = iframeMatch[1];
    const type = iframeMatch[2].toLowerCase() as 'sub' | 'dub';
    pushOption(type, epId, type === 'dub' ? 'HD-DUB' : 'HD-SUB');
    if (!options.some((o) => o.type === 'dub')) {
      pushOption('dub', epId, 'HD-DUB');
    }
  }

  return options;
}

const LIVE_ACTION_MARKER_RE = /\b(?:live[- ]action|netflix series|nf series)\b/i;

function parseYear(raw?: string | number | null): number | null {
  if (raw == null) return null;
  const match = String(raw).match(/\b((?:19|20)\d{2})\b/);
  return match ? Number.parseInt(match[1], 10) : null;
}

export function matchHindiAnimePost(
  postTitle: string,
  expectedTitles: string[],
  options?: { expectedYear?: number | null; candidateYear?: string | number | null }
): boolean {
  if (LIVE_ACTION_MARKER_RE.test(postTitle)) return false;
  const expectedYear = parseYear(options?.expectedYear);
  const candidateYear = parseYear(options?.candidateYear ?? postTitle);
  if (expectedYear !== null && candidateYear !== null && Math.abs(candidateYear - expectedYear) > 1) {
    return false;
  }
  const cleanPost = normalizeMatchText(postTitle);
  if (!cleanPost) return false;
  return expectedTitles.some((t) => {
    const cleanExp = normalizeMatchText(t);
    if (!cleanExp) return false;
    if (cleanPost.includes(cleanExp)) return true;
    const words = cleanExp.split(/\s+/).filter((w) => w.length > 1);
    if (words.length === 0) return false;
    const hits = words.filter((w) => cleanPost.includes(w)).length;
    return hits === words.length;
  });
}

function parseAniListId(rawId: string): number | null {
  const m = /^al:(\d+)$/.exec(rawId);
  return m ? Number.parseInt(m[1], 10) : null;
}

function parseSkipInterval(raw: unknown): SkipInterval | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as { start?: unknown; end?: unknown };
  const start = Number(obj.start);
  const end = Number(obj.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end <= 0) return undefined;
  return { start, end };
}

export class ZorotvProvider implements MediaProvider {
  id = 'zorotv' as const;
  name = 'ZoroTV';
  supportsSearch = true;
  supportsBollywood = false;

  private getHindiProviders: () => MediaProvider[];

  constructor(getHindiProviders: () => MediaProvider[] = () => []) {
    this.getHindiProviders = getHindiProviders;
  }

  async search(query: string, page = 1): Promise<CatalogItem[]> {
    const media = await searchAniList(query, page, 16);
    return media.map(aniListMediaToCatalogItem);
  }

  async browse(page = 1): Promise<CatalogItem[]> {
    const media = await fetchAniListFeed('trending', page, 20);
    return media.map(aniListMediaToCatalogItem);
  }

  private async resolveSlug(media: AniListMedia): Promise<string | null> {
    const cached = slugCache.get(media.id);
    if (cached) return cached;
    const arcsEntry = getAnimeArcsEntry(media.id);
    if (arcsEntry?.zorotvSlug) {
      slugCache.set(media.id, arcsEntry.zorotvSlug);
      return arcsEntry.zorotvSlug;
    }

    const candidates = [
      media.title.english,
      media.title.romaji,
      ...(media.synonyms ?? []).slice(0, 3),
    ].filter((s): s is string => Boolean(s && s.trim()));

    let bestSlug: string | null = null;
    let bestScore = 0;
    for (const q of [...new Set(candidates.slice(0, 2))]) {
      try {
        const html = await fetchText(`${ZOROTV_BASE}/?s=${encodeURIComponent(q)}`);
        for (const hit of parseZoroSearchResults(html)) {
          const score = scoreZoroSearchCandidate(hit.title, hit.slug, candidates, media.format);
          if (score > bestScore) {
            bestScore = score;
            bestSlug = hit.slug;
          }
        }
        if (bestScore >= 110) break;
      } catch {}
    }

    if (bestSlug && bestScore >= 40) {
      slugCache.set(media.id, bestSlug);
      return bestSlug;
    }
    return null;
  }

  private async fetchEpisodeMap(slug: string): Promise<Map<number, string>> {
    const cached = episodeMapCache.get(slug);
    if (cached) return cached;
    const html = await fetchText(`${ZOROTV_BASE}/anime/${slug}/`);
    const links = parseZoroEpisodeList(html);
    const map = new Map<number, string>();
    for (const link of links) map.set(link.number, link.url);
    if (map.size > 0) episodeMapCache.set(slug, map);
    return map;
  }

  async details(id: string, onBaseDetails?: (details: MediaDetails) => void): Promise<MediaDetails> {
    const anilistId = parseAniListId(id);
    if (!anilistId) throw new Error('Invalid anime identifier');
    const media = await fetchAniListById(anilistId);
    if (!media) throw new Error('Could not load anime metadata from AniList');

    const arcsEntry = getAnimeArcsEntry(anilistId);
    const title = getPreferredAnimeTitle(media);
    const year = media.seasonYear || media.startDate?.year;
    const posterUrl = media.coverImage?.extraLarge || media.coverImage?.large || arcsEntry?.showPosterUrl || undefined;
    const backdropUrl = media.bannerImage || undefined;
    const isMovie = media.format === 'MOVIE';

    const sequel = media.relations?.edges?.find(
      edge => edge.relationType === 'SEQUEL' && edge.node?.format === 'TV'
    )?.node;
    const base: MediaDetails = {
      sequel: sequel?.title ? aniListMediaToCatalogItem({ id: sequel.id, title: sequel.title }) : undefined,
      id: { provider: 'zorotv', value: id },
      anilistId,
      malId: media.idMal ?? arcsEntry?.malId,
      title,
      mediaType: isMovie ? 'movie' : 'series',
      year: year ? String(year) : undefined,
      description: stripAniListHtml(media.description),
      imdbRating: typeof media.averageScore === 'number' && media.averageScore > 0
        ? (media.averageScore / 10).toFixed(1)
        : undefined,
      director: media.studios?.nodes?.[0]?.name,
      duration: media.duration ? `${media.duration}m` : undefined,
      genres: media.genres ?? undefined,
      posterUrl,
      backdropUrl,
      seasons: isMovie
        ? undefined
        : buildAnimeSeasons(
            media.episodes ? Array.from({ length: media.episodes }, (_, i) => i + 1) : [],
            arcsEntry,
            posterUrl
          ),
    };
    onBaseDetails?.(base);
    if (isMovie || (media.status === 'FINISHED' && media.episodes)) return base;

    const slug = await this.resolveSlug(media);
    if (!slug) return base;

    try {
      const epMap = await this.fetchEpisodeMap(slug);
      const epNumbers = Array.from(epMap.keys()).sort((a, b) => a - b);
      if (epNumbers.length > 0 && !isMovie) {
        return {
          ...base,
          seasons: buildAnimeSeasons(epNumbers, arcsEntry, posterUrl),
        };
      }
    } catch {}

    return base;
  }

  private async fetchHindiReleases(
    media: AniListMedia | null,
    season: number,
    episode: number
  ): Promise<Release[]> {
    if (!media) return [];
    const providers = this.getHindiProviders();
    if (!providers.length) return [];

    const expectedTitles = [
      media.title.english,
      media.title.romaji,
      ...(media.synonyms ?? []).slice(0, 2),
    ].filter((s): s is string => Boolean(s && s.trim()));
    const query = media.title.english || media.title.romaji;
    if (!query) return [];

    const expectedYear = media.seasonYear || media.startDate?.year || null;
    const results = await Promise.allSettled(
      providers.map(async (provider) => {
        // Both Tsubasa editions share one 2018 post and both use S01 file numbering.
        const tsubasa = provider.id === 'fourkhdhub' && (media.id === 100745 || media.id === 163024);
        const hits = await provider.search(tsubasa ? 'Captain Tsubasa' : query, 1);
        const matching = hits
          .filter((item) =>
            tsubasa ? item.title === 'Captain Tsubasa' && item.year === '2018' :
            matchHindiAnimePost(item.title, expectedTitles, {
              expectedYear,
              candidateYear: item.year,
            })
          )
          .slice(0, 2);
        const rels: Release[] = [];
        for (const item of matching) {
          const found = await provider.releases(item.id.value, tsubasa ? 1 : season, episode).catch(() => []);
          for (const rel of found) {
            if (tsubasa) {
              const prefix = media.id === 163024 ? 'Captain.Tsubasa.Season.2.Jr.Youth.Arc.' : 'Captain.Tsubasa.';
              if (!rel.filename.startsWith(prefix + 'S01E') || rel.episode !== episode) continue;
            }
            const haystack = `${rel.audioLanguage || ''} ${rel.releaseName || ''} ${rel.filename}`;
            if (!/\bhindi\b/i.test(haystack)) continue;
            if (LIVE_ACTION_MARKER_RE.test(haystack)) continue;
            const isDual = /\b(?:dual|multi|english|eng|japanese|jap)\b/i.test(haystack);
            rels.push({
              ...rel,
              season: tsubasa ? season : rel.season,
              audioLanguage: tsubasa && /\bJapanese\b/i.test(rel.filename) ? 'Hindi + Japanese' : rel.audioLanguage,
              audioType: isDual ? 'dual' : 'hindi',
              streamType: 'file',
              malId: media.idMal ?? undefined,
            });
          }
        }
        return rels;
      })
    );

    const out: Release[] = [];
    for (const r of results) {
      if (r.status === 'fulfilled') out.push(...r.value);
    }
    return out;
  }

  async releases(id: string, season = 1, episode = 1): Promise<Release[]> {
    const anilistId = parseAniListId(id);
    if (!anilistId) return [];
    const media = await fetchAniListById(anilistId);
    const arcsEntry = getAnimeArcsEntry(anilistId);
    const slug = media ? await this.resolveSlug(media) : arcsEntry?.zorotvSlug ?? null;
    const epNum = episode > 0 ? episode : 1;
    const malId = media?.idMal ?? arcsEntry?.malId;

    const hindiPromise = this.fetchHindiReleases(media, season, epNum).catch(() => []);

    const zoroReleases: Release[] = [];
    if (slug) {
      try {
        let epUrl = episodeMapCache.get(slug)?.get(epNum);
        if (!epUrl) {
          const epMap = await this.fetchEpisodeMap(slug).catch(() => new Map<number, string>());
          epUrl = epMap.get(epNum) || `${ZOROTV_BASE}/${slug}-episode-${epNum}/`;
        }
        const epHtml = await fetchText(epUrl, { Referer: `${ZOROTV_BASE}/anime/${slug}/` });
        const servers = parseZoroEpisodeServers(epHtml);
        for (const srv of servers) {
          zoroReleases.push({
            provider: 'zorotv',
            filename: `${media ? getPreferredAnimeTitle(media) : slug} E${epNum} [${srv.type.toUpperCase()}]`,
            releaseName: `ZoroTV ${srv.type === 'dub' ? 'English Dub' : 'Subbed'} · HLS (${srv.label})`,
            quality: '1080p',
            resolution: 1080,
            season: season > 0 ? season : 1,
            episode: epNum,
            audioLanguage: srv.type === 'dub' ? 'English Dub' : 'Japanese (Sub)',
            audioType: srv.type,
            streamType: 'hls',
            malId,
            resourceId: srv.embedUrl,
            mirrors: [
              {
                label: srv.type === 'dub' ? 'MegaPlay Eng Dub' : 'MegaPlay Sub',
                resolverUrl: srv.embedUrl,
                headers: { Referer: `${ZOROTV_BASE}/` },
              },
            ],
          });
        }
      } catch {}
    }

    const hindiReleases = await hindiPromise;
    return [...zoroReleases, ...hindiReleases];
  }

  async resolveStream(release: Release, signal?: AbortSignal): Promise<PlaybackSource> {
    const embedUrl = release.mirrors[0]?.resolverUrl || release.resourceId;
    if (!embedUrl) throw new Error('Missing MegaPlay embed URL');
    const audioType: 'sub' | 'dub' = release.audioType === 'dub' ? 'dub' : 'sub';

    const embedHtml = await fetchText(embedUrl, { Referer: `${ZOROTV_BASE}/` }, signal);
    const dataId = embedHtml.match(/id="megaplay-player"[\s\S]*?data-id="(\d+)"/i)?.[1];
    if (!dataId) throw new Error(`No ${audioType.toUpperCase()} stream available on MegaPlay`);

    const sourcesText = await fetchText(
      `${MEGAPLAY_BASE}/stream/getSources?id=${encodeURIComponent(dataId)}`,
      { Referer: embedUrl, 'X-Requested-With': 'XMLHttpRequest' },
      signal
    );
    const sourcesJson = JSON.parse(sourcesText) as {
      enc?: string;
      sources?: { file?: string }[];
      tracks?: { file?: string; label?: string; kind?: string; default?: boolean }[];
      intro?: unknown;
      outro?: unknown;
    };

    let config = await getMegaPlayCryptoConfig(false, signal);
    let rawFile = sourcesJson.sources?.[0]?.file || '';
    if (!rawFile && sourcesJson.enc) {
      let decoded = decryptMegaPlayEnc(sourcesJson.enc, config);
      if (!decoded) {
        config = await getMegaPlayCryptoConfig(true, signal);
        decoded = decryptMegaPlayEnc(sourcesJson.enc, config);
      }
      rawFile = decoded?.file || '';
    }
    if (!rawFile) throw new Error('Failed to decrypt MegaPlay HLS stream');

    const streamUrl = signMegaPlayStreamUrl(rawFile, audioType, config);
    const subtitles: SubtitleOption[] = (sourcesJson.tracks ?? [])
      .filter((t) => t.kind === 'captions' && typeof t.file === 'string' && t.file.startsWith('http'))
      .map((t) => ({
        name: t.label || 'Subtitle',
        url: t.file!,
        language: t.label || 'en',
        mimeType: 'text/vtt',
        isSelected: Boolean(t.default),
      }))
      .sort((a, b) => Number(Boolean(b.isSelected)) - Number(Boolean(a.isSelected)));

    return {
      provider: 'zorotv',
      url: streamUrl,
      headers: {
        Referer: `${MEGAPLAY_BASE}/`,
        Origin: MEGAPLAY_BASE,
        'User-Agent': BROWSER_UA,
      },
      subtitles,
      subtitle: subtitles[0]?.url,
      isSeekable: true,
      intro: parseSkipInterval(sourcesJson.intro),
      outro: parseSkipInterval(sourcesJson.outro),
      malId: release.malId,
      sourceLabel: audioType === 'dub' ? 'MegaPlay Eng Dub' : 'MegaPlay Sub',
      title: release.releaseName || release.filename,
    };
  }
}
