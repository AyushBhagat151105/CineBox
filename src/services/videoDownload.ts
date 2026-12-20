import type { NativeVideoDownload } from '../../modules/cinebox-player/src';

type Result = { uri: string; headers: Record<string, string>; status: number };

export interface VideoDownloadTask {
  downloadAsync(): Promise<Result | undefined>;
  pauseAsync(): Promise<{ resumeData?: string }>;
  cancelAsync(): Promise<void>;
}

export function createVideoDownload(
  native: NativeVideoDownload | null,
  id: string,
  url: string,
  uri: string,
  headers: Record<string, string>,
  resumeData: string | undefined,
  progress: (bytes: number, total: number, received: number) => void,
  fallback: (resume?: string) => VideoDownloadTask,
  checkpoint: (token?: string) => void
): VideoDownloadTask {
  const parallel = resumeData?.startsWith('range:');
  if (!native?.downloadVideo || !native.stopVideoDownload || !native.addListener ||
      !uri.startsWith('file://') || (resumeData && !parallel)) {
    return fallback(parallel ? undefined : resumeData);
  }

  let single: VideoDownloadTask | undefined;
  let running: Promise<Result | null> | undefined;
  let stopped = false;
  async function stop() {
    stopped = true;
    await native!.stopVideoDownload!(id);
    await running?.catch(() => {});
  }

  return {
    async downloadAsync() {
      const listener = native.addListener!('onVideoDownloadProgress', event => {
        if (stopped || event.id !== id) return;
        if (resumeData !== event.resumeData) {
          resumeData = event.resumeData;
          checkpoint(resumeData);
        }
        progress(event.bytes, event.total, event.received);
      });
      try {
        running = native.downloadVideo!(id, url, uri, headers, resumeData ?? null);
        const result = await running;
        if (stopped) return;
        if (result) return result;
      } finally {
        listener.remove();
      }
      // A server that ignores ranges must restart without a partial-file offset.
      if (resumeData) checkpoint(undefined);
      single = fallback(undefined);
      return single.downloadAsync();
    },
    async pauseAsync() {
      if (single) return single.pauseAsync();
      await stop();
      return { resumeData };
    },
    async cancelAsync() {
      if (single) return single.cancelAsync();
      await stop();
    },
  };
}
