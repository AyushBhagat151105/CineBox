import { HTMLElement, parse } from 'node-html-parser';
import {
  CatalogItem,
  MediaDetails,
  PlaybackSource,
  Release,
} from '../../types/models';
import { cleanMovieTitle, isSampleReleaseText, isSeriesTitle, parseSizeBytes } from '../../utils';
import { MediaProvider } from '../base';
import { fetchHtmlText, resolveMirrorsInParallel } from '../hdhub4u/resolver';
import { PageHtmlCache } from '../../utils/pageCache';
import { getActiveDudeFilmsDomain } from './domain';

const GUJARATI_CATEGORY_ID = 225;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const AD_OR_UNSUPPORTED_HOST_RE =
  /profitableratecpm\.|profitablecpmratenetwork\.|effectivegatecpm\.|tinyurl\.|t\.me\/|telegram\.|pandafiles\.|mixdrop\.|fxslink\.|filepress\.|1cloudfile\.|filesgram\.|goflix\./i;

const GENERIC_POSTER_RE =
  /\/wp-content\/uploads\/.*(?:1080p|720p|480p|logo|ef902427)/i;

/** Strips DudeFilms release, language, quality, and file-size suffixes from post titles. */
export function cleanDudeFilmsTitle(rawTitle: string): string {
  const base = cleanMovieTitle(rawTitle)
    .replace(/^Download\s+/i, '')
    .replace(/\s*~\s*DudeFilms.*$/i, '')
    .replace(
      /\s+(?:Dual\s*audio|UNCUT|Gujarati\s+(?:Movie|Full\s*Movie|\d{3,4}p|WEB|HD|DVDRip)|Full\s*Movie|Movie\s+(?:WEB|HDTC|HDRip|DVDRip|BluRay)|(?:HQ[- ]?)?DS4K|WEB[- ]?DL|WEBRip|HDRip|HDTC|DVDRip|BluRay|iMAX|ESubs?|\{[^}]+\}).*$/i,
      ''
    )
    .replace(/\s*[-–—|]*\s*(?:480p|720p|1080p|2160p|4k)\b.*$/i, '')
    .replace(/\s*\[\s*\d+(?:\.\d+)?\s*(?:MB|GB|GiB|MiB)\s*\].*$/i, '')
    .replace(/[\s\-–—_|:]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return base || cleanMovieTitle(rawTitle);
}

function isSupportedPosterUrl(url?: string | null): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed.startsWith('http') || trimmed.startsWith('data:')) return false;
  return !GENERIC_POSTER_RE.test(trimmed);
}

function extractCardPoster(el: HTMLElement): string | undefined {
  const img = el.querySelector('img');
  if (!img) return undefined;
  const candidates = [
    img.getAttribute('data-src'),
    img.getAttribute('data-lazy-src'),
    img.getAttribute('src'),
  ];
  return candidates.find(isSupportedPosterUrl);
}

function parseQualityInfo(text: string): { quality: string; resolution: number } | null {
  const lower = text.toLowerCase();
  if (/\b(?:2160p|4k|uhd)\b/.test(lower)) return { quality: '4K UHD', resolution: 2160 };
  if (/\b1080p\b/.test(lower)) return { quality: '1080p FHD', resolution: 1080 };
  if (/\b720p\b/.test(lower)) return { quality: '720p HD', resolution: 720 };
  if (/\b(?:480p|360p)\b/.test(lower)) return { quality: '480p', resolution: 480 };
  return null;
}

function parseSizeLabel(text: string): string | undefined {
  const match = text.match(/(\d+(?:\.\d+)?\s*(?:GB|MB|GiB|MiB))/i);
  return match ? match[1].replace(/\s+/g, '').toUpperCase() : undefined;
}

function detectAudioLanguage(text: string): string {
  if (/dual\s*audio|hindi[\s\-+&,]+gujarati|gujarati[\s\-+&,]+hindi/i.test(text)) {
    return 'Hindi, Gujarati';
  }
  return 'Gujarati';
}

function isSupportedMirrorHref(href: string): boolean {
  if (!href.startsWith('http') || AD_OR_UNSUPPORTED_HOST_RE.test(href)) return false;
  if (/\.(?:zip|rar|7z|tar)(?:\?|$)/i.test(href)) return false;
  return (
    href.includes('dflinks.') ||
    href.includes('/archives/') ||
    href.includes('hubcloud.') ||
    href.includes('hubdrive.') ||
    href.includes('gdflix.') ||
    href.includes('pixeldrain.') ||
    href.includes('workers.dev') ||
    /\.(?:mkv|mp4|webm)(?:\?|$)/i.test(href)
  );
}

/** Parses DudeFilms category or search HTML into Gujarati CatalogItems. */
export function parseDudeFilmsCatalogHtml(html: string, baseDomain: string): CatalogItem[] {
  const root = parse(html);
  const cards = root.querySelectorAll('.simple-grid-grid-post');
  const items: CatalogItem[] = [];
  const seenUrls = new Set<string>();

  for (const card of cards) {
    const link =
      card.querySelector('h3.simple-grid-grid-post-title a[href]') ||
      card.querySelector('a.simple-grid-grid-post-thumbnail-link[href]') ||
      card.querySelector('a[href]');
    const rawHref = link?.getAttribute('href')?.trim();
    if (!rawHref) continue;

    if (
      rawHref === '/' ||
      rawHref === '#' ||
      rawHref.includes('/category/') ||
      rawHref.includes('/tag/') ||
      rawHref.includes('/page/')
    ) {
      continue;
    }

    const postUrl = rawHref.startsWith('http')
      ? rawHref
      : new URL(rawHref, baseDomain).toString();
    if (seenUrls.has(postUrl)) continue;
    seenUrls.add(postUrl);

    const img = card.querySelector('img');
    const rawTitle =
      card.querySelector('h3.simple-grid-grid-post-title a')?.text?.trim() ||
      img?.getAttribute('alt')?.trim() ||
      link?.getAttribute('title')?.trim() ||
      '';
    if (!rawTitle) continue;

    const year = rawTitle.match(/\b(19\d\d|20\d\d)\b/)?.[1];
    const isSeries = isSeriesTitle(rawTitle);

    items.push({
      id: {
        provider: 'dudefilms',
        value: postUrl,
      },
      title: cleanDudeFilmsTitle(rawTitle),
      mediaType: isSeries ? 'series' : 'movie',
      year,
      posterUrl: extractCardPoster(card),
      availableProviders: ['dudefilms'],
    });
  }

  return items;
}

/** Parses DudeFilms detail page HTML into structured MediaDetails. */
export function parseDudeFilmsDetailsHtml(html: string, postUrl: string): MediaDetails {
  const root = parse(html);
  const rawTitle =
    root.querySelector('h1.entry-title')?.text?.trim() ||
    root.querySelector('h1')?.text?.trim() ||
    root.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() ||
    '';

  const title = cleanDudeFilmsTitle(rawTitle);
  const year = rawTitle.match(/\b(19\d\d|20\d\d)\b/)?.[1];
  const isSeries = isSeriesTitle(rawTitle);

  const ogImage = root.querySelector('meta[property="og:image"]')?.getAttribute('content');
  const posterUrl = isSupportedPosterUrl(ogImage) ? ogImage : undefined;

  const entryText = root.querySelector('.entry-content')?.text || '';
  const imdbRating = entryText.match(/IMDB Rating\s*:\s*([0-9]+(?:\.[0-9]+)?)/i)?.[1];
  const director = entryText.match(/Directed\s*:\s*([^\n\r]+)/i)?.[1]?.trim();
  const stars = entryText.match(/Film Stars\s*:\s*([^\n\r]+)/i)?.[1]?.trim();
  const rawGenres = entryText.match(/Genre\s*:\s*([^\n\r]+)/i)?.[1]?.trim();
  const plotMatch = entryText.match(/Plot\s*:\s*([^\n\r]+)/i)?.[1]?.trim();

  const parsedGenres = rawGenres
    ? rawGenres
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean)
    : [];
  const genres = Array.from(new Set(['Gujarati', ...parsedGenres]));

  let description = plotMatch || '';
  if (!description) {
    const paragraphs = root.querySelectorAll('.entry-content p');
    for (const p of paragraphs) {
      const text = p.text.replace(/\s+/g, ' ').trim();
      if (
        text.length > 50 &&
        !/provide you super quality|disclaimer:|please do not use vpn|available in\s+480p/i.test(
          text
        )
      ) {
        description = text;
        break;
      }
    }
  }

  const imdbId = html.match(/imdb\.com\/title\/(tt\d+)/i)?.[1];

  return {
    id: {
      provider: 'dudefilms',
      value: postUrl,
    },
    imdbId,
    title,
    mediaType: isSeries ? 'series' : 'movie',
    year,
    posterUrl,
    description,
    imdbRating,
    director,
    stars,
    genres,
    dubs: [],
    seasons: [],
  };
}

/** Parses DudeFilms detail page HTML into quality-sorted Release candidates. */
export function parseDudeFilmsReleasesHtml(html: string, postUrl: string): Release[] {
  const root = parse(html);
  const rawTitle =
    root.querySelector('h1.entry-title')?.text?.trim() ||
    root.querySelector('h1')?.text?.trim() ||
    'DudeFilms Release';
  const cleanTitle = cleanDudeFilmsTitle(rawTitle);
  const postAudio = detectAudioLanguage(rawTitle);

  const entry = root.querySelector('.entry-content') || root;
  const blocks = entry.querySelectorAll('h2, h3, h4, h5, p');

  let activeContext = '';
  let inSampleSection = false;
  const releases: Release[] = [];
  const seenMirrorUrls = new Set<string>();

  for (const block of blocks) {
    const text = block.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;

    const links = block.querySelectorAll('a[href]');
    const mirrorLinks = links.filter((link) => {
      const href = (link.getAttribute('href') || '').trim();
      return isSupportedMirrorHref(href);
    });

    if (mirrorLinks.length === 0) {
      if (/\[\s*(?:coming\s+)?soon\s*\]|\bcoming\s+soon\b/i.test(text)) {
        activeContext = '';
        continue;
      }
      if (isSampleReleaseText([text], rawTitle)) {
        activeContext = '';
        inSampleSection = true;
        continue;
      }
      const isBoilerplateSummary =
        /available in\s+480p|qualities for your|download hd 720p|super quality/i.test(text);
      if (!isBoilerplateSummary && parseQualityInfo(text) && text.length < 180) {
        inSampleSection = false;
        activeContext = text;
      }
      continue;
    }

    const isSampleBlock = isSampleReleaseText(
      [text, ...mirrorLinks.map((l) => `${l.text} ${l.getAttribute('href') || ''}`)],
      rawTitle
    );
    if (isSampleBlock || (inSampleSection && !parseQualityInfo(text))) {
      activeContext = '';
      continue;
    }
    inSampleSection = false;

    const mirrors = mirrorLinks
      .map((link) => ({
        label: link.text.replace(/\s+/g, ' ').trim() || 'Mirror',
        resolverUrl: link.getAttribute('href')!.trim(),
        directFile: /\.(?:mkv|mp4|webm)(?:\?|$)/i.test(link.getAttribute('href')!.trim()),
      }))
      .filter((m) => {
        if (seenMirrorUrls.has(m.resolverUrl)) return false;
        seenMirrorUrls.add(m.resolverUrl);
        return true;
      });

    if (mirrors.length === 0) continue;

    const contextText = `${activeContext} ${text}`;
    const mirrorUrlsText = mirrors.map((m) => `${m.label} ${m.resolverUrl}`).join(' ');

    const parsedQuality =
      parseQualityInfo(text) ||
      parseQualityInfo(activeContext) ||
      parseQualityInfo(mirrorUrlsText) ||
      parseQualityInfo(rawTitle) ||
      { quality: '720p HD', resolution: 720 };

    const size = parseSizeLabel(contextText) || parseSizeLabel(mirrorUrlsText);
    const sizeBytes = parseSizeBytes(size);
    const audioLanguage = detectAudioLanguage(`${rawTitle} ${contextText}`);
    const filename = `${cleanTitle} (${parsedQuality.quality}${size ? ` [${size}]` : ''})`;
    const releaseName = [parsedQuality.quality, size, audioLanguage || postAudio]
      .filter(Boolean)
      .join(' · ');

    releases.push({
      provider: 'dudefilms',
      filename,
      releaseName,
      quality: parsedQuality.quality,
      resolution: parsedQuality.resolution,
      size,
      sizeBytes,
      audioLanguage: audioLanguage || postAudio,
      mirrors,
    });
  }

  // Fallback scan across .entry-content links if structured heading blocks missed direct mirrors
  if (releases.length === 0) {
    for (const link of entry.querySelectorAll('a[href]')) {
      const resolverUrl = (link.getAttribute('href') || '').trim();
      if (!isSupportedMirrorHref(resolverUrl) || seenMirrorUrls.has(resolverUrl)) continue;
      if (isSampleReleaseText([link.text, resolverUrl], rawTitle)) continue;
      seenMirrorUrls.add(resolverUrl);
      const linkContext = `${link.text} ${resolverUrl} ${rawTitle}`;
      const parsedQuality = parseQualityInfo(linkContext) || {
        quality: '720p HD',
        resolution: 720,
      };
      const size = parseSizeLabel(rawTitle);
      const sizeBytes = parseSizeBytes(size);
      const releaseName = [parsedQuality.quality, size, postAudio].filter(Boolean).join(' · ');
      releases.push({
        provider: 'dudefilms',
        filename: `${cleanTitle} (${parsedQuality.quality}${size ? ` [${size}]` : ''})`,
        releaseName,
        quality: parsedQuality.quality,
        resolution: parsedQuality.resolution,
        size,
        sizeBytes,
        audioLanguage: postAudio,
        mirrors: [
          {
            label: link.text.replace(/\s+/g, ' ').trim() || `Mirror (${parsedQuality.quality})`,
            resolverUrl,
            directFile: /\.(?:mkv|mp4|webm)(?:\?|$)/i.test(resolverUrl),
          },
        ],
      });
    }
  }

  const seenReleaseKeys = new Set<string>();
  const unique = releases.filter((r) => {
    const mirrorSig = r.mirrors
      .map((m) => m.resolverUrl.trim().replace(/\/+$/, '').toLowerCase())
      .sort()
      .join('|');
    const key = `${r.filename}_${mirrorSig}`;
    if (seenReleaseKeys.has(key)) return false;
    seenReleaseKeys.add(key);
    return true;
  });

  return unique.sort((a, b) => b.resolution - a.resolution);
}

/** Gujarati movie catalog provider backed by DudeFilms (`cat=225`). */
export class DudeFilmsProvider implements MediaProvider {
  id = 'dudefilms' as const;
  name = 'DudeFilms';
  supportsSearch = true;
  supportsBollywood = false;

  private pageCache = new PageHtmlCache(60_000, 40);

  private fetchPostHtml(targetUrl: string): Promise<string> {
    return this.pageCache.getOrFetch(targetUrl, () =>
      fetchHtmlText(targetUrl, { timeoutMs: 10_000 })
    );
  }

  private async normalizePostUrl(postUrl: string): Promise<string> {
    const domain = await getActiveDudeFilmsDomain();
    try {
      const parsed = new URL(postUrl);
      return `${domain}${parsed.pathname}${parsed.search}`;
    } catch {
      return postUrl.startsWith('/') ? `${domain}${postUrl}` : postUrl;
    }
  }

  async browse(page = 1): Promise<CatalogItem[]> {
    const domain = await getActiveDudeFilmsDomain();
    const url =
      page > 1
        ? `${domain}/category/gujarati/page/${page}/`
        : `${domain}/category/gujarati/`;

    try {
      const html = await fetchHtmlText(url, { timeoutMs: 10_000 });
      return parseDudeFilmsCatalogHtml(html, domain);
    } catch (err) {
      if (page > 1) return [];
      console.warn(`DudeFilms browse (page ${page}) error:`, err);
      throw err;
    }
  }

  async search(query: string, page = 1): Promise<CatalogItem[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const domain = await getActiveDudeFilmsDomain();
    const searchUrl =
      page > 1
        ? `${domain}/page/${page}/?s=${encodeURIComponent(trimmed)}&cat=${GUJARATI_CATEGORY_ID}`
        : `${domain}/?s=${encodeURIComponent(trimmed)}&cat=${GUJARATI_CATEGORY_ID}`;

    try {
      const html = await fetchHtmlText(searchUrl, { timeoutMs: 10_000 });
      return parseDudeFilmsCatalogHtml(html, domain);
    } catch (err) {
      if (page > 1) return [];
      console.warn('DudeFilms search error:', err);
      throw err;
    }
  }

  async details(postUrl: string): Promise<MediaDetails> {
    const targetUrl = await this.normalizePostUrl(postUrl);
    const html = await this.fetchPostHtml(targetUrl);
    return parseDudeFilmsDetailsHtml(html, postUrl);
  }

  async releases(postUrl: string): Promise<Release[]> {
    const targetUrl = await this.normalizePostUrl(postUrl);
    const html = await this.fetchPostHtml(targetUrl);
    return parseDudeFilmsReleasesHtml(html, postUrl);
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
      throw new Error('No mirror available on release');
    }

    const { url, label, headers, isSeekable } = await resolveMirrorsInParallel(
      release.mirrors,
      signal,
      { excludeUrls }
    );
    if (/\.(?:zip|rar|7z|tar)(?:\?|$)/i.test(url)) {
      throw new Error('Resolved mirror pointed to an archive file');
    }

    return {
      provider: 'dudefilms',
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
