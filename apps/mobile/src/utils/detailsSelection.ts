import { Release, WatchHistoryItem } from '@/types';
import { normalizeShowTitle } from './title';

/**
 * Picks the initial season to display on Details, favoring an in-progress
 * watch history season over defaulting blindly to Season 1.
 */
export function pickInitialSeason(
  seasonsFound: number[],
  activeProgress?: Pick<WatchHistoryItem, 'season' | 'completed' | 'positionSeconds'>
): number | undefined {
  if (seasonsFound.length === 0) return undefined;
  if (
    activeProgress &&
    !activeProgress.completed &&
    activeProgress.positionSeconds > 10 &&
    activeProgress.season !== undefined &&
    seasonsFound.includes(activeProgress.season)
  ) {
    return activeProgress.season;
  }
  return seasonsFound[0];
}

/**
 * Filters releases to match the exact season/episode being resumed so
 * Quick Play / Resume never plays S1E1 when the CTA reads "Resume S2 E4".
 */
export function selectQuickPlayCandidates(
  allReleases: Release[],
  filteredPool: Release[],
  activeProgress?: Pick<WatchHistoryItem, 'season' | 'episode' | 'completed' | 'positionSeconds'>
): Release[] {
  if (
    activeProgress &&
    !activeProgress.completed &&
    activeProgress.positionSeconds > 10 &&
    activeProgress.episode !== undefined
  ) {
    const exactMatches = allReleases.filter(
      (r) =>
        r.episode === activeProgress.episode &&
        (activeProgress.season === undefined || r.season === undefined || r.season === activeProgress.season)
    );
    if (exactMatches.length > 0) {
      return exactMatches;
    }
  }
  return filteredPool.length > 0 ? filteredPool : allReleases;
}

/**
 * Returns uncompleted Continue Watching items with at most one card per show
 * (keeping the most recently watched episode) so multi-episode series never repeat.
 */
export function selectContinueWatchingItems(
  history: WatchHistoryItem[],
  limit = 12
): WatchHistoryItem[] {
  const result: WatchHistoryItem[] = [];
  const seenKeys = new Set<string>();

  for (const item of history) {
    if (item.completed) continue;
    const isSeries = item.season !== undefined || item.episode !== undefined;
    const showKey = isSeries
      ? normalizeShowTitle(item.title) || item.mediaId
      : item.mediaId;
    if (!showKey || seenKeys.has(showKey)) continue;
    seenKeys.add(showKey);
    result.push(item);
    if (result.length >= limit) break;
  }

  return result;
}

/**
 * Normalizes a candidate artwork URI and filters out placeholders or invalid values.
 */
export function normalizeArtworkUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  let cleaned = raw.trim();
  if (!cleaned) return undefined;
  if (cleaned.startsWith('//')) cleaned = `https:${cleaned}`;
  if (!/^https?:\/\/\S+$/i.test(cleaned)) return undefined;
  if (/(?:joinwhatsapp|hdhub4ulogo|favicon\.|placeholder)/i.test(cleaned)) return undefined;
  return cleaned;
}

/**
 * Builds an ordered, deduplicated artwork fallback chain so a failed backdrop
 * or blocked poster host steps cleanly to the next working image URL.
 */
export function buildHeroImageCandidates(options: {
  backdropUrl?: string;
  posterUrl?: string;
  fallbackPosterUrl?: string;
  paramPosterUrl?: string;
  imdbId?: string;
  preferPosterFirst?: boolean;
}): string[] {
  const validImdb =
    options.imdbId && /^tt\d+$/i.test(options.imdbId.trim()) ? options.imdbId.trim() : undefined;
  const metahubPoster = validImdb
    ? `https://images.metahub.space/poster/medium/${validImdb}/img`
    : undefined;

  const rawList = options.preferPosterFirst
    ? [
        options.posterUrl,
        options.fallbackPosterUrl,
        options.paramPosterUrl,
        options.backdropUrl,
        metahubPoster,
      ]
    : [
        options.backdropUrl,
        options.posterUrl,
        options.fallbackPosterUrl,
        options.paramPosterUrl,
        metahubPoster,
      ];

  const candidates: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    const normalized = normalizeArtworkUrl(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    candidates.push(normalized);
  }
  return candidates;
}

export interface FloatingDockGeometry {
  dockWidth: number;
  dockHeight: number;
  pillHeight: number;
  paddingHorizontal: number;
  gap: number;
  circleSize: number;
  activeWidth: number;
  compactPhone: boolean;
}

/**
 * Computes responsive dimensions for the expanding-pill floating dock so the sum of
 * inactive circles, active pill, and gaps matches inner dock width cleanly across devices.
 */
export function computeFloatingDockGeometry(
  screenWidth: number,
  tabCount = 5
): FloatingDockGeometry {
  const safeCount = Math.max(2, tabCount);
  const compactPhone = screenWidth < 385;
  const isTablet = screenWidth >= 641;
  const dockWidth = isTablet ? 412 : Math.min(Math.max(280, screenWidth - 28), 384);
  const dockHeight = 62;
  const paddingHorizontal = screenWidth < 340 ? 6 : 8;
  const gap = isTablet ? 10 : screenWidth < 350 ? 4 : 6;
  const circleSize = isTablet ? 48 : screenWidth < 340 ? 39 : compactPhone ? 43 : 46;
  const pillHeight = isTablet ? 48 : screenWidth < 340 ? 42 : compactPhone ? 44 : 46;
  const innerWidth = dockWidth - paddingHorizontal * 2;
  const activeWidth = innerWidth - (safeCount - 1) * (circleSize + gap);

  return {
    dockWidth,
    dockHeight,
    pillHeight,
    paddingHorizontal,
    gap,
    circleSize,
    activeWidth,
    compactPhone,
  };
}

/**
 * Computes horizontal offset for the sliding active background pill at tab `activeIndex`.
 */
export function getDockIndicatorX(geometry: FloatingDockGeometry, activeIndex: number): number {
  const clamped = Math.max(0, activeIndex);
  return geometry.paddingHorizontal + clamped * (geometry.circleSize + geometry.gap);
}
