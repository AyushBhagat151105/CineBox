import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, net } from 'electron';
import { aggregator } from '@cinebox/core/providers';
import type { CatalogItem, Release, PlaybackSource } from '@cinebox/core/types';
import { isHlsStream } from '@cinebox/core/utils/media';
import { episodeNumber, targets, type Category, type Card, type Source } from './catalog';

export function keyFor(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function card(item: CatalogItem): Card {
  const { title, posterUrl, backdropUrl, year, mediaType, description } = item;
  return { key: keyFor(item.id.provider + ':' + item.id.value), title, posterUrl, backdropUrl, year, mediaType, description };
}

export function library() {
  const path = join(app.getPath('userData'), 'recent.json');
  let recent: CatalogItem[] = [];
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (Array.isArray(data)) recent = data.filter(item => item?.id?.value && item.title).slice(0, 30);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Could not read recent titles');
  }
  const catalog = new Map(recent.map(item => [card(item).key, item]));
  const choices = new Map<string, { item: CatalogItem; release: Release }>();
  let current: PlaybackSource | undefined;
  function lookup(key: string) {
    const item = catalog.get(key);
    if (!item) throw Error('Unknown title');
    return item;
  }
  return {
    recent: () => recent.map(card),
    async browse(category: Category, query: string) {
      if (!['all', 'movies', 'series', 'anime'].includes(category) || typeof query !== 'string' || query.length > 150) {
        throw Error('Invalid search');
      }
      const items = query.trim() ? await aggregator.searchAll(query.trim()) : await aggregator.browseCategory(category);
      return items.slice(0, 60).map(item => {
        const result = card(item);
        catalog.set(result.key, item);
        return result;
      });
    },
    async details(key: string) {
      const { id } = lookup(key);
      return aggregator.getProvider(id.provider)!.details(id.value);
    },
    async releases(key: string, season: number, episode: number) {
      const item = lookup(key);
      const rows = await aggregator.getAllReleases(targets(item), episodeNumber(season), episodeNumber(episode));
      return rows.slice(0, 60).map(release => {
        const id = randomUUID();
        choices.set(id, { item, release });
        if (choices.size > 300) choices.delete(choices.keys().next().value!);
        const label = [release.quality, release.audioLanguage, release.size, release.releaseName || release.filename]
          .filter(Boolean).join(' · ');
        return { id, label };
      });
    },
    async play(id: string): Promise<Source> {
      const choice = choices.get(id);
      if (!choice) throw Error('Reload sources');
      const { item, release } = choice;
      const source = await aggregator.resolveWithFallback([release]);
      if (!/^https?:$/.test(new URL(source.url).protocol)) throw Error('Unsupported stream protocol');
      const key = card(item).key;
      recent = [item, ...recent.filter(row => card(row).key !== key)].slice(0, 30);
      writeFileSync(path + '.tmp', JSON.stringify(recent), { mode: 0o600 });
      renameSync(path + '.tmp', path);
      current = source;
      const hls = release.streamType === 'hls' || isHlsStream(source.url);
      return {
        key, title: item.title, hls,
        url: hls ? source.url : 'cinebox://app/stream?v=' + randomUUID(),
        subtitles: source.subtitles?.filter(track => track.url && /^https:\/\//.test(track.url))
          .map(track => ({ name: track.name, url: track.url! })),
      };
    },
    async stream(request: Request) {
      if (!current) return new Response(null, { status: 404 });
      const headers = new Headers(current.headers);
      const range = request.headers.get('range');
      if (range) headers.set('range', range);
      return net.fetch(current.url, { headers, signal: request.signal, credentials: 'omit' });
    },
  };
}
