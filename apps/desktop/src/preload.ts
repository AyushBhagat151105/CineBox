import { contextBridge, ipcRenderer } from 'electron';

const bridge = {
  open: (): Promise<{ title: string; url: string } | null> => ipcRenderer.invoke('open'),
};
contextBridge.exposeInMainWorld('cinebox', bridge);
declare global {
  interface Window { cinebox: typeof bridge }
}
