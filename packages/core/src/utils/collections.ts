import {
  CollectionFilm,
  CollectionPlayableMatch,
  CollectionOrderMode,
  CollectionsDataset,
  MovieCollection,
} from '../types/collections';
import type { WatchHistoryItem } from '../types/models';
import { parseSeasonEpisode } from './seasonEpisode';
import { cleanDisplayTitle, normalizeShowTitle } from './title';

function normalizeKey(title: string, year?: string): string {
  const clean = cleanDisplayTitle(title)
    .toLowerCase()
    .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, '')
    .replace(/[^a-z0-9]/g, '');
  return year ? `${clean}:${year.slice(0, 4)}` : clean;
}

const PINGORA_NOISE_RE =
  /\b(season\s*\d+|s\d+(?:e\d+)?|web-?dl|webrip|hdrip|bluray|brrip|4k|2160p|1080p|720p|480p|hindi|english|eng|telugu|tamil|malayalam|kannada|dual|multi|audio|all|episodes|complete|series|x264|x265|hevc|10bit|hdhub4u|disneyplus|full|movie)\b/g;
const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'to', 'for', 'with', 'part']);

function titleContentWords(raw: string): string[] {
  const cleaned = cleanDisplayTitle(raw)
    .toLowerCase()
    .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, ' ')
    .replace(PINGORA_NOISE_RE, ' ');
  return cleaned
    .split(/[^a-z0-9]+/)
    .filter((w) => (w.length > 1 || /^\d+$/.test(w)) && !STOP_WORDS.has(w));
}

/**
 * Scores whether a Pingora post_title matches the expected movie/series title.
 * Returns 0 for mistagged wrong titles (e.g., ECHO tagged with Loki's imdb_id).
 */
export function scorePingoraTitleMatch(postTitle: string, expectedTitle: string): number {
  const expectedWords = titleContentWords(expectedTitle);
  const postWords = titleContentWords(postTitle);
  if (expectedWords.length === 0 || postWords.length === 0) return 1;

  const expectedJoined = expectedWords.join('');
  const postJoined = postWords.join('');
  if (postJoined.includes(expectedJoined)) return 100;

  const postSet = new Set(postWords);
  let hits = 0;
  for (const word of expectedWords) {
    if (postSet.has(word)) hits++;
  }
  if (hits === 0) return 0;

  // Reject single-word accidental overlaps when expected title has 2+ words and first word differs.
  if (expectedWords.length >= 2 && hits === 1 && expectedWords[0] !== postWords[0]) {
    return 0;
  }

  return Math.round((hits / expectedWords.length) * 80);
}

/** Input is ranked by source quality. Keep the best edition of each season. */
export function selectSagaMatches(
  film: CollectionFilm,
  candidates: CollectionPlayableMatch[],
  { matchedByImdb = false, ranked = [] }: { matchedByImdb?: boolean; ranked?: CollectionPlayableMatch[] } = {}
): CollectionPlayableMatch[] {
  const series = film.mediaType === 'series';
  const seasons = new Map<number, CollectionPlayableMatch>();
  for (const match of ranked) {
    if (match.season !== undefined) seasons.set(match.season, match);
  }
  let fallback: CollectionPlayableMatch | undefined;
  for (const item of candidates) {
    if (item.mediaType !== (film.mediaType ?? 'movie')) continue;
    if (!matchedByImdb) {
      const title = series ? normalizeShowTitle(cleanDisplayTitle(item.title)) : item.title;
      if (normalizeKey(title) !== normalizeKey(film.title)) continue;
      if (!series && item.year && film.year && item.year !== film.year) continue;
    }
    if (!series) {
      if (item.year === film.year || matchedByImdb) return [item];
      fallback ??= item;
      continue;
    }
    const { season } = parseSeasonEpisode(item.title, item.id.value);
    if (season === undefined) fallback ??= item;
    else if (!seasons.has(season)) seasons.set(season, { ...item, season });
  }
  if (!seasons.size) return fallback ? [fallback] : [];
  return [...seasons.values()].sort((a, b) => a.season! - b.season!);
}

export function isValidCollectionsDataset(value: unknown): value is CollectionsDataset {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<CollectionsDataset>;
  return (
    candidate.schemaVersion === 1 &&
    Array.isArray(candidate.collections) &&
    candidate.collections.length > 0
  );
}

/**
 * Returns collection films in release order or curated timeline order.
 * New Wikidata additions missing from chronologicalOrder are appended in release order.
 */
export function getOrderedCollectionItems(
  collection: MovieCollection,
  mode: CollectionOrderMode
): CollectionFilm[] {
  if (mode === 'release' || !collection.chronologicalOrder?.length) {
    return collection.items;
  }
  const byId = new Map(collection.items.map((item) => [item.imdbId, item]));
  const ordered: CollectionFilm[] = [];
  const seen = new Set<string>();

  for (const imdbId of collection.chronologicalOrder) {
    const film = byId.get(imdbId);
    if (!film || seen.has(imdbId)) continue;
    seen.add(imdbId);
    ordered.push(film);
  }
  for (const film of collection.items) {
    if (!seen.has(film.imdbId)) ordered.push(film);
  }
  return ordered;
}

export interface CollectionProgress {
  watchedCount: number;
  totalCount: number;
  watchedImdbIds: Set<string>;
  startedSeriesIds: Set<string>;
  nextUp: CollectionFilm | null;
}

/**
 * Matches local watch history against a collection using normalized title + year
 * so titles played on any provider count toward franchise progress.
 */
export function computeCollectionProgress(
  collection: MovieCollection,
  watchHistory: WatchHistoryItem[],
  mode: CollectionOrderMode = 'release'
): CollectionProgress {
  const watchedKeys = new Set<string>();
  const watchedTitles = new Set<string>();
  const startedShows = new Set<string>();
  const movieCounts = new Map<string, number>();
  for (const film of collection.items) {
    if (film.mediaType === 'series') continue;
    const key = normalizeKey(film.title);
    movieCounts.set(key, (movieCounts.get(key) ?? 0) + 1);
  }

  for (const entry of watchHistory) {
    // History records individual episodes, not completion of the entire series.
    if (entry.episode !== undefined || entry.season !== undefined) {
      if (entry.completed || entry.positionSeconds > 0) {
        startedShows.add(normalizeKey(normalizeShowTitle(cleanDisplayTitle(entry.title))));
      }
      continue;
    }
    const ratio = entry.durationSeconds > 0 ? entry.positionSeconds / entry.durationSeconds : 0;
    const isWatched = entry.completed || ratio >= 0.9;
    if (!isWatched) continue;
    const yearMatch = entry.title.match(/\b((?:19|20)\d{2})\b/);
    const cleanKey = normalizeKey(entry.title, yearMatch?.[1]);
    watchedKeys.add(cleanKey);
    watchedTitles.add(normalizeKey(entry.title));
  }

  const ordered = getOrderedCollectionItems(collection, mode);
  const watchedImdbIds = new Set<string>();
  const startedSeriesIds = new Set<string>();
  let nextUp: CollectionFilm | null = null;

  for (const film of ordered) {
    const keyWithYear = normalizeKey(film.title, film.year);
    const keyNoYear = normalizeKey(film.title);
    if (film.mediaType === 'series') {
      if (startedShows.has(keyNoYear)) startedSeriesIds.add(film.imdbId);
      else nextUp ??= film;
      continue;
    }
    const matched = film.year ? watchedKeys.has(keyWithYear) : watchedTitles.has(keyNoYear);
    if (matched || (movieCounts.get(keyNoYear) === 1 && watchedKeys.has(keyNoYear))) {
      watchedImdbIds.add(film.imdbId);
    } else if (!nextUp) {
      nextUp = film;
    }
  }

  return {
    watchedCount: watchedImdbIds.size,
    totalCount: ordered.length,
    watchedImdbIds,
    startedSeriesIds,
    nextUp,
  };
}
