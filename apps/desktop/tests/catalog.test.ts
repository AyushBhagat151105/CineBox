import { getOrderedCollectionItems, sagas } from '@cinebox/core/collections';
import { expect, test } from 'bun:test';
import { episodeChoices, animeFallback, detailTarget, releaseSeasons, targets, episodeNumber } from '../src/catalog';

test('keeps the primary ID and all available providers for a title', () => {
  expect(targets({ id: { provider: 'hdhub4u', value: 'a' }, providerIds: { dudefilms: 'b' } }))
    .toEqual([{ provider: 'hdhub4u', id: 'a' }, { provider: 'dudefilms', id: 'b' }]);
});
test('rejects invalid season or episode numbers at the bridge', () => {
  for (const value of [-1, 1.5, NaN, Infinity, 100000]) expect(() => episodeNumber(value)).toThrow();
  expect(episodeNumber(0)).toBe(0);
});

test('merged anime retains its episode-aware provider and real arc numbers', () => {
  const item = { id: { provider: 'fourkhdhub' as const, value: 'season' }, providerIds: { zorotv: 'al:20' } };
  expect(detailTarget(item)).toEqual({ provider: 'zorotv', value: 'al:20' });
  const seasons = animeFallback('al:20')!.seasons!;
  expect(seasons.flatMap(row => row.episodes)).toHaveLength(220);
  expect(seasons[1].episodes[0].number).toBe(68);
});

test('bundled sagas preserve every film in either watch order', () => {
  expect(sagas.length).toBeGreaterThan(5);
  for (const saga of sagas) {
    expect(getOrderedCollectionItems(saga, 'chronological')).toHaveLength(saga.items.length);
  }
});

test('builds a sorted series guide from releases without inventing missing episodes', () => {
  const seasons = releaseSeasons([
    { season: 3, episode: 4, quality: '720p' },
    { season: 2, episode: 8, quality: '1080p' },
    { season: 2, episode: 3, quality: '720p' },
    { season: 2, episode: 3, quality: '1080p' },
    { season: 2, quality: 'Complete' },
  ]);
  expect(seasons.map(row => row.number)).toEqual([2, 3]);
  expect(seasons[0].episodes.map(ep => ep.number)).toEqual([3, 8]);
  expect(seasons[0].episodes[0].qualities).toEqual(['720p', '1080p']);
  expect(seasons[0].episodes[0].streams).toBe(2);
});

test('desktop retries only compatible alternatives for the selected episode', () => {
  const selected = { season: 4, episode: 7, audioLanguage: 'Hindi' };
  const backup = { ...selected };
  expect(episodeChoices(selected, [backup, selected, { ...selected, episode: 8 },
    { ...selected, audioLanguage: 'English' }, { ...selected, season: 3 }])).toEqual([selected, backup]);
});
