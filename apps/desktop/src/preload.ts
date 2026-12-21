import { contextBridge, ipcRenderer } from 'electron';
import type { Card, Category, Source } from './catalog';
import type { MediaDetails } from '@cinebox/core/types';

const bridge = {
  open: (): Promise<Source | null> => ipcRenderer.invoke('open'),
  recent: (): Promise<Card[]> => ipcRenderer.invoke('recent'),
  browse: (category: Category, query: string): Promise<Card[]> => ipcRenderer.invoke('browse', category, query),
  details: (key: string): Promise<MediaDetails> => ipcRenderer.invoke('details', key),
  releases: (key: string, season: number, episode: number): Promise<{ id: string; label: string }[]> =>
    ipcRenderer.invoke('releases', key, season, episode),
  play: (id: string): Promise<Source> => ipcRenderer.invoke('play', id),
};
contextBridge.exposeInMainWorld('cinebox', bridge);
declare global {
  interface Window { cinebox: typeof bridge }
}
