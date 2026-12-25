import { parse } from 'node-html-parser';
import { fetchAniListById, getPreferredAnimeTitle } from '../../services/anime';
import { fetchHtmlText } from '../hdhub4u/resolver';

const origin = 'https://deadtoons.sbs';
const normalize = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function findDeadToonsPost(html: string, title: string, year: number, season: number) {
  const matches = new Set<string>();
  for (const anchor of parse(html).querySelectorAll('a[href^="/posts/"]')) {
    const path = anchor.getAttribute('href')!;
    const match = anchor.text.trim().match(/^(.+?)(?:\s+\((\d{4})\))?\s+Season\s+(\d+)(?:\s+\((\d{4})\))?/i);
    if (!match || !/^\/posts\/[a-z0-9-]+$/i.test(path)) continue;
    if (normalize(match[1]) === normalize(title) && Number(match[2] || match[4]) === year &&
        Number(match[3]) === season) matches.add(path);
  }
  return matches.size === 1 ? [...matches][0] : undefined;
}

export function parseWatchLinks(html: string, season: number) {
  const links = new Map<number, string>();
  for (const anchor of parse(html).querySelectorAll('a[href]')) {
    const href = anchor.getAttribute('href')!;
    const match = href.match(/^https:\/\/anidisk\.org\/watch\/[a-z0-9-]+\/(\d+)\/(\d+)\/?$/i);
    if (match && Number(match[1]) === season) links.set(Number(match[2]), href);
  }
  return links;
}

async function loadWatchLinks(id: number) {
  const media = await fetchAniListById(id);
  if (!media || media.format !== 'TV') return;
  // AniList names Junior Youth separately. DeadToons groups it under the 2018 remake.
  const edition = id === 163024 ? 'Captain Tsubasa (2018) Season 2' : getPreferredAnimeTitle(media);
  const parts = edition.match(/^(.+?)(?:\s+\((\d{4})\))?(?:\s+Season (\d+))?$/i);
  if (!parts || !normalize(parts[1])) return;
  const year = Number(parts[2] || media.seasonYear || media.startDate?.year);
  const season = Number(parts[3] || 1);
  const results = await fetchHtmlText(origin + '/search?q=' + encodeURIComponent(parts[1]), 8000);
  const path = findDeadToonsPost(results, parts[1], year, season);
  if (path) return parseWatchLinks(await fetchHtmlText(origin + path, 8000), season);
}

const cache = new Map<number, { expires: number; links: Map<number, string> }>();
const pending = new Map<number, Promise<Map<number, string> | undefined>>();

export async function deadToonsWatchUrl(mediaId: string, episode: number) {
  const id = Number(/^al:(\d+)$/.exec(mediaId)?.[1]);
  if (!id || !Number.isInteger(episode) || episode < 1) return;
  const cached = cache.get(id);
  if (cached && cached.expires > Date.now() && cached.links.has(episode)) return cached.links.get(episode);
  let request = pending.get(id);
  if (!request) {
    request = loadWatchLinks(id).finally(() => pending.delete(id));
    pending.set(id, request);
  }
  const links = await request;
  if (links?.size) {
    if (cache.size >= 25) cache.delete(cache.keys().next().value!);
    cache.set(id, { expires: Date.now() + 15 * 60_000, links });
  }
  return links?.get(episode);
}
