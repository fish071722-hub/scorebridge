import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('scoreBridge', {
  platform: process.platform,
  saveFile: (payload: {
    defaultPath: string;
    filters: Array<{ name: string; extensions: string[] }>;
    content: string | Uint8Array;
    encoding?: 'utf8' | 'binary';
  }) => ipcRenderer.invoke('scorebridge:save-file', payload),
  exportPdf: (payload: {
    defaultPath: string;
    svgMarkup: string;
    title: string;
  }) => ipcRenderer.invoke('scorebridge:export-pdf', payload)
});
