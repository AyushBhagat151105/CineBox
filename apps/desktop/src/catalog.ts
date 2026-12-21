import { buildAnimeSeasons, getAnimeArcsEntry } from '@cinebox/core/anime';
import type { CatalogItem, MediaDetails, ProviderId, Season } from '@cinebox/core/types';

export type Category = 'all' | 'movies' | 'series' | 'anime' | '4k' | 'bollywood' | 'gujarati' | 'sagas';
export type Card = Pick<CatalogItem, 'title' | 'posterUrl' | 'backdropUrl' | 'year' | 'mediaType' | 'description' | 'rating' | 'fallbackPosterUrl'> & { key: string };
export type Source = { key: string; title: string };
export type Saved = { season: number; episode: number; seconds: number; duration: number };
export type Recent = Card & Saved & { local?: boolean };
export type Home = { slides: { eyebrow: string; item: Card }[]; rows: { title: string; items: Card[] }[] };

export function targets(item: Pick<CatalogItem, 'id' | 'providerIds'>) {
  const ids = { [item.id.provider]: item.id.value, ...item.providerIds };
  return Object.entries(ids).map(([provider, id]) => ({ provider: provider as ProviderId, id }));
}

export function episodeNumber(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 9999) throw Error('Invalid episode');
  return value;
}



export function detailTarget(item: Pick<CatalogItem, 'id' | 'providerIds'>) {
  const value = item.providerIds?.zorotv;
  return value ? { provider: 'zorotv' as const, value } : item.id;
}

export function animeFallback(value: string): MediaDetails | undefined {
  const show = getAnimeArcsEntry(Number(value.replace(/^al:/, '')));
  if (!show) return;
  const numbers = show.arcs.flatMap(arc => Array.from({ length: arc.end - arc.start + 1 }, (_, i) => arc.start + i));
  return {
    id: { provider: 'zorotv', value }, title: show.title, mediaType: 'series',
    posterUrl: show.showPosterUrl, seasons: buildAnimeSeasons(numbers, show),
  };
}

export function initialEpisode(season: Season, previous: number) {
  return season.episodes.some(ep => ep.number === previous) ? previous : season.episodes[0]?.number ?? 1;
}
