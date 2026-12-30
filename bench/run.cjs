// Builds the bench page with Vite, runs it in a hidden Electron window, prints the report.
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

app.whenReady().then(async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omr-bench-'));
  try {
    const { build } = await import('vite');
    await build({ configFile: false, root: __dirname, base: './', logLevel: 'error', build: { outDir, emptyOutDir: true, modulePreload: false } });
    const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false, webSecurity: false } });
    const dump = process.env.BENCH_DUMP; // "suite-condition:/path/out.png"
    const [which, png] = dump ? dump.split(':') : [];
    const image = process.env.BENCH_IMAGE;
    await win.loadFile(path.join(outDir, 'index.html'), image ? { hash: 'image' } : process.env.BENCH_CHORDS ? { hash: 'chords' } : process.env.BENCH_TEMPLATES ? { hash: 'templates' } : which ? { hash: `dump-${which}` } : undefined);
    if (image) {
      const ext = path.extname(image).slice(1).replace('jpg', 'jpeg');
      const url = `data:image/${ext};base64,${fs.readFileSync(image).toString('base64')}`;
      await win.webContents.executeJavaScript(`window.__setImage(${JSON.stringify(url)})`);
    }
    let result;
    while (!(result = await win.webContents.executeJavaScript('window.__result || null'))) {
      await new Promise((r) => setTimeout(r, 300));
    }
    const templates = process.env.BENCH_TEMPLATES;
    if (templates && !result.startsWith('BENCH ERROR')) fs.writeFileSync(templates, result);
    else process.stdout.write(result + '\n');
    if (png) {
      const url = await win.webContents.executeJavaScript('window.__dump');
      fs.writeFileSync(png, Buffer.from(url.split(',')[1], 'base64'));
    }
    app.exit(result.startsWith('BENCH ERROR') ? 1 : 0);
  } catch (err) {
    console.error(err);
    app.exit(1);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
