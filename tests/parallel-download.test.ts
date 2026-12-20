import { expect, test, mock } from 'bun:test';
import { createVideoDownload } from '../src/services/videoDownload';

function setup(resumeData?: string) {
  const output = { uri: 'file:///movie.mkv', headers: {}, status: 200 };
  const fallback = mock((_resume?: string) => ({
    downloadAsync: async () => output,
    pauseAsync: async () => ({ resumeData: '1024' }),
    cancelAsync: async () => {},
  }));
  const remove = mock(() => {});
  const progress = mock((_bytes: number, _total: number, _received: number) => {});
  let emit: (event: any) => void = () => {};
  const native = {
    addListener: (_name: string, listener: typeof emit) => {
      emit = listener;
      return { remove };
    },
    downloadVideo: mock(async (..._args: unknown[]): Promise<typeof output | null> => output),
    stopVideoDownload: mock(async () => {}),
  };
  const checkpoint = mock((_token?: string) => {});
  const task = createVideoDownload(native, 'job', 'https://example.org/movie', output.uri, {}, resumeData, progress, fallback, checkpoint);
  return { task, checkpoint, native, fallback, remove, progress, output, emit: (e: object) => emit(e) };
}

test('native transfer filters events and removes its listener', async () => {
  const t = setup();
  const result = t.task.downloadAsync();
  t.emit({ id: 'old', bytes: 80, total: 100 });
  t.emit({ id: 'job', bytes: 40, total: 100, received: 70, resumeData: 'range:tag' });
  expect(await result).toEqual(t.output);
  expect(t.progress.mock.calls).toEqual([[40, 100, 70]]);
  expect(t.checkpoint).toHaveBeenCalledWith('range:tag');
  expect(t.remove).toHaveBeenCalledTimes(1);
  expect(t.fallback).not.toHaveBeenCalled();
});

test('unsupported range falls back from zero and keeps Expo pause semantics', async () => {
  const t = setup('range:tag');
  t.native.downloadVideo.mockResolvedValue(null);
  expect(await t.task.downloadAsync()).toEqual(t.output);
  expect(t.fallback).toHaveBeenCalledWith(undefined);
  expect(t.checkpoint).toHaveBeenCalledWith(undefined);
  expect(await t.task.pauseAsync()).toEqual({ resumeData: '1024' });
});

test('legacy downloads resume through Expo', async () => {
  const t = setup('500');
  await t.task.downloadAsync();
  expect(t.fallback).toHaveBeenCalledWith('500');
  expect(t.native.downloadVideo).not.toHaveBeenCalled();
});

test('pause waits for native writes and does not start fallback', async () => {
  const t = setup();
  let finish!: () => void;
  t.native.downloadVideo.mockImplementation(() => new Promise(resolve => { finish = () => resolve(null); }));
  t.native.stopVideoDownload.mockImplementation(async () => finish());
  const result = t.task.downloadAsync();
  t.emit({ id: 'job', bytes: 10, total: 100, resumeData: 'range:tag' });
  expect(await t.task.pauseAsync()).toEqual({ resumeData: 'range:tag' });
  expect(await result).toBeUndefined();
  expect(t.fallback).not.toHaveBeenCalled();
});

test('cancelling an in-flight transfer never starts another download', async () => {
  const t = setup();
  let finish!: () => void;
  t.native.downloadVideo.mockImplementation(() => new Promise(resolve => { finish = () => resolve(null); }));
  t.native.stopVideoDownload.mockImplementation(async () => finish());
  const result = t.task.downloadAsync();
  await t.task.cancelAsync();
  expect(await result).toBeUndefined();
  expect(t.remove).toHaveBeenCalledTimes(1);
  expect(t.fallback).not.toHaveBeenCalled();
});

test('disk errors propagate without redownloading the file', async () => {
  const t = setup();
  t.native.downloadVideo.mockRejectedValue(new Error('No space left'));
  await expect(t.task.downloadAsync()).rejects.toThrow('No space left');
  expect(t.remove).toHaveBeenCalledTimes(1);
  expect(t.fallback).not.toHaveBeenCalled();
});
