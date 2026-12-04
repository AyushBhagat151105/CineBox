import { expect, it } from 'bun:test';
import { timelineTargetMs } from '../src/utils/timeline';

it('uses fine steps for taps and accelerates during a hold', () => {
  expect(timelineTargetMs(30_000, 7_200_000, 1, 0)).toBe(40_000);
  expect(timelineTargetMs(30_000, 7_200_000, 1, 8)).toBe(60_000);
  expect(timelineTargetMs(30_000, 7_200_000, 1, 20)).toBe(90_000);
});

it('keeps the preview inside the movie in either direction', () => {
  expect(timelineTargetMs(4_000, 90_000, -1, 20)).toBe(0);
  expect(timelineTargetMs(89_000, 90_000, 1, 0)).toBe(90_000);
});
