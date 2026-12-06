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
  pickInitialSeason,
  selectQuickPlayCandidates,
} from '../src/utils';
import { AggregatorService } from '../src/providers/aggregator';
import {
  preflightWithSeekable,
  resolveMirrorsInParallel,
  resolveShortenerUrl,
  scoreMirrorCandidate,
} from '../src/providers/hdhub4u/resolver';
import { PageHtmlCache } from '../src/utils/pageCache';
import {
  mergeCinemetaWithPlayable,
  takeUniqueForShelf,
} from '../src/services/recommendations';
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

describe('MovieBox-Tui Parallel Mirror Engine & Cache', () => {
  it('scores HubCloud/mirror candidates matching host priority tiers (0..4)', () => {
    expect(scoreMirrorCandidate('https://bucket.r2.cloudflarestorage.com/file.mkv', 'Download')).toBe(0);
    expect(scoreMirrorCandidate('https://pixel.hubcloud.foo/123', '10Gbps Server')).toBe(0);
    expect(scoreMirrorCandidate('https://worker.workers.dev/video.mkv', 'Download File')).toBe(1);
    expect(scoreMirrorCandidate('https://storage.googleapis.com/bucket/v.mkv', 'Mirror')).toBe(1);
    expect(scoreMirrorCandidate('https://hubcloud.cx/re/abc', 'Mirror')).toBe(1);
    expect(scoreMirrorCandidate('https://pixeldrain.dev/api/file/xyz?download', 'PixelDrain')).toBe(2);
    expect(scoreMirrorCandidate('https://gpdl.hubcloud.foo/?id=123', 'Server')).toBe(3);
    expect(scoreMirrorCandidate('https://other.example.com/stream', 'Other')).toBe(4);
  });

  it('preflightWithSeekable rejects expired HTML pages and unwraps ?link= wrappers', async () => {
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        ({
          status: 200,
          url: 'https://cdn.example.com/dl',
          headers: new Headers({ 'content-type': 'text/html' }),
          text: async () => '<html><body>Token expired, generate link again</body></html>',
          body: { cancel: async () => {} },
        }) as unknown as Response) as unknown as typeof fetch;

      const expired = await preflightWithSeekable('https://cdn.example.com/dl');
      expect(expired.isHealthy).toBe(false);

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const reqUrl = String(input);
        if (reqUrl.includes('pixel.hubcloud')) {
          return {
            status: 200,
            url: 'https://cryptonewz.online/dl.php?link=https%3A%2F%2Fpub-123.r2.dev%2Fmovie.mkv',
            headers: new Headers({ 'content-type': 'text/html' }),
            text: async () => '<html><body>Redirecting...</body></html>',
            body: { cancel: async () => {} },
          } as unknown as Response;
        }
        return new Response(new Uint8Array([0, 1]), {
          status: 206,
          headers: {
            'content-type': 'video/x-matroska',
            'content-range': 'bytes 0-8191/5000000',
          },
        });
      }) as unknown as typeof fetch;

      const unwrapped = await preflightWithSeekable('https://pixel.hubcloud.foo/abc');
      expect(unwrapped.isHealthy).toBe(true);
      expect(unwrapped.isSeekable).toBe(true);
      expect(unwrapped.finalUrl).toBe('https://pub-123.r2.dev/movie.mkv');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('prefers seekable Mirror 2 (HTTP 206) over unseekable Mirror 1 (HTTP 200)', async () => {
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const reqUrl = String(input);
        if (reqUrl.includes('googleusercontent.com')) {
          return new Response(new Uint8Array([0, 1]), {
            status: 200,
            headers: { 'content-type': 'video/x-matroska' },
          });
        }
        if (reqUrl.includes('/info')) {
          return new Response(JSON.stringify({ success: true, size: 5_000_000 }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (reqUrl.includes('pixeldrain.')) {
          return new Response(new Uint8Array([0, 1]), {
            status: 206,
            headers: {
              'content-type': 'video/x-matroska',
              'content-range': 'bytes 0-8191/5000000',
            },
          });
        }
        return new Response(null, { status: 404 });
      }) as unknown as typeof fetch;

      const selected = await resolveMirrorsInParallel([
        { label: 'Google CDN', resolverUrl: 'https://video-downloads.googleusercontent.com/m1.mkv' },
        { label: 'PixelDrain', resolverUrl: 'https://pixeldrain.com/u/PdSeek12' },
      ]);
      expect(selected.isSeekable).toBe(true);
      expect(selected.url).toContain('pixeldrain.dev/api/file/PdSeek12');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('returns immediately on early score<=1 seekable mirror and aborts slower mirrors', async () => {
    const origFetch = globalThis.fetch;
    let slowAborted = false;
    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const reqUrl = String(input);
        if (reqUrl.includes('r2.dev')) {
          return new Response(new Uint8Array([0, 1]), {
            status: 206,
            headers: {
              'content-type': 'video/x-matroska',
              'content-range': 'bytes 0-8191/5000000',
            },
          });
        }
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            slowAborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }) as unknown as typeof fetch;

      const t0 = Date.now();
      const selected = await resolveMirrorsInParallel([
        { label: 'Fast R2', resolverUrl: 'https://fast-cdn.r2.dev/movie.mkv' },
        { label: 'Slow Mirror', resolverUrl: 'https://hblinks.lol/archives/99999' },
      ]);
      expect(Date.now() - t0).toBeLessThan(1000);
      expect(selected.isSeekable).toBe(true);
      expect(selected.url).toBe('https://fast-cdn.r2.dev/movie.mkv');
      expect(slowAborted).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('PageHtmlCache coalesces concurrent and repeated fetches within 60s TTL', async () => {
    const cache = new PageHtmlCache(60_000);
    let fetchCount = 0;
    const fetcher = async () => {
      fetchCount++;
      await new Promise((r) => setTimeout(r, 15));
      return '<html>cached</html>';
    };

    const [a, b] = await Promise.all([
      cache.getOrFetch('https://example.com/movie', fetcher),
      cache.getOrFetch('https://example.com/movie', fetcher),
    ]);
    const c = await cache.getOrFetch('https://example.com/movie', fetcher);

    expect(a).toBe('<html>cached</html>');
    expect(b).toBe('<html>cached</html>');
    expect(c).toBe('<html>cached</html>');
    expect(fetchCount).toBe(1);
  });

  it('prefers direct R2 (score=0) over faster-responding workers.dev (score=1) when both are queued', async () => {
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const reqUrl = String(input);
        if (reqUrl.includes('workers.dev')) {
          return new Response(new Uint8Array([0, 1]), {
            status: 206,
            headers: {
              'content-type': 'video/x-matroska',
              'content-range': 'bytes 0-8191/5000000',
            },
          });
        }
        if (reqUrl.includes('r2.cloudflarestorage.com')) {
          await new Promise((r) => setTimeout(r, 30));
          return new Response(new Uint8Array([0, 1]), {
            status: 206,
            headers: {
              'content-type': 'video/x-matroska',
              'content-range': 'bytes 0-8191/5000000',
            },
          });
        }
        return new Response(null, { status: 404 });
      }) as unknown as typeof fetch;

      const selected = await resolveMirrorsInParallel([
        { label: 'Worker', resolverUrl: 'https://fast.workers.dev/movie.mkv' },
        { label: 'R2', resolverUrl: 'https://acct.r2.cloudflarestorage.com/movie.mkv' },
      ]);
      expect(selected.isSeekable).toBe(true);
      expect(selected.url).toBe('https://acct.r2.cloudflarestorage.com/movie.mkv');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('uses native OkHttp bridge for stream probing when available without touching fetch()', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    const origFetch = globalThis.fetch;
    let fetchCalls = 0;

    try {
      globalThis.fetch = (async () => {
        fetchCalls++;
        return new Response(null, { status: 500 });
      }) as unknown as typeof fetch;

      g.__cineBoxNativePlayer = {
        probeStream: async (url: string) => ({
          status: 206,
          finalUrl: url,
          contentType: 'video/x-matroska',
          contentRange: 'bytes 0-8191/1000000',
          acceptRanges: 'bytes',
          htmlSnippet: '',
        }),
      };

      const pre = await preflightWithSeekable('https://cdn.example.com/native-stream.mkv');
      expect(pre.isHealthy).toBe(true);
      expect(pre.isSeekable).toBe(true);
      expect(fetchCalls).toBe(0);
    } finally {
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });
});

describe('Details Series Resume Selection', () => {
  const mkRelease = (season: number, episode: number): Release => ({
    filename: `Show.S0${season}E0${episode}.1080p.mkv`,
    quality: '1080p',
    resolution: 1080,
    provider: 'hdhub4u',
    season,
    episode,
    mirrors: [{ label: 'Direct', resolverUrl: `https://example.com/s${season}e${episode}` }],
  });

  it('opens on the in-progress season instead of Season 1', () => {
    expect(
      pickInitialSeason([1, 2, 3], { season: 2, completed: false, positionSeconds: 420 })
    ).toBe(2);
    expect(
      pickInitialSeason([1, 2, 3], { season: 2, completed: true, positionSeconds: 2400 })
    ).toBe(1);
  });

  it('targets the exact episode being resumed even when another season is filtered', () => {
    const s1e1 = mkRelease(1, 1);
    const s2e4 = mkRelease(2, 4);
    const selected = selectQuickPlayCandidates(
      [s1e1, s2e4],
      [s1e1],
      { season: 2, episode: 4, completed: false, positionSeconds: 420 }
    );
    expect(selected).toEqual([s2e4]);
  });
});

describe('Home Curated Recommendations & Shelf Deduplication', () => {
  it('merges Cinemeta metadata with playable Pingora hits and skips unavailable IDs', () => {
    const playable = new Map([
      [
        'tt12042730',
        {
          imdb_id: 'tt12042730',
          post_title: 'Project Hail Mary (2026) iMAX WEB-DL',
          permalink: 'https://hdhub4u.eco/project-hail-mary-2026/',
          post_thumbnail: 'https://cdn.test/thumb.jpg',
          imdb_rating: '8.2',
        },
      ],
    ]);

    const items = mergeCinemetaWithPlayable(
      [
        {
          id: 'tt12042730',
          imdb_id: 'tt12042730',
          type: 'movie',
          name: 'Project Hail Mary',
          year: '2026',
          poster: 'https://images.metahub.space/poster/small/tt12042730/img',
          background: 'https://images.metahub.space/background/medium/tt12042730/img',
          imdbRating: '8.2',
          description: 'Astronaut awakens light-years from home.',
        },
        {
          id: 'tt99999999',
          imdb_id: 'tt99999999',
          type: 'movie',
          name: 'Unreleased Festival Film',
        },
      ],
      playable
    );

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Project Hail Mary');
    expect(items[0].id.value).toBe('https://hdhub4u.eco/project-hail-mary-2026/');
    expect(items[0].posterUrl).toBe('https://cdn.test/thumb.jpg');
    expect(items[0].fallbackPosterUrl).toBe('https://images.metahub.space/poster/medium/tt12042730/img');
    expect(items[0].backdropUrl).toBe('https://images.metahub.space/background/medium/tt12042730/img');
    expect(items[0].rating).toBe('8.2');
  });

  it('prevents cards from repeating across shelves', () => {
    const mk = (id: string, title: string, year?: string) => ({
      id: { provider: 'hdhub4u' as const, value: id },
      title,
      mediaType: 'movie' as const,
      year,
      availableProviders: ['hdhub4u' as const],
    });

    const seen = new Set<string>();
    const shelfA = takeUniqueForShelf(
      [mk('https://a/1', 'Dark', '2017'), mk('https://a/2', 'Inception', '2010')],
      seen
    );
    const shelfB = takeUniqueForShelf(
      [
        mk('https://other/dark', 'Dark', '2017'),
        mk('https://a/2', 'Inception', '2010'),
        mk('https://a/3', 'Dune', '2021'),
      ],
      seen
    );

    expect(shelfA.map((i) => i.title)).toEqual(['Dark', 'Inception']);
    expect(shelfB.map((i) => i.title)).toEqual(['Dune']);
  });

  it('queries 4k explicitly on both providers for 4k category instead of fourk.browse', async () => {
    const agg = new AggregatorService();
    const fourkQueries: string[] = [];
    const hdhubQueries: string[] = [];
    let browseCalls = 0;

    const fourk = agg.getProvider('fourkhdhub')!;
    const hdhub = agg.getProvider('hdhub4u')!;
    fourk.browse = async () => {
      browseCalls++;
      return [];
    };
    fourk.search = async (q: string) => {
      fourkQueries.push(q);
      return [];
    };
    hdhub.search = async (q: string) => {
      hdhubQueries.push(q);
      return [];
    };

    await agg.browseCategory('4k', 1);
    expect(browseCalls).toBe(0);
    expect(fourkQueries).toEqual(['4k']);
    expect(hdhubQueries).toEqual(['4k']);
  });
});
