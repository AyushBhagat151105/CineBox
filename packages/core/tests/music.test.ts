import { expect, test } from 'bun:test';
import { listenCredit, musicQueue, songFromName } from '../src/utils/music';

const songs = ['A - First', 'B - Second', 'A - Third', 'C - Fourth'].map(name => songFromName(name + '.mp3'));
const [first, second, third] = songs;

test('listening distinguishes early skips, interruptions, partial and completed plays', () => {
  expect(listenCredit(3, 200, true)).toBe(-2);
  expect(listenCredit(3, 200, false)).toBe(0);
  expect(listenCredit(40, 200, false)).toBe(1);
  expect(listenCredit(180, 200, false)).toBe(2);
  expect(listenCredit(0, 0, true)).toBe(0);
});

test('radio learns artist preferences, respects history and never repeats the current track', () => {
  const taste = { [first.id]: { liked: true }, [second.id]: { credit: -2, at: 1000 } };
  const queue = musicQueue(songs, taste, 'Balanced', [first.id], 1000);
  expect(queue[0]).toEqual(third);
  expect(queue.at(-1)).toEqual(second);
  expect(queue).toHaveLength(3);
  expect(musicQueue([first], {}, 'Balanced', [first.id])).toEqual([]);
});

test('discovery favors unheard songs, familiar favors known songs and skips decay', () => {
  const taste = { [first.id]: { credit: 2, at: 1000 } };
  expect(musicQueue(songs, taste, 'Discover', [], 1000)[0]).not.toEqual(first);
  expect(musicQueue(songs, taste, 'Familiar', [], 1000)[0]).toEqual(first);
  expect(musicQueue(songs, { [first.id]: { at: 1, credit: -2 } }, 'Balanced', [], 100 * 86400000)[0]).toEqual(first);
});
