import { makeLink, readLink, sourceKey } from '@cinebox/core/utils/sharing';
import { rankSearch, searchTerms, matchesIntent } from '@cinebox/core/utils/search';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { aniDiskServers } from '@cinebox/core/providers/deadtoons/anidisk';
import { deadToonsWatchUrl } from '@cinebox/core/providers/deadtoons/client';
import { app, clipboard, shell } from 'electron';
import { aggregator } from '@cinebox/core/providers';
import { sortReleasesByPreference } from '@cinebox/core/utils/media';
import { cleanDisplayTitle } from '@cinebox/core/utils/title';
import { bundledAnime } from '@cinebox/core/anime';
import { buildHomeSpotlightDeck, fetchFreshHomeFeedsFromNetwork, type HomeCuratedFeeds } from '@cinebox/core/home';
import { sagas, resolveCollectionPlayability, selectSagaMatches } from '@cinebox/core/collections';
import type { CatalogItem, Release } from '@cinebox/core/types';
import { episodeChoices, animeFallback, detailTarget, releaseSeasons, episodeNumber, targets, type Category, type Card, type Home, type Saved } from './catalog';
import { historyKey, NativePlayer, type Position } from './native';

const labels: Record<keyof HomeCuratedFeeds, string> = {
  trendingMovies: 'Trending cinema', popularSeries: 'Binge-worthy series', latestReleases: 'Latest releases',
  topRatedImdb: 'Top rated on IMDb', fourKUhd: '4K Ultra HD', animeTrending: 'Trending anime',
  actionThrillers: 'Action & thrillers', sciFiPicks: 'Sci-fi picks', bollywoodHindi: 'Bollywood & Hindi',
  gujaratiMovies: 'Gujarati cinema',
};
const keyFor = (value: string) => createHash('sha256').update(value).digest('hex');
function card(item: CatalogItem): Card {
  const { title, posterUrl, fallbackPosterUrl, backdropUrl, year, mediaType, description, rating } = item;
  return { key: keyFor(detailTarget(item).provider + ':' + detailTarget(item).value), title: cleanDisplayTitle(title), posterUrl, fallbackPosterUrl, backdropUrl, year, mediaType, description, rating };
}

type Entry = Saved & { item?: CatalogItem; file?: string; key: string; title: string };
type History = { recent: Entry[]; positions: Record<string, Position> };

export function library(player: NativePlayer) {
  const path = join(app.getPath('userData'), 'timeline.json');
  const history: History = { recent: [], positions: {} };
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (Array.isArray(data.recent) && data.positions) Object.assign(history, data);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Could not read timeline');
  }
  const catalog = new Map<string, CatalogItem>();
  function remember(item: CatalogItem) {
    const result = card(item);
    catalog.set(result.key, item);
    return result;
  }
  for (const entry of history.recent) if (entry.item) remember(entry.item);
  const choices = new Map<string, { item: CatalogItem; release: Release; rows: Release[]; season: number; episode: number }>();
  function lookup(key: string) {
    const item = catalog.get(key);
    if (!item) throw Error('Unknown title');
    return item;
  }
  function save(entry: Entry, point: Position) {
    const key = historyKey(entry.key, entry.season, entry.episode);
    history.positions[key] = point;
    history.recent = history.recent.filter(row => row.key !== entry.key);
    if (point.seconds) history.recent.unshift({ ...entry, ...point });
    history.recent.length = Math.min(30, history.recent.length);
    writeFileSync(path + '.tmp', JSON.stringify(history), { mode: 0o600 });
    renameSync(path + '.tmp', path);
  }
  async function open(file: string) {
    const key = keyFor(file);
    const title = basename(file);
    const start = history.positions[historyKey(key, 0, 0)]?.seconds ?? 0;
    await player.start({ url: file }, start, point => save({ key, title, file, season: 0, episode: 0, ...point }, point));
    return { title, key };
  }
  function present(feeds: HomeCuratedFeeds): Home {
    return {
      slides: buildHomeSpotlightDeck(feeds).map(({ eyebrow, item }) => ({ eyebrow, item: remember(item) })),
      rows: (Object.keys(labels) as (keyof HomeCuratedFeeds)[]).map(key => ({
        title: labels[key], items: feeds[key].map(remember),
      })).filter(row => row.items.length),
    };
  }
  let home: Promise<Home> | undefined;
  const listings = new Map<string, Release[]>();
  return {
    open,
    reopen(key: string) {
      const file = history.recent.find(entry => entry.key === key)?.file;
      if (!file) throw Error('File no longer in history');
      return open(file);
    },
    recent: () => history.recent.map(({ item, key, title, seconds, duration, season, episode }) => ({
      ...(item ? card(item) : { key, title, mediaType: 'movie' as const, local: true }), seconds, duration, season, episode,
    })),
    home(refresh: boolean) {
      if (!home || refresh) home = fetchFreshHomeFeedsFromNetwork().then(present);
      return home;
    },
    sagas: () => sagas,
    async film(imdbId: string) {
      const film = sagas.flatMap(saga => saga.items).find(row => row.imdbId === imdbId);
      if (!film) throw Error('Unknown film');
      const matches = await resolveCollectionPlayability([film]);
      const ranked = matches[imdbId] ?? [];
      const results = ranked.length ? ranked : selectSagaMatches(film, await aggregator.searchAll(film.title));
      return results.map(match => remember({
        ...film, ...match, title: film.title, posterUrl: film.posterUrl, availableProviders: [match.id.provider],
      }));
    },
    async fromLink(link: string) {
      const shared = await readLink(link);
      if (!shared) throw Error('Invalid CineBox link');
      const { id } = shared;
      const details = await aggregator.getProvider(id.provider)!.details(id.value);
      return { ...remember({ ...details, id, availableProviders: [id.provider] }), shared };
    },
    copyLink(key: string, choiceId?: string, server?: string, season = 0, episode = 0) {
      const item = lookup(key);
      const target = detailTarget(item);
      const choice = choiceId && choices.get(choiceId);
      if (choiceId && (!choice || choice.item !== item)) throw Error('Reload sources');
      if (server && (!['earnvids', 'hydrax'].includes(server) || target.provider !== 'zorotv')) throw Error('Invalid server');
      const release = choice ? choice.release : undefined;
      const provider = target.provider === 'zorotv' ? target.provider : release?.provider ?? target.provider;
      const value = targets(item).find(row => row.provider === provider)?.id;
      if (!value) throw Error('Missing page');
      clipboard.writeText(makeLink({ provider, value }, release, server ? {
        source: server, season: episodeNumber(season), episode: episodeNumber(episode),
      } : undefined));
    },
    async browse(category: Category, query: string) {
      if (category === 'sagas' || !['all', 'movies', 'series', 'anime', '4k', 'bollywood', 'gujarati'].includes(category) || typeof query !== 'string' || query.length > 150) {
        throw Error('Invalid search');
      }
      const q = query.trim();
      if (category === 'anime') {
        const provider = aggregator.getProvider('zorotv')!;
        const remote = await (q ? provider.search(searchTerms(q)) : provider.browse!()).catch(() => []);
        const local = bundledAnime().filter(item => item.title.toLowerCase().includes(q.toLowerCase()));
        const ids = new Set(remote.map(item => item.id.value));
        const anime = [...remote, ...local.filter(item => !ids.has(item.id.value))];
        return (q ? rankSearch(anime, q) : anime).map(remember);
      }
      const items = q ? await aggregator.searchAll(q) : await aggregator.browseCategory(category);
      return items.filter(item => {
        if (!q || category === 'all') return true;
        if (category === 'movies' || category === 'series') return item.mediaType === (category === 'movies' ? 'movie' : 'series');
        return matchesIntent(item, category === 'bollywood' ? 'hindi' : category);
      }).slice(0, 60).map(remember);
    },
    async details(key: string) {
      const item = lookup(key);
      const id = detailTarget(item);
      const anime = id.provider === 'zorotv';
      const [metadata, releases] = await Promise.all([
        aggregator.getProvider(id.provider)!.details(id.value).catch(() => undefined),
        anime ? [] : aggregator.getAllReleases(targets(item)).catch(() => []),
      ]);
      if (!anime) {
        listings.clear();
        listings.set(key, releases);
      }
      const fallback = anime ? animeFallback(id.value) : undefined;
      const details = metadata ?? fallback ?? item;
      const seasons = anime
        ? (metadata?.seasons?.length ? metadata.seasons : fallback?.seasons)
        : releaseSeasons(releases);
      const positions = Object.fromEntries(Object.entries(history.positions)
        .filter(([id]) => id.startsWith(key + ':')).map(([id, value]) => [id.slice(key.length + 1), value]));
      return {
        ...details, title: cleanDisplayTitle(details.title), anime, seasons, positions,
        nextSeries: metadata?.sequel && remember(metadata.sequel),
        last: history.recent.find(entry => entry.key === key),
        packs: releases.some(row => row.episode === undefined && /pack|complete/i.test(row.filename)),
      };
    },
    async aniDisk(key: string, episode: number) {
      const target = detailTarget(lookup(key));
      if (target.provider !== 'zorotv') return [];
      const url = await deadToonsWatchUrl(target.value, episodeNumber(episode));
      return url ? aniDiskServers(url) : [];
    },
    async deadToons(key: string, episode: number, open: boolean) {
      const target = detailTarget(lookup(key));
      if (target.provider !== 'zorotv') return false;
      const url = await deadToonsWatchUrl(target.value, episodeNumber(episode));
      if (url && open === true) await shell.openExternal(url);
      return Boolean(url);
    },
    async releases(key: string, season: number, episode: number) {
      const item = lookup(key);
      episodeNumber(season);
      episodeNumber(episode);
      const target = detailTarget(item);
      let rows: Release[];
      if (target.provider === 'zorotv') {
        const fetchEpisode = () => aggregator.getAllReleases([{ provider: 'zorotv', id: target.value }], season, episode);
        rows = await fetchEpisode();
        if (!rows.length) rows = await fetchEpisode();
      } else {
        const all = listings.get(key) ?? await aggregator.getAllReleases(targets(item));
        rows = all.filter(row => episode
          ? row.episode === episode && (row.season ?? 1) === season
          : row.episode === undefined);
      }
      rows = sortReleasesByPreference(rows).slice(0, 60);
      return rows.map(release => {
        const id = randomUUID();
        choices.set(id, { item, release, rows, season, episode });
        if (choices.size > 300) choices.delete(choices.keys().next().value!);
        return { id, source: sourceKey(release), label: [release.quality, release.audioLanguage, release.size, release.releaseName || release.filename]
          .filter(Boolean).join(' · ') };
      });
    },
    async play(id: string, legacyPosition: number) {
      const choice = choices.get(id);
      if (!choice) throw Error('Reload sources');
      const { item, release, season, episode } = choice;
      const source = await aggregator.resolveWithFallback(episodeChoices(release, choice.rows));
      if (!/^https?:$/.test(new URL(source.url).protocol)) throw Error('Unsupported stream protocol');
      const key = card(item).key;
      const title = cleanDisplayTitle(item.title);
      const start = history.positions[historyKey(key, season, episode)]?.seconds ??
        (Number.isFinite(legacyPosition) && legacyPosition >= 0 ? legacyPosition : 0);
      await player.start(source, start, point => save({ key, title, item, season, episode, ...point }, point));
      return { key, title: title + (episode ? ` · S${season} E${episode}` : '') };
    },
  };
}
