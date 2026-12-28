import albums from './musicCatalog.json';
import type { Song } from './music';

// Only metadata is bundled. Each entry comes from a CC0 album on archive.org/metadata/{identifier}
// or a CC0 file in Wikimedia Commons' Open Goldberg Variations by Kimiko Ishizaka category.
export const onlineSongs: Song[] = albums.flatMap(({ archive, artist, album, tags, tracks }) =>
  tracks.map(([path, title, seconds]) => ({
    id: archive ? `https://archive.org/download/${archive}/${encodeURIComponent(path)}`
      : `https://upload.wikimedia.org/wikipedia/commons/${path}`,
    artist, album, tags, title: String(title), duration: Number(seconds),
    provider: archive ? 'Internet Archive' : 'Wikimedia Commons',
  }))
);

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[-_]/g, '');
}

export function searchSongs(songs: Song[], query: string) {
  const words = normalize(query.trim()).split(/\s+/);
  return songs.filter(song => {
    const text = normalize([song.title, song.artist, song.album, song.tags].join(' '));
    return words.every(word => text.includes(word));
  });
}

export function songLength(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
