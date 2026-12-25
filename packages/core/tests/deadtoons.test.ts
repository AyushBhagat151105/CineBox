import { expect, test } from 'bun:test';
import { findDeadToonsPost, parseWatchLinks } from '../src/providers/deadtoons/client';

const listing = [1, 2].map(season =>
  `<a href="/posts/tsubasa-${season}">Captain Tsubasa (2018) Season ${season} Dual Audio [Hindi-Japanese]</a>`
).join('');

test('DeadToons distinguishes a sequel from the guide’s second block of 50 episodes', () => {
  expect(findDeadToonsPost(listing, 'Captain Tsubasa', 2018, 1)).toBe('/posts/tsubasa-1');
  expect(findDeadToonsPost(listing, 'Captain Tsubasa', 2018, 2)).toBe('/posts/tsubasa-2');
  expect(findDeadToonsPost(listing, 'Captain Tsubasa', 2001, 1)).toBeUndefined();
  expect(findDeadToonsPost(listing, 'Shin Captain Tsubasa', 2018, 1)).toBeUndefined();
});

test('only exact AniDisk episode paths are external watch targets', () => {
  const links = parseWatchLinks([
    'https://anidisk.org/watch/captain-tsubasa/1/52',
    'https://anidisk.org/watch/captain-tsubasa/2/1',
    'https://anidisk.org.evil.test/watch/captain-tsubasa/1/1',
    'https://anidisk.org/watch/captain-tsubasa/1/3?redirect=bad',
    'https://archive.deadtoons.sbs/episode/captain-tsubasa/1/4',
  ].map(url => `<a href="${url}">Watch</a>`).join(''), 1);
  expect([...links]).toEqual([[52, 'https://anidisk.org/watch/captain-tsubasa/1/52']]);
});
