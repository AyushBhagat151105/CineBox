import { expect, test } from 'bun:test';
import { makeLink, readLink, sourceKey } from '../src/utils/sharing';
import { rankSearch, matchesIntent, searchTerms } from '../src/utils/search';
import type { CatalogItem, Release } from '../src/types/models';

const item = (title: string, year?: string): CatalogItem => ({
  title, year, mediaType: 'series', id: { provider: 'zorotv', value: 'al:100745' }, availableProviders: ['zorotv'],
});
test('rank full title matches first, reject unrelated hits and distinguish remakes and seasons', () => {
  const hits = [item('Captain America'), item('Shin Captain Tsubasa'), item('Captain Tsubasa', '1983'), item('Captain Tsubasa', '2018')];
  expect(rankSearch(hits, 'captain tsubasa')).toEqual([hits[2], hits[3], hits[1]]);
  expect(rankSearch(hits, 'Captain Tsubasa (2018)')).toEqual([hits[3]]);
  const shows = [item('Panchayat (Season 3)'), item('Panchayat (Season 4) WEB-DL Hindi')];
  expect(rankSearch(shows, 'Panchayat S04')).toEqual([shows[1]]);
  expect(searchTerms('Panchayat S04')).toBe('Panchayat');
  expect(searchTerms('1917')).toBe('1917');
  expect(matchesIntent({ ...hits[0], availableProviders: ['dudefilms'] }, 'gujarati')).toBe(false);
  expect(matchesIntent(shows[1], 'hindi')).toBe(true);
});

test('share links preserve exact episode and release without leaking mirror URLs', async () => {
  const release: Release = { provider: 'fourkhdhub', filename: 'Tsubasa E52.mkv', quality: '1080p',
    season: 2, episode: 52, resolution: 1080, mirrors: [{ label: 'test', resolverUrl: 'https://example.org/?token=secret' }] };
  const link = makeLink(item('Captain Tsubasa').id, release);
  expect(link).not.toContain('secret');
  expect(await readLink(link)).toEqual({ id: item('').id, season: 2, episode: 52, source: sourceKey(release) });
  expect(sourceKey({ ...release, quality: '720p' })).not.toBe(sourceKey(release));
  expect(sourceKey({ ...release, mirrors: [] })).toBe(sourceKey(release));
  const page = { provider: 'fourkhdhub' as const, value: 'https://4khdhub.one/series/example/' };
  expect((await readLink(makeLink(page)))?.id).toEqual(page);
  expect(await readLink('cinebox://share?ref=fourkhdhub.https://evil.test')).toBeNull();
  expect(await readLink('cinebox://share?ref=zorotv.100745.1.2.hydrax')).toMatchObject({ episode: 2, source: 'hydrax' });
  expect(await readLink('cinebox://share?ref=zorotv.100745.1.-1.hydrax')).toBeNull();
});

test('website handoff accepts CineBox references only', async () => {
  const { appLink } = await import('../src/utils/shareRef');
  expect(makeLink(item('').id)).toBe('https://cine-box-aggregator.vercel.app/?share=zorotv.100745');
  expect(appLink('zorotv.100745')).toBe('cinebox://share?ref=zorotv.100745');
  expect(appLink('zorotv.100745&next=evil')).toBeNull();
  expect(appLink('javascript:alert(1)')).toBeNull();
  expect(appLink('zorotv.1.0.0.hydrax')).toBeNull();
});
