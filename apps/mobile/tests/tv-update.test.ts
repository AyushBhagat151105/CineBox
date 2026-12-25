import { afterEach, expect, it, mock } from 'bun:test';
import { createHash } from 'node:crypto';

const isTV = process.env.CINEBOX_TEST_DEVICE !== 'phone';
const files = new Map<string, Buffer>();
const valid = Buffer.from('signed release fixture');
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
let response = valid;
let status = 200;
let hangFallback = false;
let reportedTotal = -1;
const launch = mock(async () => ({}));
const nativeDownload = mock(async () => null);
const nativeStop = mock(async () => {});

mock.module('react-native', () => ({ Platform: { OS: 'android', isTV }, Alert: {} }));
mock.module('expo-modules-core', () => ({
  requireOptionalNativeModule: () => ({
    downloadVideo: nativeDownload,
    stopVideoDownload: nativeStop,
    addListener: () => ({ remove() {} }),
  }),
  requireNativeViewManager: () => null,
}));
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
  cacheDirectory: 'file:///cache/',
  readDirectoryAsync: async () => [],
  deleteAsync: async (uri: string) => files.delete(uri),
  moveAsync: async ({ from, to }: { from: string; to: string }) => {
    files.set(to, files.get(from)!);
    files.delete(from);
  },
  getContentUriAsync: async (uri: string) => uri,
  createDownloadResumable: (
    _url: string,
    uri: string,
    _opts: unknown,
    onProgress?: (p: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void
  ) => {
    let cancelFn: (() => void) | undefined;
    return {
      downloadAsync: () =>
        hangFallback
          ? new Promise((_resolve, reject) => {
              cancelFn = () => reject(new Error('cancelled'));
            })
          : (async () => {
              onProgress?.({ totalBytesWritten: response.length, totalBytesExpectedToWrite: reportedTotal });
              files.set(uri, response);
              return { uri, status };
            })(),
      pauseAsync: async () => {
        cancelFn?.();
        return {};
      },
      cancelAsync: async () => {
        cancelFn?.();
      },
    };
  },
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
afterEach(() => {
  files.clear();
  launch.mockClear();
  nativeDownload.mockClear();
  nativeStop.mockClear();
  response = valid;
  status = 200;
  hangFallback = false;
  reportedTotal = -1;
  updaterService.stallTimeoutMs = 45_000;
});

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

it.skipIf(isTV)('plays ad-free on a public phone build while sponsor prompts are disabled', async () => {
  const prompt = mock();
  const unsubscribe = adService.subscribe(prompt);
  const play = mock();
  try {
    expect(await adService.ensureUnlockedOrPrompt('Movie', play)).toBe(true);
    expect(prompt).not.toHaveBeenCalled();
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

it('tries native parallel range download first and falls back using known APK size when total is unknown', async () => {
  const seen: number[] = [];
  await updaterService.downloadApk(update, (ratio) => seen.push(ratio));
  expect(nativeDownload).toHaveBeenCalledTimes(1);
  expect(seen.at(-1)).toBe(1);
});

it('aborts a stalled download instead of hanging and removes temporary files', async () => {
  hangFallback = true;
  updaterService.stallTimeoutMs = 40;
  await expect(updaterService.downloadApk(update)).rejects.toThrow('stalled');
  expect(files.size).toBe(0);
});

it('cancels an active download cleanly', async () => {
  hangFallback = true;
  const pending = updaterService.downloadApk(update);
  await new Promise((r) => setTimeout(r, 15));
  await updaterService.cancelDownload(update.version);
  await expect(pending).rejects.toThrow('cancelled');
  expect(files.size).toBe(0);
});
