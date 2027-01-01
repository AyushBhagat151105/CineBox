import { describe, it, expect } from 'bun:test';
import { isSeriesTitle, parseSeasonEpisode } from '@cinebox/core/utils/seasonEpisode';
import { cleanDisplayTitle, cleanMovieTitle } from '@cinebox/core/utils/title';
import { sanitizeStreamUrl } from '@cinebox/core/utils/url';
import { parseReleaseTags } from '@cinebox/core/utils/releaseTags';
import {
  extractGreenmotorsPayload,
  decodeGreenmotorsPayload,
  extractGdFlixCandidatesFromHtml,
} from '@cinebox/core/providers/hdhub4u/resolver';
import {
  cleanDudeFilmsTitle,
  parseDudeFilmsCatalogHtml,
  parseDudeFilmsDetailsHtml,
  parseDudeFilmsReleasesHtml,
} from '@cinebox/core/providers/dudefilms/client';
import { FourKHdHubProvider } from '@cinebox/core/providers/fourkhdhub/client';
import { HDHub4uProvider } from '@cinebox/core/providers/hdhub4u/client';
import { sortReleasesByPreference } from '@cinebox/core/utils/media';
import type { Release } from '@cinebox/core/types';
import { extractDudeFilmsOriginFromGateway } from '@cinebox/core/providers/dudefilms/domain';

describe('Season & Episode Parsing', () => {
  it('parses standard SxxExx notation', () => {
    const res = parseSeasonEpisode('Loki.S02E04.1080p.WEB-DL.mkv');
    expect(res.season).toBe(2);
    expect(res.episode).toBe(4);
    expect(res.isPack).toBe(false);
  });

  it('parses Season and Episode written in words', () => {
    const res = parseSeasonEpisode('Breaking Bad Season 5 Episode 14 720p.mkv');
    expect(res.season).toBe(5);
    expect(res.episode).toBe(14);
    expect(res.isPack).toBe(false);
  });

  it('detects season pack archives', () => {
    const res = parseSeasonEpisode('Stranger.Things.Season.4.Complete.Pack.720p.zip');
    expect(res.season).toBe(4);
    expect(res.episode).toBeUndefined();
    expect(res.isPack).toBe(true);
  });

  it('does not treat DS4K or S4K movie prints as series titles', () => {
    expect(isSeriesTitle('Scene (2026) DS4K 2160p WEB-DL')).toBe(false);
    expect(isSeriesTitle('Pushpa 2 (2024) HQ-DS4K Dual Audio')).toBe(false);
    expect(isSeriesTitle('Movie (2025) S4K HDRip')).toBe(false);
    expect(isSeriesTitle('Panchayat (2024) Season 3 Complete')).toBe(true);
    expect(isSeriesTitle('Mirzapur S01E02 1080p')).toBe(true);
    expect(isSeriesTitle('Breaking Bad S05 Complete')).toBe(true);
  });
});

describe('Title Sanitization', () => {
  it('cleans private-use glyphs and leading symbols from movie titles', () => {
    const raw = ' - Oppenheimer (2023) ';
    const cleaned = cleanMovieTitle(raw);
    expect(cleaned).toBe('Oppenheimer (2023)');
  });

  it('cleans display titles by stripping codec tags while preserving IMAX', () => {
    const display = cleanDisplayTitle('Dune: Part Two (2024) IMAX WEB-DL');
    expect(display).toBe('Dune: Part Two (2024) IMAX');
    expect(cleanDisplayTitle('Scene (2026) DS4K')).toBe('Scene (2026)');
  });
});

describe('Stream URL Sanitization', () => {
  it('encodes unsafe characters for external video players', () => {
    const raw = 'https://cdn.example.com/stream/Dune [2024] {1080p} file.mp4';
    const clean = sanitizeStreamUrl(raw);
    expect(clean).toBe('https://cdn.example.com/stream/Dune%20%5B2024%5D%20%7B1080p%7D%20file.mp4');
    expect(clean).not.toContain(' ');
    expect(clean).not.toContain('[');
    expect(clean).not.toContain(']');
  });
});

describe('GreenMotors Payload Extraction and Decoding', () => {
  it('extracts payload from single-quoted s("o", ...) call', () => {
    const html = `<html><head><script>s('o', 'TXlTZWNyZXRQYXlsb2Fk');</script></head></html>`;
    const payload = extractGreenmotorsPayload(html);
    expect(payload).toBe('TXlTZWNyZXRQYXlsb2Fk');
  });

  it('extracts payload from double-quoted s("o", ...) call', () => {
    const html = `<html><head><script>s("o", "QW5vdGhlclBheWxvYWQ=");</script></head></html>`;
    const payload = extractGreenmotorsPayload(html);
    expect(payload).toBe('QW5vdGhlclBheWxvYWQ=');
  });

  it('returns null on missing payload', () => {
    const html = `<html><body><div>No obfuscated script here</div></body></html>`;
    const payload = extractGreenmotorsPayload(html);
    expect(payload).toBeNull();
  });

  it('decodes rot13 and 4-tier base64 payload to destination URL', () => {
    // Generate valid test payload:
    // target -> base64 -> json({o: ...}) -> base64 -> rot13 -> base64 -> base64
    const targetUrl = 'https://hubcloud.one/drive/abcd1234efgh';
    const rot13 = (s: string) =>
      s.replace(/[a-zA-Z]/g, (c) => {
        const base = c <= 'Z' ? 65 : 97;
        return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
      });

    const b64 = (s: string) => Buffer.from(s).toString('base64');
    const b64Target = b64(targetUrl);
    const jsonStr = JSON.stringify({ o: b64Target });
    const s4 = b64(jsonStr);
    const s3 = rot13(s4);
    const s2 = b64(s3);
    const s1 = b64(s2);

    const decoded = decodeGreenmotorsPayload(s1);
    expect(decoded).toBe(targetUrl);
  });
});

describe('Aggregator Engine', () => {
  it('deduplicates identical items from multiple providers', () => {
    const { AggregatorService } = require('@cinebox/core/providers/aggregator');
    const service = new AggregatorService();
    const item1 = {
      id: { provider: 'hdhub4u', value: 'https://hdhub4u.eco/post1' },
      title: 'Dune: Part Two',
      year: '2024',
      mediaType: 'movie',
      availableProviders: ['hdhub4u'],
    };
    const item2 = {
      id: { provider: 'fourkhdhub', value: 'https://4khdhub.one/post2' },
      title: 'Dune Part Two',
      year: '2024',
      mediaType: 'movie',
      availableProviders: ['fourkhdhub'],
    };

    const deduplicated = service.deduplicateCatalog([item1, item2]);
    expect(deduplicated.length).toBe(1);
    expect(deduplicated[0].availableProviders).toContain('hdhub4u');
    expect(deduplicated[0].availableProviders).toContain('fourkhdhub');
    expect(deduplicated[0].providerIds).toEqual({
      hdhub4u: 'https://hdhub4u.eco/post1',
      fourkhdhub: 'https://4khdhub.one/post2',
    });
  });

  it('preserves providerIds on unmerged single-provider items in deduplicateCatalog', () => {
    const { AggregatorService } = require('@cinebox/core/providers/aggregator');
    const service = new AggregatorService();
    const deduplicated = service.deduplicateCatalog([
      {
        id: { provider: 'fourkhdhub', value: 'https://4khdhub.one/solo' },
        title: 'Solo Title',
        year: '2025',
        mediaType: 'movie',
        availableProviders: ['fourkhdhub'],
      },
    ]);

    expect(deduplicated).toHaveLength(1);
    expect(deduplicated[0].providerIds).toEqual({
      fourkhdhub: 'https://4khdhub.one/solo',
    });
  });

  it('promotes zorotv as primary provider when merging matching anime series', () => {
    const { AggregatorService } = require('@cinebox/core/providers/aggregator');
    const service = new AggregatorService();
    const deduplicated = service.deduplicateCatalog([
      {
        id: { provider: 'fourkhdhub', value: 'https://4khdhub.one/one-piece-series-6253/' },
        title: 'One Piece',
        year: '1999',
        mediaType: 'series',
        availableProviders: ['fourkhdhub'],
      },
      {
        id: { provider: 'zorotv', value: 'al:21' },
        title: 'ONE PIECE',
        year: '1999',
        mediaType: 'series',
        availableProviders: ['zorotv'],
      },
      {
        id: { provider: 'fourkhdhub', value: 'https://4khdhub.one/one-piece-series-638/' },
        title: 'ONE PIECE',
        year: '2023',
        mediaType: 'series',
        availableProviders: ['fourkhdhub'],
      },
    ]);

    expect(deduplicated).toHaveLength(2);
    expect(deduplicated[0].id).toEqual({ provider: 'zorotv', value: 'al:21' });
    expect(deduplicated[0].providerIds).toEqual({
      fourkhdhub: 'https://4khdhub.one/one-piece-series-6253/',
      zorotv: 'al:21',
    });
    expect(deduplicated[1].id).toEqual({
      provider: 'fourkhdhub',
      value: 'https://4khdhub.one/one-piece-series-638/',
    });
  });

  it('preflight probe rejects intermediate shortener and webpage landing URLs', async () => {
    const { AggregatorService } = require('@cinebox/core/providers/aggregator');
    const service = new AggregatorService();

    const shorteners = [
      'https://greenmotors.club/verify/12345',
      'https://hubdrive.space/file/abc',
      'https://snvhost.com/login.php',
      'https://example.com/stream.html',
      'https://dflinks.cc/archives/33052',
      'https://gdflix.vip/file/QytyWJnkbJ0pPfD',
      'https://www.profitableratecpm.com/jyrk6bse?key=123',
      'https://pandafiles.com/uwu6he1kq9hj',
    ];

    for (const url of shorteners) {
      const probe = await service.probeStream(url);
      expect(probe.isHealthy).toBe(false);
      expect(probe.isSeekable).toBe(false);
    }
  });

  it('downsizes oversized TMDB artwork URLs without mutating other hosts', () => {
    const { optimizeImageUrl } = require('@cinebox/core/utils/url');
    expect(optimizeImageUrl('https://image.tmdb.org/t/p/original/abc.jpg', 'w342')).toBe(
      'https://image.tmdb.org/t/p/w342/abc.jpg'
    );
    expect(optimizeImageUrl('https://image.tmdb.org/t/p/w1280/back.jpg', 'w780')).toBe(
      'https://image.tmdb.org/t/p/w780/back.jpg'
    );
    expect(optimizeImageUrl('https://cdn.example.com/poster/medium/tt123/img', 'w342')).toBe(
      'https://cdn.example.com/poster/medium/tt123/img'
    );
  });
});

describe('DudeFilms Gujarati Parsers & GDFlix Candidates', () => {
  it('cleans DudeFilms Gujarati release titles without corrupting Gujju title words', () => {
    expect(
      cleanDudeFilmsTitle(
        'Paatki (2026) Dual audio {Hindi-Gujarati} Movie WEB-DL ESubs – 480p [480MB] || 720p [1.2GB]'
      )
    ).toBe('Paatki (2026)');
    expect(
      cleanDudeFilmsTitle('I.M.A Gujju (2018) Gujarati 720p, 480p HDRip x264 AAC DD 2.0')
    ).toBe('I.M.A Gujju (2018)');
    expect(cleanDudeFilmsTitle('Vitamin She (2017) [1.3GB]')).toBe('Vitamin She (2017)');
  });

  it('extracts active DudeFilms origin from dudefilms.to gateway HTML', () => {
    const gatewayHtml = `
      <html><body>
        <a href="https://t.me/dudefilmsofficial">Telegram</a>
        <a href="https://dudefilms.tours">Visit Site</a>
      </body></html>
    `;
    expect(extractDudeFilmsOriginFromGateway(gatewayHtml)).toBe('https://dudefilms.tours');
  });

  it('parses Gujarati category cards using lazy data-src posters and filters category links', () => {
    const categoryHtml = `
      <div class="simple-grid-grid-post">
        <a href="https://dudefilms.tours/dharpakad-2026-gujarati-movie-web-dl-480p-720p-1080p/">
          <img src="data:image/svg+xml;base64,PHN2Zz4=" data-src="https://imgshare.xyz/img/dharpakad.jpg" alt="Dharpakad (2026) Gujarati Movie WEB-DL – 480p [730MB]" />
        </a>
        <h3 class="simple-grid-grid-post-title">
          <a href="https://dudefilms.tours/dharpakad-2026-gujarati-movie-web-dl-480p-720p-1080p/">Dharpakad (2026) Gujarati Movie WEB-DL – 480p [730MB]</a>
        </h3>
      </div>
      <div class="simple-grid-grid-post">
        <h3 class="simple-grid-grid-post-title">
          <a href="https://dudefilms.tours/category/gujarati/">Gujarati Category</a>
        </h3>
      </div>
    `;

    const items = parseDudeFilmsCatalogHtml(categoryHtml, 'https://dudefilms.tours');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: {
        provider: 'dudefilms',
        value: 'https://dudefilms.tours/dharpakad-2026-gujarati-movie-web-dl-480p-720p-1080p/',
      },
      title: 'Dharpakad (2026)',
      year: '2026',
      mediaType: 'movie',
      posterUrl: 'https://imgshare.xyz/img/dharpakad.jpg',
      availableProviders: ['dudefilms'],
    });
  });

  it('parses DudeFilms detail metadata and rejects generic upload icon og:image', () => {
    const detailHtml = `
      <html>
        <head>
          <meta property="og:image" content="https://dudefilms.sarl/wp-content/uploads/2020/04/1080p.png" />
        </head>
        <body>
          <h1 class="entry-title">Dharpakad (2026) Gujarati Movie WEB-DL – 480p [730MB]</h1>
          <div class="entry-content">
            <p>IMDB Rating : 8.6
Directed: Anish Shah
Genre: Crime, Thriller
Film Stars: Malhar Thakar, Shruhad Goswami
Plot: Arjun sets out to uncover a scam.</p>
          </div>
        </body>
      </html>
    `;

    const details = parseDudeFilmsDetailsHtml(detailHtml, 'https://dudefilms.tours/dharpakad/');
    expect(details.title).toBe('Dharpakad (2026)');
    expect(details.posterUrl).toBeUndefined();
    expect(details.imdbRating).toBe('8.6');
    expect(details.director).toBe('Anish Shah');
    expect(details.stars).toBe('Malhar Thakar, Shruhad Goswami');
    expect(details.genres).toEqual(['Gujarati', 'Crime', 'Thriller']);
    expect(details.description).toBe('Arjun sets out to uncover a scam.');
  });

  it('extracts sorted releases, skips ad buttons and webhost-only posts, and deduplicates direct mirrors', () => {
    const modernPost = `
      <h1 class="entry-title">Paatki (2026) Dual audio {Hindi-Gujarati} Movie WEB-DL</h1>
      <div class="entry-content">
        <div><a href="https://www.profitableratecpm.com/jyrk6bse">Download HD 720p</a></div>
        <p>This is a Dual audio {Hindi-Gujarati} movie and is available in 480p, 720p, 1080p Qualities For Your Mobile.</p>
        <h4>Download Paatki (2026) Dual audio {Hindi-Gujarati} 480p [480MB]</h4>
        <p><a href="https://dflinks.cc/archives/34158">Download Link</a></p>
        <h4>Download Paatki (2026) Dual audio {Hindi-Gujarati} 1080p [2.7GB]</h4>
        <p><a href="https://dflinks.cc/archives/34162">Download Link</a></p>
      </div>
    `;
    const modernRels = parseDudeFilmsReleasesHtml(modernPost, 'https://dudefilms.tours/paatki/');
    expect(modernRels.map((r) => [r.resolution, r.size, r.audioLanguage])).toEqual([
      [1080, '2.7GB', 'Hindi, Gujarati'],
      [480, '480MB', 'Hindi, Gujarati'],
    ]);
    expect(modernRels[0].mirrors[0].resolverUrl).toBe('https://dflinks.cc/archives/34162');

    const workersPost = `
      <h1 class="entry-title">Hellaro (2019) Gujarati Web-DL x264</h1>
      <div class="entry-content">
        <p><a href="https://dl.gabc01.workers.dev/0:/Gujarati/Hellaro%20720p.mkv">Download Link</a></p>
        <p><a href="https://dl.gabc01.workers.dev/0:/Gujarati/Hellaro%20720p.mkv">Download Link</a></p>
      </div>
    `;
    const workersRels = parseDudeFilmsReleasesHtml(workersPost, 'https://dudefilms.tours/hellaro/');
    expect(workersRels).toHaveLength(1);
    expect(workersRels[0].resolution).toBe(720);
    expect(workersRels[0].mirrors[0].directFile).toBe(true);

    const legacyPost = `
      <h1 class="entry-title">Vitamin She (2017) [1.3GB]</h1>
      <div class="entry-content">
        <p><a href="https://pandafiles.com/uwu6he1kq9hj">Pandafiles</a></p>
        <p><a href="https://mixdrop.co/f/wnkd7dpebzk6nj">MIXDROP</a></p>
      </div>
    `;
    expect(parseDudeFilmsReleasesHtml(legacyPost, 'https://dudefilms.tours/vitamin-she/')).toEqual([]);
  });

  it('extracts GDFlix Instant DL CDN candidates', () => {
    const gdHtml = `
      <html><body>
        <a class="btn btn-danger" href="https://busycdn.instadl.rest/abc123?bytes=1000">Instant DL [10GBPS]</a>
        <a class="btn btn-info" href="https://filesgram.xyz/?start=1">Telegram File</a>
      </body></html>
    `;
    const candidates = extractGdFlixCandidatesFromHtml(gdHtml);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].url).toBe('https://busycdn.instadl.rest/abc123?bytes=1000');
    expect(candidates[0].label).toBe('Instant DL [10GBPS]');
  });

  it('extracts Edition, Codec, Language, and Size traits via parseReleaseTags', () => {
    const parsed = parseReleaseTags('Paatki.2026.1080p.WEB-DL.HEVC.DDP5.1.mkv', {
      audioLanguage: 'Hindi, Gujarati',
      size: '2.7GB',
    });
    expect(parsed.edition).toBe('WEB-DL');
    expect(parsed.codec).toBe('HEVC');
    expect(parsed.audio).toBe('DDP 5.1');
    expect(parsed.language).toBe('Gujarati · Hindi');
    expect(parsed.size).toBe('2.7GB');
    expect(parsed.tags.map((t) => t.label)).toEqual([
      '1080p',
      'WEB-DL',
      'HEVC',
      'DDP 5.1',
      'Gujarati · Hindi',
      '2.7GB',
    ]);
  });

  it('recognizes DS4K as a 4K UHD edition trait', () => {
    const parsed = parseReleaseTags('Scene.2026.DS4K.HEVC.2.1GB.mkv');
    expect(parsed.resolution).toBe('4K UHD');
    expect(parsed.edition).toBe('DS4K');
  });
});

describe('Sample Clip Exclusion, Soon Context Isolation & Release Ranking', () => {
  it('excludes [SAMPLE] clips and stops [Soon] heading bleed in HDHub4u releases', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    try {
      g.__cineBoxNativePlayer = {
        fetchText: async (url: string) => {
          if (url.includes('/host')) {
            return JSON.stringify({ c: Buffer.from('https://hdhub4u.eco/').toString('base64') });
          }
          return `<html><body>
            <h1 class="entry-title">Avengers: Doomsday (2026) 4K WEBRip [Hindi-English 5.1] | Full Movie</h1>
            <div class="entry-content">
              <h4><a href="https://hubdrive.blog/file/sample1">[SAMPLE]</a></h4>
              <h3><a href="https://hubdrive.blog/file/480">480p [700MB]</a></h3>
              <h4><a href="https://hubdrive.blog/file/hevc24">1080p HEVC [2.4GB]</a></h4>
              <h4>1080p 10Bit HEVC [Soon]</h4>
              <h3><a href="https://hubdrive.blog/file/x264">1080p x264 [3.6GB]</a></h3>
              <h4><a href="https://hubdrive.blog/file/hq138">HQ 1080p [13.8GB]</a></h4>
            </div>
          </body></html>`;
        },
      };

      const rels = await new HDHub4uProvider().releases('https://hdhub4u.eco/avengers-doomsday-2026/');
      expect(rels.map((r) => r.size)).toEqual(['2.4GB', '3.6GB', '13.8GB', '700MB']);
      expect(rels.some((r) => /sample/i.test(`${r.releaseName || ''} ${r.filename}`))).toBe(false);
      expect(rels[1].releaseName).toBe('1080p x264 [3.6GB]');
      expect(rels[1].releaseName).not.toContain('Soon');
      expect(rels[1].releaseName).not.toContain('HEVC');
      expect(rels[2].releaseName).toBe('HQ 1080p [13.8GB]');
    } finally {
      g.__cineBoxNativePlayer = origNative;
    }
  });

  it('keeps real HDHub4u movie prints when the movie title itself contains Sample', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    try {
      g.__cineBoxNativePlayer = {
        fetchText: async (url: string) => {
          if (url.includes('/host')) {
            return JSON.stringify({ c: Buffer.from('https://hdhub4u.eco/').toString('base64') });
          }
          return `<html><body>
            <h1 class="entry-title">The Sample (2026) WEB-DL [Hindi] | Full Movie</h1>
            <div class="entry-content">
              <h4><a href="https://hubdrive.blog/file/clip1">[SAMPLE]</a></h4>
              <h4>1080p HEVC [2.1GB] <a href="https://hubdrive.blog/file/full1">HubDrive</a></h4>
            </div>
          </body></html>`;
        },
      };

      const rels = await new HDHub4uProvider().releases('https://hdhub4u.eco/the-sample-2026/');
      expect(rels).toHaveLength(1);
      expect(rels[0].size).toBe('2.1GB');
    } finally {
      g.__cineBoxNativePlayer = origNative;
    }
  });

  it('excludes sample clips in 4KHDHub and DudeFilms releases while keeping movie prints', async () => {
    const g = globalThis as Record<string, unknown>;
    const origNative = g.__cineBoxNativePlayer;
    try {
      g.__cineBoxNativePlayer = {
        fetchText: async () => `<html><body>
          <h1>Avengers Doomsday (2026)</h1>
          <div class="download-item">
            <div class="file-title">Avengers.Doomsday.2026.SAMPLE.1080p.WEB-DL.mkv</div>
            <span class="badge-size">95 MB</span>
            <a href="https://hubcloud.one/drive/sample95">HubCloud</a>
          </div>
          <div class="download-item">
            <div class="file-title">Avengers.Doomsday.2026.1080p.WEB-DL.HEVC.mkv</div>
            <span class="badge-size">2.4 GB</span>
            <a href="https://hubcloud.one/drive/full24">HubCloud</a>
          </div>
        </body></html>`,
      };
      const fourkRels = await new FourKHdHubProvider().releases('https://4khdhub.one/avengers-2026/');
      expect(fourkRels).toHaveLength(1);
      expect(fourkRels[0].filename).toContain('HEVC');

      g.__cineBoxNativePlayer = {
        fetchText: async () => `<html><body>
          <h1>The Sample (2026)</h1>
          <div class="download-item">
            <div class="file-title">The.Sample.2026.SAMPLE.1080p.WEB-DL.mkv</div>
            <span class="badge-size">95 MB</span>
            <a href="https://hubcloud.one/drive/s95">HubCloud</a>
          </div>
          <div class="download-item">
            <div class="file-title">The.Sample.2026.1080p.WEB-DL.mkv</div>
            <span class="badge-size">2.1 GB</span>
            <a href="https://hubcloud.one/drive/f21">HubCloud</a>
          </div>
        </body></html>`,
      };
      const sampleTitleRels = await new FourKHdHubProvider().releases('https://4khdhub.one/the-sample/');
      expect(sampleTitleRels).toHaveLength(1);
      expect(sampleTitleRels[0].filename).toBe('The.Sample.2026.1080p.WEB-DL.mkv');
    } finally {
      g.__cineBoxNativePlayer = origNative;
    }

    const dudeHtml = `
      <h1 class="entry-title">Paatki (2026) Gujarati WEB-DL</h1>
      <div class="entry-content">
        <h4>[SAMPLE]</h4>
        <p><a href="https://dflinks.cc/archives/999">Sample Video</a></p>
        <h4>1080p [2.7GB]</h4>
        <p><a href="https://dflinks.cc/archives/34162">Download Link</a></p>
      </div>
    `;
    const dudeRels = parseDudeFilmsReleasesHtml(dudeHtml, 'https://dudefilms.tours/paatki/');
    expect(dudeRels).toHaveLength(1);
    expect(dudeRels[0].size).toBe('2.7GB');
  });

  it('demotes sample releases and sizeless entries below sized full prints in sortReleasesByPreference', () => {
    const sample: Release = {
      provider: 'hdhub4u',
      filename: 'Avengers Doomsday · Hindi · Eng (1080p FHD)',
      releaseName: '[SAMPLE]',
      quality: '1080p FHD',
      resolution: 1080,
      audioLanguage: 'Hindi · Eng',
      mirrors: [{ label: '[SAMPLE]', resolverUrl: 'https://hubdrive.blog/file/sample1' }],
    };
    const sizeless: Release = {
      provider: 'hdhub4u',
      filename: 'Avengers Doomsday · 1080p Web Stream',
      releaseName: '1080p Web Stream',
      quality: '1080p FHD',
      resolution: 1080,
      audioLanguage: 'Hindi · Eng',
      mirrors: [
        { label: 'M1', resolverUrl: 'https://hubdrive.blog/file/m1' },
        { label: 'M2', resolverUrl: 'https://hubdrive.blog/file/m2' },
      ],
    };
    const fullMovie: Release = {
      provider: 'hdhub4u',
      filename: 'Avengers Doomsday · HEVC · 2.4GB (1080p FHD)',
      releaseName: '1080p HEVC [2.4GB]',
      quality: '1080p FHD',
      resolution: 1080,
      audioLanguage: 'Hindi · Eng',
      size: '2.4GB',
      sizeBytes: 2.4 * 1024 ** 3,
      mirrors: [{ label: 'HubDrive', resolverUrl: 'https://hubdrive.blog/file/full24' }],
    };

    const sortedAuto = sortReleasesByPreference([sample, sizeless, fullMovie], 'Auto', 'English');
    expect(sortedAuto.map((r) => r.filename)).toEqual([
      fullMovie.filename,
      sizeless.filename,
      sample.filename,
    ]);

    const sorted1080 = sortReleasesByPreference([sample, fullMovie], '1080p', 'English');
    expect(sorted1080[0].filename).toBe(fullMovie.filename);
  });
});

