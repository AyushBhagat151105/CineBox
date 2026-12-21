import { describe, expect, test } from 'bun:test';
import {
  computeCollectionProgress,
  getOrderedCollectionItems,
  isValidCollectionsDataset,
  scorePingoraTitleMatch,
  selectSagaMatches,
} from '@/utils/collections';
import type { MovieCollection, WatchHistoryItem } from '@/types';

const SAMPLE: MovieCollection = {
  slug: 'sample',
  title: 'Sample Saga',
  shortTitle: 'Sample',
  category: 'superhero',
  region: 'hollywood',
  description: 'Test franchise.',
  wikidataIds: ['Q1'],
  backdropUrl: '',
  posterUrl: '',
  chronologicalOrder: ['tt2', 'tt1'],
  items: [
    {
      imdbId: 'tt1',
      title: 'Iron Man',
      year: '2008',
      releaseDate: '2008-04-30',
      posterUrl: '',
      backdropUrl: '',
      rating: '7.9',
      runtime: '126 min',
      description: '',
    },
    {
      imdbId: 'tt2',
      title: 'Captain America: The First Avenger',
      year: '2011',
      releaseDate: '2011-07-22',
      posterUrl: '',
      backdropUrl: '',
      rating: '6.9',
      runtime: '124 min',
      description: '',
    },
    {
      imdbId: 'tt3',
      title: 'Brand New Movie',
      year: '2026',
      releaseDate: '2026-07-29',
      posterUrl: '',
      backdropUrl: '',
      rating: '',
      runtime: '',
      description: '',
    },
  ],
};

describe('Collections helpers', () => {
  test('orders by release or timeline and appends new entries missing from timeline', () => {
    expect(getOrderedCollectionItems(SAMPLE, 'release').map((f) => f.imdbId)).toEqual([
      'tt1',
      'tt2',
      'tt3',
    ]);
    expect(getOrderedCollectionItems(SAMPLE, 'chronological').map((f) => f.imdbId)).toEqual([
      'tt2',
      'tt1',
      'tt3',
    ]);
  });

  test('computes watched count and nextUp across providers using title + year', () => {
    const history: WatchHistoryItem[] = [
      {
        mediaId: 'abc',
        provider: 'fourkhdhub',
        title: 'Captain America: The First Avenger (2011) 1080p',
        positionSeconds: 7000,
        durationSeconds: 7400,
        timestamp: Date.now(),
        completed: false,
      },
      {
        mediaId: 'def',
        provider: 'hdhub4u',
        title: 'Iron Man (2008)',
        positionSeconds: 300,
        durationSeconds: 7500,
        timestamp: Date.now(),
        completed: false,
      },
    ];
    const progress = computeCollectionProgress(SAMPLE, history, 'chronological');
    expect(progress.watchedCount).toBe(1);
    expect(progress.totalCount).toBe(3);
    expect(progress.watchedImdbIds.has('tt2')).toBe(true);
    expect(progress.nextUp?.imdbId).toBe('tt1');
  });

  test('recognizes yearless movie history only for unambiguous titles', () => {
    const history: WatchHistoryItem[] = [{
      mediaId: 'iron', provider: 'hdhub4u', title: 'Iron Man', positionSeconds: 6000,
      durationSeconds: 6000, timestamp: 1, completed: true,
    }];
    expect(computeCollectionProgress(SAMPLE, history).watchedCount).toBe(1);
    const remake = { ...SAMPLE.items[0], year: '2025', imdbId: 'remake' };
    expect(computeCollectionProgress({ ...SAMPLE, items: [...SAMPLE.items, remake] }, history).watchedCount).toBe(0);
  });

  test('validates dataset payload shape', () => {
    expect(isValidCollectionsDataset({ schemaVersion: 1, collections: [SAMPLE] })).toBe(true);
    expect(isValidCollectionsDataset({ schemaVersion: 2, collections: [SAMPLE] })).toBe(false);
    expect(isValidCollectionsDataset({ schemaVersion: 1, collections: [] })).toBe(false);
  });

  test('rejects mistagged Pingora posts while accepting abbreviated real titles', () => {
    expect(scorePingoraTitleMatch('ECHO (Season 1) WEB-DL Hindi', 'Loki')).toBe(0);
    expect(scorePingoraTitleMatch('Black Adam (2022) WEB-DL Hindi', 'Spider-Man: No Way Home')).toBe(0);
    expect(scorePingoraTitleMatch('Bloody Daddy (2023) WEB-DL Hindi', 'Bhediya')).toBe(0);
    expect(scorePingoraTitleMatch('Seal Team (2021) WEB-DL', 'Die Another Day')).toBe(0);
    expect(scorePingoraTitleMatch('LOKi (Season 2) WEB-DL Hindi', 'Loki')).toBeGreaterThan(0);
    expect(scorePingoraTitleMatch('X2 (2003) BluRay Hindi', 'X2: X-Men United')).toBeGreaterThan(0);
    expect(
      scorePingoraTitleMatch('Captain America: B.N.W. (2025) WEB-DL', 'Captain America: Brave New World')
    ).toBeGreaterThan(0);
  });
});

describe('Saga season navigation', () => {
  const loki = { ...SAMPLE.items[0], title: 'Loki', year: '2021', mediaType: 'series' as const };
  const post = (title: string, value: string) => ({
    id: { provider: 'hdhub4u' as const, value }, title, mediaType: 'series' as const, availableProviders: [],
  });

  test('keeps each season in numeric order and prefers the first ranked edition per season', () => {
    const matches = selectSagaMatches(loki, [
      post('Echo (Season 1)', 'echo'),
      post('Loki (Season 10)', 'ten'),
      post('Loki (Season 2) WEB-DL', 'two'),
      post('LOKi (Season 1) WEB-DL', 'one'),
      post('Loki S01', 'alternate'),
      { ...post('Loki', 'film'), mediaType: 'movie' },
    ]);
    expect(matches.map(m => [m.season, m.id.value])).toEqual([[1, 'one'], [2, 'two'], [10, 'ten']]);
  });

  test('does not invent missing seasons or open a different movie remake', () => {
    expect(selectSagaMatches(loki, [post('Loki S02', 'two')])[0].season).toBe(2);
    expect(selectSagaMatches(SAMPLE.items[0], [
      { ...post('Iron Man', 'other'), mediaType: 'movie', year: '1994' },
    ])).toEqual([]);
  });

  test('fills missing seasons by title without replacing ranked matches', () => {
    const show = { ...loki, title: 'Andor' };
    const ranked = selectSagaMatches(show, [post('Andor (Season 2)', 'original')], { matchedByImdb: true });
    const found = selectSagaMatches(show, [
      post('Andor (Season 2)', 'duplicate'), post('Andor (Season 1) BluRay', 'first'),
      post('Andor Behind the Scenes (Season 3)', 'unrelated'),
    ], { ranked });
    expect(found.map(m => m.id.value)).toEqual(['first', 'original']);
  });

  test('a completed episode does not finish an entire show', () => {
    const progress = computeCollectionProgress({ ...SAMPLE, items: [loki] }, [{
      mediaId: 'loki', title: 'Loki (2021)', season: 1, episode: 1, provider: 'hdhub4u',
      positionSeconds: 3000, durationSeconds: 3000, completed: true, timestamp: 1,
    }]);
    expect(progress.watchedCount).toBe(0);
    expect(progress.startedSeriesIds.has(loki.imdbId)).toBe(true);
    expect(progress.nextUp).toBeNull();
  });
});

test('MCU release order interleaves series premieres with movies', async () => {
  const { sagas: collections } = await import('@cinebox/core/collections');
  const mcu = collections.find(c => c.slug === 'mcu')!;
  const releases = mcu.items.filter(item => item.year === '2021').map(item => item.title);
  expect(releases.slice(0, 5)).toEqual([
    'WandaVision', 'The Falcon and the Winter Soldier', 'Loki', 'Black Widow', 'What If...?',
  ]);
});

test('every bundled saga uses a distinct TMDB backdrop and includes requested franchises', async () => {
  const { sagas: collections } = await import('@cinebox/core/collections');
  const fileKey = (url: string) => url.split('?')[0].split('/').pop() || '';
  const slugs = new Set(collections.map(c => c.slug));
  for (const required of ['resident-evil', 'walking-dead', 'final-destination', 'evil-dead', 'wrong-turn']) {
    expect(slugs.has(required)).toBe(true);
  }
  for (const col of collections) {
    const isAnimeBanner =
      col.category === 'animation' &&
      col.backdropUrl.startsWith('https://s4.anilist.co/file/anilistcdn/media/anime/banner/');
    expect(isAnimeBanner || col.backdropUrl.includes('https://image.tmdb.org/t/p/w1280/')).toBe(true);
    const posterFiles = new Set([col.posterUrl, ...col.items.map(item => item.posterUrl)].map(fileKey).filter(Boolean));
    expect(posterFiles.has(fileKey(col.backdropUrl))).toBe(false);
  }
});

test('anime sagas mix series and movies and resolve directly to zorotv', async () => {
  const { sagas: collections, resolveCollectionPlayability } = await import('@cinebox/core/collections');
  const animeSagas = collections.filter(c => c.category === 'animation');
  expect(animeSagas.map(c => c.slug)).toEqual(
    expect.arrayContaining(['attack-on-titan', 'one-piece', 'demon-slayer', 'jujutsu-kaisen', 'naruto', 'dragon-ball'])
  );
  for (const saga of animeSagas) {
    const types = new Set(saga.items.map(item => item.mediaType));
    expect(types.has('series')).toBe(true);
    expect(types.has('movie')).toBe(true);
    expect(saga.items.every(item => typeof item.anilistId === 'number')).toBe(true);
  }
  const aot = animeSagas.find(c => c.slug === 'attack-on-titan')!;
  const resolved = await resolveCollectionPlayability([aot.items[0]]);
  expect(resolved[aot.items[0].imdbId][0].id).toEqual({ provider: 'zorotv', value: 'al:16498' });
});
