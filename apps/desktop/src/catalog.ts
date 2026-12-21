import type { CatalogItem, ProviderId } from '@cinebox/core/types';

export type Category = 'all' | 'movies' | 'series' | 'anime';
export type Card = Pick<CatalogItem, 'title' | 'posterUrl' | 'backdropUrl' | 'year' | 'mediaType' | 'description'> & { key: string };
export type Source = { key: string; title: string; url: string; hls?: boolean; subtitles?: { name: string; url: string }[] };

export function targets(item: Pick<CatalogItem, 'id' | 'providerIds'>) {
  const ids = { [item.id.provider]: item.id.value, ...item.providerIds };
  return Object.entries(ids).map(([provider, id]) => ({ provider: provider as ProviderId, id }));
}

export function episodeNumber(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 9999) throw Error('Invalid episode');
  return value;
}
