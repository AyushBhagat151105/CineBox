import dataset from '../../assets/data/collections.json';
import { aggregator } from '../providers';
import { getActiveHDHub4uDomain } from '../providers/hdhub4u/domain';
import type { CollectionFilm, CollectionPlayableMatch, CollectionsDataset } from '../types/collections';
import { selectSagaMatches } from '../utils/collections';
import { rankPingoraMatches } from './home';

export { getOrderedCollectionItems, selectSagaMatches } from '../utils/collections';
export const bundledCollections = dataset as CollectionsDataset;
export const sagas = bundledCollections.collections;

/**
 * Batch-resolves every IMDb ID in a collection against Pingora in one request.
 */
export async function resolveCollectionPlayability(
  items: CollectionFilm[]
): Promise<Record<string, CollectionPlayableMatch[]>> {
  const map: Record<string, CollectionPlayableMatch[]> = {};
  if (items.length === 0) return map;
  const pingoraItems: CollectionFilm[] = [];
  for (const film of items) {
    if (film.anilistId) {
      const value = `al:${film.anilistId}`;
      map[film.imdbId] = [{
        id: { provider: 'zorotv', value },
        providerIds: { zorotv: value },
        title: film.title,
        posterUrl: film.posterUrl,
        mediaType: film.mediaType ?? 'series',
        year: film.year,
      }];
    } else {
      pingoraItems.push(film);
    }
  }
  if (pingoraItems.length === 0) return map;
  try {
    const activeDomain = await getActiveHDHub4uDomain().catch(() => 'https://hdhub4u.eco');
    const expectedTitles = new Map(pingoraItems.map((item) => [item.imdbId, item.title]));
    const docs = await rankPingoraMatches(
      pingoraItems.map((item) => item.imdbId),
      activeDomain,
      expectedTitles
    );
    await Promise.all(pingoraItems.map(async film => {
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
