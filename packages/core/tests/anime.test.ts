import { describe, expect, test } from 'bun:test';
import CryptoJS from 'crypto-js';
import {
  decryptMegaPlayEnc,
  matchHindiAnimePost,
  parseMegaPlayCryptoConfig,
  parseZoroEpisodeList,
  parseZoroEpisodeServers,
  parseZoroSearchResults,
  scoreZoroSearchCandidate,
  signMegaPlayStreamUrl,
} from '@cinebox/core/providers/zorotv/client';
import { buildAnimeSeasons, getAnimeArcsEntry } from '@cinebox/core/anime';
import { isHlsStream, isValidVideoDownload } from '@cinebox/core/utils/media';

describe('MegaPlay crypto helpers', () => {
  const sampleJs =
    'const SOURCE_ENC_KEY="test-key-1234567",SOURCE_ENC_IV="test-iv-12345678",CDN_TOKEN_SECRET="unit-test-secret",CDN_TOKEN_TTL_SEC=90;';

  test('parses dynamic config from e1-player JS', () => {
    const cfg = parseMegaPlayCryptoConfig(sampleJs);
    expect(cfg).toEqual({
      encKey: 'test-key-1234567',
      encIv: 'test-iv-12345678',
      tokenSecret: 'unit-test-secret',
      tokenTtlSec: 90,
    });
  });

  test('decrypts AES-256-CBC base64url enc payload and signs HLS token', () => {
    const cfg = parseMegaPlayCryptoConfig(sampleJs)!;
    const key = CryptoJS.enc.Hex.parse(CryptoJS.enc.Utf8.parse(cfg.encKey).toString(CryptoJS.enc.Hex).padEnd(64, '0'));
    const iv = CryptoJS.enc.Hex.parse(CryptoJS.enc.Utf8.parse(cfg.encIv).toString(CryptoJS.enc.Hex).padEnd(32, '0'));
    const rawFile = 'https://cdn.example.test/anime/0123456789abcdef0123456789abcdef/fedcba9876543210fedcba9876543210/master.m3u8';
    const encrypted = CryptoJS.AES.encrypt(JSON.stringify({ file: rawFile }), key, {
      iv,
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    });
    const encB64Url = encrypted.ciphertext
      .toString(CryptoJS.enc.Base64)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    expect(decryptMegaPlayEnc(encB64Url, cfg)).toEqual({ file: rawFile });
    const signed = signMegaPlayStreamUrl(rawFile, 'dub', cfg, 1700000000);
    expect(signed).toContain('?t=dub&token=');
  });
});

describe('ZoroTV parsers and matching', () => {
  test('parses search links, numbered episodes, and Sub/Dub server buttons', () => {
    const searchHtml = `<a href="https://zorotv.com.in/anime/one-piece/" title="One Piece">One Piece</a>`;
    expect(parseZoroSearchResults(searchHtml)[0].slug).toBe('one-piece');

    const seriesHtml = `
      <a href="https://zorotv.com.in/one-piece-episode-2/" class="item ep-item " data-number="2" data-id="2"><div>2</div></a>
      <a href="https://zorotv.com.in/one-piece-episode-1/" class="item ep-item " data-number="1" data-id="1"><div>1</div></a>
    `;
    expect(parseZoroEpisodeList(seriesHtml).map((e) => e.number)).toEqual([1, 2]);

    const subHash = Buffer.from('<iframe src="https://gogoanime.com.by/streaming.php?ep=2142&type=sub"></iframe>').toString('base64');
    const dubHash = Buffer.from('<iframe src="https://gogoanime.com.by/streaming.php?ep=2142&type=dub"></iframe>').toString('base64');
    const epHtml = `
      <a class="wn-btn active" data-hash="${subHash}">HD-SUB</a>
      <a class="wn-btn" data-hash="${dubHash}">HD-DUB</a>
    `;
    expect(parseZoroEpisodeServers(epHtml).map((s) => s.type)).toEqual(['sub', 'dub']);
  });

  test('scores TV main series above movies and matches Hindi posts by title', () => {
    const movieScore = scoreZoroSearchCandidate('Naruto Movie: Ninja Clash', 'naruto-movie', ['Naruto'], 'TV');
    const tvScore = scoreZoroSearchCandidate('Naruto', 'naruto', ['Naruto'], 'TV');
    expect(tvScore).toBeGreaterThan(movieScore);
    expect(matchHindiAnimePost('Solo Leveling (Season 2) WEB-DL [Hindi (ORG 2.0) & English]', ['Solo Leveling'])).toBe(true);
    expect(matchHindiAnimePost('ONE PIECE (Season 1) WEB-DL [Hindi(ORG 5.1) + English] Netflix Series', ['ONE PIECE'])).toBe(false);
    expect(matchHindiAnimePost('ONE PIECE', ['ONE PIECE'], { expectedYear: 1999, candidateYear: '2023' })).toBe(false);
    expect(matchHindiAnimePost('One Piece', ['ONE PIECE'], { expectedYear: 1999, candidateYear: '1999' })).toBe(true);
    expect(matchHindiAnimePost('Solo Leveling (2025) Season 2', ['Solo Leveling'], { expectedYear: 2024 })).toBe(true);
    expect(matchHindiAnimePost('Random Show (2024) Hindi', ['Solo Leveling'])).toBe(false);
  });
});

describe('Anime arcs and HLS download guard', () => {
  test('groups One Piece episodes into TMDB-poster arcs with filler tags', () => {
    const entry = getAnimeArcsEntry(21);
    expect(entry).not.toBeNull();
    expect(entry!.arcs.length).toBeGreaterThanOrEqual(10);
    expect(entry!.arcs[0].posterUrl).toContain('https://image.tmdb.org/t/p/w500/');
    const seasons = buildAnimeSeasons([1, 45, 54, 62], entry);
    expect(seasons.length).toBe(2);
    expect(seasons[0].label).toContain('East Blue');
    expect(seasons[0].episodes.find((e) => e.number === 54)?.fillerType).toBe('filler');
    expect(seasons[0].episodes.find((e) => e.number === 45)?.fillerType).toBe('mixed');
    expect(seasons[1].episodes[0].number).toBe(62);
  });

  test('groups Attack on Titan seasons into named arcs with artwork', () => {
    const s1 = getAnimeArcsEntry(16498);
    expect(s1).not.toBeNull();
    expect(s1!.arcs.map((a) => a.name)).toEqual([
      'Fall of Shiganshina & Training',
      'Battle of Trost',
      'Female Titan',
    ]);
    const s1Seasons = buildAnimeSeasons(Array.from({ length: 25 }, (_, i) => i + 1), s1);
    expect(s1Seasons).toHaveLength(3);
    expect(s1Seasons[2].episodes[0].number).toBe(14);
    expect(s1Seasons[2].episodes.at(-1)!.number).toBe(25);

    const s4p1 = getAnimeArcsEntry(110277);
    expect(s4p1!.arcs.map((a) => a.name)).toEqual(['Marley', 'War for Paradis']);
    expect(s4p1!.showPosterUrl).toContain('anilist.co');
  });

  test('chunks unlisted long-runners into 50-episode blocks and blocks HLS downloads', () => {
    const seasons = buildAnimeSeasons(Array.from({ length: 120 }, (_, i) => i + 1), null, 'https://img/p.jpg');
    expect(seasons.map((s) => s.label)).toEqual(['Ep 1–50', 'Ep 51–100', 'Ep 101–120']);
    expect(isHlsStream('https://cdn.example/master.m3u8?t=sub')).toBe(true);
    expect(isValidVideoDownload(200, { 'content-type': 'application/vnd.apple.mpegurl' }, 500_000)).toBe(false);
  });
});

test('Captain Tsubasa variants cannot replace each other', () => {
  expect(scoreZoroSearchCandidate('Shin Captain Tsubasa', 'shin-captain-tsubasa', ['Captain Tsubasa J'], 'TV')).toBeLessThan(40);
  expect(scoreZoroSearchCandidate('Captain Tsubasa (2001)', 'captain-tsubasa-2001', ['Captain Tsubasa (2018)'], 'TV')).toBeLessThan(40);
  expect(scoreZoroSearchCandidate('Captain Tsubasa (2018) Special', 'captain-tsubasa-2018-special', ['Captain Tsubasa (2018)'], 'TV')).toBeLessThan(40);
});

test('finished AniList episode lists survive partial provider availability', async () => {
  const { ZorotvProvider } = await import('@cinebox/core/providers/zorotv/client');
  const original = globalThis.fetch;
  let searches = 0;
  globalThis.fetch = (async (input: string) => {
    if (input.includes('anilist.co')) return Response.json({ data: { Media: {
      relations: { edges: [{ relationType: 'SEQUEL', node: {
        id: 9999992, format: 'TV', title: { english: 'Fixture sequel' },
      } }] },
      id: 9999991, title: { english: 'Fixture', romaji: 'Fixture' }, episodes: 52, status: 'FINISHED', format: 'TV',
    } } });
    if (input.includes('?s=')) searches++;
    return new Response(input.includes('?s=') ? '<a href="/anime/fixture-abc/">Fixture ABC</a>' :
      '<a href="https://zorotv.com.in/fixture-abc-episode-1/">1</a>');
  }) as typeof fetch;
  try {
    const details = await new ZorotvProvider().details('al:9999991');
    expect(details.seasons?.flatMap(s => s.episodes)).toHaveLength(52);
    expect(details.sequel?.id.value).toBe('al:9999992');
    expect(searches).toBeLessThanOrEqual(1);
  } finally {
    globalThis.fetch = original;
  }
});

test('Captain Tsubasa bilingual episodes separate Junior Youth from the 2018 series', async () => {
  const { ZorotvProvider } = await import('@cinebox/core/providers/zorotv/client');
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string, options: RequestInit) => {
    if (!input.includes('anilist.co')) return new Response('');
    const id = JSON.parse(String(options.body)).variables.id;
    return Response.json({ data: { Media: { id, format: 'TV', seasonYear: id === 100745 ? 2018 : 2023,
      title: { english: id === 100745 ? 'Captain Tsubasa (2018)' : 'Captain Tsubasa: Junior Youth Arc' } } } });
  }) as typeof fetch;
  const files = ['Captain.Tsubasa.', 'Captain.Tsubasa.Season.2.Jr.Youth.Arc.'];
  const source = Object.assign(new ZorotvProvider(), {
    id: 'fourkhdhub' as const,
    search: async (query: string) => query === 'Captain Tsubasa' ?
      [{ title: query, year: '2018', id: { value: 'tsubasa' } }] : [],
    releases: async (_id: string, season: number, episode: number) => season === 1 ? files.map(prefix => ({
      filename: prefix + 'S01E' + episode + '.Hindi.DDP2.0-Japanese.DDP2.0.mkv', season, episode,
    })) : [],
  });
  try {
    const anime = new ZorotvProvider(() => [source]);
    const first = await anime.releases('al:100745', 2, 52);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ season: 2, episode: 52, audioLanguage: 'Hindi + Japanese' });
    expect(first[0].filename).toStartWith('Captain.Tsubasa.S01E52');
    const sequel = await anime.releases('al:163024', 1, 1);
    expect(sequel).toHaveLength(1);
    expect(sequel[0].filename).toContain('Jr.Youth.Arc');
  } finally {
    globalThis.fetch = original;
  }
});
