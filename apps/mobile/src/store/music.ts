import { onlineSongs } from '@cinebox/core/utils/onlineMusic';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File } from 'expo-file-system';
import { Alert } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { listenCredit, musicQueue, recordListen, songFromName, type RadioMode, type Song, type Taste } from '@cinebox/core/utils/music';
import { CineBoxPlayerNative } from '../../modules/cinebox-player/src';

type Music = {
  songs: Song[];
  taste: Taste;
  mode: RadioMode;
  recent: string[];
  next: string[];
  current?: Song;
  playing: boolean;
  pausedHistory: boolean;
};

export const useMusic = create<Music>()(persist((): Music => ({
  songs: [], taste: {}, mode: 'Balanced', recent: [], next: [], playing: false, pausedHistory: false,
}), {
  name: 'cinebox.music.v1',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: ({ songs, taste, mode, pausedHistory }) => ({ songs, taste, mode, pausedHistory }),
}));

export async function importMusic() {
  const selection = await File.pickFileAsync({ mimeTypes: 'audio/*', multipleFiles: true });
  if (selection.canceled) return;
  const added: Song[] = [];
  const ids = new Set(useMusic.getState().songs.map(song => song.id));
  for (const file of selection.result) {
    if (ids.has(file.uri)) continue;
    const tags = await CineBoxPlayerNative?.musicMetadata(file.uri).catch(() => null);
    const fallback = songFromName(tags?.name || file.name);
    added.push({ id: file.uri, title: tags?.title || fallback.title, artist: tags?.artist || fallback.artist });
    ids.add(file.uri);
  }
  useMusic.setState(state => ({ songs: [...state.songs, ...added] }));
}

let player: AudioPlayer | undefined;
let heard = 0;
let lastPosition = 0;
let automatic = false;

function finish(skipped: boolean) {
  const { current, taste, pausedHistory } = useMusic.getState();
  const old = player;
  player = undefined;
  if (!old || !current) return;
  const credit = pausedHistory ? 0 : listenCredit(heard, old.duration, skipped);
  old.pause();
  old.clearLockScreenControls();
  old.release();
  useMusic.setState({ current: undefined, playing: false,
    taste: recordListen(taste, current.id, automatic && credit > 0 ? credit / 2 : credit) });
}

export function stopMusic() {
  finish(false);
  useMusic.setState({ recent: [], next: [] });
}

export function advanceMusic(skipped = true) {
  finish(skipped);
  const { songs, taste, recent, mode, next } = useMusic.getState();
  const catalog = [...songs, ...onlineSongs];
  const queued = catalog.find(song => song.id === next[0]);
  const song = queued ?? musicQueue(catalog, taste, mode, recent)[0];
  if (song) playSong(song, !queued);
}

export function playSong(song: Song, autoplay = false) {
  finish(true);
  const headers = song.provider ? { 'User-Agent': 'CineBox/2.8 (https://github.com/AyushBhagat151105/CineBox)' } : undefined;
  const active = createAudioPlayer({ uri: song.id, headers }, { updateInterval: 500 });
  player = active;
  heard = lastPosition = 0;
  automatic = autoplay;
  useMusic.setState(({ recent, next }) => ({
    current: song, recent: [song.id, ...recent.filter(id => id !== song.id)].slice(0, 21),
    next: next.filter(id => id !== song.id),
  }));
  function fail() {
    if (active !== player) return;
    heard = 0;
    stopMusic();
    Alert.alert('Cannot play this song', song.provider ? 'Check your connection or try another recording.' : 'Check file access or choose a different audio file.');
  }
  active.addListener('playbackStatusUpdate', status => {
    if (active !== player) return;
    if (status.error) return fail();
    const delta = status.currentTime - lastPosition;
    lastPosition = status.currentTime;
    if (delta > 0 && delta < 2 && !useMusic.getState().pausedHistory) heard += delta;
    if (status.didJustFinish) return advanceMusic(false);
    if (status.playing !== useMusic.getState().playing) useMusic.setState({ playing: status.playing });
  });
  setAudioModeAsync({ shouldPlayInBackground: true, playsInSilentMode: true, interruptionMode: 'doNotMix' })
    .then(() => {
      if (player !== active) return;
      active.setActiveForLockScreen(true, { title: song.title, artist: song.artist });
      active.play();
    }).catch(fail);
}

export function toggleMusic() {
  if (player?.playing) player.pause();
  else player?.play();
}

export function toggleLike(id: string) {
  useMusic.setState(({ taste }) => ({
    taste: { ...taste, [id]: { ...taste[id], liked: !taste[id]?.liked } },
  }));
}
