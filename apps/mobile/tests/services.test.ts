import { describe, it, expect, jest } from 'bun:test';
import {
  isValidVideoDownload,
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
  selectContinueWatchingItems,
  buildHeroImageCandidates,
  computeFloatingDockGeometry,
  getDockIndicatorX,
  parseReleaseTags,
} from '../src/utils';
import { AggregatorService, aggregator, mergeDuplicateReleases } from '@cinebox/core/providers/aggregator';
import { FourKHdHubProvider } from '@cinebox/core/providers/fourkhdhub/client';
import { HDHub4uProvider } from '@cinebox/core/providers/hdhub4u/client';
import { DudeFilmsProvider } from '@cinebox/core/providers/dudefilms/client';
import { resetDudeFilmsDomainCache } from '@cinebox/core/providers/dudefilms/domain';
import {
  fetchHtmlText,
  preflightWithSeekable,
  resolveMirrorsInParallel,
  resolveShortenerUrl,
  scoreMirrorCandidate,
} from '@cinebox/core/providers/hdhub4u/resolver';
import { PageHtmlCache } from '@cinebox/core/utils/pageCache';
import {
  buildHomeSpotlightDeck,
  clearHomeCuratedFeedsCache,
  fetchHomeCuratedFeeds,
  mergeCinemetaWithPlayable,
  takeUniqueForShelf,
} from '../src/services/recommendations';
import { TrailerService } from '../src/services/trailer';
import {
  clearCastPhotosCache,
  fetchCastPhotos,
  fetchTitleCredits,
  parseWikidataCredits,
  parseWikipediaCastThumbs,
} from '../src/services/castImages';
import AsyncStorage from '@react-native-async-storage/async-storage';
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

it('rejects invalid downloads before publishing them to the library', () => {
  expect(isValidVideoDownload(200, {}, 295)).toBe(false);
  expect(isValidVideoDownload(403, {}, 100000)).toBe(false);
  expect(isValidVideoDownload(200, { 'Content-Type': 'text/html' }, 100000)).toBe(false);
  expect(isValidVideoDownload(206, { 'content-range': 'bytes 0-99999/200000' }, 100000)).toBe(false);
  expect(isValidVideoDownload(206, { 'content-range': 'bytes 100000-199999/200000' }, 200000)).toBe(true);
  expect(isValidVideoDownload(200, { 'content-type': 'application/octet-stream' }, 200000)).toBe(true);
});

describe('AggregatorService.probeStream', () => {
  it('rejects tiny files and error documents before playback', async () => {
    const service = new AggregatorService();
    const original = globalThis.fetch;
    try {
      for (const [status, headers] of [
        [206, { 'content-range': 'bytes 1-1/295' }],
        [200, { 'content-length': '295' }],
        [200, { 'content-type': 'application/json' }],
        [200, { 'content-type': 'text/plain' }],
      ] as const) {
        globalThis.fetch = (async () => new Response(null, { status, headers })) as unknown as typeof fetch;
        const url = 'https://cdn.example.com/movie.mkv';
        expect((await service.probeStream(url)).isHealthy).toBe(false);
        expect((await preflightWithSeekable(url)).isHealthy).toBe(false);
      }
    } finally {
      globalThis.fetch = original;
    }
  });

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
          headers: { 'content-range': 'bytes 1-1/5000000' },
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
          headers: { 'content-range': 'bytes 1-1/5000000', 'accept-ranges': 'bytes' },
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
            headers: { 'content-range': 'bytes 1-1/5000000', 'accept-ranges': 'bytes' },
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
            'content-range': 'bytes 1-1/5000000',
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
              'content-range': 'bytes 1-1/5000000',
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
              'content-range': 'bytes 1-1/5000000',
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
              'content-range': 'bytes 1-1/5000000',
            },
          });
        }
        if (reqUrl.includes('r2.cloudflarestorage.com')) {
          await new Promise((r) => setTimeout(r, 30));
          return new Response(new Uint8Array([0, 1]), {
            status: 206,
            headers: {
              'content-type': 'video/x-matroska',
              'content-range': 'bytes 1-1/5000000',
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
          contentRange: 'bytes 1-1/1000000',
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

  it('deduplicates Continue Watching so each series keeps only its newest active episode', () => {
    const items = selectContinueWatchingItems([
      {
        mediaId: 'reacher-s4',
        provider: 'fourkhdhub',
        title: 'Reacher (Season 4)',
        season: 4,
        episode: 8,
        positionSeconds: 120,
        durationSeconds: 3000,
        timestamp: 300,
        completed: false,
      },
      {
        mediaId: 'reacher-s4',
        provider: 'fourkhdhub',
        title: 'Reacher (Season 4)',
        season: 4,
        episode: 2,
        positionSeconds: 80,
        durationSeconds: 3000,
        timestamp: 200,
        completed: false,
      },
      {
        mediaId: 'reacher-s3',
        provider: 'hdhub4u',
        title: 'Reacher (Season 3)',
        season: 3,
        episode: 5,
        positionSeconds: 300,
        durationSeconds: 3000,
        timestamp: 150,
        completed: false,
      },
      {
        mediaId: 'scene-2026',
        provider: 'hdhub4u',
        title: 'Scene (2026)',
        positionSeconds: 500,
        durationSeconds: 7200,
        timestamp: 100,
        completed: false,
      },
      {
        mediaId: 'done-film',
        provider: 'hdhub4u',
        title: 'Done Film',
        positionSeconds: 5000,
        durationSeconds: 5000,
        timestamp: 90,
        completed: true,
      },
    ]);

    expect(items.map((i) => `${i.mediaId}:${i.episode ?? 'm'}`)).toEqual([
      'reacher-s4:8',
      'scene-2026:m',
    ]);
  });

  it('orders deduplicated hero artwork candidates with poster and Metahub fallbacks', () => {
    const phoneOrder = buildHeroImageCandidates({
      backdropUrl: 'https://images.metahub.space/background/medium/tt8014982/img',
      posterUrl: '//image.tmdb.org/t/p/w500/poster.jpg',
      fallbackPosterUrl: 'https://images.metahub.space/poster/medium/tt8014982/img',
      paramPosterUrl: 'https://image.tmdb.org/t/p/w500/poster.jpg',
      imdbId: 'tt8014982',
    });

    expect(phoneOrder).toEqual([
      'https://images.metahub.space/background/medium/tt8014982/img',
      'https://image.tmdb.org/t/p/w500/poster.jpg',
      'https://images.metahub.space/poster/medium/tt8014982/img',
    ]);

    const wideOrder = buildHeroImageCandidates({
      backdropUrl: 'https://images.metahub.space/background/medium/tt8014982/img',
      posterUrl: 'https://hdhub4u.eco/wp-content/uploads/hdhub4ulogo.png',
      imdbId: 'tt8014982',
      preferPosterFirst: true,
    });

    expect(wideOrder).toEqual([
      'https://images.metahub.space/background/medium/tt8014982/img',
      'https://images.metahub.space/poster/medium/tt8014982/img',
    ]);
  });

  it('computes invariant floating dock geometry across phone and tablet widths', () => {
    for (const width of [320, 360, 390, 768]) {
      const g = computeFloatingDockGeometry(width, 5);
      const occupied = 4 * g.circleSize + g.activeWidth + 4 * g.gap + g.paddingHorizontal * 2;
      expect(occupied).toBe(g.dockWidth);
      expect(g.activeWidth).toBeGreaterThanOrEqual(108);
      expect(getDockIndicatorX(g, 0)).toBe(g.paddingHorizontal);
      expect(getDockIndicatorX(g, 4) + g.activeWidth).toBe(g.dockWidth - g.paddingHorizontal);
    }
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

describe('Cancellable Resolution, Grace Timeout, Native HTML Transport & Cache Bounds', () => {
  it('invokes onStatus and aborts resolveWithFallback promptly when signal fires', async () => {
    const svc = new AggregatorService();
    const fourk = svc.getProvider('fourkhdhub')!;
    const statusUpdates: Array<{ index: number; total: number; filename: string }> = [];
    let resolvedCalls = 0;

    const controller = new AbortController();
    fourk.resolveStream = async (rel: Release, signal?: AbortSignal) => {
      resolvedCalls++;
      return new Promise((_, reject) => {
        signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Cancelled', 'AbortError')),
          { once: true }
        );
      });
    };

    const releases: Release[] = [
      {
        provider: 'fourkhdhub',
        filename: 'Candidate.1.mkv',
        quality: '1080p',
        resolution: 1080,
        mirrors: [{ label: 'M1', resolverUrl: 'https://m1' }],
      },
      {
        provider: 'fourkhdhub',
        filename: 'Candidate.2.mkv',
        quality: '720p',
        resolution: 720,
        mirrors: [{ label: 'M2', resolverUrl: 'https://m2' }],
      },
    ];

    setTimeout(() => controller.abort(), 20);

    let caughtError: any;
    const t0 = Date.now();
    try {
      await svc.resolveWithFallback(releases, {
        signal: controller.signal,
        onStatus: ({ index, total, release }) => {
          statusUpdates.push({ index, total, filename: release.filename });
        },
      });
    } catch (err) {
      caughtError = err;
    }

    expect(Date.now() - t0).toBeLessThan(500);
    expect(caughtError?.name).toBe('AbortError');
    expect(resolvedCalls).toBe(1);
    expect(statusUpdates).toEqual([{ index: 1, total: 2, filename: 'Candidate.1.mkv' }]);
  });

  it('probeStream aborts promptly instead of returning timeout fallback when signal aborts', async () => {
    const svc = new AggregatorService();
    const origFetch = globalThis.fetch;
    const controller = new AbortController();

    try {
      globalThis.fetch = (async (_input: any, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true }
          );
        })) as unknown as typeof fetch;

      setTimeout(() => controller.abort(), 15);
      await expect(
        svc.probeStream('https://slow-cdn.example.com/movie.mkv', undefined, controller.signal)
      ).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('early-accepts verified seekable PixelDrain mirror after grace timeout when another mirror hangs', async () => {
    const origFetch = globalThis.fetch;
    let slowAborted = false;

    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const reqUrl = String(input);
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
              'content-range': 'bytes 1-1/5000000',
            },
          });
        }
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => {
              slowAborted = true;
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true }
          );
        });
      }) as unknown as typeof fetch;

      const t0 = Date.now();
      const selected = await resolveMirrorsInParallel(
        [
          { label: 'PixelDrain', resolverUrl: 'https://pixeldrain.com/u/PdGrace1' },
          { label: 'Hanging Mirror', resolverUrl: 'https://hblinks.lol/archives/hang' },
        ],
        undefined,
        { seekableGraceMs: 60 }
      );

      expect(Date.now() - t0).toBeLessThan(1000);
      expect(selected.isSeekable).toBe(true);
      expect(selected.url).toBe('https://pixeldrain.dev/api/file/PdGrace1?download');
      expect(slowAborted).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('aborts resolveMirrorsInParallel immediately when parentSignal aborts', async () => {
    const origFetch = globalThis.fetch;
    const controller = new AbortController();
    let mirrorAborted = false;

    try {
      globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => {
              mirrorAborted = true;
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true }
          );
        })) as unknown as typeof fetch;

      setTimeout(() => controller.abort(), 15);
      await expect(
        resolveMirrorsInParallel(
          [{ label: 'Slow', resolverUrl: 'https://hblinks.lol/archives/1' }],
          controller.signal
        )
      ).rejects.toMatchObject({ name: 'AbortError' });
      expect(mirrorAborted).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('fetchHtmlText prefers native OkHttp bridge when present and falls back to fetch()', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    const origFetch = globalThis.fetch;
    let fetchCalls = 0;

    try {
      globalThis.fetch = (async () => {
        fetchCalls++;
        return new Response('<html>from-fetch</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }) as unknown as typeof fetch;

      g.__cineBoxNativePlayer = {
        fetchText: async () => '<html>from-native-okhttp</html>',
      };

      const nativeHtml = await fetchHtmlText('https://example.test/page');
      expect(nativeHtml).toBe('<html>from-native-okhttp</html>');
      expect(fetchCalls).toBe(0);

      g.__cineBoxNativePlayer = undefined;
      const webHtml = await fetchHtmlText('https://example.test/page');
      expect(webHtml).toBe('<html>from-fetch</html>');
      expect(fetchCalls).toBe(1);
    } finally {
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });

  it('PageHtmlCache evicts least-recently-used entries when maxEntries is exceeded', async () => {
    const cache = new PageHtmlCache(60_000, 2);
    const fetches: string[] = [];

    const makeFetcher = (label: string) => async () => {
      fetches.push(label);
      return `<html>${label}</html>`;
    };

    expect(await cache.getOrFetch('https://a.test/1', makeFetcher('1'))).toBe('<html>1</html>');
    expect(await cache.getOrFetch('https://a.test/2', makeFetcher('2'))).toBe('<html>2</html>');
    // Touch /1 so /2 becomes least recently used
    expect(await cache.getOrFetch('https://a.test/1', makeFetcher('1-hit'))).toBe('<html>1</html>');
    expect(await cache.getOrFetch('https://a.test/3', makeFetcher('3'))).toBe('<html>3</html>');

    expect(cache.size).toBe(2);
    // /1 and /3 remain cached; /2 was evicted and must re-fetch
    expect(await cache.getOrFetch('https://a.test/1', makeFetcher('1-miss'))).toBe('<html>1</html>');
    expect(await cache.getOrFetch('https://a.test/3', makeFetcher('3-miss'))).toBe('<html>3</html>');
    expect(await cache.getOrFetch('https://a.test/2', makeFetcher('2-refetch'))).toBe(
      '<html>2-refetch</html>'
    );
    expect(fetches).toEqual(['1', '2', '3', '2-refetch']);
  });

  it('fetchHomeCuratedFeeds runs Pingora without waiting for slow browseCategory and deduplicates in-flight calls', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    const origFetch = globalThis.fetch;
    const origBrowse = aggregator.browseCategory.bind(aggregator);

    clearHomeCuratedFeedsCache();

    let browseFinished = false;
    let pingoraStartedBeforeBrowseFinished = false;
    let cinemetaCalls = 0;
    let pingoraCalls = 0;
    let capturedUserAgent = '';

    try {
      g.__cineBoxNativePlayer = {
        fetchText: async () =>
          JSON.stringify({ c: Buffer.from('https://hdhub4u.eco/').toString('base64') }),
      };

      aggregator.browseCategory = async (category) => {
        await new Promise((r) => setTimeout(r, 120));
        browseFinished = true;
        if (category === 'gujarati') {
          return [
            {
              id: { provider: 'dudefilms', value: 'https://dudefilms.tours/guj-1' },
              title: 'Gujarati Premiere',
              mediaType: 'movie',
              availableProviders: ['dudefilms'],
            },
          ];
        }
        if (category === 'series') {
          return [
            {
              id: { provider: 'hdhub4u', value: 'https://hdhub4u.eco/series-1' },
              title: 'Fallback Series',
              mediaType: 'series',
              availableProviders: ['hdhub4u'],
            },
          ];
        }
        return [];
      };

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        const hdrs = (init?.headers || {}) as Record<string, string>;
        if (!capturedUserAgent && hdrs['User-Agent']) {
          capturedUserAgent = hdrs['User-Agent'];
        }
        if (u.includes('v3-cinemeta.strem.io')) {
          cinemetaCalls++;
          if (u.includes('/catalog/movie/top.json')) {
            return new Response(
              JSON.stringify({
                metas: [
                  {
                    id: 'tt1111111',
                    imdb_id: 'tt1111111',
                    type: 'movie',
                    name: 'Parallel Movie',
                    year: '2026',
                  },
                ],
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ metas: [] }), { status: 200 });
        }
        if (u.includes('search.pingora.fyi')) {
          pingoraCalls++;
          if (!browseFinished) pingoraStartedBeforeBrowseFinished = true;
          return new Response(
            JSON.stringify({
              hits: [
                {
                  document: {
                    imdb_id: 'tt1111111',
                    post_title: 'Parallel Movie (2026) WEB-DL',
                    permalink: 'https://hdhub4u.eco/parallel-movie-2026/',
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      }) as unknown as typeof fetch;

      const [feedsA, feedsB] = await Promise.all([
        fetchHomeCuratedFeeds(false),
        fetchHomeCuratedFeeds(false),
      ]);

      expect(feedsA).toBe(feedsB);
      expect(feedsA.trendingMovies.map((m) => m.title)).toEqual(['Parallel Movie']);
      expect(feedsA.gujaratiMovies.map((m) => m.title)).toEqual(['Gujarati Premiere']);
      expect(cinemetaCalls).toBe(7);
      expect(pingoraCalls).toBe(1);
      expect(pingoraStartedBeforeBrowseFinished).toBe(true);
      expect(capturedUserAgent).toContain('CineBox/2.3');
    } finally {
      clearHomeCuratedFeedsCache();
      aggregator.browseCategory = origBrowse;
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });

  it('fetchHomeCuratedFeeds serves stale persisted @cinebox_home_feeds_v1 immediately and revalidates in background', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    const origFetch = globalThis.fetch;
    const origBrowse = aggregator.browseCategory.bind(aggregator);
    const origGetItem = AsyncStorage.getItem;
    const origSetItem = AsyncStorage.setItem;

    clearHomeCuratedFeedsCache();

    const stored = new Map<string, string>();
    const stalePayload = {
      timestamp: Date.now() - 10 * 60_000, // 10m old (> 5m TTL, < 24h stale cap)
      data: {
        trendingMovies: [
          {
            id: { provider: 'hdhub4u', value: 'https://hdhub4u.eco/stale-movie' },
            title: 'Stale Cached Movie',
            mediaType: 'movie',
            availableProviders: ['hdhub4u'],
          },
        ],
        popularSeries: [],
        latestReleases: [],
        fourKUhd: [],
        actionThrillers: [],
        sciFiPicks: [],
        bollywoodHindi: [],
      },
    };
    stored.set('@cinebox_home_feeds_v1', JSON.stringify(stalePayload));

    try {
      AsyncStorage.getItem = (async (key: string) => stored.get(key) ?? null) as typeof AsyncStorage.getItem;
      AsyncStorage.setItem = (async (key: string, val: string) => {
        stored.set(key, val);
      }) as typeof AsyncStorage.setItem;

      g.__cineBoxNativePlayer = {
        fetchText: async () =>
          JSON.stringify({ c: Buffer.from('https://hdhub4u.eco/').toString('base64') }),
      };
      aggregator.browseCategory = async () => [];
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/catalog/movie/top.json')) {
          return new Response(
            JSON.stringify({
              metas: [{ id: 'tt2222222', imdb_id: 'tt2222222', type: 'movie', name: 'Fresh Movie' }],
            }),
            { status: 200 }
          );
        }
        if (u.includes('search.pingora.fyi')) {
          return new Response(
            JSON.stringify({
              hits: [
                {
                  document: {
                    imdb_id: 'tt2222222',
                    post_title: 'Fresh Movie (2026)',
                    permalink: 'https://hdhub4u.eco/fresh-movie/',
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ metas: [] }), { status: 200 });
      }) as unknown as typeof fetch;

      let revalidatedTitle = '';
      const revalidatedPromise = new Promise<void>((resolve) => {
        void fetchHomeCuratedFeeds(false, (fresh) => {
          revalidatedTitle = fresh.trendingMovies[0]?.title || '';
          resolve();
        }).then((initial) => {
          expect(initial.trendingMovies.map((m) => m.title)).toEqual(['Stale Cached Movie']);
        });
      });

      await revalidatedPromise;
      expect(revalidatedTitle).toBe('Fresh Movie');
      const updatedPersisted = JSON.parse(stored.get('@cinebox_home_feeds_v1') || '{}');
      expect(updatedPersisted.data?.trendingMovies?.[0]?.title).toBe('Fresh Movie');
    } finally {
      clearHomeCuratedFeedsCache();
      AsyncStorage.getItem = origGetItem;
      AsyncStorage.setItem = origSetItem;
      aggregator.browseCategory = origBrowse;
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });

  it('FourKHdHubProvider uses fetchHtmlText for browse/details while working cleanly with fetch() mocks', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    const origFetch = globalThis.fetch;
    let fetchCalls = 0;

    try {
      g.__cineBoxNativePlayer = undefined;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        fetchCalls++;
        const u = String(input);
        if (u.endsWith('/')) {
          return new Response(
            '<a class="movie-card" href="/test-film-2026"><div class="movie-card-title">Test Film</div><div class="movie-card-meta">2026</div><img src="https://img.test/p.jpg"/></a>',
            { status: 200, headers: { 'content-type': 'text/html' } }
          );
        }
        return new Response(
          '<html><h1>Test Film 2026</h1><div class="content-section"><p class="mt-4">Plot</p></div></html>',
          { status: 200, headers: { 'content-type': 'text/html' } }
        );
      }) as unknown as typeof fetch;

      const provider = new FourKHdHubProvider();
      const cards = await provider.browse(1);
      expect(cards).toHaveLength(1);
      expect(cards[0].title).toBe('Test Film');

      const [d1, d2] = await Promise.all([
        provider.details(cards[0].id.value),
        provider.details(cards[0].id.value),
      ]);
      expect(d1.title).toBe('Test Film 2026');
      expect(d2.description).toBe('Plot');
      expect(fetchCalls).toBe(2);
    } finally {
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });

  it('TrailerService negative-caches misses with 24h TTL and caps cache at 100 entries', async () => {
    const svc = new TrailerService();
    let youtubeCalls = 0;
    const origDateNow = Date.now;
    let fakeNow = 1_700_000_000_000;

    (svc as unknown as { client: { get: (u: string) => Promise<{ data: string }> } }).client = {
      get: async (url: string) => {
        youtubeCalls++;
        if (url.includes('Missing')) {
          return { data: '<html><body>No video results</body></html>' };
        }
        return { data: '<html>"videoId":"AbCdEf12345"</html>' };
      },
    };

    try {
      Date.now = () => fakeNow;

      // Miss is negative-cached for 24h
      expect(await svc.getTrailerVideoId('Missing Film', '2026')).toBeNull();
      expect(await svc.getTrailerVideoId('Missing Film', '2026')).toBeNull();
      expect(youtubeCalls).toBe(1);

      // After 24h TTL expires, YouTube is queried again
      fakeNow += 24 * 60 * 60 * 1000 + 1;
      expect(await svc.getTrailerVideoId('Missing Film', '2026')).toBeNull();
      expect(youtubeCalls).toBe(2);

      // Fill past 100 entries; oldest entry must be evicted
      svc.clearCache();
      youtubeCalls = 0;
      for (let i = 1; i <= 101; i++) {
        await svc.getTrailerVideoId(`Catalog Film ${i}`, '2026');
      }
      expect(youtubeCalls).toBe(101);

      // Entry 101 is still cached; entry 1 was evicted
      await svc.getTrailerVideoId('Catalog Film 101', '2026');
      expect(youtubeCalls).toBe(101);
      await svc.getTrailerVideoId('Catalog Film 1', '2026');
      expect(youtubeCalls).toBe(102);
    } finally {
      Date.now = origDateNow;
    }
  });
});

describe('DudeFilms Gujarati Provider & GDFlix Fallback', () => {
  it('resolves dynamic domain, scopes search to cat=225, and limits browseCategory(gujarati) to dudefilms', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    const origFetch = globalThis.fetch;
    const requestedUrls: string[] = [];

    resetDudeFilmsDomainCache();

    try {
      g.__cineBoxNativePlayer = undefined;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        requestedUrls.push(u);

        if (u === 'https://dudefilms.to/') {
          return new Response('<a href="https://dudefilms.tours">Visit Site</a>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          });
        }
        if (u === 'https://dudefilms.tours/category/gujarati/page/2/') {
          return new Response('Not Found', { status: 404 });
        }
        if (u.startsWith('https://dudefilms.tours/category/gujarati/') || u.includes('cat=225')) {
          return new Response(
            `<div class="simple-grid-grid-post">
              <a href="https://dudefilms.tours/maaran-2026-gujarati/">
                <img src="data:image/svg+xml;base64,PHN2Zz4=" data-src="https://imgshare.xyz/maaran.jpg" />
              </a>
              <h3 class="simple-grid-grid-post-title">
                <a href="https://dudefilms.tours/maaran-2026-gujarati/">Maaran (2026) Gujarati Movie HDTC – 720p [800MB]</a>
              </h3>
            </div>`,
            { status: 200, headers: { 'content-type': 'text/html' } }
          );
        }
        return new Response('Not found', { status: 404 });
      }) as unknown as typeof fetch;

      const provider = new DudeFilmsProvider();
      const page1 = await provider.browse(1);
      expect(page1).toHaveLength(1);
      expect(page1[0].title).toBe('Maaran (2026)');

      const page2 = await provider.browse(2);
      expect(page2).toEqual([]);

      const searchItems = await provider.search('maaran');
      expect(searchItems).toHaveLength(1);
      expect(requestedUrls).toContain('https://dudefilms.tours/?s=maaran&cat=225');

      const agg = new AggregatorService();
      let hdhubCalls = 0;
      let fourkCalls = 0;
      let dudeCalls = 0;

      const hdhub = agg.getProvider('hdhub4u')!;
      const fourk = agg.getProvider('fourkhdhub')!;
      const dude = agg.getProvider('dudefilms')!;
      hdhub.search = async () => {
        hdhubCalls++;
        return [];
      };
      fourk.browse = async () => {
        fourkCalls++;
        return [];
      };
      fourk.search = async () => {
        fourkCalls++;
        return [];
      };
      dude.browse = async () => {
        dudeCalls++;
        return page1;
      };

      const gujarati = await agg.browseCategory('gujarati', 1);
      expect(gujarati).toHaveLength(1);
      expect(dudeCalls).toBe(1);
      expect(hdhubCalls).toBe(0);
      expect(fourkCalls).toBe(0);

      await agg.browseCategory('movies', 1);
      expect(dudeCalls).toBe(1);
    } finally {
      resetDudeFilmsDomainCache();
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });

  it('falls back from dflinks.cc to gdflix Instant DL and unwraps ?url= player pages', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    const origFetch = globalThis.fetch;

    try {
      g.__cineBoxNativePlayer = undefined;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u === 'https://dflinks.cc/archives/33052') {
          return new Response(
            `<a href="https://hubcloud.mov/drive/dead123">HubCloud</a>
             <a href="https://gdflix.vip/file/good456">G-Drive</a>`,
            { status: 200, headers: { 'content-type': 'text/html' } }
          );
        }
        if (u === 'https://hubcloud.mov/drive/dead123') {
          return new Response('<html>No download button</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          });
        }
        if (u === 'https://gdflix.vip/file/good456') {
          return new Response(
            `<a class="btn btn-danger" href="https://busycdn.instadl.rest/token1">Instant DL [10GBPS]</a>`,
            { status: 200, headers: { 'content-type': 'text/html' } }
          );
        }
        if (u === 'https://busycdn.instadl.rest/token1') {
          return {
            status: 200,
            ok: true,
            url: 'https://instavids.pages.dev/?url=https://video-downloads.googleusercontent.com/stream.mkv',
            headers: new Headers({ 'content-type': 'text/html' }),
            body: { cancel: async () => {} },
            text: async () => '<html>Player wrapper</html>',
          } as unknown as Response;
        }
        if (u === 'https://video-downloads.googleusercontent.com/stream.mkv') {
          return new Response(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]), {
            status: 206,
            headers: {
              'content-type': 'video/x-matroska',
              'content-range': 'bytes 1-1/1000000',
              'accept-ranges': 'bytes',
            },
          });
        }
        return new Response('Not found', { status: 404 });
      }) as unknown as typeof fetch;

      const resolved = await resolveMirrorsInParallel([
        { label: 'Download Link', resolverUrl: 'https://dflinks.cc/archives/33052' },
      ]);
      expect(resolved.url).toBe('https://video-downloads.googleusercontent.com/stream.mkv');
      expect(resolved.isSeekable).toBe(true);
    } finally {
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });
});

describe('Source-Invisible Release Merging & Neutral Labels', () => {
  it('merges matching releases across providers with combined mirrors while keeping distinct editions separate', () => {
    const relA: Release = {
      provider: 'hdhub4u',
      filename: 'Paatki.2026.1080p.WEB-DL.HEVC.mkv',
      quality: '1080p FHD',
      resolution: 1080,
      size: '2.7GB',
      audioLanguage: 'Hindi, Gujarati',
      mirrors: [{ label: 'HubCloud', resolverUrl: 'https://hubcloud.mov/drive/a1' }],
    };
    const relB: Release = {
      provider: 'dudefilms',
      filename: 'Paatki (2026) 1080p WEB-DL HEVC [2.7GB]',
      quality: '1080p FHD',
      resolution: 1080,
      size: '2.7 GB',
      audioLanguage: 'Hindi, Gujarati',
      mirrors: [
        { label: 'HubCloud', resolverUrl: 'https://hubcloud.mov/drive/a1' },
        { label: 'Download Link', resolverUrl: 'https://dflinks.cc/archives/34162' },
      ],
    };
    const relC: Release = {
      provider: 'fourkhdhub',
      filename: 'Paatki.2026.1080p.BluRay.x264.mkv',
      quality: '1080p FHD',
      resolution: 1080,
      size: '6.2GB',
      audioLanguage: 'Hindi',
      mirrors: [{ label: 'Mirror C', resolverUrl: 'https://hubcloud.one/drive/c1' }],
    };

    const merged = mergeDuplicateReleases([relA, relB, relC]);
    expect(merged).toHaveLength(2);
    expect(merged[0].mirrors.map((m) => m.resolverUrl)).toEqual([
      'https://hubcloud.mov/drive/a1',
      'https://dflinks.cc/archives/34162',
    ]);
    expect(merged[1].size).toBe('6.2GB');
  });

  it('returns neutral CDN sourceLabel without provider names across all three providers', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    const origFetch = globalThis.fetch;

    try {
      g.__cineBoxNativePlayer = undefined;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.startsWith('https://cdn.r2.dev/')) {
          return new Response(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]), {
            status: 206,
            headers: {
              'content-type': 'video/x-matroska',
              'content-range': 'bytes 1-1/5000000',
              'accept-ranges': 'bytes',
            },
          });
        }
        return new Response('Not found', { status: 404 });
      }) as unknown as typeof fetch;

      const sampleRelease = (provider: Release['provider']): Release => ({
        provider,
        filename: 'Sample.2026.1080p.WEB-DL.mkv',
        quality: '1080p FHD',
        resolution: 1080,
        mirrors: [{ label: 'Cloudflare R2', resolverUrl: 'https://cdn.r2.dev/movie.mkv' }],
      });

      const hdhubSource = await new HDHub4uProvider().resolveStream(sampleRelease('hdhub4u'));
      const fourkSource = await new FourKHdHubProvider().resolveStream(sampleRelease('fourkhdhub'));
      const dudeSource = await new DudeFilmsProvider().resolveStream(sampleRelease('dudefilms'));

      for (const src of [hdhubSource, fourkSource, dudeSource]) {
        expect(src.sourceLabel).not.toMatch(/HDHub4u|4KHDHub|DudeFilms/i);
        expect(src.sourceLabel).toBe('Direct Link');
      }
    } finally {
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });

  it('builds auto-cataloging spotlight deck across Top Rated on IMDb, Series, Latest, and Gujarati without duplicate titles', () => {
    const mk = (
      id: string,
      title: string,
      opts: { rating?: string; backdropUrl?: string; provider?: 'hdhub4u' | 'dudefilms' } = {}
    ) => ({
      id: { provider: opts.provider || 'hdhub4u', value: id },
      title,
      mediaType: 'movie' as const,
      year: '2026',
      rating: opts.rating,
      backdropUrl: opts.backdropUrl,
      availableProviders: [opts.provider || ('hdhub4u' as const)],
    });

    const slides = buildHomeSpotlightDeck({
      topRatedImdb: [
        mk('https://a/low', 'Low Rated', { rating: '6.5' }),
        mk('https://a/top', 'Masterpiece', { rating: '9.1', backdropUrl: 'https://img/bg.jpg' }),
      ],
      popularSeries: [mk('https://a/s1', 'Binge Show', { rating: '8.7', backdropUrl: 'https://img/s1.jpg' })],
      latestReleases: [mk('https://a/new', 'Brand New Film', { rating: '7.4' })],
      trendingMovies: [mk('https://a/top', 'Masterpiece', { rating: '9.1' }), mk('https://a/t2', 'Hit Film')],
      fourKUhd: [mk('https://a/4k', 'UHD Epic')],
      actionThrillers: [],
      sciFiPicks: [],
      bollywoodHindi: [],
      gujaratiMovies: [mk('https://df/g1', 'Dharpakad', { provider: 'dudefilms', rating: '8.6' })],
      animeTrending: [],
    });

    expect(slides.map((s) => [s.eyebrow, s.item.title])).toEqual([
      ['Top Rated on IMDb', 'Masterpiece'],
      ['Binge-worthy series', 'Binge Show'],
      ['Latest releases', 'Brand New Film'],
      ['Trending cinema', 'Hit Film'],
      ['4K Ultra HD', 'UHD Epic'],
      ['Gujarati Cinema', 'Dharpakad'],
    ]);
  });

  it('populates topRatedImdb sorted by IMDb rating from Cinemeta imdbRating catalogs', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    const origFetch = globalThis.fetch;
    const origBrowse = aggregator.browseCategory.bind(aggregator);

    clearHomeCuratedFeedsCache();

    try {
      g.__cineBoxNativePlayer = {
        fetchText: async () =>
          JSON.stringify({ c: Buffer.from('https://hdhub4u.eco/').toString('base64') }),
      };
      aggregator.browseCategory = async () => [];

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/catalog/movie/imdbRating.json')) {
          return new Response(
            JSON.stringify({
              metas: [
                { id: 'tt100', imdb_id: 'tt100', type: 'movie', name: 'Solid Film', imdbRating: '8.1' },
                { id: 'tt200', imdb_id: 'tt200', type: 'movie', name: 'Top Classic', imdbRating: '9.2' },
              ],
            }),
            { status: 200 }
          );
        }
        if (u.includes('/catalog/series/imdbRating.json')) {
          return new Response(
            JSON.stringify({
              metas: [
                { id: 'tt300', imdb_id: 'tt300', type: 'series', name: 'Top Series', imdbRating: '9.0' },
              ],
            }),
            { status: 200 }
          );
        }
        if (u.includes('v3-cinemeta.strem.io')) {
          return new Response(JSON.stringify({ metas: [] }), { status: 200 });
        }
        if (u.includes('search.pingora.fyi')) {
          return new Response(
            JSON.stringify({
              hits: [
                { document: { imdb_id: 'tt100', post_title: 'Solid Film', permalink: 'https://hdhub4u.eco/solid/' } },
                { document: { imdb_id: 'tt200', post_title: 'Top Classic', permalink: 'https://hdhub4u.eco/classic/' } },
                { document: { imdb_id: 'tt300', post_title: 'Top Series', permalink: 'https://hdhub4u.eco/series/' } },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      }) as unknown as typeof fetch;

      const feeds = await fetchHomeCuratedFeeds(true);
      expect(feeds.topRatedImdb.map((i) => i.title)).toEqual([
        'Top Classic',
        'Top Series',
        'Solid Film',
      ]);
    } finally {
      clearHomeCuratedFeedsCache();
      aggregator.browseCategory = origBrowse;
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });

  it('classifies HDHub4u DS4K movie titles and details as movie, not series', async () => {
    const g = globalThis as Record<string, unknown>;
    const origFetch = globalThis.fetch;
    const origNative = g.__cineBoxNativePlayer;
    g.__cineBoxNativePlayer = undefined;

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('cdn.jsdelivr.net')) {
          return new Response(
            JSON.stringify({ c: Buffer.from('https://hdhub4u.eco/').toString('base64') }),
            { status: 200 }
          );
        }
        if (u.includes('?s=Scene')) {
          return new Response(
            `<html><body>
              <a href="https://hdhub4u.eco/scene-2026-ds4k-movie/" title="Scene (2026) DS4K 2160p WEB-DL">
                <img alt="Scene (2026) DS4K 2160p WEB-DL" src="https://cdn.test/scene.jpg" />
              </a>
            </body></html>`,
            { status: 200 }
          );
        }
        if (u.includes('scene-2026-ds4k')) {
          return new Response(
            `<html><head>
              <meta property="og:image" content="https://cdn.test/scene.jpg" />
            </head><body>
              <h1 class="entry-title">Scene (2026) DS4K WEB-DL [Hindi + Tamil]</h1>
              <div class="entry-content">
                <p>IMDb Rating: 7.4/10</p>
                <p>Genre: Action, Thriller</p>
                <p>Directed: Kartik Subbaraj</p>
                <p>Stars: Suriya, Pooja Hegde, Joju George</p>
                <p>Runtime: 2h 18m</p>
                <p>A former enforcer tries to walk away from a violent syndicate in this high-stakes action thriller.</p>
                <h3>DS4K 2160p [4.2 GB]</h3>
                <p><a href="https://hubcloud.one/drive/scene-ds4k-e42">Instant Download</a></p>
              </div>
            </body></html>`,
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      }) as unknown as typeof fetch;

      const provider = new HDHub4uProvider();
      const hits = await provider.search('Scene DS4K');
      expect(hits).toHaveLength(1);
      expect(hits[0].mediaType).toBe('movie');

      const details = await provider.details('https://hdhub4u.eco/scene-2026-ds4k-movie/');
      expect(details.mediaType).toBe('movie');
      expect(details.imdbRating).toBe('7.4');
      expect(details.genres).toEqual(['Action', 'Thriller']);
      expect(details.director).toBe('Kartik Subbaraj');
      expect(details.stars).toBe('Suriya, Pooja Hegde, Joju George');
      expect(details.duration).toBe('2h 18m');

      const rels = await provider.releases('https://hdhub4u.eco/scene-2026-ds4k-movie/');
      expect(rels).toHaveLength(1);
      expect(rels[0].season).toBeUndefined();
      expect(rels[0].episode).toBeUndefined();
      expect(rels[0].quality).toBe('4K UHD');
      expect(rels[0].releaseName).toContain('DS4K');
    } finally {
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });

  it('preserves multi-print HDHub4u codec, 60fps, and size differences on 1080p releases', async () => {
    const g = globalThis as Record<string, unknown>;
    const origFetch = globalThis.fetch;
    const origNative = g.__cineBoxNativePlayer;
    g.__cineBoxNativePlayer = undefined;

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('cdn.jsdelivr.net')) {
          return new Response(
            JSON.stringify({ c: Buffer.from('https://hdhub4u.eco/').toString('base64') }),
            { status: 200 }
          );
        }
        if (u.includes('multi-print-test')) {
          return new Response(
            `<html><body>
              <h1 class="entry-title">Scene (2026) DS4K [Hindi + Tamil]</h1>
              <div class="entry-content">
                <h4>1080p 10Bit HEVC [Hindi]</h4>
                <p><a href="https://hubcloud.one/drive/hevc1">Drive [2.1GB]</a></p>
                <h4>1080p 60FPS x264 [Hindi + Tamil]</h4>
                <p><a href="https://hubcloud.one/drive/x2641">Drive [2.5GB]</a></p>
                <p>720p HEVC [950MB] <a href="https://hubcloud.one/drive/720p1">Instant</a></p>
              </div>
            </body></html>`,
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      }) as unknown as typeof fetch;

      const rels = await new HDHub4uProvider().releases('https://hdhub4u.eco/multi-print-test/');
      expect(rels).toHaveLength(3);
      const tagsList = rels.map((r) => parseReleaseTags(r.releaseName || r.filename, { size: r.size }));
      expect(tagsList[0].codec).toBe('HEVC');
      expect(tagsList[0].tags.map((t) => t.label)).toContain('10-Bit');
      expect(tagsList[1].codec).toBe('x264');
      expect(tagsList[1].tags.map((t) => t.label)).toContain('60fps');
      expect(rels[2].quality).toBe('720p HD');
      expect(tagsList[2].tags.map((t) => t.label)).not.toContain('60fps');
    } finally {
      g.__cineBoxNativePlayer = origNative;
      globalThis.fetch = origFetch;
    }
  });

  it('resolves Wikipedia actor headshots across batch lookup, redirects, search fallback, and cache', async () => {
    const origFetch = globalThis.fetch;
    clearCastPhotosCache();
    let fetchCount = 0;

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        fetchCount++;
        const u = String(input);
        if (u.includes('titles=')) {
          return new Response(
            JSON.stringify({
              query: {
                normalized: [{ from: 'harold perrineau', to: 'Harold perrineau' }],
                redirects: [{ from: 'Harold perrineau', to: 'Harold Perrineau' }],
                pages: {
                  '101': {
                    title: 'Harold Perrineau',
                    thumbnail: { source: 'https://thumb.wikimedia.org/harold.jpg' },
                  },
                  '102': {
                    title: 'David Alpay',
                    thumbnail: { source: 'https://thumb.wikimedia.org/david.jpg' },
                  },
                  '-1': {
                    title: 'Yash',
                    missing: '',
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        if (u.includes('generator=search')) {
          return new Response(
            JSON.stringify({
              query: {
                pages: {
                  '555': {
                    title: 'Yash (actor)',
                    thumbnail: { source: 'https://thumb.wikimedia.org/yash.jpg' },
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      }) as unknown as typeof fetch;

      const parsed = parseWikipediaCastThumbs(
        {
          query: {
            redirects: [{ from: 'Suriya Sivakumar', to: 'Suriya' }],
            pages: { '1': { title: 'Suriya', thumbnail: { source: 'https://thumb.wikimedia.org/suriya.jpg' } } },
          },
        },
        ['Suriya Sivakumar']
      );
      expect(parsed['Suriya Sivakumar']).toBe('https://thumb.wikimedia.org/suriya.jpg');

      const photos = await fetchCastPhotos(['harold perrineau', 'David Alpay', 'Yash']);
      expect(photos).toEqual({
        'harold perrineau': 'https://thumb.wikimedia.org/harold.jpg',
        'David Alpay': 'https://thumb.wikimedia.org/david.jpg',
        Yash: 'https://thumb.wikimedia.org/yash.jpg',
      });
      const countAfterFirstLoad = fetchCount;

      const cachedPhotos = await fetchCastPhotos(['Harold Perrineau', 'David Alpay', 'Yash']);
      expect(cachedPhotos).toEqual({
        'Harold Perrineau': 'https://thumb.wikimedia.org/harold.jpg',
        'David Alpay': 'https://thumb.wikimedia.org/david.jpg',
        Yash: 'https://thumb.wikimedia.org/yash.jpg',
      });
      expect(fetchCount).toBe(countAfterFirstLoad);
    } finally {
      clearCastPhotosCache();
      globalThis.fetch = origFetch;
    }
  });

  it('expands full IMDb/Wikidata director and cast credits with Commons and Wikipedia headshots', async () => {
    const origFetch = globalThis.fetch;
    clearCastPhotosCache();

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('v3-cinemeta.strem.io/catalog/movie/top/search=')) {
          return new Response(
            JSON.stringify({
              metas: [
                {
                  imdb_id: 'tt3566834',
                  name: 'A Minecraft Movie',
                  year: '2025',
                  cast: ['Jason Momoa', 'Jack Black', 'Emma Myers'],
                  director: ['Jared Hess'],
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (u.includes('query.wikidata.org/sparql')) {
          return new Response(
            JSON.stringify({
              results: {
                bindings: [
                  {
                    role: { value: 'Director' },
                    personLabel: { value: 'Jared Hess' },
                    img: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Jared_Hess.jpg' },
                  },
                  {
                    role: { value: 'Cast' },
                    personLabel: { value: 'Jennifer Coolidge' },
                    img: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Jennifer_Coolidge.jpg' },
                  },
                  {
                    role: { value: 'Cast' },
                    personLabel: { value: 'Danielle Brooks' },
                  },
                  {
                    role: { value: 'Cast' },
                    personLabel: { value: 'Kate McKinnon' },
                  },
                ],
              },
            }),
            { status: 200 }
          );
        }
        if (u.includes('commons.wikimedia.org/w/api.php')) {
          return new Response(
            JSON.stringify({
              query: {
                pages: {
                  '1': {
                    title: 'File:Jared Hess.jpg',
                    imageinfo: [{ thumburl: 'https://thumb.wikimedia.org/250px-Jared_Hess.jpg' }],
                  },
                  '2': {
                    title: 'File:Jennifer Coolidge.jpg',
                    imageinfo: [{ thumburl: 'https://thumb.wikimedia.org/250px-Jennifer_Coolidge.jpg' }],
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        if (u.includes('en.wikipedia.org/w/api.php') && u.includes('titles=')) {
          return new Response(
            JSON.stringify({
              query: {
                pages: {
                  '10': {
                    title: 'Jason Momoa',
                    thumbnail: { source: 'https://thumb.wikimedia.org/250px-Jason.jpg' },
                  },
                  '11': {
                    title: 'Jack Black',
                    thumbnail: { source: 'https://thumb.wikimedia.org/250px-Jack.jpg' },
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ query: { pages: {} } }), { status: 200 });
      }) as unknown as typeof fetch;

      const parsed = parseWikidataCredits({
        results: {
          bindings: [
            {
              role: { value: 'Director' },
              personLabel: { value: 'Jared Hess' },
              img: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Jared%20Hess.jpg' },
            },
            { role: { value: 'Cast' }, personLabel: { value: 'Q123456' } },
            { role: { value: 'Cast' }, personLabel: { value: 'Jason Momoa' } },
          ],
        },
      });
      expect(parsed.directors).toEqual(['Jared Hess']);
      expect(parsed.cast).toEqual(['Jason Momoa']);
      expect(parsed.commonsFilesByPerson['jared hess']).toBe('File:Jared Hess.jpg');

      const result = await fetchTitleCredits({
        title: 'A Minecraft Movie',
        year: '2025',
        mediaType: 'movie',
      });
      expect(result.imdbId).toBe('tt3566834');
      expect(result.people.length).toBeGreaterThanOrEqual(6);
      expect(result.people[0]).toEqual({
        name: 'Jared Hess',
        role: 'Director',
        photoUrl: 'https://thumb.wikimedia.org/250px-Jared_Hess.jpg',
      });
      expect(result.people.find((p) => p.name === 'Jason Momoa')?.photoUrl).toBe(
        'https://thumb.wikimedia.org/250px-Jason.jpg'
      );
      expect(result.people.find((p) => p.name === 'Jennifer Coolidge')?.photoUrl).toBe(
        'https://thumb.wikimedia.org/250px-Jennifer_Coolidge.jpg'
      );
    } finally {
      clearCastPhotosCache();
      globalThis.fetch = origFetch;
    }
  });
});

describe('playback hotfix', () => {
  it('only trusts the requested nonzero byte on both probe paths', async () => {
    const original = globalThis.fetch;
    const url = 'https://cdn.example.com/movie.mp4';
    try {
      for (const [status, range, expected] of [
        [200, '', false],
        [206, 'bytes 0-0/5000000', false],
        [206, 'bytes 1-1/5000000', true],
      ] as const) {
        const requests: string[] = [];
        globalThis.fetch = (async (_input, init) => {
          requests.push(new Headers(init?.headers).get('range') || '');
          return new Response(null, {
            status,
            headers: { 'accept-ranges': 'bytes', 'content-range': range },
          });
        }) as typeof fetch;
        for (const result of [await aggregator.probeStream(url), await preflightWithSeekable(url)]) {
          expect(result.isSeekable).toBe(expected);
          expect(result.isHealthy).toBe(status === 200 || expected);
        }
        expect(requests).toEqual(['bytes=1-1', 'bytes=1-1']);
      }
    } finally {
      globalThis.fetch = original;
    }
  });

  it('tries GDFlix when HubCloud unpack succeeds but every probe fails', async () => {
    const original = globalThis.fetch;
    try {
      globalThis.fetch = (async (input) => {
        const url = String(input);
        if (url.includes('/archives/')) return new Response(
          '<a href="https://hubcloud.test/drive/a">HubCloud</a><a href="https://gdflix.test/file/b">Backup</a>'
        );
        if (url.includes('hubcloud.test')) return new Response('https://pixeldrain.com/u/dead');
        if (url.includes('gdflix.test')) return new Response('<a href="https://busycdn.test/movie.mkv">Instant DL</a>');
        if (url.includes('busycdn.test')) return new Response(null, {
          status: 206, headers: { 'content-range': 'bytes 1-1/5000000' },
        });
        return new Response(null, { status: 404 });
      }) as typeof fetch;
      const result = await resolveMirrorsInParallel([
        { label: 'Download', resolverUrl: 'https://dflinks.test/archives/1' },
      ]);
      expect(result.url).toBe('https://busycdn.test/movie.mkv');
    } finally {
      globalThis.fetch = original;
    }
  });
});

it('recovers with another mirror of the same release when its fastest URL already failed', async () => {
  const original = globalThis.fetch;
  const failed = 'https://a.workers.dev/failed.mkv';
  const backup = 'https://cdn.example.com/backup.mkv';
  const probes: string[] = [];
  try {
    globalThis.fetch = (async (input) => {
      probes.push(String(input));
      return new Response(null, { status: 206, headers: { 'content-range': 'bytes 1-1/5000000' } });
    }) as typeof fetch;
    const source = await aggregator.resolveWithFallback([{
      provider: 'hdhub4u', filename: 'movie.mkv', quality: '1080p', resolution: 1080,
      mirrors: [failed, backup].map(resolverUrl => ({ label: 'Movie', resolverUrl })),
    }], { excludeUrls: new Set([failed]) });
    expect(source.url).toBe(backup);
    expect(probes).toEqual([backup]);
  } finally {
    globalThis.fetch = original;
  }
});

it('ends a stalled initial movie lookup with a visible timeout error', async () => {
  const service = new AggregatorService();
  const provider = service.getProvider('fourkhdhub')!;
  let aborted = false;
  provider.resolveStream = async (_, signal) => new Promise(() => {
    signal?.addEventListener('abort', () => { aborted = true; });
  });
  jest.useFakeTimers();
  try {
    const lookup = service.resolveWithFallback([{
      provider: 'fourkhdhub', filename: 'movie.mkv', quality: '1080p', resolution: 1080,
      mirrors: [{ label: 'Movie', resolverUrl: 'https://cdn.example.com/slow' }],
    }]);
    jest.advanceTimersByTime(35_000);
    expect(aborted).toBe(true);
    await expect(lookup).rejects.toThrow('Stream lookup timed out');
  } finally {
    jest.useRealTimers();
  }
});

it('distinguishes an unavailable release provider from a successful empty lookup', async () => {
  const service = new AggregatorService();
  const item = { provider: 'hdhub4u' as const, id: 'movie' };
  const provider = service.getProvider(item.provider)!;
  provider.releases = async () => { throw new Error('InterruptedIOException: timeout'); };
  await expect(service.getAllReleases([item])).rejects.toThrow('Could not load streams');
  const other = service.getProvider('fourkhdhub')!;
  other.releases = async () => [{
    filename: 'backup.mkv', quality: '720p', resolution: 720, provider: 'fourkhdhub', mirrors: [],
  }];
  expect(await service.getAllReleases([item, { provider: 'fourkhdhub', id: 'movie' }])).toHaveLength(1);
  provider.releases = async () => [];
  expect(await service.getAllReleases([item])).toEqual([]);
});
