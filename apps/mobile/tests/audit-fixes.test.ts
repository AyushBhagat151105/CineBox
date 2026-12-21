import AsyncStorage from '@react-native-async-storage/async-storage';
import { describe, expect, it } from 'bun:test';
import { AggregatorService, mergeDuplicateReleases } from '@cinebox/core/providers/aggregator';
import { FourKHdHubProvider } from '@cinebox/core/providers/fourkhdhub/client';
import { HDHub4uProvider } from '@cinebox/core/providers/hdhub4u/client';
import {
  isDualAudioRelease,
  parseReleaseTags,
  parseSizeBytes,
} from '@cinebox/core/utils/releaseTags';
import { useAppStore } from '../src/store/useAppStore';
import type { CatalogItem, Release } from '../src/types';

describe('Audit Fixes — Tag Parsing, Dedupe & Merging', () => {
  it('avoids false Dolby Vision, HDR, and 720p matches on substrings and 10-bit SDR', () => {
    const dvd = parseReleaseTags('Adventure.2025.DVDRip.x264.700MB.mkv');
    expect(dvd.isDoVi).toBe(false);
    expect(dvd.isHdr).toBe(false);

    const hdrip = parseReleaseTags('Movie.2025.HDRip.HDTC.1.2GB.mkv');
    expect(hdrip.isHdr).toBe(false);
    expect(hdrip.resolution).not.toBe('720p');

    const tenBitSdr = parseReleaseTags('Interstellar.2014.1080p.10bit.HEVC.4GB.mkv');
    expect(tenBitSdr.is10Bit).toBe(true);
    expect(tenBitSdr.isHdr).toBe(false);
    expect(tenBitSdr.isDoVi).toBe(false);

    const uhd1080 = parseReleaseTags('Interstellar (2014) IMAX 1080p UHD BluRay DV HDR 10bit HEVC');
    expect(uhd1080.resolution).toBe('1080p');
    expect(uhd1080.isDoVi).toBe(true);
    expect(uhd1080.isHdr).toBe(true);

    const webSpace = parseReleaseTags('Show.2026.1080p.WEB DL.HEVC.mkv');
    expect(webSpace.edition).toBe('WEB-DL');
  });

  it('detects Dual Audio strictly and parses sizeBytes accurately', () => {
    expect(isDualAudioRelease('Movie 1080p Hindi', 'Hindi')).toBe(false);
    expect(isDualAudioRelease('Movie 1080p Dual Audio Hindi English')).toBe(true);
    expect(isDualAudioRelease('Movie 1080p', 'Hindi · Eng')).toBe(true);

    expect(parseSizeBytes('2.5 GB')).toBe(Math.round(2.5 * 1024 ** 3));
    expect(parseSizeBytes('950MB')).toBe(Math.round(950 * 1024 ** 2));
    expect(parseSizeBytes('invalid')).toBeUndefined();
  });

  it('merges noisy HDHub4u and clean 4KHDHub catalog titles while preserving providerIds', () => {
    const agg = new AggregatorService();
    const hdhubItem: CatalogItem = {
      id: { provider: 'hdhub4u', value: 'https://hdhub4u.cl/interstellar-2014/' },
      title: 'Interstellar (2014) iMAX BluRay [Hindi (ORG 5.1) + English] 4K 1080p Dual Audio | Full Movie',
      mediaType: 'movie',
      year: '2014',
      availableProviders: ['hdhub4u'],
    };
    const fourkItem: CatalogItem = {
      id: { provider: 'fourkhdhub', value: 'https://4khdhub.one/interstellar-movie-458/' },
      title: 'Interstellar',
      mediaType: 'movie',
      year: '2014',
      availableProviders: ['fourkhdhub'],
    };

    const deduped = agg.deduplicateCatalog([hdhubItem, fourkItem]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].title).toBe('Interstellar');
    expect(deduped[0].providerIds).toEqual({
      hdhub4u: 'https://hdhub4u.cl/interstellar-2014/',
      fourkhdhub: 'https://4khdhub.one/interstellar-movie-458/',
    });
  });

  it('keeps distinct HDR/DV and Atmos/DDP prints separate while pooling normalized duplicate mirrors', () => {
    const sdr: Release = {
      provider: 'hdhub4u',
      filename: 'Movie.2026.2160p.WEB-DL.HEVC.8.3GB.mkv',
      quality: '4K UHD',
      resolution: 2160,
      size: '8.3GB',
      mirrors: [{ label: 'M1', resolverUrl: 'https://HUBCLOUD.ONE/drive/a1/' }],
    };
    const sdrDup: Release = {
      provider: 'fourkhdhub',
      filename: 'Movie.2026.2160p.WEB-DL.HEVC.8.3GB.mkv',
      quality: '4K UHD',
      resolution: 2160,
      size: '8.3 GB',
      mirrors: [
        { label: 'M1', resolverUrl: 'https://hubcloud.one/drive/a1' },
        { label: 'M2', resolverUrl: 'https://hubcloud.one/drive/a2' },
      ],
    };
    const dv: Release = {
      provider: 'fourkhdhub',
      filename: 'Movie.2026.2160p.WEB-DL.DV.HDR.HEVC.8.3GB.mkv',
      quality: '4K UHD',
      resolution: 2160,
      size: '8.3GB',
      mirrors: [{ label: 'M3', resolverUrl: 'https://hubcloud.one/drive/dv1' }],
    };

    const merged = mergeDuplicateReleases([sdr, sdrDup, dv]);
    expect(merged).toHaveLength(2);
    expect(merged[0].mirrors).toHaveLength(2);
    expect(merged[1].mirrors[0].resolverUrl).toBe('https://hubcloud.one/drive/dv1');
  });

  it('dedupes repeated HDHub4u link labels, populates sizeBytes, and classifies 1080p UHD as 1080p on 4KHDHub', async () => {
    const g = globalThis as Record<string, unknown>;
    const origFetch = globalThis.fetch;
    const origNative = g.__cineBoxNativePlayer;
    g.__cineBoxNativePlayer = undefined;

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('cdn.jsdelivr.net')) {
          return new Response(JSON.stringify({ c: Buffer.from('https://hdhub4u.eco/').toString('base64') }), { status: 200 });
        }
        if (u.includes('hdhub4u.') && u.includes('/interstellar/')) {
          return new Response(
            `<html><body><h1>Interstellar (2014) Complete</h1><div class="entry-content">
              <p><a href="https://hubcloud.one/drive/hevc4">1080p 10bit HEVC [4GB]</a></p>
              <p><a href="https://hubcloud.one/drive/watch1">WATCH ONLiNE</a></p>
            </div></body></html>`,
            { status: 200 }
          );
        }
        if (u.includes('4khdhub.one/interstellar')) {
          return new Response(
            `<html><body><h1>Interstellar</h1>
              <div class="download-item">
                <div class="file-title">Interstellar (2014) IMAX 1080p UHD BluRay DV HDR 10bit HEVC</div>
                <span class="badge-size">24.75 GB</span>
                <a href="https://hubcloud.one/drive/uhd1080">Mirror</a>
              </div>
            </body></html>`,
            { status: 200 }
          );
        }
        return new Response('', { status: 404 });
      }) as unknown as typeof fetch;

      const hdhubRels = await new HDHub4uProvider().releases('https://hdhub4u.eco/interstellar/');
      expect(hdhubRels).toHaveLength(2);
      expect(hdhubRels[0].releaseName).toBe('1080p 10bit HEVC [4GB]');
      expect(hdhubRels[0].sizeBytes).toBe(4 * 1024 ** 3);
      expect(hdhubRels[1].releaseName).toBeUndefined();

      const fourkRels = await new FourKHdHubProvider().releases('https://4khdhub.one/interstellar/');
      expect(fourkRels).toHaveLength(1);
      expect(fourkRels[0].resolution).toBe(1080);
      expect(fourkRels[0].quality).toBe('1080p FHD');
      expect(fourkRels[0].sizeBytes).toBeGreaterThan(24 * 1024 ** 3);
    } finally {
      globalThis.fetch = origFetch;
      g.__cineBoxNativePlayer = origNative;
    }
  });

  it('scopes favorites and watch history by provider when provided', async () => {
    const orig = useAppStore.getState();
    const originalWrite = AsyncStorage.setItem;
    AsyncStorage.setItem = async () => {};
    useAppStore.setState({ favorites: [], watchHistory: [] });
    try {
      await useAppStore.getState().toggleFavorite({
        mediaId: 'same-id',
        provider: 'hdhub4u',
        title: 'Title A',
        mediaType: 'movie',
      });
      expect(useAppStore.getState().isFavorite('same-id', 'hdhub4u')).toBe(true);
      expect(useAppStore.getState().isFavorite('same-id', 'fourkhdhub')).toBe(false);
      expect(useAppStore.getState().isFavorite('same-id')).toBe(true);
    } finally {
      AsyncStorage.setItem = originalWrite;
      useAppStore.setState({ favorites: orig.favorites, watchHistory: orig.watchHistory });
    }
  });
});
