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
  sortReleasesByPreference,
} from '../src/utils';
import { AggregatorService } from '../src/providers/aggregator';
import { resolveShortenerUrl } from '../src/providers/hdhub4u/resolver';
import { DownloadItem, Release } from '../src/types';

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

  it('returns immediately on Candidate 1 when HTTP 206 seekable without scanning fallbacks', async () => {
    const aggregator = new AggregatorService();
    const origFetch = globalThis.fetch;
    let resolvedCount = 0;

    const fourk = aggregator.getProvider('fourkhdhub')!;
    fourk.resolveStream = async (rel: Release) => {
      resolvedCount++;
      return {
        provider: 'fourkhdhub',
        url: 'https://bucket.r2.cloudflarestorage.com/hex/fast-seekable.mkv',
        sourceLabel: 'Cloudflare R2 Fast Stream',
        title: rel.filename,
      };
    };

    try {
      globalThis.fetch = (async () =>
        new Response(null, {
          status: 206,
          headers: { 'content-range': 'bytes 0-10/1000', 'accept-ranges': 'bytes' },
        })) as unknown as typeof fetch;
      const candidates: Release[] = [
        {
          provider: 'fourkhdhub',
          filename: 'Fast.1080p.HEVC.mkv',
          quality: '1080p',
          resolution: 1080,
          mirrors: [{ label: 'M1', resolverUrl: 'https://m1' }],
        },
        {
          provider: 'fourkhdhub',
          filename: 'Heavy.1080p.REMUX.mkv',
          quality: '1080p',
          resolution: 1080,
          mirrors: [{ label: 'M2', resolverUrl: 'https://m2' }],
        },
      ];
      const src = await aggregator.resolveWithFallback(candidates);
      expect(resolvedCount).toBe(1);
      expect(src.isSeekable).toBe(true);
      expect(src.url).toContain('r2.cloudflarestorage.com');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('upgrades from unseekable HTTP 200 Candidate 1 to seekable HTTP 206 Candidate 2 and caps fallback scans at 3', async () => {
    const aggregator = new AggregatorService();
    const origFetch = globalThis.fetch;

    const fourk = aggregator.getProvider('fourkhdhub')!;
    fourk.resolveStream = async (rel: Release) => ({
      provider: 'fourkhdhub',
      url:
        rel.filename.includes('Seekable')
          ? 'https://pixeldrain.dev/api/file/TestSeek1?download'
          : 'https://video-downloads.googleusercontent.com/ADGPM2-unseekable',
      sourceLabel: 'Test Mirror',
      title: rel.filename,
    });

    try {
      globalThis.fetch = (async (input: any) => {
        const u = String(input);
        if (u.includes('pixeldrain')) {
          return new Response(null, {
            status: 206,
            headers: { 'content-range': 'bytes 0-10/5000', 'accept-ranges': 'bytes' },
          });
        }
        return new Response(null, { status: 200 });
      }) as unknown as typeof fetch;

      const src = await aggregator.resolveWithFallback([
        {
          provider: 'fourkhdhub',
          filename: 'Movie.2160p.GoogleCDN.mkv',
          quality: '4K',
          resolution: 2160,
          mirrors: [{ label: 'M1', resolverUrl: 'https://m1' }],
        },
        {
          provider: 'fourkhdhub',
          filename: 'Movie.1080p.Seekable.mkv',
          quality: '1080p',
          resolution: 1080,
          mirrors: [{ label: 'M2', resolverUrl: 'https://m2' }],
        },
        {
          provider: 'fourkhdhub',
          filename: 'Movie.720p.Extra.mkv',
          quality: '720p',
          resolution: 720,
          mirrors: [{ label: 'M3', resolverUrl: 'https://m3' }],
        },
      ]);
      expect(src.isSeekable).toBe(true);
      expect(src.url).toContain('pixeldrain.dev');

      // When all candidates return unseekable HTTP 200, stop scanning after 3 and fall back to Candidate 1
      let resolveCount = 0;
      fourk.resolveStream = async (rel: Release) => {
        resolveCount++;
        return {
          provider: 'fourkhdhub',
          url: `https://video-downloads.googleusercontent.com/ADGPM2-${resolveCount}`,
          sourceLabel: '10Gbps Fast Stream',
          title: rel.filename,
        };
      };
      const fallbackSrc = await aggregator.resolveWithFallback([
        { provider: 'fourkhdhub', filename: 'C1', quality: '4K', resolution: 2160, mirrors: [{ label: 'M', resolverUrl: 'https://m1' }] },
        { provider: 'fourkhdhub', filename: 'C2', quality: '1080p', resolution: 1080, mirrors: [{ label: 'M', resolverUrl: 'https://m2' }] },
        { provider: 'fourkhdhub', filename: 'C3', quality: '720p', resolution: 720, mirrors: [{ label: 'M', resolverUrl: 'https://m3' }] },
        { provider: 'fourkhdhub', filename: 'C4', quality: '480p', resolution: 480, mirrors: [{ label: 'M', resolverUrl: 'https://m4' }] },
      ]);
      expect(resolveCount).toBe(3);
      expect(fallbackSrc.isSeekable).toBe(false);
      expect(fallbackSrc.url).toContain('ADGPM2-1');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('probeStream rejects HTTP 200 HTML error landing pages', async () => {
    const aggregator = new AggregatorService();
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response('<html><body>Error</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=UTF-8' },
        })) as unknown as typeof fetch;
      const res = await aggregator.probeStream('https://cdn.example.com/fake.mkv');
      expect(res.isHealthy).toBe(false);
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

describe('Release Preference Sorting', () => {
  const sampleReleases: Release[] = [
    {
      provider: 'hdhub4u',
      filename: 'Movie.2026.720p.Hindi.WEB-DL.mkv',
      quality: '720p',
      resolution: 720,
      audioLanguage: 'Hindi',
      mirrors: [{ label: 'M1', resolverUrl: 'https://m1' }],
    },
    {
      provider: 'fourkhdhub',
      filename: 'Movie.2026.2160p.English.HDR.mkv',
      quality: '4K',
      resolution: 2160,
      audioLanguage: 'English',
      mirrors: [{ label: 'M1', resolverUrl: 'https://m2' }],
    },
    {
      provider: 'hdhub4u',
      filename: 'Movie.2026.1080p.Hindi.WEB-DL.mkv',
      quality: '1080p',
      resolution: 1080,
      audioLanguage: 'Hindi',
      mirrors: [{ label: 'M1', resolverUrl: 'https://m3' }],
    },
  ];

  it('prioritizes preferred 4K resolution over 1080p/720p', () => {
    const sorted = sortReleasesByPreference(sampleReleases, '4K', 'Hindi');
    expect(sorted[0].quality).toBe('4K');
  });

  it('defaults Auto mode to 1080p first while keeping higher/lower balanced', () => {
    const sorted = sortReleasesByPreference(sampleReleases, 'Auto', 'Hindi');
    expect(sorted[0].quality).toBe('1080p');
  });

  it('prefers matching audio language when two releases share resolution', () => {
    const tied: Release[] = [
      { ...sampleReleases[1], quality: '1080p', resolution: 1080, audioLanguage: 'English' },
      { ...sampleReleases[2], quality: '1080p', resolution: 1080, audioLanguage: 'Hindi' },
    ];
    const sorted = sortReleasesByPreference(tied, '1080p', 'Hindi');
    expect(sorted[0].audioLanguage).toBe('Hindi');
  });

  it('orders lighter non-REMUX streams ahead of massive REMUX prints in Auto mode', () => {
    const prints: Release[] = [
      {
        ...sampleReleases[2],
        filename: 'Movie.2026.1080p.BluRay.REMUX.Hindi.mkv',
        releaseName: 'Movie.2026.1080p.BluRay.REMUX.Hindi.mkv',
      },
      {
        ...sampleReleases[2],
        filename: 'Movie.2026.1080p.HEVC.Hindi.mkv',
        releaseName: 'Movie.2026.1080p.HEVC.Hindi.mkv',
      },
    ];
    const sorted = sortReleasesByPreference(prints, 'Auto', 'Hindi');
    expect(sorted[0].filename).toContain('HEVC');
  });
});

describe('AggregatorService.browseCategory genre queries', () => {
  it('queries both providers with distinct mapped genre terms instead of falling back to browse()', async () => {
    const aggregator = new AggregatorService();
    const fourkCalls: string[] = [];
    const hdhubCalls: string[] = [];
    let browseCalled = 0;

    const fourk = aggregator.getProvider('fourkhdhub')!;
    const hdhub = aggregator.getProvider('hdhub4u')!;

    fourk.browse = async () => {
      browseCalled++;
      return [];
    };
    fourk.search = async (q: string) => {
      fourkCalls.push(q);
      return [
        {
          id: { provider: 'fourkhdhub', value: `https://4k.example/${q}` },
          title: `${q} Showcase`,
          mediaType: 'movie',
          year: '2026',
          availableProviders: ['fourkhdhub'],
        },
      ];
    };
    hdhub.search = async (q: string) => {
      hdhubCalls.push(q);
      return [
        {
          id: { provider: 'hdhub4u', value: `https://hd.example/${q}` },
          title: `${q} Special`,
          mediaType: 'movie',
          year: '2026',
          availableProviders: ['hdhub4u'],
        },
      ];
    };

    const scifiItems = await aggregator.browseCategory('all', 1, 'scifi');
    const thrillerItems = await aggregator.browseCategory('all', 1, 'thriller');

    expect(browseCalled).toBe(0);
    expect(fourkCalls).toEqual(['Sci-Fi', 'Thriller']);
    expect(hdhubCalls).toEqual(['Sci-Fi', 'Thriller']);
    expect(scifiItems[0].title).toContain('Sci-Fi');
    expect(thrillerItems[0].title).toContain('Thriller');
  });
});
