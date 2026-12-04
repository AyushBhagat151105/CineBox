import { afterEach, expect, it, mock } from 'bun:test';
import { createHash } from 'node:crypto';

const isTV = process.env.CINEBOX_TEST_DEVICE !== 'phone';
const files = new Map<string, Buffer>();
const valid = Buffer.from('signed release fixture');
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
let response = valid;
let status = 200;
const launch = mock(async () => ({}));

mock.module('react-native', () => ({ Platform: { OS: 'android', isTV }, Alert: {} }));
mock.module('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
mock.module('@react-native-async-storage/async-storage', () => ({ default: {} }));
mock.module('expo-intent-launcher', () => ({ startActivityAsync: launch }));
mock.module('expo-file-system', () => ({
  File: class {
    constructor(readonly uri: string) {}
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri)?.length; }
    async digest() { return sha256(files.get(this.uri)!); }
  },
}));
mock.module('expo-file-system/legacy', () => ({
  cacheDirectory: 'cache/',
  readDirectoryAsync: async () => [],
  deleteAsync: async (uri: string) => files.delete(uri),
  moveAsync: async ({ from, to }: { from: string; to: string }) => {
    files.set(to, files.get(from)!);
    files.delete(from);
  },
  getContentUriAsync: async (uri: string) => uri,
  createDownloadResumable: (_url: string, uri: string) => ({
    downloadAsync: async () => {
      files.set(uri, response);
      return { uri, status };
    },
  }),
}));

const previousAds = process.env.EXPO_PUBLIC_ENABLE_ADS;
process.env.EXPO_PUBLIC_ENABLE_ADS = 'true';
const { updaterService } = await import('../src/services/updater');
const { adService } = await import('../src/services/ads');
const update = {
  version: '2.1.0', tagName: 'v2.1.0', releaseNotes: '', downloadUrl: 'https://example.test/app.apk',
  apkSizeBytes: valid.length, digest: 'sha256:' + sha256(valid),
};
if (previousAds === undefined) delete process.env.EXPO_PUBLIC_ENABLE_ADS;
else process.env.EXPO_PUBLIC_ENABLE_ADS = previousAds;
afterEach(() => { files.clear(); launch.mockClear(); response = valid; status = 200; });

it.skipIf(!isTV)('plays on TV without emitting a sponsor prompt', async () => {
  const prompt = mock();
  const unsubscribe = adService.subscribe(prompt);
  const play = mock();
  try {
    expect(await adService.ensureUnlockedOrPrompt('Movie', play)).toBe(true);
    expect(prompt).not.toHaveBeenCalled();
    expect(play).toHaveBeenCalledTimes(1);
  } finally { unsubscribe(); }
});

it.skipIf(isTV)('requires a sponsor offer on a public phone build', async () => {
  const prompt = mock();
  const unsubscribe = adService.subscribe(prompt);
  const play = mock();
  try {
    expect(await adService.ensureUnlockedOrPrompt('Movie', play)).toBe(false);
    expect(play).not.toHaveBeenCalled();
    await prompt.mock.calls[0][0].onSuccess();
    expect(play).toHaveBeenCalledTimes(1);
  } finally { unsubscribe(); }
});

it.each(['short', 'changed', 'partial'] as const)('rejects a %s APK before install', async kind => {
  if (kind === 'short') response = valid.subarray(1);
  if (kind === 'changed') response = Buffer.alloc(valid.length);
  if (kind === 'partial') status = 206;
  await expect(updaterService.downloadApk(update)).rejects.toThrow('integrity');
  expect(files.size).toBe(0);
  await expect(updaterService.launchInstaller(update)).rejects.toThrow('integrity');
  expect(launch).not.toHaveBeenCalled();
});

it('replaces a corrupted cache entry and verifies the file again before installation', async () => {
  const uri = updaterService.getApkPath(update.version);
  files.set(uri, Buffer.alloc(valid.length));
  expect(await updaterService.downloadApk(update)).toBe(uri);
  expect(await updaterService.launchInstaller(update)).toBe(true);
  files.set(uri, Buffer.alloc(valid.length));
  await expect(updaterService.launchInstaller(update)).rejects.toThrow('integrity');
  expect(launch).toHaveBeenCalledTimes(1);
});
