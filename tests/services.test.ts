import { describe, it, expect } from 'bun:test';
import {
  findMatchingOfflineDownload,
  parseDurationSeconds,
  formatClockTime,
  inferVideoExtension,
  sanitizeDownloadFilenameStem,
  setPendingPlayerSession,
  getPendingPlayerSession,
  clearPendingPlayerSession,
} from '../src/utils';
import { AggregatorService } from '../src/providers/aggregator';
import { resolveShortenerUrl } from '../src/providers/hdhub4u/resolver';
import { DownloadItem } from '../src/types';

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

describe('Offline Download Matching', () => {
  it('matches completed movies by mediaId or normalized title', () => {
    const downloads = [makeDownload()];

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 'tt1234',
        title: 'Dune Part Two',
        mediaType: 'movie',
      })?.id
    ).toBe('dl-1');

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 'different-provider-id',
        title: 'Dune: Part Two',
        mediaType: 'movie',
      })?.id
    ).toBe('dl-1');
  });

  it('enforces strictRelease when selecting a specific movie quality card', () => {
    const downloads = [makeDownload({ releaseName: 'Dune.2024.720p.mkv' })];

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 'tt1234',
        releaseName: 'Dune.2024.4K.HDR.mkv',
        strictRelease: true,
        mediaType: 'movie',
      })
    ).toBeUndefined();

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 'tt1234',
        releaseName: 'Dune.2024.720p.mkv',
        strictRelease: true,
        mediaType: 'movie',
      })?.id
    ).toBe('dl-1');
  });

  it('matches series episodes accurately and ignores incomplete downloads', () => {
    const downloads = [
      makeDownload({
        id: 'dl-q',
        mediaId: 'series-1',
        title: 'Severance',
        season: 2,
        episode: 1,
        status: 'queued',
      }),
      makeDownload({
        id: 'dl-ep2',
        mediaId: 'series-1',
        title: 'Severance',
        season: 2,
        episode: 2,
        status: 'completed',
      }),
    ];

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 'series-1',
        mediaType: 'series',
        season: 2,
        episode: 1,
      })
    ).toBeUndefined();

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 'series-1',
        mediaType: 'series',
        season: 2,
        episode: 2,
      })?.id
    ).toBe('dl-ep2');

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 'series-1',
        mediaType: 'series',
        season: 2,
      })?.id
    ).toBe('dl-ep2');
  });

  it('does not cross-match a movie download against a series query with similar title', () => {
    const downloads = [
      makeDownload({
        id: 'dl-movie',
        mediaId: 'm-1',
        title: 'Fargo',
      }),
    ];

    expect(
      findMatchingOfflineDownload(downloads, {
        mediaId: 's-999',
        title: 'Fargo',
        mediaType: 'series',
        season: 1,
        episode: 1,
      })
    ).toBeUndefined();
  });
});

describe('Media Time & Filename Helpers', () => {
  it('parses varied runtime formats into seconds', () => {
    expect(parseDurationSeconds('2h 46m')).toBe(2 * 3600 + 46 * 60);
    expect(parseDurationSeconds('142 min')).toBe(142 * 60);
    expect(parseDurationSeconds('01:45:20')).toBe(3600 + 45 * 60 + 20);
    expect(parseDurationSeconds('45:10')).toBe(45 * 60 + 10);
    expect(parseDurationSeconds('90')).toBe(90 * 60);
    expect(parseDurationSeconds('')).toBe(0);
    expect(parseDurationSeconds(undefined)).toBe(0);
  });

  it('formats clock timestamps consistently', () => {
    expect(formatClockTime(0)).toBe('00:00');
    expect(formatClockTime(-12)).toBe('00:00');
    expect(formatClockTime(65)).toBe('01:05');
    expect(formatClockTime(3661)).toBe('1:01:01');
  });

  it('infers container extensions cleanly ignoring query and hash suffixes', () => {
    expect(inferVideoExtension('https://cdn.example.com/movie.mkv?token=123')).toBe('.mkv');
    expect(inferVideoExtension('https://cdn.example.com/clip.WEBM#t=10')).toBe('.webm');
    expect(inferVideoExtension('https://pixeldrain.dev/api/file/abc123?download')).toBe('.mp4');
    expect(inferVideoExtension(undefined)).toBe('.mp4');
  });

  it('sanitizes download filename stems safely', () => {
    expect(sanitizeDownloadFilenameStem('Spider-Man: No Way Home! (2021)')).toBe(
      'Spider-Man_No_Way_Home_2021'
    );
    expect(sanitizeDownloadFilenameStem('***')).toBe('CineBox_Video');
  });

  it('stores and clears in-memory pending player sessions', () => {
    clearPendingPlayerSession();
    expect(getPendingPlayerSession()).toBeNull();

    setPendingPlayerSession({
      streamUrl: 'https://cdn.example.com/movie.mkv',
      title: 'Test Movie',
      mediaId: 'id-1',
      provider: 'hdhub4u',
    });
    expect(getPendingPlayerSession()?.streamUrl).toBe('https://cdn.example.com/movie.mkv');

    clearPendingPlayerSession();
    expect(getPendingPlayerSession()).toBeNull();
  });
});

describe('AggregatorService.probeStream', () => {
  it('rejects non-timeout network failures even on direct .mp4 URLs', async () => {
    const aggregator = new AggregatorService();
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;

    try {
      const res = await aggregator.probeStream('https://dead-cdn.example.com/video.mp4');
      expect(res).toEqual({ isHealthy: false, isSeekable: false, status: 0 });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('allows timeout fallback only on known direct media endpoints', async () => {
    const aggregator = new AggregatorService();
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }) as unknown as typeof fetch;

    try {
      const mkvRes = await aggregator.probeStream('https://slow-cdn.example.com/video.mkv');
      expect(mkvRes).toEqual({ isHealthy: true, isSeekable: false, status: 0 });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('detects HTTP 206 seekable streams and rejects HTTP 403 responses', async () => {
    const aggregator = new AggregatorService();
    const origFetch = globalThis.fetch;

    try {
      globalThis.fetch = (async () =>
        new Response(null, {
          status: 206,
          headers: { 'content-range': 'bytes 0-10/1024' },
        })) as unknown as typeof fetch;

      const okRes = await aggregator.probeStream('https://fast-cdn.example.com/movie.mkv');
      expect(okRes).toEqual({ isHealthy: true, isSeekable: true, status: 206 });

      globalThis.fetch = (async () => new Response(null, { status: 403 })) as unknown as typeof fetch;
      const forbiddenRes = await aggregator.probeStream('https://fast-cdn.example.com/movie.mkv');
      expect(forbiddenRes).toEqual({ isHealthy: false, isSeekable: false, status: 403 });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('Resolver PixelDrain URL Handling', () => {
  it('handles direct PixelDrain URLs with trailing slashes cleanly', async () => {
    const resolved = await resolveShortenerUrl('https://pixeldrain.com/u/AbCdEf12/');
    expect(resolved.url).toBe('https://pixeldrain.dev/api/file/AbCdEf12?download');
    expect(resolved.label).toBe('PixelDrain Direct');
  });
});
