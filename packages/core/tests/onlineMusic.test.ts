import { expect, test } from 'bun:test';
import { onlineSongs, searchSongs } from '../src/utils/onlineMusic';
import { musicQueue } from '../src/utils/music';

test('full recordings have unique IDs and stream only from the two catalog hosts', () => {
  expect(onlineSongs.length).toBeGreaterThan(200);
  expect(new Set(onlineSongs.map(s => s.id)).size).toBe(onlineSongs.length);
  expect(new Set(onlineSongs.map(s => new URL(s.id).hostname))).toEqual(new Set(['archive.org', 'upload.wikimedia.org']));
  expect(onlineSongs.every(s => s.id.startsWith('https://') && s.title && s.artist && s.duration && s.duration > 0)).toBe(true);
});

test('search matches artist, title, genre and album without requiring a local library', () => {
  expect(searchSongs(onlineSongs, 'bach ARIA')[0].artist).toBe('Kimiko Ishizaka');
  expect(searchSongs(onlineSongs, 'monplaisir everything is true')[0].title).toBe('Everything is true');
  expect(searchSongs(onlineSongs, 'lofi').length).toBeGreaterThan(0);
  expect(searchSongs(onlineSongs, 'thisdoesnotexist')).toEqual([]);
});

test('recommendations adapt to likes while keeping the playing recording out of autoplay', () => {
  const seed = searchSongs(onlineSongs, 'bach aria')[0];
  const mix = musicQueue(onlineSongs, { [seed.id]: { liked: true } }, 'Balanced', [seed.id]);
  expect(mix[0].artist).toBe(seed.artist);
  expect(mix.some(song => song.id === seed.id)).toBe(false);
  expect(new Set(mix.slice(0, 6).map(song => song.artist)).size).toBeGreaterThan(1);
});
