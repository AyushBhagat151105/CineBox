import axios from 'axios';
import { parse } from 'node-html-parser';
import {
  CatalogItem,
  MediaDetails,
  PlaybackSource,
  Release
} from '../../types/models';
import { cleanDisplayTitle, cleanMovieTitle, isSampleReleaseText, isSeriesTitle, normalizeArtworkUrl, parseReleaseTags, parseSizeBytes } from '../../utils';
import { MediaProvider } from '../base';
import { getActiveHDHub4uDomain } from './domain';
import { fetchHtmlText, hasNativeFetchText, resolveMirrorsInParallel } from './resolver';
import { PageHtmlCache } from '../../utils/pageCache';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export class HDHub4uProvider implements MediaProvider {
  id = 'hdhub4u' as const;
  name = 'HDHub4u';
  supportsSearch = true;
  supportsBollywood = true;

  private pageCache = new PageHtmlCache(60_000, 40);
  private client = axios.create({
    headers: { 'User-Agent': BROWSER_UA },
    timeout: 10000,
  });

  private fetchPostHtml(targetUrl: string): Promise<string> {
    return this.pageCache.getOrFetch(targetUrl, () =>
      fetchHtmlText(targetUrl, { timeoutMs: 10_000 })
    );
  }

  async search(query: string, page = 1): Promise<CatalogItem[]> {
    const domain = await getActiveHDHub4uDomain();

    // 1. First try HDHub4u's official Pingora fast search API with pagination
    try {
      const pingoraUrl = `https://search.pingora.fyi/collections/post/documents/search?q=${encodeURIComponent(
        query
      )}&page=${page}&limit=24&query_by=post_title,category,stars,director,imdb_id&query_by_weights=4,2,2,2,4&sort_by=sort_by_date:desc`;

      const pingoraData = hasNativeFetchText()
        ? JSON.parse(
            await fetchHtmlText(pingoraUrl, {
              headers: { Referer: 'https://hdhub4u.fast/' },
              timeoutMs: 5000,
            })
          )
        : (
            await this.client.get(pingoraUrl, {
              headers: { Referer: 'https://hdhub4u.fast/' },
              timeout: 5000,
            })
          ).data;

      const hits = pingoraData?.hits || [];
      if (hits.length > 0) {
        return hits.map((h: any) => {
          const doc = h.document;
          const rawTitle = doc.post_title || '';
          let postUrl = doc.permalink || '';
          try {
            const parsed = new URL(postUrl);
            postUrl = `${domain}${parsed.pathname}`;
          } catch {
            if (postUrl.startsWith('/')) postUrl = `${domain}${postUrl}`;
          }

          const yearMatch = rawTitle.match(/\b(19\d\d|20\d\d)\b/);
          const year = yearMatch ? yearMatch[1] : undefined;
          const isSeries = isSeriesTitle(rawTitle);

          return {
            id: {
              provider: 'hdhub4u',
              value: postUrl,
            },
            title: cleanMovieTitle(rawTitle),
            mediaType: isSeries ? 'series' : 'movie',
            year,
            posterUrl: doc.post_thumbnail,
            rating: doc.imdb_rating ? String(doc.imdb_rating) : undefined,
            availableProviders: ['hdhub4u'],
          };
        });
      }
    } catch {
      // Fallback to domain search
    }

    const searchUrl =
      page > 1
        ? `${domain}/page/${page}/?s=${encodeURIComponent(query)}`
        : `${domain}/?s=${encodeURIComponent(query)}`;

    try {
      const html = await fetchHtmlText(searchUrl, { timeoutMs: 10_000 });
      const root = parse(html);
      const items: CatalogItem[] = [];
      const seenUrls = new Set<string>();

      // HDHub4u posts are enclosed in <a> with nx-poster / thumb images or post items
      const links = root.querySelectorAll('a[href]');
      for (const el of links) {
        const href = el.getAttribute('href');
        if (!href) continue;

        if (
          href.includes('category') ||
          href.includes('tag') ||
          href.includes('page/') ||
          href === '/' ||
          href === '#'
        ) {
          continue;
        }

        const img = el.querySelector('img');
        if (!img) continue;

        const postUrl = href.startsWith('http') ? href : `${domain}${href}`;
        if (seenUrls.has(postUrl)) continue;

        let rawTitle =
          img.getAttribute('alt') ||
          img.getAttribute('title') ||
          el.getAttribute('title') ||
          el.text.trim() ||
          '';

        if (!rawTitle) continue;

        if (!href.includes('-movie') && !href.includes('/drive-') && !href.includes('season')) {
          continue;
        }

        seenUrls.add(postUrl);

        const posterUrl = img.getAttribute('src') || img.getAttribute('data-src');

        const yearMatch = rawTitle.match(/\b(19\d\d|20\d\d)\b/);
        const year = yearMatch ? yearMatch[1] : undefined;

        const isSeries = isSeriesTitle(rawTitle);

        items.push({
          id: {
            provider: 'hdhub4u',
            value: postUrl,
          },
          title: cleanMovieTitle(rawTitle),
          mediaType: isSeries ? 'series' : 'movie',
          year,
          posterUrl,
          availableProviders: ['hdhub4u'],
        });
      }

      return items;
    } catch (err) {
      console.warn('HDHub4u search error:', err);
      throw err;
    }
  }

  private async normalizePostUrl(postUrl: string): Promise<string> {
    const domain = await getActiveHDHub4uDomain();
    try {
      const parsed = new URL(postUrl);
      return `${domain}${parsed.pathname}`;
    } catch {
      return postUrl.startsWith('/') ? `${domain}${postUrl}` : postUrl;
    }
  }

  async details(
    postUrl: string,
    onBaseDetails?: (details: MediaDetails) => void
  ): Promise<MediaDetails> {
    const targetUrl = await this.normalizePostUrl(postUrl);
    const html = await this.fetchPostHtml(targetUrl);
    const root = parse(html);

    const rawTitle =
      root.querySelector('h1.page-title')?.text?.trim() ||
      root.querySelector('h1.entry-title')?.text?.trim() ||
      root.querySelector('h1')?.text?.trim() ||
      root.querySelector('title')?.text?.trim() ||
      '';
    const title = cleanMovieTitle(rawTitle);

    const yearMatch = rawTitle.match(/\b(19\d\d|20\d\d)\b/);
    const year = yearMatch ? yearMatch[1] : undefined;

    const rawPosterImg = root.querySelector('.post-thumbnail img, img.nx-poster, .entry-content img');
    let posterUrl =
      normalizeArtworkUrl(
        root.querySelector('meta[property="og:image"]')?.getAttribute('content')
      ) ||
      normalizeArtworkUrl(
        rawPosterImg?.getAttribute('data-src') ||
          rawPosterImg?.getAttribute('data-lazy-src') ||
          rawPosterImg?.getAttribute('src')
      );
    let fallbackPosterUrl: string | undefined;

    const paragraphs = root.querySelectorAll('.entry-content p');
    const entryHtml = root.querySelector('.entry-content')?.innerHTML || '';
    const entryText = parse(entryHtml.replace(/<br\s*\/?>/gi, '\n')).text || root.querySelector('.entry-content')?.text || '';
    const rawMetaDesc =
      root.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || '';
    const isSeoBoilerplate = /welcome to official hdhub4u|free download hd movies/i.test(rawMetaDesc);
    let description = isSeoBoilerplate ? '' : rawMetaDesc;
    if (!description && paragraphs.length > 0) {
      for (const p of paragraphs) {
        const text = p.text.replace(/\s+/g, ' ').trim();
        if (
          text.length > 50 &&
          !/welcome to official hdhub4u|free download hd movies|how to download/i.test(text)
        ) {
          description = text;
          break;
        }
      }
    }

    const fieldStop =
      '(?=\\s*(?:IMDb|Genre|Directed|Director|Stars|Starring|Cast|Actors|Runtime|Duration|Language|Storyline|Plot|Quality|Country|\\n|$))';
    let imdbRating = entryText.match(
      new RegExp(`IMDb\\s*Rating\\s*[:\\-]?\\s*([0-9]+(?:\\.[0-9]+)?)`, 'i')
    )?.[1];
    let director = entryText
      .match(new RegExp(`(?:Directed(?:\\s*by)?|Director)\\s*[:\\-]\\s*([^\\n\\r]+?)${fieldStop}`, 'i'))?.[1]
      ?.trim();
    let stars = entryText
      .match(new RegExp(`(?:Stars|Starring|Cast|Actors)\\s*[:\\-]\\s*([^\\n\\r]+?)${fieldStop}`, 'i'))?.[1]
      ?.trim();
    let duration = entryText
      .match(new RegExp(`(?:Runtime|Duration)\\s*[:\\-]\\s*([^\\n\\r]+?)${fieldStop}`, 'i'))?.[1]
      ?.trim();
    const rawGenres = entryText
      .match(new RegExp(`Genre(?:s)?\\s*[:\\-]\\s*([^\\n\\r]+?)${fieldStop}`, 'i'))?.[1]
      ?.trim();
    let genres = rawGenres
      ? rawGenres
          .split(/[,|/]/)
          .map((g) => g.trim())
          .filter(Boolean)
          .slice(0, 5)
      : [];
    let backdropUrl: string | undefined;

    const isSeries = isSeriesTitle(rawTitle) || /season-\d+|series/i.test(targetUrl);

    const imdbId = html.match(/imdb\.com\/title\/(tt\d+)/i)?.[1];
    const buildDetails = (): MediaDetails => ({
      id: {
        provider: 'hdhub4u',
        value: targetUrl,
      },
      imdbId,
      title,
      mediaType: isSeries ? 'series' : 'movie',
      year,
      posterUrl,
      fallbackPosterUrl,
      backdropUrl,
      description,
      imdbRating,
      director,
      stars,
      duration,
      genres: genres.length > 0 ? genres : ['Hindi', 'Regional'],
      dubs: [],
      seasons: [],
    });

    const baseDetails = buildDetails();
    if (imdbId && (!description || !imdbRating || !stars || !duration || genres.length === 0 || !posterUrl)) {
      onBaseDetails?.(baseDetails);
      try {
        const metaType = isSeries ? 'series' : 'movie';
        const cinemetaRaw = await fetchHtmlText(
          `https://v3-cinemeta.strem.io/meta/${metaType}/${imdbId}.json`,
          { timeoutMs: 2500 }
        );
        const parsedMeta = JSON.parse(cinemetaRaw)?.meta as
          | {
              description?: string;
              imdbRating?: string;
              cast?: string[];
              director?: string[];
              writer?: string[];
              runtime?: string;
              genres?: string[];
              poster?: string;
              background?: string;
            }
          | undefined;
        if (parsedMeta) {
          if (!description && parsedMeta.description) description = parsedMeta.description;
          if (!imdbRating && parsedMeta.imdbRating) imdbRating = parsedMeta.imdbRating;
          if (!stars && Array.isArray(parsedMeta.cast) && parsedMeta.cast.length > 0) {
            stars = parsedMeta.cast.join(', ');
          }
          if (!director && Array.isArray(parsedMeta.director) && parsedMeta.director.length > 0) {
            director = parsedMeta.director.join(', ');
          } else if (!director && Array.isArray(parsedMeta.writer) && parsedMeta.writer.length > 0) {
            director = parsedMeta.writer.slice(0, 2).join(', ');
          }
          if (!duration && parsedMeta.runtime) duration = parsedMeta.runtime;
          if (genres.length === 0 && Array.isArray(parsedMeta.genres) && parsedMeta.genres.length > 0) {
            genres = parsedMeta.genres.slice(0, 5);
          }
          if (parsedMeta.poster) {
            const cleanMetaPoster = normalizeArtworkUrl(parsedMeta.poster);
            if (cleanMetaPoster) {
              if (!posterUrl) posterUrl = cleanMetaPoster;
              else if (cleanMetaPoster !== posterUrl) fallbackPosterUrl = cleanMetaPoster;
            }
          }
          if (parsedMeta.background) backdropUrl = normalizeArtworkUrl(parsedMeta.background);
          return buildDetails();
        }
      } catch {
        // Optional Cinemeta enrichment; fall back silently to HTML details
      }
    }

    return baseDetails;
  }

  async releases(postUrl: string, season = 0, episode = 0): Promise<Release[]> {
    const targetUrl = await this.normalizePostUrl(postUrl);
    const html = await this.fetchPostHtml(targetUrl);
    const root = parse(html);
    const releases: Release[] = [];

    const rawTitle =
      root.querySelector('h1.page-title')?.text?.trim() ||
      root.querySelector('h1.entry-title')?.text?.trim() ||
      root.querySelector('h1')?.text?.trim() ||
      'HDHub4u Stream';
    const fallbackTitle = cleanDisplayTitle(rawTitle);

    const isSeriesPost = isSeriesTitle(rawTitle) || /season-\d+|series/i.test(postUrl);
    const postSeasonMatch = rawTitle.match(/season\s*(\d+)/i) || postUrl.match(/season-(\d+)/i);
    const defaultSeason = postSeasonMatch ? parseInt(postSeasonMatch[1], 10) : undefined;

    const entry = root.querySelector('.entry-content') || root;
    const blocks = entry.querySelectorAll('h2, h3, h4, h5, p');

    let currentEpisode: number | undefined;
    let activeSeason: number | undefined = defaultSeason;
    let activeQuality = '1080p FHD';
    let activeResolution = 1080;
    let activeReleaseContext = '';
    let inSampleSection = false;

    for (const el of blocks) {
      const text = el.text.replace(/\s+/g, ' ').trim();
      if (!text) continue;

      const hasLinksInBlock = Boolean(el.querySelector('a[href]'));
      const isSoonHeading = /\[\s*(?:coming\s+)?soon\s*\]|\bcoming\s+soon\b/i.test(text);
      const isSampleHeading = !hasLinksInBlock && isSampleReleaseText([text], rawTitle);
      if (!hasLinksInBlock && (isSoonHeading || isSampleHeading)) {
        activeReleaseContext = '';
        if (isSampleHeading) inSampleSection = true;
        continue;
      }

      // Check if this block defines a Season
      const seasonHeadingMatch = text.match(/\b(?:Season|S)[\s.:_-]*(\d+)\b/i);
      if (seasonHeadingMatch && !text.includes('Pack') && text.length < 50) {
        const nextSeason = parseInt(seasonHeadingMatch[1], 10);
        if (nextSeason !== activeSeason) {
          activeSeason = nextSeason;
          currentEpisode = undefined;
        }
      }

      // Track technical print headings (e.g. "1080p 10Bit HEVC", "DS4K WEB-DL", "1080p 60FPS")
      const qualityHeadingMatch = text.match(/\b(480p|360p|720p|1080p|2160p|4k|ds4k)\b/i);
      if (qualityHeadingMatch && text.length < 120 && !hasLinksInBlock) {
        inSampleSection = false;
        const q = qualityHeadingMatch[1].toLowerCase();
        if (q.includes('480') || q.includes('360')) { activeQuality = '480p'; activeResolution = 480; }
        else if (q.includes('720')) { activeQuality = '720p HD'; activeResolution = 720; }
        else if (q.includes('1080')) { activeQuality = '1080p FHD'; activeResolution = 1080; }
        else if (q.includes('2160') || q === '4k' || q === 'ds4k') { activeQuality = '4K UHD'; activeResolution = 2160; }
        if (!/welcome to|disclaimer|how to download/i.test(text)) {
          activeReleaseContext = text;
        }
      } else if (!hasLinksInBlock && /\b(?:hevc|x265|x264|10bit|60fps|web-dl|bluray|imax|remux|dual audio|ds4k)\b/i.test(text) && text.length < 120) {
        inSampleSection = false;
        activeReleaseContext = text;
      }

      // Check for download links in this block
      const links = el.querySelectorAll('a[href]');
      const dlLinks = links.filter((l) => {
        const href = l.getAttribute('href') || '';
        return (
          href.includes('hubcloud.') ||
          href.includes('hubdrive.') ||
          href.includes('greenmotors.') ||
          href.includes('greenmountmotors.') ||
          href.includes('technical-now.') ||
          href.includes('pixeldrain.') ||
          href.includes('hblinks.') ||
          (href.includes('/archives/') && !href.includes('hdhub4u'))
        );
      });

      if (dlLinks.length === 0) {
        // Check if this block is an Episode heading without links (e.g. "Episode 1")
        const epHeadingMatch = text.match(/\b(?:EPiSODE|Episode|Ep|E)[\s.:_-]*(\d{1,4})\b/i);
        if (epHeadingMatch && text.length < 50) {
          currentEpisode = parseInt(epHeadingMatch[1], 10);
        }
        continue;
      }

      // Filter out ZIP / RAR / 7Z / PACK archives - Video players cannot stream zipped files
      const isArchiveOrPack =
        /\b(?:zip|rar|7z|tar|pack|packs|batch)\b/i.test(text) ||
        /\bcomplete\s+(?:season|series|pack|collection|bundle)\b/i.test(text) ||
        /\.(?:zip|rar|7z|tar)(?:\?|$)/i.test(text) ||
        dlLinks.some((l) => /\/packs\//i.test(l.getAttribute('href') || ''));

      if (isArchiveOrPack) {
        continue;
      }

      const blockResRe = /\b(?:360p|480p|720p|1080p|2160p|4k|ds4k)\b/i;
      const textRes = text.match(blockResRe)?.[0]?.toLowerCase();
      const isSampleBlock = isSampleReleaseText(
        [text, ...dlLinks.map((l) => `${l.text} ${l.getAttribute('href') || ''}`)],
        rawTitle
      );
      if (isSampleBlock || (inSampleSection && !textRes)) {
        activeReleaseContext = '';
        continue;
      }
      if (textRes) inSampleSection = false;

      // Check if block or links specify an episode (e.g. "E01 - Drive", "EPiSODE 1 | WATCH", "Ep 02")
      const canScanLooseEp =
        isSeriesPost ||
        activeSeason !== undefined ||
        /\b(?:EPiSODE|Episode|Ep)\b/i.test(text) ||
        /\bS\d{1,2}[\s._-]*E\d{1,3}\b/i.test(text);
      const blockEpMatch = canScanLooseEp
        ? text.match(/\b(?:EPiSODE|Episode|Ep|E)[\s.:_-]*(\d{1,4})\b/i)
        : null;
      if (blockEpMatch) {
        currentEpisode = parseInt(blockEpMatch[1], 10);
      } else {
        for (const l of dlLinks) {
          const linkText = l.text.trim();
          const linkHref = l.getAttribute('href') || '';
          const lEpMatch =
            linkText.match(/\b(?:EPiSODE|Episode|Ep|E)[\s.:_-]*(\d{1,4})\b/i) ||
            linkHref.match(/\bS\d{1,2}E(\d{1,3})\b/i);
          if (lEpMatch) {
            currentEpisode = parseInt(lEpMatch[1], 10);
            break;
          }
        }
      }

      // On TV series, skip any release that could not be matched to an episode (prevents unplayable season packs)
      if ((defaultSeason !== undefined || activeSeason !== undefined) && currentEpisode === undefined) {
        continue;
      }

      // Parse size if present
      const sizeMatch = text.match(/(\d+(?:\.\d+)?\s*(?:GB|MB|GiB|MiB))/i);
      const sizeStr = sizeMatch ? sizeMatch[1] : undefined;
      const sizeBytes = parseSizeBytes(sizeStr);
      const sizeInMB = sizeBytes ? sizeBytes / (1024 * 1024) : undefined;

      const linkLabelJoined = dlLinks.map((l) => l.text.trim()).join(' ');
      const ctxRes = activeReleaseContext.match(blockResRe)?.[0]?.toLowerCase();
      const isHeadingBlock = /^H[2-5]$/i.test(el.tagName || '');
      const hasOwnCodec = /\b(?:hevc|x265|x264|av1)\b/i.test(text);
      const contextCompatible =
        Boolean(activeReleaseContext) &&
        !isHeadingBlock &&
        (!textRes || (!hasOwnCodec && (!ctxRes || textRes === ctxRes)));
      const targetText = (
        blockResRe.test(linkLabelJoined)
          ? linkLabelJoined
          : textRes
            ? text
            : activeReleaseContext || text
      ).toLowerCase();

      let quality = activeQuality;
      let resolution = activeResolution;

      if (/\b(?:480p|360p)\b/.test(targetText)) {
        quality = '480p';
        resolution = 480;
      } else if (/\b720p\b/.test(targetText)) {
        quality = '720p HD';
        resolution = 720;
      } else if (/\b1080p\b/.test(targetText)) {
        quality = '1080p FHD';
        resolution = 1080;
      } else if (/\b(?:4k|ds4k|2160p|uhd)\b/.test(targetText) && (!sizeInMB || sizeInMB >= 1500)) {
        quality = '4K UHD';
        resolution = 2160;
      } else if (sizeInMB !== undefined) {
        // Fallback quality based on physical file size
        if (sizeInMB < 600) {
          quality = '480p';
          resolution = 480;
        } else if (sizeInMB < 1800) {
          quality = '720p HD';
          resolution = 720;
        } else if (sizeInMB < 6000) {
          quality = '1080p FHD';
          resolution = 1080;
        } else {
          quality = '4K UHD';
          resolution = 2160;
        }
      }

      const cleanBoilerplate = (raw: string) =>
        raw
          .replace(/\b(?:instant\s*download|direct\s*download|watch\s*online|download\s*links?|drive|mirror|server\s*\d+)\b/gi, '')
          .replace(/^[\s\-–—|:·]+|[\s\-–—|:·]+$/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      const cleanedContext = contextCompatible ? cleanBoilerplate(activeReleaseContext) : '';
      const cleanedText = cleanBoilerplate(text);
      const cleanedLinks = cleanBoilerplate(linkLabelJoined);

      // Dedupe identical heading/block/link segments so "1080p HEVC [4GB]" never prints twice.
      const noteParts: string[] = [];
      for (const part of [cleanedContext, cleanedText, cleanedLinks]) {
        if (!part) continue;
        const normPart = part.toLowerCase();
        if (noteParts.some((existing) => existing.toLowerCase() === normPart || existing.toLowerCase().includes(normPart))) {
          continue;
        }
        noteParts.push(part);
      }
      const rawPrintSource = noteParts.join(' · ').trim();
      const titleLang = parseReleaseTags(rawTitle).language;
      const parsedPrint = parseReleaseTags(rawPrintSource || rawTitle, {
        audioLanguage: titleLang,
        size: sizeStr,
      });
      const traitSummary = parsedPrint.tags
        .filter((t) => t.type !== 'resolution' && t.type !== 'size')
        .map((t) => t.label)
        .slice(0, 4)
        .join(' · ');

      let filename: string;
      if (currentEpisode !== undefined) {
        const epStr = `E${currentEpisode < 10 ? '0' + currentEpisode : currentEpisode}`;
        filename = `${fallbackTitle} · ${epStr} (${quality}${sizeStr ? ` [${sizeStr}]` : ''})`;
      } else {
        const labelDetails = [traitSummary, sizeStr].filter(Boolean).join(' · ');
        filename = labelDetails
          ? `${fallbackTitle} · ${labelDetails} (${quality})`
          : `${fallbackTitle} (${quality})`;
      }

      const mirrors = dlLinks
        .map((l) => ({
          label: l.text.trim() || `Mirror (${quality})`,
          resolverUrl: l.getAttribute('href')!,
          directFile: false,
        }))
        .filter((m) => !/\.(?:zip|rar|7z|tar)(?:\?|$)/i.test(m.resolverUrl) && !/\/packs\//i.test(m.resolverUrl));

      if (mirrors.length === 0) continue;

      releases.push({
        provider: 'hdhub4u',
        filename,
        releaseName: rawPrintSource || undefined,
        quality,
        resolution,
        season: activeSeason,
        episode: currentEpisode,
        audioLanguage: parsedPrint.language || titleLang,
        size: sizeStr,
        sizeBytes,
        mirrors,
      });

      if (isHeadingBlock || (Boolean(textRes) && hasOwnCodec)) {
        activeReleaseContext = '';
      }
    }

    // Deduplicate by filename and sorted mirror URL set (ignores mirror ordering differences)
    const seen = new Set<string>();
    const unique = releases.filter((r) => {
      if (season > 0 && r.season !== undefined && r.season !== season) return false;
      if (episode > 0 && r.episode !== episode) return false;
      const mirrorSig = r.mirrors
        .map((m) => m.resolverUrl.trim().replace(/\/+$/, '').toLowerCase())
        .sort()
        .join('|');
      const key = `${r.filename}_${mirrorSig}`;
      if (seen.has(key)) return false;
      seen.add(key);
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
      console.warn(`[HDHub4u] ❌ No mirror available on release: "${release.filename}"`);
      throw new Error('No mirror available on release');
    }

    console.log(
      `[HDHub4u] 🚀 Resolving "${release.filename}" across ${release.mirrors.length} mirror(s) in parallel...`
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
      provider: 'hdhub4u',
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
