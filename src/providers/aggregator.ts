import { MediaProvider } from './base';
import { HDHub4uProvider } from './hdhub4u/client';
import { FourKHdHubProvider } from './fourkhdhub/client';
import {
  CatalogItem,
  MediaDetails,
  PlaybackSource,
  ProviderId,
  Release,
} from '@/types';
import { sanitizeStreamUrl } from '@/utils';
import axios from 'axios';

const GENRE_QUERY_MAP: Record<string, { hdhub: string; fourk: string }> = {
  action: { hdhub: 'Action', fourk: 'Action' },
  scifi: { hdhub: 'Sci-Fi', fourk: 'Sci-Fi' },
  thriller: { hdhub: 'Thriller', fourk: 'Thriller' },
  comedy: { hdhub: 'Comedy', fourk: 'Comedy' },
  drama: { hdhub: 'Drama', fourk: 'Drama' },
  horror: { hdhub: 'Horror', fourk: 'Horror' },
  anime: { hdhub: 'Animation', fourk: 'Anime' },
};

export class AggregatorService {
  private providers: Map<ProviderId, MediaProvider> = new Map();

  constructor() {
    const hdhub = new HDHub4uProvider();
    const fourk = new FourKHdHubProvider();

    this.providers.set(hdhub.id, hdhub);
    this.providers.set(fourk.id, fourk);
  }

  getProvider(id: ProviderId): MediaProvider | undefined {
    return this.providers.get(id);
  }

  // 1. Federated Search across all providers concurrently
  async searchAll(query: string): Promise<CatalogItem[]> {
    const searchPromises = Array.from(this.providers.values()).map(async (p) => {
      try {
        return await p.search(query);
      } catch (err) {
        console.warn(`[Aggregator] Provider ${p.name} search failed:`, err);
        return [];
      }
    });

    const results = await Promise.all(searchPromises);
    const flat = results.flat();

    return this.deduplicateCatalog(flat);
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
        return [];
      }
    });

    const results = await Promise.allSettled(releasePromises);
    const allReleases: Release[] = [];

    for (const res of results) {
      if (res.status === 'fulfilled') {
        allReleases.push(...res.value);
      }
    }

    // Sort: 4K UHD (2160p) -> 1080p -> 720p -> 480p
    return allReleases.sort((a, b) => b.resolution - a.resolution);
  }

  // 3. Pre-flight Validation: Verify stream URL is playable, reachable, and supports HTTP 206 byte-range seeking
  async probeStream(
    url: string,
    headers?: Record<string, string>
  ): Promise<{ isHealthy: boolean; isSeekable: boolean; status: number }> {
    if (!url || typeof url !== 'string' || !url.startsWith('http')) {
      console.warn(`[Aggregator] ⚠️ Preflight probe rejected invalid or non-HTTP URL: "${url}"`);
      return { isHealthy: false, isSeekable: false, status: 0 };
    }

    const lower = url.toLowerCase();

    // Reject ad redirectors, shortener landing pages, drive web pages, and login gates
    if (
      lower.includes('cryptonewz.online') ||
      lower.includes('snvhost.com') ||
      lower.includes('greenmotors.') ||
      lower.includes('greenmountmotors.') ||
      lower.includes('technical-now.') ||
      lower.includes('login.php') ||
      lower.includes('gamerxyt.com') ||
      lower.includes('hubcloud.php') ||
      lower.includes('hubdrive.') ||
      (lower.includes('hubcloud.') && (lower.includes('/drive/') || lower.includes('/file/')))
    ) {
      console.warn(`[Aggregator] ⚠️ Preflight probe rejected intermediate / shortener landing page: ${url}`);
      return { isHealthy: false, isSeekable: false, status: 0 };
    }

    // Reject HTML/PHP web pages immediately
    if (lower.endsWith('.html') || lower.endsWith('.php')) {
      console.warn(`[Aggregator] ⚠️ Preflight probe rejected HTML/PHP endpoint: ${url}`);
      return { isHealthy: false, isSeekable: false, status: 0 };
    }

    // Send a lightweight Range probe (bytes=0-10) with 2.2s timeout.
    // Abort controller ensures we never buffer multi-gigabyte video into memory.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);

    try {
      const probeRes = await fetch(url, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Range: 'bytes=0-10',
          ...(headers || {}),
        },
        signal: controller.signal,
      });

      clearTimeout(timer);
      const status = probeRes.status;
      const contentType = probeRes.headers.get('content-type')?.toLowerCase() || '';
      const contentRange = probeRes.headers.get('content-range');
      const acceptRanges = probeRes.headers.get('accept-ranges')?.toLowerCase();
      const isSeekable = status === 206 || !!contentRange || acceptRanges === 'bytes';
      const isHealthy = status >= 200 && status < 400 && !contentType.includes('text/html');

      // Cancel stream body before aborting signal to prevent downloading video bytes cleanly
      await probeRes.body?.cancel().catch(() => {});
      controller.abort();

      if (isHealthy) {
        console.log(
          `[Aggregator] ✅ Preflight probe confirmed stream active (HTTP ${status}, seekable: ${isSeekable}): ${url.slice(0, 70)}...`
        );
      } else {
        console.warn(`[Aggregator] ❌ Preflight probe rejected stream (HTTP ${status}): ${url.slice(0, 70)}...`);
      }

      return { isHealthy, isSeekable, status };
    } catch (err: any) {
      clearTimeout(timer);
      const isTimeout = err?.name === 'AbortError';
      console.warn(`[Aggregator] ⚠️ Preflight probe ${isTimeout ? 'timeout' : 'network error'} (${err?.message}): ${url.slice(0, 70)}...`);
      const isKnownMedia =
        lower.includes('.mkv') ||
        lower.includes('.mp4') ||
        lower.includes('googleusercontent.com') ||
        lower.includes('pixeldrain.');
      return { isHealthy: isTimeout && isKnownMedia, isSeekable: false, status: 0 };
    }
  }

  // 4. Resolve Stream with Seamless Auto-Fallback across candidate releases
  async resolveWithFallback(releases: Release[]): Promise<PlaybackSource> {
    console.log(`[Aggregator] 🎬 Starting stream resolution across ${releases.length} candidate release(s)...`);
    const errors: string[] = [];
    let unseekableFallback: PlaybackSource | null = null;
    let fallbackScans = 0;

    for (let i = 0; i < releases.length; i++) {
      const release = releases[i];
      const provider = this.providers.get(release.provider);
      if (!provider) {
        console.warn(`[Aggregator] ⚠️ [${i + 1}/${releases.length}] Provider ${release.provider} not found`);
        continue;
      }

      console.log(
        `[Aggregator] 🚀 [${i + 1}/${releases.length}] Attempting release candidate: "${release.filename}" (${release.quality}, ${release.provider})`
      );

      try {
        const source = await provider.resolveStream(release);
        if (source && source.url) {
          source.url = sanitizeStreamUrl(source.url);
          console.log(`[Aggregator] 🔍 [${i + 1}/${releases.length}] Obtained resolved source: ${source.url.slice(0, 80)}...`);
          const probe = await this.probeStream(source.url, source.headers);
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
        console.warn(`[Aggregator] ❌ [${i + 1}/${releases.length}] Resolution error on "${release.filename}":`, err?.message);
        errors.push(`${release.filename}: ${err?.message || 'resolution failed'}`);
        continue;
      }
    }

    if (unseekableFallback) {
      console.log(`[Aggregator] ⚠️ Using fast fallback stream: ${unseekableFallback.url.slice(0, 80)}...`);
      return unseekableFallback;
    }

    console.error(`[Aggregator] 💥 All ${releases.length} candidates failed!`);
    throw new Error(`Unable to play stream: ${errors.join(', ')}`);
  }

  private deduplicateCatalog(items: CatalogItem[]): CatalogItem[] {
    const map = new Map<string, CatalogItem>();

    for (const item of items) {
      const normalizedKey = this.normalizeTitleKey(item.title, item.year);
      const existing = map.get(normalizedKey);

      if (existing) {
        // Merge providers
        if (!existing.availableProviders.includes(item.id.provider)) {
          existing.availableProviders.push(item.id.provider);
        }
        if (!existing.posterUrl && item.posterUrl) {
          existing.posterUrl = item.posterUrl;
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
          availableProviders: [item.id.provider],
        });
      }
    }

    return Array.from(map.values());
  }

  private normalizeTitleKey(title: string, year?: string): string {
    const clean = title
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .trim();
    return year ? `${clean}_${year}` : clean;
  }

  // 5. Infinite Scroll Category Browser
  async browseCategory(
    category: 'all' | 'movies' | 'series' | '4k' | 'bollywood' | 'trending',
    page = 1,
    genre?: string
  ): Promise<CatalogItem[]> {
    const hdhub = this.providers.get('hdhub4u') as HDHub4uProvider;
    const fourk = this.providers.get('fourkhdhub') as FourKHdHubProvider;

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
          const req = hasGenre ? fourk.search(fourkQuery, page) : fourk.browse(page);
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
          promises.push(hasGenre ? fourk.search(fourkQuery, page) : fourk.browse(page));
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
