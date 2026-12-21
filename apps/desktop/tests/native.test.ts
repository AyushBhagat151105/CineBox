import { expect, test } from 'bun:test';
import { historyKey, sample } from '../src/native';

test('keeps independent timelines for different episodes and movies', () => {
  expect(historyKey('show', 1, 2)).not.toBe(historyKey('show', 1, 3));
  expect(historyKey('show', 2, 2)).not.toBe(historyKey('show', 1, 2));
  expect(historyKey('movie', 0, 0)).toBe('movie:0:0');
});

test('tracks native seeks, ignores startup and clears completed playback', () => {
  expect(sample({ state: 'stopped', position: 0, length: 0 })).toBeNull();
  expect(sample({ state: 'paused', position: .25, length: 3600 })).toEqual({ seconds: 900, duration: 3600 });
  expect(sample({ state: 'playing', position: .9999, length: 3600 })?.seconds).toBe(0);
});
