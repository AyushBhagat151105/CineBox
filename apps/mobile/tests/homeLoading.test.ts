import { expect, test } from 'bun:test';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { aggregator } from '@cinebox/core/providers/aggregator';
import { HDHub4uProvider } from '@cinebox/core/providers/hdhub4u/client';
import { clearHomeCuratedFeedsCache, fetchHomeCuratedFeeds } from '../src/services/recommendations';
import type { CatalogItem, MediaDetails } from '../src/types';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const gateway = JSON.stringify({ c: Buffer.from('https://hdhub4u.eco/').toString('base64') });

test('publishes ready Home feeds to concurrent callers while optional feeds wait', async () => {
  const originalFetch = globalThis.fetch;
  const originalBrowse = aggregator.browseCategory;
  const originalRead = AsyncStorage.getItem;
  const originalWrite = AsyncStorage.setItem;
  const native = globalThis as Record<string, unknown>;
  const originalNative = native.__cineBoxNativePlayer;
  const imdb = deferred<Response>();
  const gujarati = deferred<CatalogItem[]>();
  const latest: CatalogItem = {
    id: { provider: 'hdhub4u', value: 'https://hdhub4u.eco/ready/' },
    title: 'Ready Movie',
    mediaType: 'movie',
    availableProviders: ['hdhub4u'],
  };
  let coreCatalogs = 0;
  let persisted = 0;
  clearHomeCuratedFeedsCache();
  try {
    native.__cineBoxNativePlayer = { fetchText: async () => gateway };
    AsyncStorage.getItem = async () => null;
    AsyncStorage.setItem = async () => {
      persisted += 1;
    };
    aggregator.browseCategory = async (category) => {
      if (category === 'gujarati') return gujarati.promise;
      return category === 'all' ? [latest] : [];
    };
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('imdbRating.json')) return (await imdb.promise).clone();
      coreCatalogs += 1;
      return Response.json({ metas: [] });
    }) as typeof fetch;

    const initial = deferred<string[]>();
    const joined = deferred<string[]>();
    const first = fetchHomeCuratedFeeds(false, undefined, (feeds) => {
      initial.resolve(feeds.latestReleases.map((item) => item.title));
    });
    const second = fetchHomeCuratedFeeds(true, undefined, (feeds) => {
      joined.resolve(feeds.latestReleases.map((item) => item.title));
    });

    const ready = await Promise.race([
      Promise.all([initial.promise, joined.promise]),
      Bun.sleep(500).then(() => null),
    ]);
    expect(ready).toEqual([['Ready Movie'], ['Ready Movie']]);
    expect(persisted).toBe(0);
    expect(coreCatalogs).toBe(5);
    let replayed: string[] | undefined;
    const late = fetchHomeCuratedFeeds(false, undefined, (feeds) => {
      replayed = feeds.latestReleases.map((item) => item.title);
    });
    expect(replayed).toEqual(['Ready Movie']);
    imdb.resolve(new Response(null, { status: 503 }));
    gujarati.resolve([{
      ...latest,
      id: { provider: 'dudefilms', value: 'https://dudefilms.tours/gujarati/' },
      title: 'Gujarati Movie',
      availableProviders: ['dudefilms'],
    }]);
    const [final, shared, lateResult] = await Promise.all([first, second, late]);
    expect(final).toBe(shared);
    expect(final).toBe(lateResult);
    expect(final.gujaratiMovies.map((item) => item.title)).toEqual(['Gujarati Movie']);
    expect(await fetchHomeCuratedFeeds()).toBe(final);
    expect(persisted).toBe(1);
  } finally {
    imdb.resolve(Response.json({ metas: [] }));
    gujarati.resolve([]);
    await Bun.sleep(0);
    clearHomeCuratedFeedsCache();
    aggregator.browseCategory = originalBrowse;
    AsyncStorage.getItem = originalRead;
    AsyncStorage.setItem = originalWrite;
    globalThis.fetch = originalFetch;
    native.__cineBoxNativePlayer = originalNative;
  }
});

test('publishes provider details and releases before Cinemeta metadata', async () => {
  const native = globalThis as Record<string, unknown>;
  const originalNative = native.__cineBoxNativePlayer;
  const lookup = deferred<string>();
  const initial = deferred<MediaDetails>();
  let providerRequests = 0;
  native.__cineBoxNativePlayer = {
    fetchText: async (url: string) => {
      if (url.includes('cinemeta')) return lookup.promise;
      if (url.includes('jsdelivr')) return gateway;
      providerRequests += 1;
      return `<html><body><h1>Ready (2026) DS4K</h1>
        <div class="entry-content">
          <a href="https://www.imdb.com/title/tt1234567/">IMDb</a>
          <h3>DS4K 2160p [4.2 GB]</h3>
          <p><a href="https://hubcloud.one/drive/ready">Instant Download</a></p>
        </div></body></html>`;
    },
  };
  try {
    const provider = new HDHub4uProvider();
    const url = 'https://hdhub4u.eco/ready-2026-ds4k/';
    const final = provider.details(url, initial.resolve);
    const releases = provider.releases(url);
    const ready = await Promise.race([
      Promise.all([initial.promise, releases]),
      Bun.sleep(500).then(() => null),
    ]);
    expect(ready?.[0].mediaType).toBe('movie');
    expect(ready?.[1]).toHaveLength(1);
    expect(providerRequests).toBe(1);
    lookup.resolve(JSON.stringify({ meta: { imdbRating: '7.3' } }));
    expect((await final).imdbRating).toBe('7.3');
  } finally {
    lookup.resolve('{}');
    await Bun.sleep(0);
    native.__cineBoxNativePlayer = originalNative;
  }
});
