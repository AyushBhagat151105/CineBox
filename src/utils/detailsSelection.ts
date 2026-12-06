import { Release, WatchHistoryItem } from '@/types';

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
