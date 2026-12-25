import animeArcsData from '../../assets/data/anime-arcs.json';
import type { CatalogItem, Episode, Season, SkipInterval } from '../types/models';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const ANISKIP_BASE = 'https://api.aniskip.com/v2/skip-times';
const ANILIST_TIMEOUT_MS = 9000;
const ANISKIP_TIMEOUT_MS = 5000;

export interface AnimeArcDef {
  name: string;
  start: number;
  end: number;
  posterUrl?: string;
}

export interface AnimeArcShowEntry {
  title: string;
  malId?: number;
  tmdbTvId?: number;
  zorotvSlug?: string;
  fillerSlug?: string;
  showPosterUrl?: string;
  arcs: AnimeArcDef[];
  filler?: number[];
  mixed?: number[];
  animeCanon?: number[];
}

export interface AniListMedia {
  id: number;
  idMal?: number | null;
  title: {
    english?: string | null;
    romaji?: string | null;
    native?: string | null;
  };
  synonyms?: string[] | null;
  format?: string | null;
  episodes?: number | null;
  duration?: number | null;
  status?: string | null;
  seasonYear?: number | null;
  startDate?: { year?: number | null } | null;
  averageScore?: number | null;
  description?: string | null;
  genres?: string[] | null;
  bannerImage?: string | null;
  coverImage?: { extraLarge?: string | null; large?: string | null } | null;
  studios?: { nodes?: { name: string }[] | null } | null;
  relations?: {
    edges?: {
      relationType?: string | null;
      node?: {
        id: number;
        format?: string | null;
        title?: { english?: string | null; romaji?: string | null } | null;
      } | null;
    }[] | null;
  } | null;
}

const ANILIST_MEDIA_FIELDS = `
  id
  idMal
  title { english romaji native }
  synonyms
  format
  episodes
  duration
  status
  seasonYear
  startDate { year }
  averageScore
  description(asHtml: false)
  genres
  bannerImage
  coverImage { extraLarge large }
  studios(isMain: true) { nodes { name } }
`;

const arcsShows = (animeArcsData?.shows ?? {}) as Record<string, AnimeArcShowEntry>;
const aniListCache = new Map<number, AniListMedia>();
const aniSkipCache = new Map<string, { intro?: SkipInterval; outro?: SkipInterval }>();

export function getAnimeArcsEntry(anilistId: number): AnimeArcShowEntry | null {
  return arcsShows[String(anilistId)] ?? null;
}

export function stripAniListHtml(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function getPreferredAnimeTitle(media: AniListMedia): string {
  return media.title.english?.trim() || media.title.romaji?.trim() || media.title.native?.trim() || String(media.id);
}

export function aniListMediaToCatalogItem(media: AniListMedia): CatalogItem {
  const title = getPreferredAnimeTitle(media);
  const year = media.seasonYear || media.startDate?.year;
  const score = typeof media.averageScore === 'number' && media.averageScore > 0
    ? (media.averageScore / 10).toFixed(1)
    : undefined;
  const isMovie = media.format === 'MOVIE';
  return {
    id: { provider: 'zorotv', value: `al:${media.id}` },
    title,
    mediaType: isMovie ? 'movie' : 'series',
    year: year ? String(year) : undefined,
    posterUrl: media.coverImage?.extraLarge || media.coverImage?.large || undefined,
    backdropUrl: media.bannerImage || undefined,
    rating: score,
    description: stripAniListHtml(media.description),
    searchAliases: [media.title.romaji, media.title.native, ...(media.synonyms ?? [])].filter((t): t is string => !!t),
    availableProviders: ['zorotv'],
  };
}

async function queryAniList<T>(query: string, variables: Record<string, unknown>): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANILIST_TIMEOUT_MS);
  try {
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: T };
    return json.data ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchAniList(search: string, page = 1, perPage = 16): Promise<AniListMedia[]> {
  const trimmed = search.trim();
  if (!trimmed) return [];
  const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(
    `query ($search: String, $page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) {
        media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC], isAdult: false) {
          ${ANILIST_MEDIA_FIELDS}
        }
      }
    }`,
    { search: trimmed, page, perPage }
  );
  const items = data?.Page?.media ?? [];
  for (const m of items) aniListCache.set(m.id, m);
  return items;
}

export type AniListFeedKind = 'trending' | 'airing' | 'top' | 'movies';

export async function fetchAniListFeed(kind: AniListFeedKind, page = 1, perPage = 20): Promise<AniListMedia[]> {
  const filters: string[] = ['type: ANIME', 'isAdult: false'];
  let sort = '[TRENDING_DESC, POPULARITY_DESC]';
  if (kind === 'airing') {
    filters.push('status: RELEASING');
    sort = '[POPULARITY_DESC, SCORE_DESC]';
  } else if (kind === 'top') {
    sort = '[SCORE_DESC, POPULARITY_DESC]';
  } else if (kind === 'movies') {
    filters.push('format: MOVIE');
    sort = '[POPULARITY_DESC, SCORE_DESC]';
  }
  const data = await queryAniList<{ Page?: { media?: AniListMedia[] } }>(
    `query ($page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) {
        media(${filters.join(', ')}, sort: ${sort}) {
          ${ANILIST_MEDIA_FIELDS}
        }
      }
    }`,
    { page, perPage }
  );
  const items = data?.Page?.media ?? [];
  for (const m of items) aniListCache.set(m.id, m);
  return items;
}

export async function fetchAniListById(anilistId: number): Promise<AniListMedia | null> {
  const cached = aniListCache.get(anilistId);
  if (cached?.relations) return cached;
  const data = await queryAniList<{ Media?: AniListMedia }>(
    `query ($id: Int) {
      Media(id: $id, type: ANIME) {
        ${ANILIST_MEDIA_FIELDS}
        relations {
          edges {
            relationType
            node {
              id
              format
              title { english romaji }
            }
          }
        }
      }
    }`,
    { id: anilistId }
  );
  if (data?.Media) {
    aniListCache.set(anilistId, data.Media);
    return data.Media;
  }
  return cached ?? null;
}

export async function fetchAniSkipTimes(
  malId: number,
  episode: number,
  episodeLengthSec = 0
): Promise<{ intro?: SkipInterval; outro?: SkipInterval }> {
  if (!Number.isFinite(malId) || malId <= 0 || !Number.isFinite(episode) || episode <= 0) {
    return {};
  }
  const key = `${malId}:${episode}`;
  const cached = aniSkipCache.get(key);
  if (cached) return cached;

  const lengthParam = episodeLengthSec > 0 ? `&episodeLength=${Math.round(episodeLengthSec)}` : '';
  const url = `${ANISKIP_BASE}/${malId}/${episode}?types[]=op&types[]=ed${lengthParam}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANISKIP_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return {};
    const json = (await res.json()) as {
      found?: boolean;
      results?: { skipType?: string; interval?: { startTime?: number; endTime?: number } }[];
    };
    const out: { intro?: SkipInterval; outro?: SkipInterval } = {};
    for (const row of json.results ?? []) {
      const start = row.interval?.startTime;
      const end = row.interval?.endTime;
      if (typeof start !== 'number' || typeof end !== 'number' || end <= start) continue;
      if (row.skipType === 'op' && !out.intro) out.intro = { start, end };
      if (row.skipType === 'ed' && !out.outro) out.outro = { start, end };
    }
    aniSkipCache.set(key, out);
    return out;
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Groups flat numbered anime episodes into curated arcs (with TMDB arc posters + filler badges),
 * or falls back to 50-episode blocks for unlisted long-runners.
 */
export function buildAnimeSeasons(
  episodeNumbers: number[],
  arcsEntry: AnimeArcShowEntry | null,
  fallbackPosterUrl?: string
): Season[] {
  const sorted = Array.from(new Set(episodeNumbers.filter((n) => Number.isFinite(n) && n > 0))).sort(
    (a, b) => a - b
  );
  if (sorted.length === 0) return [];

  const fillerSet = new Set(arcsEntry?.filler ?? []);
  const mixedSet = new Set(arcsEntry?.mixed ?? []);
  const animeCanonSet = new Set(arcsEntry?.animeCanon ?? []);
  const hasFillerData = fillerSet.size > 0 || mixedSet.size > 0 || animeCanonSet.size > 0;

  const toEpisode = (seasonNum: number, epNum: number): Episode => {
    let fillerType: Episode['fillerType'];
    if (hasFillerData) {
      if (fillerSet.has(epNum)) fillerType = 'filler';
      else if (mixedSet.has(epNum)) fillerType = 'mixed';
      else if (animeCanonSet.has(epNum)) fillerType = 'anime_canon';
      else fillerType = 'canon';
    }
    return { season: seasonNum, number: epNum, fillerType };
  };

  if (arcsEntry?.arcs?.length) {
    const seasons: Season[] = [];
    const placed = new Set<number>();
    arcsEntry.arcs.forEach((arc) => {
      const eps = sorted.filter((n) => n >= arc.start && n <= arc.end);
      if (eps.length === 0) return;
      const seasonNum = seasons.length + 1;
      for (const n of eps) placed.add(n);
      seasons.push({
        number: seasonNum,
        label: `${arc.name} · ${eps[0]}–${eps[eps.length - 1]}`,
        posterUrl: arc.posterUrl || arcsEntry.showPosterUrl || fallbackPosterUrl,
        episodes: eps.map((n) => toEpisode(seasonNum, n)),
      });
    });
    const remaining = sorted.filter((n) => !placed.has(n));
    if (remaining.length > 0) {
      const seasonNum = seasons.length + 1;
      seasons.push({
        number: seasonNum,
        label: `Ep ${remaining[0]}–${remaining[remaining.length - 1]}`,
        posterUrl: arcsEntry.showPosterUrl || fallbackPosterUrl,
        episodes: remaining.map((n) => toEpisode(seasonNum, n)),
      });
    }
    if (seasons.length > 0) return seasons;
  }

  if (sorted.length > 50) {
    const chunkSize = 50;
    const seasons: Season[] = [];
    for (let i = 0; i < sorted.length; i += chunkSize) {
      const chunk = sorted.slice(i, i + chunkSize);
      const seasonNum = seasons.length + 1;
      seasons.push({
        number: seasonNum,
        label: `Ep ${chunk[0]}–${chunk[chunk.length - 1]}`,
        posterUrl: fallbackPosterUrl,
        episodes: chunk.map((n) => toEpisode(seasonNum, n)),
      });
    }
    return seasons;
  }

  return [
    {
      number: 1,
      episodes: sorted.map((n) => toEpisode(1, n)),
    },
  ];
}

/** Keep the curated shows navigable when the remote feed is unavailable. */
export function bundledAnime(): CatalogItem[] {
  return Object.entries(arcsShows).map(([id, show]) => ({
    id: { provider: 'zorotv', value: 'al:' + id },
    title: show.title,
    posterUrl: show.showPosterUrl,
    mediaType: 'series',
    availableProviders: ['zorotv'],
  }));
}
