import { fetchHtmlText } from '../hdhub4u/resolver';

type ServerName = 'EarnVids' | 'Hydrax';
type Listing = { name: ServerName; link_server_id: number };
export type AniDiskServer = { name: ServerName; url: string | null };

export function parseAniDiskServers(html: string): Listing[] {
  const data = html.replace(/\\"/g, '"').match(/"servers"\s*:\s*(\[[^\]]*\])/);
  if (!data) return [];
  const servers = new Map<ServerName, Listing>();
  try {
    for (const row of JSON.parse(data[1])) {
      const name = row?.name;
      const id = row?.link_server_id;
      if ((name === 'EarnVids' || name === 'Hydrax') && Number.isSafeInteger(id) && id > 0) {
        servers.set(name, { name, link_server_id: id });
      }
    }
  } catch {
    return [];
  }
  return [...servers.values()];
}

export function validEmbed(name: ServerName, url: unknown): url is string {
  if (typeof url !== 'string') return false;
  return name === 'EarnVids'
    ? /^https:\/\/morencius\.com\/embed\/[\w-]+$/.test(url)
    : /^https:\/\/player\.abyssplayer\.com\/[\w-]+$/.test(url);
}

export async function aniDiskServers(watch: string): Promise<AniDiskServer[]> {
  if (!/^https:\/\/anidisk\.org\/watch\/[\w-]+\/\d+\/\d+\/?$/.test(watch)) return [];
  const entries = parseAniDiskServers(await fetchHtmlText(watch, 8000));
  return Promise.all(entries.map(async ({ name, link_server_id }) => {
    try {
      const endpoint = `https://api.deadbase.host/api/v1/public/watch/${link_server_id}/resolve`;
      const { embed_url } = JSON.parse(await fetchHtmlText(endpoint, 8000));
      if (validEmbed(name, embed_url)) {
        const page = await fetchHtmlText(embed_url, 8000);
        if (!/file is no longer available|file not found|file has been deleted/i.test(page)) {
          return { name, url: embed_url };
        }
      }
    } catch {
      // The other server and the original watch page remain independent fallbacks.
    }
    return { name, url: null };
  }));
}
