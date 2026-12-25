import type { SharedTarget } from '@cinebox/core/utils/sharing';
import { buildAnimeSeasons, getAnimeArcsEntry } from '@cinebox/core/anime';
import type { CatalogItem, MediaDetails, ProviderId, Release, Season } from '@cinebox/core/types';

export type Category = 'all' | 'movies' | 'series' | 'anime' | '4k' | 'bollywood' | 'gujarati' | 'sagas';
export type Card = Pick<CatalogItem, 'title' | 'posterUrl' | 'backdropUrl' | 'year' | 'mediaType' | 'description' | 'rating' | 'fallbackPosterUrl'> & { key: string; shared?: SharedTarget };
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

export type GuideEpisode = Season['episodes'][number] & { qualities?: string[]; streams?: number };
export type GuideSeason = Omit<Season, 'episodes'> & { episodes: GuideEpisode[] };
export type Guide = Omit<MediaDetails, 'seasons'> & {
  seasons?: GuideSeason[];
  last?: Saved;
  positions: Record<string, { seconds: number; duration: number }>;
  nextSeries?: Card;
  anime: boolean;
  packs: boolean;
};

export function releaseSeasons(rows: { season?: number; episode?: number; quality: string }[]): GuideSeason[] {
  const seasons = new Map<number, Map<number, GuideEpisode>>();
  for (const row of rows) {
    if (row.episode === undefined) continue;
    const season = row.season ?? 1;
    const episodes = seasons.get(season) ?? new Map<number, GuideEpisode>();
    const ep = episodes.get(row.episode) ?? { season, number: row.episode };
    ep.streams = (ep.streams ?? 0) + 1;
    ep.qualities = [...new Set([...(ep.qualities ?? []), row.quality])];
    episodes.set(row.episode, ep);
    seasons.set(season, episodes);
  }
  return [...seasons].sort(([a], [b]) => a - b).map(([number, episodes]) => ({
    number, episodes: [...episodes.values()].sort((a, b) => a.number - b.number),
  }));
}

export function episodeChoices<T extends Pick<Release, 'season' | 'episode' | 'audioLanguage' | 'audioType'>>(selected: T, rows: T[]) {
  if (!selected.episode) return [selected];
  return [selected, ...rows.filter(row => row !== selected && row.episode === selected.episode &&
    row.season === selected.season && row.audioLanguage === selected.audioLanguage && row.audioType === selected.audioType)];
}
