import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('both Saga screens use the TV focus control for every action', () => {
  for (const path of ['app/(tabs)/collections.tsx', 'app/collection.tsx']) {
    expect(source(path).includes('<FocusPressable')).toBe(true);
    expect(source(path).includes('<Pressable')).toBe(false);
  }
});

test('language preference leaves same-language track ranking to Media3 and preserves manual override', () => {
  const player = source('modules/cinebox-player/android/src/main/java/expo/modules/cineboxplayer/CineBoxPlayerView.kt');
  expect(player.includes('.setPreferredAudioLanguages(')).toBe(true);
  expect(player.includes('applyPreferredAudioIfMatched')).toBe(false);
  expect(player.slice(player.indexOf('fun selectAudioTrack')).includes('setOverrideForType')).toBe(true);
  expect(player.includes('fmt.channelCount.takeIf { it > 0 } ?: 2')).toBe(false);
});
