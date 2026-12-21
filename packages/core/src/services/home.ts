import { aggregator } from '../providers';
import { getActiveHDHub4uDomain } from '../providers/hdhub4u/domain';
import { CatalogItem } from '../types/models';
import { scorePingoraTitleMatch } from '../utils/collections';
import { cleanMovieTitle } from '../utils';

const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const PINGORA_SEARCH_URL = 'https://search.pingora.fyi/collections/post/documents/search';
const REQUEST_TIMEOUT_MS = 6500;
const SHELF_LIMIT = 18;

export interface CinemetaMeta {
  id: string;
  imdb_id?: string;
  type: 'movie' | 'series';
  name: string;
  poster?: string;
  background?: string;
  description?: string;
  imdbRating?: string;
  year?: string;
  releaseInfo?: string;
  genres?: string[];
  genre?: string[];
}

export interface PingoraDoc {
  imdb_id?: string;
  post_title?: string;
  permalink?: string;
  post_thumbnail?: string;
  imdb_rating?: string | number;
  category?: string[];
  sort_by_date?: number;
}

export interface HomeCuratedFeeds {
  topRatedImdb: CatalogItem[];
  trendingMovies: CatalogItem[];
  popularSeries: CatalogItem[];
  latestReleases: CatalogItem[];
  fourKUhd: CatalogItem[];
  actionThrillers: CatalogItem[];
  sciFiPicks: CatalogItem[];
  bollywoodHindi: CatalogItem[];
  gujaratiMovies: CatalogItem[];
  animeTrending: CatalogItem[];
}

export interface SpotlightSlide {
  eyebrow: string;
  item: CatalogItem;
}

function extractCleanYear(raw?: string): string | undefined {
  if (!raw) return undefined;
  const match = raw.match(/\b(19\d\d|20\d\d)\b/);
  return match ? match[1] : undefined;
}

function normalizeDedupKey(title: string, year?: string): string {
  const base = cleanMovieTitle(title)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return year ? `${base}_${year}` : base;
}

function upgradePosterUrl(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace('/poster/small/', '/poster/medium/');
}

function scorePingoraDoc(doc: PingoraDoc): number {
  const title = (doc.post_title || '').toLowerCase();
  let score = 0;
  if (title.includes('imax') || title.includes('ds4k')) score += 4;
  if (title.includes('web-dl') || title.includes('bluray') || title.includes('brrip')) score += 3;
  if (title.includes('hindi') || title.includes('dual audio')) score += 2;
  if (title.includes('all episodes') || title.includes('complete')) score += 2;
  if (title.includes('predvd') || title.includes('hdcam') || title.includes('camrip')) score -= 6;
  return score;
}

async function fetchJsonWithTimeout<T>(url: string, headers?: Record<string, string>): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) CineBox/2.3',
        ...headers,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCinemetaCatalog(path: string): Promise<CinemetaMeta[]> {
  const data = await fetchJsonWithTimeout<{ metas?: CinemetaMeta[] }>(`${CINEMETA_BASE}${path}`);
  const metas = Array.isArray(data?.metas) ? data.metas : [];
  return metas.slice(0, 50);
}

export async function matchImdbIdsToPingora(imdbIds: string[], activeDomain: string) {
  const ranked = await rankPingoraMatches(imdbIds, activeDomain);
  return new Map(Array.from(ranked, ([id, docs]) => [id, docs[0]]));
}

export async function rankPingoraMatches(
  imdbIds: string[],
  activeDomain: string,
  expectedTitles?: Map<string, string>
): Promise<Map<string, PingoraDoc[]>> {
  const uniqueIds = Array.from(new Set(imdbIds.filter((id) => /^tt\d+$/.test(id))));
  const byImdb = new Map<string, { doc: PingoraDoc; score: number }[]>();
  if (uniqueIds.length === 0) return new Map();

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += 40) {
    chunks.push(uniqueIds.slice(i, i + 40));
  }

  const responses = await Promise.all(
    chunks.map((chunk) => {
      const filterExpr = encodeURIComponent(`imdb_id:[${chunk.join(',')}]`);
      const url = `${PINGORA_SEARCH_URL}?q=*&query_by=post_title&filter_by=${filterExpr}&per_page=100&sort_by=sort_by_date:desc`;
      return fetchJsonWithTimeout<{ hits?: { document?: PingoraDoc }[] }>(url, {
        Referer: 'https://hdhub4u.fast/',
      });
    })
  );

  for (const res of responses) {
    for (const hit of res?.hits || []) {
      const doc = hit?.document;
      const imdbId = doc?.imdb_id;
      if (!doc || !imdbId || !doc.permalink) continue;

      const expectedTitle = expectedTitles?.get(imdbId);
      const titleScore = expectedTitle
        ? scorePingoraTitleMatch(doc.post_title || '', expectedTitle)
        : 0;
      if (expectedTitle && titleScore === 0) continue;

      let resolvedPermalink = doc.permalink;
      try {
        const parsed = new URL(resolvedPermalink);
        resolvedPermalink = `${activeDomain}${parsed.pathname}`;
      } catch {
        if (resolvedPermalink.startsWith('/')) {
          resolvedPermalink = `${activeDomain}${resolvedPermalink}`;
        }
      }

      const candidate: PingoraDoc = { ...doc, permalink: resolvedPermalink };
      const score = scorePingoraDoc(candidate) + titleScore;
      const entries = byImdb.get(imdbId) ?? [];
      entries.push({ doc: candidate, score });
      byImdb.set(imdbId, entries);
    }
  }

  return new Map(Array.from(byImdb, ([id, entries]) => [
    id, entries.sort((a, b) => b.score - a.score).map(entry => entry.doc),
  ]));
}

/**
 * Converts Cinemeta recommendation items into playable CatalogItems matched in Pingora,
 * keeping true 16:9 backdrop art, IMDb ratings, and synopses.
 */
export function mergeCinemetaWithPlayable(
  metas: CinemetaMeta[],
  playableMap: Map<string, PingoraDoc>
): CatalogItem[] {
  const results: CatalogItem[] = [];

  for (const meta of metas) {
    const imdbId = meta.imdb_id || meta.id;
    const doc = playableMap.get(imdbId);
    if (!doc?.permalink) continue;

    const primaryPoster = doc.post_thumbnail || upgradePosterUrl(meta.poster);
    const secondaryPoster =
      doc.post_thumbnail && meta.poster ? upgradePosterUrl(meta.poster) : undefined;

    results.push({
      id: {
        provider: 'hdhub4u',
        value: doc.permalink,
      },
      title: cleanMovieTitle(meta.name || doc.post_title || ''),
      mediaType: meta.type === 'series' ? 'series' : 'movie',
      year: extractCleanYear(meta.year || meta.releaseInfo || doc.post_title),
      posterUrl: primaryPoster,
      fallbackPosterUrl: secondaryPoster !== primaryPoster ? secondaryPoster : undefined,
      backdropUrl: meta.background,
      rating: meta.imdbRating || (doc.imdb_rating ? String(doc.imdb_rating) : undefined),
      description: meta.description,
      availableProviders: ['hdhub4u'],
    });
  }

  return results;
}

/**
 * Filters a shelf against previously shown items across Home rows so cards never repeat.
 */
export function takeUniqueForShelf(
  items: CatalogItem[],
  seenKeys: Set<string>,
  limit = SHELF_LIMIT
): CatalogItem[] {
  const picked: CatalogItem[] = [];

  for (const item of items) {
    const urlKey = `${item.id.provider}:${item.id.value}`;
    const titleKey = normalizeDedupKey(item.title, item.year);
    if (seenKeys.has(urlKey) || seenKeys.has(titleKey)) {
      continue;
    }
    seenKeys.add(urlKey);
    seenKeys.add(titleKey);
    picked.push(item);
    if (picked.length >= limit) break;
  }

  return picked;
}

/**
 * Builds an auto-rotating editorial spotlight deck across categories (never Continue Watching),
 * prioritizing items with true 16:9 backdrop art and IMDb ratings.
 */
export function buildHomeSpotlightDeck(
  feeds: HomeCuratedFeeds,
  maxSlides = 7
): SpotlightSlide[] {
  const pools: { eyebrow: string; items: CatalogItem[] }[] = [
    { eyebrow: 'Top Rated on IMDb', items: feeds.topRatedImdb },
    { eyebrow: 'Binge-worthy series', items: feeds.popularSeries },
    { eyebrow: 'Latest releases', items: feeds.latestReleases },
    { eyebrow: 'Trending cinema', items: feeds.trendingMovies },
    { eyebrow: '4K Ultra HD', items: feeds.fourKUhd },
    { eyebrow: 'Gujarati Cinema', items: feeds.gujaratiMovies },
    { eyebrow: 'Action & thrillers', items: feeds.actionThrillers },
    { eyebrow: 'Bollywood & Hindi', items: feeds.bollywoodHindi },
  ];

  const slides: SpotlightSlide[] = [];
  const usedKeys = new Set<string>();

  const scoreForHero = (item: CatalogItem): number => {
    let score = 0;
    if (item.backdropUrl) score += 4;
    if (item.description) score += 2;
    const r = parseFloat(item.rating || '0') || 0;
    score += r;
    return score;
  };

  for (const pool of pools) {
    if (slides.length >= maxSlides) break;
    const candidates = pool.items
      .filter((item) => {
        const urlKey = `${item.id.provider}:${item.id.value}`;
        const titleKey = normalizeDedupKey(item.title, item.year);
        return !usedKeys.has(urlKey) && !usedKeys.has(titleKey);
      })
      .sort((a, b) => scoreForHero(b) - scoreForHero(a));

    const pick = candidates[0];
    if (!pick) continue;

    usedKeys.add(`${pick.id.provider}:${pick.id.value}`);
    usedKeys.add(normalizeDedupKey(pick.title, pick.year));
    slides.push({ eyebrow: pool.eyebrow, item: pick });
  }

  return slides;
}

export async function fetchFreshHomeFeedsFromNetwork(onPartial?: (feeds: HomeCuratedFeeds) => void): Promise<HomeCuratedFeeds> {
  const browse = (category: Parameters<typeof aggregator.browseCategory>[0]) =>
    aggregator.browseCategory(category, 1).catch(() => []);

  const browsePromise = Promise.all([browse('all'), browse('4k'), browse('bollywood')]);
  const gujaratiPromise = browse('gujarati');
  const animePromise = browse('anime');
  const imdbPromise = Promise.all([
    fetchCinemetaCatalog('/catalog/movie/imdbRating.json'),
    fetchCinemetaCatalog('/catalog/series/imdbRating.json'),
  ]).then(([movies, series]) => [...movies.slice(0, 22), ...series.slice(0, 14)]);
  const domainPromise = getActiveHDHub4uDomain().catch(() => 'https://hdhub4u.eco');

  const [movieTop, seriesTop, actionTop, thrillerTop, sciFiTop, activeDomain] = await Promise.all([
    fetchCinemetaCatalog('/catalog/movie/top.json'),
    fetchCinemetaCatalog('/catalog/series/top.json'),
    fetchCinemetaCatalog('/catalog/movie/top/genre=Action.json'),
    fetchCinemetaCatalog('/catalog/movie/top/genre=Thriller.json'),
    fetchCinemetaCatalog('/catalog/movie/top/genre=Sci-Fi.json'),
    domainPromise,
  ]);

  const getImdbIds = (metas: CinemetaMeta[]) => metas.map((meta) => meta.imdb_id || meta.id);
  const coreIds = getImdbIds([...movieTop, ...seriesTop, ...actionTop, ...thrillerTop, ...sciFiTop]);
  const coreIdSet = new Set(coreIds);
  const imdbMatches = imdbPromise.then(async (candidates) => ({
    candidates,
    matches: await matchImdbIdsToPingora(
      getImdbIds(candidates).filter((id) => !coreIdSet.has(id)),
      activeDomain
    ),
  }));

  const [corePlayable, [latestRaw, fourKRaw, bollywoodRaw]] = await Promise.all([
    matchImdbIdsToPingora(coreIds, activeDomain),
    browsePromise,
  ]);

  function buildFeeds(
    topRatedMetas: CinemetaMeta[],
    playableMap: Map<string, PingoraDoc>,
    gujaratiRaw: CatalogItem[],
    animeRaw: CatalogItem[],
    seriesFallback: CatalogItem[] = []
  ): HomeCuratedFeeds {
    const seenKeys = new Set<string>();
    let popularSeries = takeUniqueForShelf(
      mergeCinemetaWithPlayable(seriesTop, playableMap),
      seenKeys
    );
    const latestReleases = takeUniqueForShelf(latestRaw, seenKeys);
    const trendingMovies = takeUniqueForShelf(
      mergeCinemetaWithPlayable(movieTop, playableMap),
      seenKeys
    );
    const fourKUhd = takeUniqueForShelf(fourKRaw, seenKeys);
    const actionThrillers = takeUniqueForShelf(
      mergeCinemetaWithPlayable([...actionTop, ...thrillerTop], playableMap),
      seenKeys
    );
    const sciFiPicks = takeUniqueForShelf(mergeCinemetaWithPlayable(sciFiTop, playableMap), seenKeys);
    const bollywoodHindi = takeUniqueForShelf(bollywoodRaw, seenKeys);
    const gujaratiMovies = takeUniqueForShelf(gujaratiRaw, seenKeys);
    const animeTrending = takeUniqueForShelf(animeRaw, seenKeys);
    if (popularSeries.length === 0) {
      popularSeries = takeUniqueForShelf(seriesFallback, seenKeys);
    }
    // Build Top Rated on IMDb after core shelves so late-arriving IMDb data never reshuffles rendered shelves or duplicates cards.
    const topRatedCandidates = mergeCinemetaWithPlayable(topRatedMetas, playableMap)
      .sort((a, b) => (parseFloat(b.rating || '0') || 0) - (parseFloat(a.rating || '0') || 0));
    const topRatedImdb = takeUniqueForShelf(topRatedCandidates, seenKeys, 16);

    return {
      topRatedImdb,
      trendingMovies,
      popularSeries,
      latestReleases,
      fourKUhd,
      actionThrillers,
      sciFiPicks,
      bollywoodHindi,
      gujaratiMovies,
      animeTrending,
    };
  }

  const coreFeeds = buildFeeds([], corePlayable, [], []);
  if (Object.values(coreFeeds).some(items => items.length)) {
    onPartial?.(coreFeeds);
  }

  const seriesPromise = coreFeeds.popularSeries.length === 0 ? browse('series') : undefined;
  const [{ candidates, matches }, gujaratiRaw, animeRaw] = await Promise.all([
    imdbMatches,
    gujaratiPromise,
    animePromise,
  ]);
  const playableMap = new Map([...corePlayable, ...matches]);
  let data = buildFeeds(candidates, playableMap, gujaratiRaw, animeRaw);
  if (data.popularSeries.length === 0) {
    data = buildFeeds(
      candidates,
      playableMap,
      gujaratiRaw,
      animeRaw,
      await (seriesPromise ?? browse('series'))
    );
  }

  return data;
}
