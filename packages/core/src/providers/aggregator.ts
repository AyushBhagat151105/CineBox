import { rankSearch, searchTerms } from '../utils/search';
import { MediaProvider } from './base';
import { HDHub4uProvider } from './hdhub4u/client';
import { FourKHdHubProvider } from './fourkhdhub/client';
import { DudeFilmsProvider } from './dudefilms/client';
import { ZorotvProvider } from './zorotv/client';
import {
  createAbortError,
  createTimedController,
  isIntermediateWebUrl,
  isHealthyVideoProbe,
  probeRangeTransport,
  withAbortSignal,
} from './hdhub4u/resolver';
import {
  CatalogItem,
  PlaybackSource,
  ProviderId,
  Release,
} from '../types/models';
import { cleanDisplayTitle, isHlsStream, parseReleaseTags, parseSizeBytes, sanitizeStreamUrl } from '../utils';

export interface ResolveFallbackOptions {
  signal?: AbortSignal;
  excludeUrls?: ReadonlySet<string>;
  /** Invoked when attempting each candidate release (`index` is 1-based: 1..total). */
  onStatus?: (info: { index: number; total: number; release: Release }) => void;
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError');
}

const GENRE_QUERY_MAP: Record<string, { hdhub: string; fourk: string }> = {
  action: { hdhub: 'Action', fourk: 'Action' },
  scifi: { hdhub: 'Sci-Fi', fourk: 'Sci-Fi' },
  thriller: { hdhub: 'Thriller', fourk: 'Thriller' },
  comedy: { hdhub: 'Comedy', fourk: 'Comedy' },
  drama: { hdhub: 'Drama', fourk: 'Drama' },
  horror: { hdhub: 'Horror', fourk: 'Horror' },
  anime: { hdhub: 'Animation', fourk: 'Anime' },
};

function normalizeMirrorUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const cleanPath = u.pathname.replace(/\/+$/, '');
    return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${cleanPath}${u.search}`;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

function buildReleaseMergeKey(rel: Release): string {
  const tags = parseReleaseTags(`${rel.releaseName || ''} ${rel.filename}`, {
    audioLanguage: rel.audioLanguage,
    size: rel.size,
  });
  const bytes = rel.sizeBytes || parseSizeBytes(tags.size || rel.size);
  const sizeBucket = bytes
    ? `MB:${Math.round(bytes / (1024 * 1024) / 50) * 50}`
    : `NO_SIZE:${rel.provider}:${rel.filename}`;
  const edition = tags.isRemux ? 'REMUX' : tags.isImax ? 'IMAX' : tags.edition || 'GENERIC';
  const hdrProfile = tags.isDoVi ? 'DV' : tags.isHdr10Plus ? 'HDR10+' : tags.isHdr ? 'HDR' : 'SDR';
  const lang = (tags.language || rel.audioLanguage || '').toLowerCase();
  const codec = (tags.codec || '').toLowerCase();
  const audio = (tags.audio || '').toLowerCase();
  return [
    rel.season ?? -1,
    rel.episode ?? -1,
    rel.resolution || 0,
    edition,
    codec,
    hdrProfile,
    tags.is60Fps ? '60' : 'std',
    tags.is10Bit ? '10b' : '8b',
    audio,
    lang,
    sizeBucket,
  ].join('|');
}

export function mergeDuplicateReleases(releases: Release[]): Release[] {
  const mergedMap = new Map<string, Release>();

  for (const rel of releases) {
    const key = buildReleaseMergeKey(rel);
    const existing = mergedMap.get(key);
    if (!existing) {
      const seenMirrorUrls = new Set<string>();
      const dedupedMirrors = rel.mirrors.filter((m) => {
        const norm = normalizeMirrorUrl(m.resolverUrl || '');
        if (!norm || seenMirrorUrls.has(norm)) return false;
        seenMirrorUrls.add(norm);
        return true;
      });
      mergedMap.set(key, { ...rel, mirrors: dedupedMirrors });
      continue;
    }

    const seenUrls = new Set(existing.mirrors.map((m) => normalizeMirrorUrl(m.resolverUrl || '')));
    for (const mirror of rel.mirrors) {
      const norm = normalizeMirrorUrl(mirror.resolverUrl || '');
      if (norm && !seenUrls.has(norm)) {
        seenUrls.add(norm);
        existing.mirrors.push(mirror);
      }
    }
    if (!existing.size && rel.size) existing.size = rel.size;
    if (!existing.sizeBytes && rel.sizeBytes) existing.sizeBytes = rel.sizeBytes;
    if (!existing.audioLanguage && rel.audioLanguage) existing.audioLanguage = rel.audioLanguage;
    if (!existing.releaseName && rel.releaseName) existing.releaseName = rel.releaseName;
  }

  return Array.from(mergedMap.values());
}

export class AggregatorService {
  private providers: Map<ProviderId, MediaProvider> = new Map();

  constructor() {
    const hdhub = new HDHub4uProvider();
    const fourk = new FourKHdHubProvider();
    const dudefilms = new DudeFilmsProvider();
    const zorotv = new ZorotvProvider(() => [hdhub, fourk]);

    this.providers.set(hdhub.id, hdhub);
    this.providers.set(fourk.id, fourk);
    this.providers.set(dudefilms.id, dudefilms);
    this.providers.set(zorotv.id, zorotv);
  }

  getProvider(id: ProviderId): MediaProvider | undefined {
    return this.providers.get(id);
  }

  // 1. Federated Search across all providers concurrently
  async searchAll(query: string): Promise<CatalogItem[]> {
    const results = await Promise.allSettled(Array.from(this.providers.values(), provider => provider.search(searchTerms(query))));
    const available = results.filter(result => result.status === 'fulfilled');
    if (!available.length) throw new Error('Search providers unavailable');
    return this.deduplicateCatalog(rankSearch(available.flatMap(result => result.value), query));
  }

  // 2. Fetch all releases across providers for a given title
  async getAllReleases(
    items: { provider: ProviderId; id: string }[],
    season = 0,
    episode = 0
  ): Promise<Release[]> {
    const releasePromises = items.map(async ({ provider, id }) => {
      const p = this.providers.get(provider);
      if (!p) return [];
      try {
        return await p.releases(id, season, episode);
      } catch (err: any) {
        if (err?.message === 'Network Error') {
          await new Promise((r) => setTimeout(r, 350));
          try {
            return await p.releases(id, season, episode);
          } catch {}
        }
        console.warn(`[Aggregator] Failed getting releases for ${provider}:`, err);
        throw err;
      }
    });

    const results = await Promise.allSettled(releasePromises);
    const allReleases: Release[] = [];

    for (const res of results) {
      if (res.status === 'fulfilled') {
        allReleases.push(...res.value);
      }
    }

    if (!allReleases.length && results.some(result => result.status === 'rejected')) {
      throw new Error('Could not load streams. Please retry.');
    }

    // Sort: 4K UHD (2160p) -> 1080p -> 720p -> 480p
    return mergeDuplicateReleases(allReleases).sort((a, b) => b.resolution - a.resolution);
  }

  // 3. Pre-flight Validation: Verify stream URL is playable, reachable, and supports HTTP 206 byte-range seeking
  async probeStream(
    url: string,
    headers?: Record<string, string>,
    signal?: AbortSignal
  ): Promise<{ isHealthy: boolean; isSeekable: boolean; status: number }> {
    if (signal?.aborted) {
      throw createAbortError('Stream probe cancelled');
    }
    if (!url || typeof url !== 'string' || !url.startsWith('http')) {
      console.warn(`[Aggregator] ⚠️ Preflight probe rejected invalid or non-HTTP URL: "${url}"`);
      return { isHealthy: false, isSeekable: false, status: 0 };
    }

    const lower = url.toLowerCase();

    // Reject ad redirectors, shortener landing pages, drive web pages, and login gates
    if (isIntermediateWebUrl(lower)) {
      console.warn(`[Aggregator] ⚠️ Preflight probe rejected intermediate / shortener landing page: ${url}`);
      return { isHealthy: false, isSeekable: false, status: 0 };
    }

    // Send a lightweight Range probe (bytes=1-1) with 2.2s timeout via native OkHttp on Android
    // (or bounded fetch fallback) so multi-gigabyte streams are never buffered into Java/JS memory.
    const probe = await probeRangeTransport(url, headers, 2200, signal);

    if (signal?.aborted) {
      throw createAbortError('Stream probe cancelled');
    }

    if (probe.status === 0) {
      const isTimeout = Boolean(probe.timedOut);
      console.warn(
        `[Aggregator] ⚠️ Preflight probe ${isTimeout ? 'timeout' : 'network error'} (${probe.error || 'unknown'}): ${url.slice(0, 70)}...`
      );
      const isKnownMedia =
        lower.includes('.mkv') ||
        lower.includes('.mp4') ||
        lower.includes('googleusercontent.com') ||
        lower.includes('pixeldrain.');
      return { isHealthy: isTimeout && isKnownMedia, isSeekable: false, status: 0 };
    }

    const status = probe.status;
    const hls = isHlsStream(url, probe.contentType);
    const isHealthy = hls
      ? (status === 200 || status === 206) && !/text\/html/i.test(probe.contentType)
      : isHealthyVideoProbe(probe);
    const isSeekable = hls ? isHealthy : isHealthy && probe.status === 206;

    if (isHealthy) {
      console.log(
        `[Aggregator] ✅ Preflight probe confirmed stream active (HTTP ${status}, seekable: ${isSeekable}): ${url.slice(0, 70)}...`
      );
    } else {
      console.warn(`[Aggregator] ❌ Preflight probe rejected stream (HTTP ${status}): ${url.slice(0, 70)}...`);
    }

    return { isHealthy, isSeekable, status };
  }

  // 4. Resolve Stream with Seamless Auto-Fallback across candidate releases
  async resolveWithFallback(
    releases: Release[],
    options?: ResolveFallbackOptions
  ): Promise<PlaybackSource> {
    const { controller, cleanup } = createTimedController(35_000, options?.signal);
    try {
      return await this.resolveCandidates(releases, controller.signal, options);
    } finally {
      cleanup();
    }
  }

  private async resolveCandidates(
    releases: Release[],
    signal: AbortSignal,
    options?: ResolveFallbackOptions
  ): Promise<PlaybackSource> {
    const onStatus = options?.onStatus;

    if (signal?.aborted) {
      throw createAbortError();
    }

    console.log(`[Aggregator] 🎬 Starting stream resolution across ${releases.length} candidate release(s)...`);
    const errors: string[] = [];
    let unseekableFallback: PlaybackSource | null = null;
    let fallbackScans = 0;

    for (let i = 0; i < releases.length; i++) {
      if (signal?.aborted) {
        throw createAbortError();
      }

      const release = releases[i];
      const provider = this.providers.get(release.provider);
      if (!provider) {
        console.warn(`[Aggregator] ⚠️ [${i + 1}/${releases.length}] Provider ${release.provider} not found`);
        continue;
      }

      onStatus?.({ index: i + 1, total: releases.length, release });
      if (signal?.aborted) {
        throw createAbortError();
      }

      console.log(
        `[Aggregator] 🚀 [${i + 1}/${releases.length}] Attempting release candidate: "${release.filename}" (${release.quality}, ${release.provider})`
      );

      try {
        const source = await withAbortSignal(
          provider.resolveStream(release, signal, options?.excludeUrls),
          signal
        );
        if (signal?.aborted) {
          throw createAbortError();
        }
        if (source && source.url) {
          source.url = sanitizeStreamUrl(source.url);
          if (options?.excludeUrls?.has(source.url)) {
            errors.push(`${release.filename} already tried`);
            continue;
          }
          console.log(`[Aggregator] 🔍 [${i + 1}/${releases.length}] Obtained resolved source: ${source.url.slice(0, 80)}...`);
          const preverified = typeof source.isSeekable === 'boolean';
          const probe = preverified
            ? { isHealthy: true, isSeekable: Boolean(source.isSeekable), status: source.isSeekable ? 206 : 200 }
            : await this.probeStream(source.url, source.headers, signal);
          if (signal?.aborted) {
            throw createAbortError();
          }
          if (probe.isHealthy) {
            source.isSeekable = probe.isSeekable;

            if (probe.isSeekable) {
              console.log(
                `[Aggregator] 🎉 [${i + 1}/${releases.length}] Playing "${release.filename}" via ${source.sourceLabel || 'Direct Stream'} (HTTP ${probe.status}, seekable: true)`
              );
              return source;
            }

            console.warn(
              `[Aggregator] ⚠️ [${i + 1}/${releases.length}] Stream returned HTTP ${probe.status} without Range support (seekable: false), saving as fallback...`
            );
            if (!unseekableFallback) {
              unseekableFallback = source;
            }
            fallbackScans++;
            // Check up to 3 candidates when unseekable so a seekable PixelDrain/R2 mirror can win
            if (fallbackScans >= 3 || i + 1 >= releases.length) {
              return unseekableFallback;
            }
          } else {
            console.warn(`[Aggregator] ❌ [${i + 1}/${releases.length}] Preflight validation failed for "${release.filename}", trying next candidate...`);
            errors.push(`${release.filename} failed preflight validation`);
          }
        } else {
          console.warn(`[Aggregator] ❌ [${i + 1}/${releases.length}] No source returned for "${release.filename}"`);
          errors.push(`${release.filename} returned empty source`);
        }
      } catch (err: any) {
        if (signal.aborted && !options?.signal?.aborted) {
          if (unseekableFallback) return unseekableFallback;
          throw new Error('Stream lookup timed out. Try another release.');
        }
        if (signal.aborted || isAbortError(err)) {
          throw isAbortError(err) ? err : createAbortError();
        }
        console.warn(`[Aggregator] ❌ [${i + 1}/${releases.length}] Resolution error on "${release.filename}":`, err?.message);
        errors.push(`${release.filename}: ${err?.message || 'resolution failed'}`);
        continue;
      }
    }

    if (signal?.aborted) {
      throw createAbortError();
    }

    if (unseekableFallback) {
      console.log(`[Aggregator] ⚠️ Using fast fallback stream: ${unseekableFallback.url.slice(0, 80)}...`);
      return unseekableFallback;
    }

    console.error(`[Aggregator] 💥 All ${releases.length} candidates failed!`);
    throw new Error(`Unable to play stream: ${errors.join(', ')}`);
  }

  deduplicateCatalog(items: CatalogItem[]): CatalogItem[] {
    const map = new Map<string, CatalogItem>();

    for (const item of items) {
      const normalizedKey = item.mediaType + ':' + this.normalizeTitleKey(item.title, item.year);
      const existing = map.get(normalizedKey);

      if (existing) {
        // Merge providers and preserve provider-specific URLs for Details cross-provider release fetching.
        if (!existing.availableProviders.includes(item.id.provider)) {
          existing.availableProviders.push(item.id.provider);
        }
        existing.providerIds = {
          ...(item.providerIds || {}),
          ...(existing.providerIds || {}),
        };
        if (!existing.providerIds[item.id.provider]) {
          existing.providerIds[item.id.provider] = item.id.value;
        }
        // Keep ZoroTV primary for merged anime series so Details opens arcs and anime streams.
        if (
          existing.id.provider !== 'zorotv' &&
          item.id.provider === 'zorotv' &&
          item.mediaType === 'series'
        ) {
          existing.id = item.id;
        }
        // Keep the shorter clean display title when merging noisy provider titles with clean ones.
        const cleanExisting = cleanDisplayTitle(existing.title);
        const cleanIncoming = cleanDisplayTitle(item.title);
        if (cleanIncoming && (!cleanExisting || cleanIncoming.length < cleanExisting.length)) {
          existing.title = cleanIncoming;
        }
        if (!existing.year && item.year) {
          existing.year = item.year;
        }
        if (!existing.posterUrl && item.posterUrl) {
          existing.posterUrl = item.posterUrl;
        }
        if (!existing.fallbackPosterUrl && item.fallbackPosterUrl) {
          existing.fallbackPosterUrl = item.fallbackPosterUrl;
        }
        if (!existing.backdropUrl && item.backdropUrl) {
          existing.backdropUrl = item.backdropUrl;
        }
        if (!existing.description && item.description) {
          existing.description = item.description;
        }
        if (!existing.rating && item.rating) {
          existing.rating = item.rating;
        }
      } else {
        map.set(normalizedKey, {
          ...item,
          providerIds: {
            ...(item.providerIds || {}),
            [item.id.provider]: item.id.value,
          },
          availableProviders: [item.id.provider],
        });
      }
    }

    return Array.from(map.values());
  }

  normalizeTitleKey(title: string, year?: string): string {
    const stripped = cleanDisplayTitle(title)
      .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, '')
      .replace(/\b(?:imax|extended|unrated|uncut|remastered|director'?s\s*cut|theatrical)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    const clean = stripped
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]/gu, '')
      .trim();
    return year ? `${clean}_${year}` : clean;
  }

  // 5. Infinite Scroll Category Browser
  async browseCategory(
    category: 'all' | 'movies' | 'series' | '4k' | 'bollywood' | 'gujarati' | 'anime' | 'trending',
    page = 1,
    genre?: string
  ): Promise<CatalogItem[]> {
    const hdhub = this.providers.get('hdhub4u') as HDHub4uProvider;
    const fourk = this.providers.get('fourkhdhub') as FourKHdHubProvider;
    const dudefilms = this.providers.get('dudefilms') as DudeFilmsProvider;
    const zorotv = this.providers.get('zorotv') as ZorotvProvider;

    const currentYear = String(new Date().getFullYear());
    const hasGenre = Boolean(genre && genre !== 'all');
    const genreKey = (genre || '').toLowerCase();
    const mappedGenre = hasGenre
      ? GENRE_QUERY_MAP[genreKey] || { hdhub: genre!, fourk: genre! }
      : null;

    const hdhubQuery = mappedGenre ? mappedGenre.hdhub : currentYear;
    const fourkQuery = mappedGenre ? mappedGenre.fourk : currentYear;
    const promises: Promise<CatalogItem[]>[] = [];

    switch (category) {
      case 'all': {
        if (fourk) {
          promises.push(hasGenre ? fourk.search(fourkQuery, page) : fourk.browse(page));
        }
        if (hdhub) promises.push(hdhub.search(hdhubQuery, page));
        break;
      }
      case 'movies': {
        if (fourk) {
          const req = hasGenre ? fourk.search(fourkQuery, page) : fourk.browse(page);
          promises.push(req.then((items) => items.filter((i) => i.mediaType === 'movie')));
        }
        if (hdhub) {
          promises.push(
            hdhub
              .search(hasGenre ? hdhubQuery : 'movie', page)
              .then((items) => items.filter((i) => i.mediaType === 'movie'))
          );
        }
        break;
      }
      case 'series': {
        if (fourk) {
          const req = hasGenre
            ? fourk.search(`${fourkQuery} season`, page)
            : fourk.search('season', page);
          promises.push(req.then((items) => items.filter((i) => i.mediaType === 'series')));
        }
        if (hdhub) {
          promises.push(
            hdhub
              .search(hasGenre ? `${hdhubQuery} season` : 'season', page)
              .then((items) => items.filter((i) => i.mediaType === 'series'))
          );
        }
        break;
      }
      case '4k': {
        if (fourk) {
          promises.push(fourk.search(hasGenre ? `${fourkQuery} 4k` : '4k', page));
        }
        if (hdhub) {
          promises.push(hdhub.search(hasGenre ? `${hdhubQuery} 4k` : '4k', page));
        }
        break;
      }
      case 'bollywood': {
        if (hdhub) {
          promises.push(hdhub.search(hasGenre ? `${hdhubQuery} hindi` : 'bollywood', page));
          if (page === 1 && !hasGenre) promises.push(hdhub.search('hindi', page));
        }
        if (fourk) {
          promises.push(fourk.search(hasGenre ? `${fourkQuery} hindi` : 'hindi', page));
        }
        break;
      }
      case 'gujarati': {
        if (dudefilms) {
          promises.push(hasGenre ? dudefilms.search(genre!, page) : dudefilms.browse(page));
        }
        break;
      }
      case 'anime': {
        if (zorotv) {
          promises.push(hasGenre && genre !== 'anime' ? zorotv.search(genre!, page) : zorotv.browse(page));
        }
        break;
      }
      case 'trending': {
        if (fourk) {
          promises.push(hasGenre ? fourk.search(fourkQuery, page) : fourk.browse(page));
        }
        if (hdhub) promises.push(hdhub.search(hdhubQuery, page));
        break;
      }
    }

    const settled = await Promise.allSettled(promises);
    const combined: CatalogItem[] = [];
    for (const res of settled) {
      if (res.status === 'fulfilled') {
        combined.push(...res.value);
      }
    }

    const deduped = this.deduplicateCatalog(combined);

    if (category === 'trending') {
      return deduped.sort((a, b) => {
        const provDiff = (b.availableProviders?.length || 1) - (a.availableProviders?.length || 1);
        if (provDiff !== 0) return provDiff;
        const ratingA = parseFloat(a.rating || '0') || 0;
        const ratingB = parseFloat(b.rating || '0') || 0;
        if (ratingB !== ratingA) return ratingB - ratingA;
        return (parseInt(b.year || '0', 10) || 0) - (parseInt(a.year || '0', 10) || 0);
      });
    }

    return deduped;
  }
}

export const aggregator = new AggregatorService();
