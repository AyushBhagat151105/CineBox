import { expect, test } from 'bun:test';
import { createPlaybackDeadline } from '../src/utils/playbackDeadline';

test('only the current playback command can time out', async () => {
  const deadline = createPlaybackDeadline();
  const events: string[] = [];
  const first = deadline.start(5, () => events.push('old seek'));
  const second = deadline.start(5, () => events.push('current seek'));
  expect(deadline.finish(first)).toBe(false);
  await Bun.sleep(25);
  expect(events).toEqual(['current seek']);
  expect(deadline.finish(second)).toBe(false);
});

test('finishing a playback command cancels its timeout', async () => {
  const deadline = createPlaybackDeadline();
  const events: string[] = [];
  const command = deadline.start(5, () => events.push('startup'));
  expect(deadline.finish(command)).toBe(true);
  await Bun.sleep(25);
  expect(events).toEqual([]);
});

test('repeated buffering events keep the original deadline', async () => {
  const deadline = createPlaybackDeadline();
  const events: string[] = [];
  deadline.startIfIdle(5, () => events.push('buffering'));
  deadline.startIfIdle(60_000, () => events.push('repeated buffering'));
  await Bun.sleep(25);
  expect(events).toEqual(['buffering']);
  deadline.finish();
});
