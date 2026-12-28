export const MUSIC_ENABLED = false;

export const radioModes = ['Balanced', 'Familiar', 'Discover'] as const;
export type RadioMode = typeof radioModes[number];
export type Song = {
  id: string;
  title: string;
  artist: string;
  provider?: string;
  album?: string;
  tags?: string;
  duration?: number;
};
export type Taste = Record<string, { liked?: boolean; credit?: number; at?: number }>;

export function songFromName(id: string): Song {
  const name = id.replace(/\.[^.]+$/, '');
  const split = name.indexOf(' - ');
  return split > 0
    ? { id, artist: name.slice(0, split), title: name.slice(split + 3) }
    : { id, artist: '', title: name };
}

export function listenCredit(seconds: number, duration: number, skipped: boolean) {
  if (!(duration > 0) || !Number.isFinite(duration)) return 0;
  const fraction = seconds / duration;
  if (skipped && seconds < 15 && fraction < 0.25) return -2;
  if (skipped && fraction < 0.5) return -0.5;
  return fraction >= 0.8 ? 2 : seconds >= 30 || fraction >= 0.5 ? 1 : 0;
}

const day = 86_400_000;
function decayed(taste: Taste, id: string, now: number) {
  const { at = 0, credit = 0 } = taste[id] ?? {};
  const age = Math.max(0, now - at) / day;
  return age >= 90 ? 0 : credit * 2 ** (-age / 30);
}

export function recordListen(taste: Taste, id: string, credit: number, now = Date.now()): Taste {
  if (!credit) return taste;
  const total = Math.max(-6, Math.min(6, decayed(taste, id, now) + credit));
  return { ...taste, [id]: { ...taste[id], at: now, credit: total } };
}

// The first recent ID is the current song. A small library may repeat after one full pass.
export function musicQueue(songs: Song[], taste: Taste, mode: RadioMode, recent: string[], now = Date.now()) {
  const albums = new Map<string, number>();
  const artists = new Map<string, number>();
  const weights = new Map<string, number>();
  for (const song of songs) {
    const { id, artist } = song;
    const weight = decayed(taste, id, now) + (taste[id]?.liked ? 5 : 0);
    weights.set(id, weight);
    const album = song.album;
    if (album) albums.set(album, (albums.get(album) ?? 0) + weight);
    if (artist) artists.set(artist, (artists.get(artist) ?? 0) + (weight < 0 ? weight / 8 : weight));
  }
  const excluded = new Set(recent.slice(0, Math.min(20, Math.max(1, songs.length - 1))));
  const seed = songs.find(song => song.id === recent[0]);
  const ranked = songs.filter(song => !excluded.has(song.id)).map(song => {
    const weight = weights.get(song.id) ?? 0;
    const { liked, at } = taste[song.id] ?? {};
    const known = liked || (at !== undefined && now - at < 90 * day);
    const novelty = mode === 'Discover' ? 8 : mode === 'Familiar' ? -2 : 0.4;
    const affinity = Math.min(3, (artists.get(song.artist) ?? 0) / 2);
    const session = song.artist && seed?.artist === song.artist && (weights.get(seed.id) ?? 0) >= 0 ? 1 : 0;
    const albumFit = song.album ? Math.max(-2, Math.min(2, (albums.get(song.album) ?? 0) / 3)) : 0;
    return { song, score: weight + affinity + albumFit + session + (known ? 0 : novelty) };
  });
  const result = ranked.sort((a, b) => b.score - a.score).map(row => row.song);
  // Keep one artist from taking over the first page when a whole album has equal scores.
  for (let i = 1; i < Math.min(20, result.length); i++) {
    const previous = new Set(result.slice(Math.max(0, i - 3), i).map(song => song.artist));
    if (!result[i].artist || !previous.has(result[i].artist)) continue;
    const next = result.findIndex((song, j) => j > i && !previous.has(song.artist));
    if (next < 0) break;
    result.splice(i, 0, ...result.splice(next, 1));
  }
  return result;
}
