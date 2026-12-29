import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    title: 'ScoreBridge — 오선보 ↔ 숫자보(간보) 변환기',
    backgroundColor: '#0f172a',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC: Save text or binary file with native OS dialog
ipcMain.handle(
  'scorebridge:save-file',
  async (
    _event,
    payload: {
      defaultPath: string;
      filters: Array<{ name: string; extensions: string[] }>;
      content: string | Uint8Array;
      encoding?: 'utf8' | 'binary';
    }
  ) => {
    if (!mainWindow) return { canceled: true };
    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath: payload.defaultPath,
      filters: payload.filters
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    if (payload.encoding === 'binary' && payload.content instanceof Uint8Array) {
      fs.writeFileSync(result.filePath, Buffer.from(payload.content));
    } else if (typeof payload.content === 'string') {
      fs.writeFileSync(result.filePath, payload.content, 'utf8');
    } else {
      fs.writeFileSync(result.filePath, Buffer.from(payload.content));
    }

    return { canceled: false, filePath: result.filePath };
  }
);

// IPC: Export SVG sheet directly to vector-quality PDF via Electron printToPDF
ipcMain.handle(
  'scorebridge:export-pdf',
  async (
    _event,
    payload: {
      defaultPath: string;
      svgMarkup: string;
      title: string;
    }
  ) => {
    if (!mainWindow) return { canceled: true };

    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath: payload.defaultPath,
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    const printWin = new BrowserWindow({
      show: false,
      width: 960,
      height: 1200,
      webPreferences: {
        sandbox: true
      }
    });

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${payload.title.replace(/</g, '&lt;')}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body { margin: 0; padding: 0; background: #ffffff; display: flex; justify-content: center; }
    svg { max-width: 100%; height: auto; }
  </style>
</head>
<body>${payload.svgMarkup}</body>
</html>`;

    try {
      await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      const pdfBuffer = await printWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
      });
      fs.writeFileSync(result.filePath, pdfBuffer);
      return { canceled: false, filePath: result.filePath };
    } finally {
      printWin.close();
    }
  }
);
