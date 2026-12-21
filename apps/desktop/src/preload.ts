import { contextBridge, ipcRenderer } from 'electron';
import type { Card, Category, Source, Home, Recent } from './catalog';
import type { PlayerState, Position, Transport } from './native';
import type { MediaDetails } from '@cinebox/core/types';
import type { MovieCollection } from '@cinebox/core/types/collections';

const bridge = {
  open: (): Promise<Source | null> => ipcRenderer.invoke('open'),
  reopen: (key: string): Promise<Source> => ipcRenderer.invoke('reopen', key),
  recent: (): Promise<Recent[]> => ipcRenderer.invoke('recent'),
  position: (key: string, season: number, episode: number): Promise<Position | undefined> =>
    ipcRenderer.invoke('position', key, season, episode),
  home: (refresh = false): Promise<Home> => ipcRenderer.invoke('home', refresh),
  sagas: (): Promise<MovieCollection[]> => ipcRenderer.invoke('sagas'),
  film: (id: string): Promise<Card[]> => ipcRenderer.invoke('film', id),
  browse: (category: Category, query: string): Promise<Card[]> => ipcRenderer.invoke('browse', category, query),
  details: (key: string): Promise<MediaDetails> => ipcRenderer.invoke('details', key),
  releases: (key: string, season: number, episode: number): Promise<{ id: string; label: string }[]> =>
    ipcRenderer.invoke('releases', key, season, episode),
  play: (id: string, start: number): Promise<Source> => ipcRenderer.invoke('play', id, start),
  status: (): Promise<PlayerState> => ipcRenderer.invoke('status'),
  control: (action: Transport, seconds?: number): Promise<void> => ipcRenderer.invoke('control', action, seconds),
};
contextBridge.exposeInMainWorld('cinebox', bridge);
declare global {
  interface Window { cinebox: typeof bridge }
}
