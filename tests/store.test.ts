import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { DownloadItem } from '../src/types';
import { findMatchingOfflineDownload } from '../src/utils/offlineMatch';

const memoryStorage = new Map<string, string>();

mock.module('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => memoryStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      memoryStorage.set(key, value);
    },
    removeItem: async (key: string) => {
      memoryStorage.delete(key);
    },
    clear: async () => {
      memoryStorage.clear();
    },
  },
}));

const { useAppStore } = await import('../src/store/useAppStore');

function makeDownload(overrides: Partial<DownloadItem> = {}): DownloadItem {
  return {
    id: 'dl-1',
    mediaId: 'tt1234',
    provider: 'hdhub4u',
    title: 'Dune: Part Two (2024)',
    releaseName: 'Dune.Part.Two.2024.1080p.WEB-DL.mkv',
    quality: '1080p',
    downloadUrl: 'https://cdn.example.com/dune.mkv',
    fileUri: 'file:///storage/emulated/0/Download/CineBox/Dune_1080p.mkv',
    status: 'completed',
    progressPercent: 100,
    bytesWritten: 2_000_000_000,
    totalBytes: 2_000_000_000,
    createdAt: 1700000000000,
    ...overrides,
  };
}

describe('useAppStore Watch History Episode Isolation', () => {
  beforeEach(() => {
    memoryStorage.clear();
    useAppStore.setState({
      watchHistory: [],
      favorites: [],
      searchHistory: [],
      downloads: [],
      downloadProgress: {},
      isLoaded: true,
    });
  });

  it('keeps single-season episodes isolated when season is undefined', async () => {
    const store = useAppStore.getState();

    await store.saveProgress({
      mediaId: 'mini-series',
      provider: 'hdhub4u',
      title: 'Adolescence',
      episode: 1,
      positionSeconds: 120,
      durationSeconds: 3000,
    });

    await store.saveProgress({
      mediaId: 'mini-series',
      provider: 'hdhub4u',
      title: 'Adolescence',
      episode: 2,
      positionSeconds: 450,
      durationSeconds: 3200,
    });

    await store.saveProgress({
      mediaId: 'mini-series',
      provider: 'hdhub4u',
      title: 'Adolescence',
      episode: 3,
      positionSeconds: 2800,
      durationSeconds: 3000,
    });

    const latestState = useAppStore.getState();
    expect(latestState.watchHistory).toHaveLength(3);
    expect(latestState.getProgress('mini-series', undefined, 1)?.positionSeconds).toBe(120);
    expect(latestState.getProgress('mini-series', undefined, 2)?.positionSeconds).toBe(450);
    expect(latestState.getProgress('mini-series', undefined, 3)?.positionSeconds).toBe(2800);
    expect(latestState.getProgress('mini-series', undefined, 3)?.completed).toBe(true);

    // getProgress(mediaId) without episode still returns the most recent entry
    expect(latestState.getProgress('mini-series')?.episode).toBe(3);

    // Updating episode 2 replaces only episode 2 and promotes it to latest
    await latestState.saveProgress({
      mediaId: 'mini-series',
      provider: 'hdhub4u',
      title: 'Adolescence',
      episode: 2,
      positionSeconds: 900,
      durationSeconds: 3200,
    });

    const afterUpdate = useAppStore.getState();
    expect(afterUpdate.watchHistory).toHaveLength(3);
    expect(afterUpdate.getProgress('mini-series', undefined, 2)?.positionSeconds).toBe(900);
    expect(afterUpdate.getProgress('mini-series')?.episode).toBe(2);
  });

  it('distinguishes season=undefined episode from season=1 episode and removes only targeted entry', async () => {
    const store = useAppStore.getState();

    await store.saveProgress({
      mediaId: 'show-x',
      provider: 'fourkhdhub',
      title: 'Show X',
      episode: 2,
      positionSeconds: 100,
      durationSeconds: 1000,
    });

    await store.saveProgress({
      mediaId: 'show-x',
      provider: 'fourkhdhub',
      title: 'Show X',
      season: 1,
      episode: 2,
      positionSeconds: 500,
      durationSeconds: 1000,
    });

    await store.saveProgress({
      mediaId: 'show-x',
      provider: 'fourkhdhub',
      title: 'Show X',
      episode: 1,
      positionSeconds: 200,
      durationSeconds: 1000,
    });

    expect(useAppStore.getState().getProgress('show-x', undefined, 2)?.positionSeconds).toBe(100);
    expect(useAppStore.getState().getProgress('show-x', 1, 2)?.positionSeconds).toBe(500);

    await useAppStore.getState().removeFromHistory('show-x', undefined, 2);

    const afterSingleRemove = useAppStore.getState();
    expect(afterSingleRemove.getProgress('show-x', undefined, 2)).toBeUndefined();
    expect(afterSingleRemove.getProgress('show-x', 1, 2)?.positionSeconds).toBe(500);
    expect(afterSingleRemove.getProgress('show-x', undefined, 1)?.positionSeconds).toBe(200);

    const persisted = JSON.parse(memoryStorage.get('@cinebox_history') || '[]');
    expect(persisted).toHaveLength(2);

    await afterSingleRemove.removeFromHistory('show-x');
    expect(useAppStore.getState().watchHistory).toHaveLength(0);
  });
});

describe('useAppStore Download Progress Isolation', () => {
  beforeEach(() => {
    memoryStorage.clear();
    useAppStore.setState({
      watchHistory: [],
      favorites: [],
      searchHistory: [],
      downloads: [],
      downloadProgress: {},
      isLoaded: true,
    });
  });

  it('keeps downloads array identity untouched across updateDownloadProgress and clearDownloadProgress', async () => {
    const item = makeDownload({
      id: 'dl-active',
      status: 'downloading',
      bytesWritten: 0,
      progressPercent: 0,
    });
    await useAppStore.getState().addDownload(item);

    const downloadsRefBefore = useAppStore.getState().downloads;
    let downloadsSubscriberHits = 0;
    const unsubscribeDownloads = useAppStore.subscribe((state, prevState) => {
      if (state.downloads !== prevState.downloads) {
        downloadsSubscriberHits++;
      }
    });

    try {
      useAppStore.getState().updateDownloadProgress('dl-active', {
        bytesWritten: 512_000,
        totalBytes: 2_000_000,
        progressPercent: 25,
        downloadSpeed: '4.2 MB/s',
        estimatedTimeLeft: '1m 10s left',
      });

      useAppStore.getState().updateDownloadProgress('dl-active', {
        bytesWritten: 1_024_000,
        totalBytes: 2_000_000,
        progressPercent: 51,
        downloadSpeed: '5.0 MB/s',
        estimatedTimeLeft: '45s left',
      });

      const midState = useAppStore.getState();
      expect(midState.downloads).toBe(downloadsRefBefore);
      expect(downloadsSubscriberHits).toBe(0);
      expect(midState.downloadProgress['dl-active']).toEqual({
        bytesWritten: 1_024_000,
        totalBytes: 2_000_000,
        progressPercent: 51,
        downloadSpeed: '5.0 MB/s',
        estimatedTimeLeft: '45s left',
      });

      useAppStore.getState().clearDownloadProgress('dl-active');
      const clearedState = useAppStore.getState();
      expect(clearedState.downloads).toBe(downloadsRefBefore);
      expect(downloadsSubscriberHits).toBe(0);
      expect(clearedState.downloadProgress['dl-active']).toBeUndefined();

      const progressRefAfterClear = clearedState.downloadProgress;
      useAppStore.getState().clearDownloadProgress('non-existent');
      expect(useAppStore.getState().downloadProgress).toBe(progressRefAfterClear);
    } finally {
      unsubscribeDownloads();
    }
  });

  it('cleans up downloadProgress entry when removeDownload removes the item', async () => {
    const item = makeDownload({ id: 'dl-cancel', status: 'downloading' });
    await useAppStore.getState().addDownload(item);
    useAppStore.getState().updateDownloadProgress('dl-cancel', {
      bytesWritten: 100,
      totalBytes: 1000,
      progressPercent: 10,
    });

    await useAppStore.getState().removeDownload('dl-cancel');
    expect(useAppStore.getState().downloads).toHaveLength(0);
    expect(useAppStore.getState().downloadProgress['dl-cancel']).toBeUndefined();
  });
});

describe('findMatchingOfflineDownload Fast-Path', () => {
  it('skips title reads and normalization on incomplete, missing-uri, season/episode, and strictRelease mismatches', () => {
    let itemTitleReads = 0;
    let queryTitleReads = 0;

    const makeCountingTitleItem = (overrides: Partial<DownloadItem>): DownloadItem => {
      const base = makeDownload(overrides);
      return {
        ...base,
        get title() {
          itemTitleReads++;
          return base.title;
        },
      };
    };

    const downloads: DownloadItem[] = [
      makeCountingTitleItem({ id: 'dl-queued', mediaId: 'other', status: 'queued', season: 2, episode: 4 }),
      makeCountingTitleItem({ id: 'dl-no-uri', mediaId: 'other', fileUri: '', season: 2, episode: 4 }),
      makeCountingTitleItem({ id: 'dl-wrong-s', mediaId: 'other', season: 1, episode: 4 }),
      makeCountingTitleItem({ id: 'dl-wrong-e', mediaId: 'other', season: 2, episode: 3 }),
      makeCountingTitleItem({
        id: 'dl-wrong-rel',
        mediaId: 'other',
        season: 2,
        episode: 4,
        releaseName: 'Show.S02E04.720p.mkv',
      }),
    ];

    const query = {
      mediaId: 'target-id',
      mediaType: 'series' as const,
      season: 2,
      episode: 4,
      releaseName: 'Show.S02E04.1080p.mkv',
      strictRelease: true,
      get title() {
        queryTitleReads++;
        return 'Target Show (Season 2)';
      },
    };

    expect(findMatchingOfflineDownload([], query)).toBeUndefined();
    expect(findMatchingOfflineDownload(downloads, query)).toBeUndefined();
    expect(itemTitleReads).toBe(0);
    expect(queryTitleReads).toBe(0);
  });

  it('matches by mediaId without normalizing titles and lazily normalizes query.title only once on fallback', () => {
    let queryTitleReads = 0;
    let idItemTitleReads = 0;

    const idHitBase = makeDownload({ id: 'dl-id-hit', mediaId: 'exact-id', title: 'Exact Match' });
    const idHit: DownloadItem = {
      ...idHitBase,
      get title() {
        idItemTitleReads++;
        return idHitBase.title;
      },
    };

    const directHit = findMatchingOfflineDownload([idHit], {
      mediaId: 'exact-id',
      mediaType: 'movie',
      get title() {
        queryTitleReads++;
        return 'Exact Match (2024)';
      },
    });
    expect(directHit?.id).toBe('dl-id-hit');
    expect(idItemTitleReads).toBe(0);
    expect(queryTitleReads).toBe(0);

    // Fallback path across multiple completed movies reads & normalizes query.title once
    const fallbackResult = findMatchingOfflineDownload(
      [
        makeDownload({ id: 'm-1', mediaId: 'other-1', title: 'Another Film (2024)' }),
        makeDownload({ id: 'm-2', mediaId: 'other-2', title: 'Dune: Part Two (2024)' }),
      ],
      {
        mediaId: 'missing-id',
        mediaType: 'movie',
        get title() {
          queryTitleReads++;
          return 'Dune: Part Two (2024)';
        },
      }
    );
    expect(fallbackResult?.id).toBe('m-2');
    expect(queryTitleReads).toBe(1);
  });

  it('respects episode filter even when season is undefined on single-season series', () => {
    const downloads = [
      makeDownload({
        id: 'ep-1',
        mediaId: 'single-season',
        title: 'Mini Show',
        season: undefined,
        episode: 1,
      }),
      makeDownload({
        id: 'ep-2',
        mediaId: 'single-season',
        title: 'Mini Show',
        season: undefined,
        episode: 2,
      }),
    ];

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 'single-season',
        title: 'Mini Show',
        mediaType: 'series',
        episode: 2,
      })?.id
    ).toBe('ep-2');

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 'single-season',
        title: 'Mini Show',
        mediaType: 'series',
        episode: 3,
      })
    ).toBeUndefined();
  });
});
