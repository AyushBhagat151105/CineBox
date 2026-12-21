import { expect, test } from 'bun:test';
import { targets, episodeNumber } from '../src/catalog';

test('keeps the primary ID and all available providers for a title', () => {
  expect(targets({ id: { provider: 'hdhub4u', value: 'a' }, providerIds: { dudefilms: 'b' } }))
    .toEqual([{ provider: 'hdhub4u', id: 'a' }, { provider: 'dudefilms', id: 'b' }]);
});
test('rejects invalid season or episode numbers at the bridge', () => {
  for (const value of [-1, 1.5, NaN, Infinity, 100000]) expect(() => episodeNumber(value)).toThrow();
  expect(episodeNumber(0)).toBe(0);
});

import { animeFallback, detailTarget, initialEpisode } from '../src/catalog';
import { getOrderedCollectionItems, sagas } from '@cinebox/core/collections';

test('merged anime retains its episode-aware provider and real arc numbers', () => {
  const item = { id: { provider: 'fourkhdhub' as const, value: 'season' }, providerIds: { zorotv: 'al:20' } };
  expect(detailTarget(item)).toEqual({ provider: 'zorotv', value: 'al:20' });
  const seasons = animeFallback('al:20')!.seasons!;
  expect(seasons.flatMap(row => row.episodes)).toHaveLength(220);
  expect(initialEpisode(seasons[1], 1)).toBe(68);
  expect(initialEpisode(seasons[1], 74)).toBe(74);
});

test('bundled sagas preserve every film in either watch order', () => {
  expect(sagas.length).toBeGreaterThan(5);
  for (const saga of sagas) {
    expect(getOrderedCollectionItems(saga, 'chronological')).toHaveLength(saga.items.length);
  }
});
