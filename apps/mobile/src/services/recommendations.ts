import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchFreshHomeFeedsFromNetwork, type HomeCuratedFeeds } from '@cinebox/core/home';
export * from '@cinebox/core/home';

const HOME_FEEDS_STORAGE_KEY = '@cinebox_home_feeds_v1';
const CACHE_TTL_MS = 5 * 60_000;
const PERSISTED_STALE_MAX_AGE_MS = 24 * 60 * 60_000;

interface PersistedHomeFeeds {
  timestamp: number;
  data: HomeCuratedFeeds;
  hasFullFeedSchema?: boolean;
}

let cachedFeeds: PersistedHomeFeeds | null = null;
let inFlightLoad: Promise<HomeCuratedFeeds> | null = null;
let inFlightNetwork: Promise<HomeCuratedFeeds> | null = null;
let partialFeeds: HomeCuratedFeeds | null = null;
const partialFeedListeners = new Set<(feeds: HomeCuratedFeeds) => void>();

function hasAnyFeedContent(data: HomeCuratedFeeds): boolean {
  return Object.values(data).some((shelf) => Array.isArray(shelf) && shelf.length > 0);
}

function normalizePersistedFeeds(raw: unknown): PersistedHomeFeeds | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<PersistedHomeFeeds>;
  if (typeof candidate.timestamp !== 'number' || !Number.isFinite(candidate.timestamp)) {
    return null;
  }
  const age = Date.now() - candidate.timestamp;
  if (age > PERSISTED_STALE_MAX_AGE_MS || candidate.timestamp > Date.now() + 60_000) {
    return null;
  }
  const d = candidate.data as Partial<HomeCuratedFeeds> | undefined;
  if (!d || typeof d !== 'object') return null;
  const normalized: HomeCuratedFeeds = {
    topRatedImdb: Array.isArray(d.topRatedImdb) ? d.topRatedImdb : [],
    trendingMovies: Array.isArray(d.trendingMovies) ? d.trendingMovies : [],
    popularSeries: Array.isArray(d.popularSeries) ? d.popularSeries : [],
    latestReleases: Array.isArray(d.latestReleases) ? d.latestReleases : [],
    fourKUhd: Array.isArray(d.fourKUhd) ? d.fourKUhd : [],
    actionThrillers: Array.isArray(d.actionThrillers) ? d.actionThrillers : [],
    sciFiPicks: Array.isArray(d.sciFiPicks) ? d.sciFiPicks : [],
    bollywoodHindi: Array.isArray(d.bollywoodHindi) ? d.bollywoodHindi : [],
    gujaratiMovies: Array.isArray(d.gujaratiMovies) ? d.gujaratiMovies : [],
    animeTrending: Array.isArray(d.animeTrending) ? d.animeTrending : [],
  };
  return hasAnyFeedContent(normalized)
    ? {
        timestamp: candidate.timestamp,
        data: normalized,
        hasFullFeedSchema:
          Array.isArray(d.gujaratiMovies) &&
          Array.isArray(d.animeTrending) &&
          Array.isArray(d.topRatedImdb),
      }
    : null;
}

async function readPersistedHomeFeeds(): Promise<PersistedHomeFeeds | null> {
  try {
    const raw = await AsyncStorage.getItem(HOME_FEEDS_STORAGE_KEY);
    if (!raw) return null;
    return normalizePersistedFeeds(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function writePersistedHomeFeeds(entry: PersistedHomeFeeds): Promise<void> {
  try {
    await AsyncStorage.setItem(HOME_FEEDS_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Best-effort persistence: safe to ignore when AsyncStorage is unavailable.
  }
}

export function clearHomeCuratedFeedsCache(): void {
  cachedFeeds = null;
}

function startNetworkFeedFetch(): Promise<HomeCuratedFeeds> {
  if (inFlightNetwork) {
    return inFlightNetwork;
  }
  inFlightNetwork = fetchFreshHomeFeedsFromNetwork(coreFeeds => {
    partialFeeds = coreFeeds;
    for (const listener of partialFeedListeners) listener(coreFeeds);
  }).then(async data => {
    if (hasAnyFeedContent(data)) {
      const entry: PersistedHomeFeeds = { timestamp: Date.now(), data, hasFullFeedSchema: true };
      cachedFeeds = entry;
      await writePersistedHomeFeeds({ timestamp: entry.timestamp, data: entry.data });
    }
    return data;
  }).finally(() => {
    inFlightNetwork = null;
    partialFeeds = null;
  });
  return inFlightNetwork;
}

/**
 * Fetches curated Cinemeta recommendations + provider feeds in parallel, matches playable
 * releases via Pingora IMDb batch lookup immediately when Cinemeta settles, and supports
 * in-flight deduplication + stale-while-revalidate persistence (`@cinebox_home_feeds_v1`).
 */
export async function fetchHomeCuratedFeeds(
  forceRefresh = false,
  onRevalidated?: (feeds: HomeCuratedFeeds) => void,
  onPartial?: (feeds: HomeCuratedFeeds) => void
): Promise<HomeCuratedFeeds> {
  const load = loadHomeCuratedFeeds(forceRefresh, onRevalidated);
  if (!onPartial) return load;

  const listener = (feeds: HomeCuratedFeeds) => {
    try {
      onPartial(feeds);
    } catch (error) {
      console.warn('Failed to publish partial Home feeds:', error);
    }
  };
  partialFeedListeners.add(listener);
  try {
    if (partialFeeds) listener(partialFeeds);
    return await load;
  } finally {
    partialFeedListeners.delete(listener);
  }
}

async function loadHomeCuratedFeeds(
  forceRefresh: boolean,
  onRevalidated?: (feeds: HomeCuratedFeeds) => void
): Promise<HomeCuratedFeeds> {
  if (forceRefresh) {
    return startNetworkFeedFetch();
  }

  if (cachedFeeds && Date.now() - cachedFeeds.timestamp < CACHE_TTL_MS) {
    return cachedFeeds.data;
  }

  if (inFlightLoad) {
    return inFlightLoad;
  }

  inFlightLoad = (async () => {
    if (cachedFeeds) {
      if (Date.now() - cachedFeeds.timestamp < CACHE_TTL_MS) {
        return cachedFeeds.data;
      }
      if (inFlightNetwork) {
        // Stale-while-revalidate already running in background
        return cachedFeeds.data;
      }
    } else {
      const persisted = await readPersistedHomeFeeds();
      if (persisted) {
        cachedFeeds = persisted;
        if (
          persisted.hasFullFeedSchema !== false &&
          Date.now() - persisted.timestamp < CACHE_TTL_MS
        ) {
          return persisted.data;
        }
        // Serve persisted stale feeds immediately and revalidate in the background.
        void startNetworkFeedFetch()
          .then((fresh) => {
            if (hasAnyFeedContent(fresh)) {
              onRevalidated?.(fresh);
            }
          })
          .catch(() => {});
        return persisted.data;
      }
    }

    return startNetworkFeedFetch();
  })().finally(() => {
    inFlightLoad = null;
  });

  return inFlightLoad;
}
