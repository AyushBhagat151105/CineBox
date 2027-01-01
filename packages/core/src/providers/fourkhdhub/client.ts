import { parse } from 'node-html-parser';
import { MediaProvider } from '../base';
import {
  CatalogItem,
  MediaDetails,
  PlaybackSource,
  Release,
} from '../../types/models';
import { fetchHtmlText, resolveMirrorsInParallel } from '../hdhub4u/resolver';
import { PageHtmlCache } from '../../utils/pageCache';
import { isSampleReleaseText, isSeriesTitle, parseSeasonEpisode, parseSizeBytes } from '../../utils';

const DEFAULT_BASE_URL = 'https://4khdhub.one';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export class FourKHdHubProvider implements MediaProvider {
  id = 'fourkhdhub' as const;
  name = '4KHDHub';
  supportsSearch = true;
  supportsBollywood = false;

  private baseUrl = DEFAULT_BASE_URL;
  private pageCache = new PageHtmlCache(60_000, 40);

  private fetchPostHtml(postUrl: string): Promise<string> {
    return this.pageCache.getOrFetch(postUrl, () =>
      fetchHtmlText(postUrl, { timeoutMs: 10_000 })
    );
  }

  private parseMovieCards(root: any): CatalogItem[] {
    const items: CatalogItem[] = [];
    const cards = root.querySelectorAll('a.movie-card');
    for (const el of cards) {
      const href = el.getAttribute('href');
      if (!href) continue;

      const postUrl = href.startsWith('http') ? href : `${this.baseUrl}${href}`;
      const title = el.querySelector('.movie-card-title')?.text?.trim();
      if (!title) continue;

      const metaText = el.querySelector('.movie-card-meta')?.text?.trim() || '';
      const yearMatch = metaText.match(/\b(19\d\d|20\d\d)\b/);
      const year = yearMatch ? yearMatch[1] : undefined;

      const posterUrl = el.querySelector('img')?.getAttribute('src');
      const isSeries = href.includes('-series-') || isSeriesTitle(title);

      items.push({
        id: {
          provider: 'fourkhdhub',
          value: postUrl,
        },
        title,
        mediaType: isSeries ? 'series' : 'movie',
        year,
        posterUrl,
        availableProviders: ['fourkhdhub'],
      });
    }
    return items;
  }

  async browse(page = 1): Promise<CatalogItem[]> {
    const url = page > 1 ? `${this.baseUrl}/?pagex=${page}` : `${this.baseUrl}/`;
    try {
      const html = await fetchHtmlText(url, { timeoutMs: 10_000 });
      const root = parse(html);
      return this.parseMovieCards(root);
    } catch (err) {
      console.warn(`4KHDHub browse (page ${page}) error:`, err);
      return [];
    }
  }

  async search(query: string, page = 1): Promise<CatalogItem[]> {
    const searchUrl =
      page > 1
        ? `${this.baseUrl}/?s=${encodeURIComponent(query)}&pagex=${page}`
        : `${this.baseUrl}/?s=${encodeURIComponent(query)}`;

    try {
      const html = await fetchHtmlText(searchUrl, { timeoutMs: 10_000 });
      const root = parse(html);
      return this.parseMovieCards(root);
    } catch (err) {
      console.warn('4KHDHub search error:', err);
      throw err;
    }
  }

  async details(postUrl: string): Promise<MediaDetails> {
    const html = await this.fetchPostHtml(postUrl);
    const root = parse(html);

    const title =
      root.querySelector('h1')?.text?.trim() ||
      root.querySelector('meta[property="og:title"]')?.getAttribute('content') ||
      '';

    const description =
      root.querySelector('.content-section p.mt-4')?.text?.trim() ||
      root.querySelector('meta[name="description"]')?.getAttribute('content') ||
      '';

    const rawPoster =
      root.querySelector('meta[property="og:image"]')?.getAttribute('content') ||
      (() => {
        const img = root.querySelector('.poster-container img, .movie-poster img');
        return (
          img?.getAttribute('data-src') ||
          img?.getAttribute('data-lazy-src') ||
          img?.getAttribute('src')
        );
      })();
    const posterUrl =
      rawPoster && rawPoster.trim().startsWith('//')
        ? `https:${rawPoster.trim()}`
        : rawPoster?.trim() || undefined;

    const yearMatch = title.match(/\b(19\d\d|20\d\d)\b/);
    const year = yearMatch ? yearMatch[1] : undefined;
    const isSeries = postUrl.includes('-series-') || isSeriesTitle(title);
    const imdbId = html.match(/imdb\.com\/title\/(tt\d+)/i)?.[1];

    return {
      id: {
        provider: 'fourkhdhub',
        value: postUrl,
      },
      imdbId,
      title,
      mediaType: isSeries ? 'series' : 'movie',
      year,
      posterUrl,
      description,
      genres: ['4K UHD', 'Hollywood'],
      dubs: [],
      seasons: [],
    };
  }

  async releases(postUrl: string, season = 0, episode = 0): Promise<Release[]> {
    const html = await this.fetchPostHtml(postUrl);
    const root = parse(html);
    const releases: Release[] = [];

    const rawTitle = root.querySelector('h1')?.text?.trim() || '';
    const isSeriesPost =
      postUrl.includes('-series-') ||
      isSeriesTitle(rawTitle);
    const epElements = root.querySelectorAll('.episode-download-item');
    const hasEpisodes = epElements.length > 0;

    // On TV series posts where individual episodes exist, NEVER query .download-item (which are full season zip/rar packs)
    const downloadItems = root.querySelectorAll('.download-item');
    const elements = hasEpisodes
      ? epElements
      : downloadItems.length > 0
      ? downloadItems
      : root.querySelectorAll('a[href*="hubcloud"]');

    for (const el of elements) {
      const explicitTitle = el.querySelector('.file-title, .episode-file-title')?.text?.trim();
      const headerTitle = el.querySelector('.download-header .flex-1')?.text?.trim();
      const fileTitle =
        explicitTitle ||
        headerTitle ||
        (el.tagName === 'A' ? el.text.trim() : '') ||
        '4KHDHub Release';

      const fullContextText = `${el.text} ${fileTitle}`;

      // AVOID ALL ZIP / RAR / 7Z / PACK ARCHIVES - Video players cannot stream zipped files
      if (
        /\b(?:zip|rar|7z|tar|pack|packs|batch)\b/i.test(fileTitle) ||
        /\b(?:zip|rar|7z|tar|pack|packs|batch)\b/i.test(fullContextText) ||
        /\.(?:zip|rar|7z|tar)(?:\?|$)/i.test(fileTitle)
      ) {
        continue;
      }

      // Collect all mirrors inside this item (HubCloud, HubDrive, etc.)
      const links = el.tagName === 'A' ? [el] : Array.from(el.querySelectorAll('a[href]'));
      if (
        isSampleReleaseText(
          [fileTitle, ...links.map((l) => `${l.text} ${l.getAttribute('href') || ''}`)],
          rawTitle
        )
      ) {
        continue;
      }
      const validMirrors = [];

      for (const link of links) {
        const href = link.getAttribute('href');
        if (!href) continue;
        if (/\.(?:zip|rar|7z|tar)(?:\?|$)/i.test(href) || /\/packs\//i.test(href)) continue;

        const linkLabel = link.text.trim() || 'Direct Mirror';
        validMirrors.push({
          label: linkLabel,
          resolverUrl: href,
          directFile: false,
        });
      }

      if (validMirrors.length === 0) continue;

      const sizeText = el.querySelector('.badge-size, .badge')?.text?.trim() || '';
      const sizeBytes = parseSizeBytes(sizeText);

      let quality = '1080p FHD';
      let resolution = 1080;

      // Check explicit 2160p/4K first, then 1080p before UHD so "1080p UHD BluRay" stays 1080p.
      if (/\b(?:2160p|4k)\b/i.test(fileTitle)) {
        quality = '4K UHD';
        resolution = 2160;
      } else if (/\b1080p\b/i.test(fileTitle)) {
        quality = '1080p FHD';
        resolution = 1080;
      } else if (/\buhd\b/i.test(fileTitle)) {
        quality = '4K UHD';
        resolution = 2160;
      } else if (/\b720p\b/i.test(fileTitle)) {
        quality = '720p HD';
        resolution = 720;
      } else if (/\b480p\b/i.test(fileTitle)) {
        quality = '480p';
        resolution = 480;
      }

      const { season, episode } = parseSeasonEpisode(fullContextText);

      // On TV series posts, skip any release that has no episode number (full season packs / zip archives)
      if ((isSeriesPost || hasEpisodes) && episode === undefined) {
        continue;
      }

      releases.push({
        provider: 'fourkhdhub',
        filename: fileTitle,
        quality,
        resolution,
        season,
        episode,
        size: sizeText || undefined,
        sizeBytes,
        mirrors: validMirrors,
      });
    }

    const seen = new Set<string>();
    const unique = releases.filter((r) => {
      if (season > 0 && r.season !== undefined && r.season !== season) return false;
      if (episode > 0 && r.episode !== episode) return false;
      const mirrorSig = r.mirrors
        .map((m) => m.resolverUrl.trim().replace(/\/+$/, '').toLowerCase())
        .sort()
        .join('|');
      if (!mirrorSig || seen.has(mirrorSig)) return false;
      seen.add(mirrorSig);
      return true;
    });

    return unique.sort((a, b) => b.resolution - a.resolution);
  }

  async resolveStream(
    release: Release,
    signal?: AbortSignal,
    excludeUrls?: ReadonlySet<string>
  ): Promise<PlaybackSource> {
    if (signal?.aborted) {
      const err = new Error('Stream resolution cancelled');
      err.name = 'AbortError';
      throw err;
    }
    if (!release.mirrors || release.mirrors.length === 0) {
      console.warn(`[4KHDHub] ❌ No mirrors available on release: "${release.filename}"`);
      throw new Error('No mirror available on release');
    }

    console.log(
      `[4KHDHub] 🚀 Resolving "${release.filename}" across ${release.mirrors.length} mirror(s) in parallel...`
    );

    const { url, label, headers, isSeekable } = await resolveMirrorsInParallel(
      release.mirrors,
      signal,
      { excludeUrls }
    );
    if (/\.(?:zip|rar|7z|tar)(?:\?|$)/i.test(url)) {
      throw new Error('Resolved mirror pointed to an archive file');
    }

    return {
      provider: 'fourkhdhub',
      url,
      sourceLabel: label || 'Direct Stream',
      title: release.filename,
      headers: headers || {
        'User-Agent': BROWSER_UA,
      },
      isSeekable,
    };
  }
}
