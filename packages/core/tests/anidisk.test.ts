import { expect, test } from 'bun:test';
import { aniDiskServers, parseAniDiskServers, validEmbed } from '../src/providers/deadtoons/anidisk';

const servers: ReturnType<typeof parseAniDiskServers> = [
  { name: 'EarnVids', link_server_id: 42 },
  { name: 'Hydrax', link_server_id: 79 },
];

test('reads escaped AniDisk player data and ignores unsupported or invalid entries', () => {
  const payload = { servers: [...servers, servers[0], { name: 'Other', link_server_id: 8 }, { name: 'Hydrax', link_server_id: -2 }] };
  expect(parseAniDiskServers(JSON.stringify(JSON.stringify(payload)))).toEqual(servers);
  expect(parseAniDiskServers('missing')).toEqual([]);
  expect(parseAniDiskServers('{"servers":[bad]}')).toEqual([]);
});

test('only exact embed URLs are valid for the selected host', () => {
  expect(validEmbed('EarnVids', 'https://morencius.com/embed/abc')).toBe(true);
  expect(validEmbed('Hydrax', 'https://player.abyssplayer.com/abc')).toBe(true);
  for (const url of ['https://player.abyssplayer.com.evil.test/abc', 'javascript:alert(1)',
    'https://morencius.com/embed/abc', 'https://player.abyssplayer.com/abc?next=evil']) {
    expect(validEmbed('Hydrax', url)).toBe(false);
  }
});

test('an expired EarnVids file does not suppress Hydrax', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string) => {
    if (input.includes('anidisk.org')) return Response.json({ servers });
    if (input.includes('/resolve')) return Response.json({ embed_url: input.includes('/42/')
      ? 'https://morencius.com/embed/abc' : 'https://player.abyssplayer.com/xyz' });
    return new Response(input.includes('morencius') ? 'File is no longer available as it expired or has been deleted.' : '<html>Player</html>');
  }) as typeof fetch;
  try {
    expect(await aniDiskServers('https://anidisk.org/watch/test/1/1')).toEqual([
      { name: 'EarnVids', url: null }, { name: 'Hydrax', url: 'https://player.abyssplayer.com/xyz' },
    ]);
  } finally {
    globalThis.fetch = original;
  }
});
