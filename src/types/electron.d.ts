/// <reference types="vite/client" />

export interface ScoreBridgeAPI {
  platform: string;
  saveFile: (payload: {
    defaultPath: string;
    filters: Array<{ name: string; extensions: string[] }>;
    content: string | Uint8Array;
    encoding?: 'utf8' | 'binary';
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  exportPdf: (payload: {
    defaultPath: string;
    svgMarkup: string;
    title: string;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
}

declare global {
  interface Window {
    scoreBridge?: ScoreBridgeAPI;
  }
}

export {};
