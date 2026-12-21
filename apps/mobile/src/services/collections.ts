import AsyncStorage from '@react-native-async-storage/async-storage';
import bundledCollections from '../../assets/data/collections.json';
import { aggregator } from '@cinebox/core/providers';
import { getActiveHDHub4uDomain } from '@cinebox/core/providers/hdhub4u/domain';
import {
  CollectionFilm,
  CollectionPlayableMatch,
  CollectionsDataset,
  LiveSeriesSearchResult,
  MovieCollection,
} from '@/types';
import { isValidCollectionsDataset, selectSagaMatches } from '@/utils/collections';
import { rankPingoraMatches } from './recommendations';

const COLLECTIONS_CACHE_KEY = '@cinebox_collections_cache_v1';
const COLLECTIONS_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const COLLECTIONS_REMOTE_URL =
  'https://raw.githubusercontent.com/AyushBhagat151105/CineBox/main/assets/data/collections.json';
const SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const WIKIDATA_UA = 'CineBox-App/2.4 (https://github.com/AyushBhagat151105/CineBox)';

const liveCollectionCache = new Map<string, MovieCollection>();
let memoryDataset: CollectionsDataset | null = null;

export function getBundledCollections(): CollectionsDataset {
  return bundledCollections as unknown as CollectionsDataset;
}

export function getCachedCollectionBySlug(slug: string): MovieCollection | null {
  if (slug.startsWith('wd:')) {
    return liveCollectionCache.get(slug) ?? null;
  }
  const ds = memoryDataset ?? getBundledCollections();
  return ds.collections.find((c) => c.slug === slug) ?? null;
}

/**
 * Loads auto-updated collections from GitHub raw with AsyncStorage cache
 * and bundled JSON offline fallback.
 */
export async function loadCollectionsDataset(forceRefresh = false): Promise<CollectionsDataset> {
  if (!forceRefresh && memoryDataset) return memoryDataset;

  let cached: { savedAt: number; data: CollectionsDataset } | null = null;
  try {
    const raw = await AsyncStorage.getItem(COLLECTIONS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.savedAt === 'number' && isValidCollectionsDataset(parsed.data)) {
        cached = parsed;
      }
    }
  } catch {}

  const bundled = getBundledCollections();
  if (cached && cached.data.updatedAt < bundled.updatedAt) cached = null;
  const isFresh = cached && Date.now() - cached.savedAt < COLLECTIONS_CACHE_TTL_MS;
  if (!forceRefresh && isFresh && cached) {
    memoryDataset = cached.data;
    return cached.data;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(COLLECTIONS_REMOTE_URL, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const json: unknown = await res.json();
      if (isValidCollectionsDataset(json) && json.updatedAt >= (cached?.data ?? bundled).updatedAt) {
        memoryDataset = json;
        await AsyncStorage.setItem(
          COLLECTIONS_CACHE_KEY,
          JSON.stringify({ savedAt: Date.now(), data: json })
        ).catch(() => {});
        return json;
      }
    }
  } catch {}

  const fallback = cached?.data ?? bundled;
  memoryDataset = fallback;
  return fallback;
}

/**
 * Batch-resolves every IMDb ID in a collection against Pingora in one request.
 */
export async function resolveCollectionPlayability(
  items: CollectionFilm[]
): Promise<Record<string, CollectionPlayableMatch[]>> {
  const map: Record<string, CollectionPlayableMatch[]> = {};
  if (items.length === 0) return map;
  try {
    const activeDomain = await getActiveHDHub4uDomain().catch(() => 'https://hdhub4u.eco');
    const expectedTitles = new Map(items.map((item) => [item.imdbId, item.title]));
    const docs = await rankPingoraMatches(
      items.map((item) => item.imdbId),
      activeDomain,
      expectedTitles
    );
    await Promise.all(items.map(async film => {
      const matches = docs.get(film.imdbId);
      if (!matches) return;
      const ranked = selectSagaMatches(film, matches.map(doc => ({
        id: { provider: 'hdhub4u', value: doc.permalink! },
        title: doc.post_title || film.title,
        posterUrl: doc.post_thumbnail,
        mediaType: film.mediaType ?? 'movie',
      })), { matchedByImdb: true });
      map[film.imdbId] = ranked;
      // Some season posts lack the show's IMDb ID. Only search when the sequence has a gap.
      if (ranked.some((match, index) => match.season !== undefined && match.season > index + 1)) {
        const results = await aggregator.getProvider('hdhub4u')?.search(film.title).catch(() => []);
        if (results?.length) map[film.imdbId] = selectSagaMatches(film, results, { ranked });
      }
    }));
  } catch {}
  return map;
}

const FILM_SERIES_HINT_RE = /\b(film|movie|franchise|universe|series|trilogy|saga|cinematic)\b/i;

/**
 * Searches Wikidata live for any unlisted film franchise/trilogy (no API key).
 */
export async function searchWikidataSeries(query: string): Promise<LiveSeriesSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const url = `${WIKIDATA_API}?action=wbsearchentities&search=${encodeURIComponent(
    trimmed
  )}&language=en&format=json&limit=10`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKIDATA_UA, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list: LiveSeriesSearchResult[] = [];
    for (const item of data?.search ?? []) {
      const qid = typeof item?.id === 'string' ? item.id : '';
      const label = typeof item?.label === 'string' ? item.label : '';
      const description = typeof item?.description === 'string' ? item.description : '';
      if (!/^Q\d+$/.test(qid) || !label) continue;
      if (description && !FILM_SERIES_HINT_RE.test(description)) continue;
      list.push({ qid, label, description });
    }
    return list.slice(0, 6);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function normalizeArtUrl(url?: string): string {
  if (!url) return '';
  return url
    .replace('://images.metahub.space/', '://live.metahub.space/')
    .replace('/poster/small/', '/poster/medium/');
}

async function fetchCinemetaFilm(imdbId: string, fallbackTitle: string, releaseDate: string): Promise<CollectionFilm> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${CINEMETA_BASE}/meta/movie/${imdbId}.json`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const meta = (await res.json())?.meta;
      if (meta) {
        return {
          imdbId,
          title: meta.name || fallbackTitle,
          year: meta.releaseInfo ? String(meta.releaseInfo).slice(0, 4) : releaseDate.slice(0, 4),
          releaseDate,
          posterUrl: normalizeArtUrl(meta.poster),
          backdropUrl: normalizeArtUrl(meta.background),
          rating: meta.imdbRating ? String(meta.imdbRating) : '',
          runtime: meta.runtime || '',
          description: meta.description || '',
        };
      }
    }
  } catch {}
  return {
    imdbId,
    title: fallbackTitle || imdbId,
    year: releaseDate.slice(0, 4),
    releaseDate,
    posterUrl: '',
    backdropUrl: '',
    rating: '',
    runtime: '',
    description: '',
  };
}

/**
 * Fetches an arbitrary Wikidata film series live in release order and enriches via Cinemeta.
 */
export async function fetchLiveWikidataCollection(
  qid: string,
  title: string,
  description = ''
): Promise<MovieCollection | null> {
  if (!/^Q\d+$/.test(qid)) return null;
  const slug = `wd:${qid}`;
  const cached = liveCollectionCache.get(slug);
  if (cached) return cached;

  const query = `
    SELECT ?imdb (MIN(?date) AS ?release) (MIN(?ord) AS ?ordinal) (SAMPLE(?lbl) AS ?title) WHERE {
      ?film wdt:P31 wd:Q11424 ; wdt:P345 ?imdb .
      { ?film wdt:P179 wd:${qid} . } UNION { ?film wdt:P361 wd:${qid} . }
      OPTIONAL { ?film wdt:P577 ?date . }
      OPTIONAL { ?film p:P179 ?st . ?st ps:P179 wd:${qid} ; pq:P1545 ?ord . }
      OPTIONAL { ?film rdfs:label ?lbl . FILTER(LANG(?lbl) = "en") }
    }
    GROUP BY ?imdb
    LIMIT 35
  `;
  const url = `${SPARQL_ENDPOINT}?query=${encodeURIComponent(query)}&format=json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);

  let bindings: any[] = [];
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': WIKIDATA_UA, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    bindings = (await res.json())?.results?.bindings ?? [];
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }

  const rawRows = bindings
    .map((row) => ({
      imdbId: row.imdb?.value as string,
      title: (row.title?.value as string) || '',
      releaseDate: row.release?.value ? String(row.release.value).slice(0, 10) : '',
      ordinal: row.ordinal?.value ? Number.parseInt(String(row.ordinal.value), 10) : null,
    }))
    .filter((row) => /^tt\d+$/.test(row.imdbId));

  if (rawRows.length === 0) return null;

  rawRows.sort((a, b) => {
    if (a.releaseDate && b.releaseDate && a.releaseDate !== b.releaseDate) {
      return a.releaseDate.localeCompare(b.releaseDate);
    }
    if (a.ordinal !== null && b.ordinal !== null && a.ordinal !== b.ordinal) {
      return a.ordinal - b.ordinal;
    }
    return a.imdbId.localeCompare(b.imdbId);
  });

  // Enrich in small batches so mobile requests finish cleanly.
  const enriched: CollectionFilm[] = [];
  for (let i = 0; i < rawRows.length; i += 6) {
    const batch = rawRows.slice(i, i + 6);
    const done = await Promise.all(
      batch.map((row) => fetchCinemetaFilm(row.imdbId, row.title, row.releaseDate))
    );
    enriched.push(...done);
  }

  const backdropItem = enriched.find((x) => x.backdropUrl) || enriched.find((x) => x.posterUrl);
  const collection: MovieCollection = {
    slug,
    title,
    shortTitle: title,
    category: 'action',
    region: 'hollywood',
    description: description || 'Live franchise fetched from Wikidata & Cinemeta.',
    wikidataIds: [qid],
    backdropUrl: backdropItem?.backdropUrl || backdropItem?.posterUrl || '',
    posterUrl: enriched.find((x) => x.posterUrl)?.posterUrl || '',
    items: enriched,
  };
  liveCollectionCache.set(slug, collection);
  return collection;
}

export * from '@/utils/collections';
