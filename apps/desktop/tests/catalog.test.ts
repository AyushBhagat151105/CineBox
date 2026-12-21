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
