import { app, BrowserWindow, dialog, ipcMain, net, protocol, session } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { library } from './library';
import { NativePlayer } from './native';

const home = 'cinebox://app/index.html';
protocol.registerSchemesAsPrivileged([{
  scheme: 'cinebox', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1220, height: 800, minWidth: 740, minHeight: 520,
    backgroundColor: '#101111', autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  const player = new NativePlayer();
  app.on('before-quit', () => player.stop());
  const catalog = library(player);
  protocol.handle('cinebox', async request => {
    const { hostname, pathname } = new URL(request.url);
    if (hostname !== 'app') return new Response(null, { status: 403 });
    if (!/^\/(index\.html|assets\/[\w.-]+)$/.test(pathname)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(join(__dirname, pathname)).href);
  });
  function handle<Args extends unknown[]>(name: string, fn: (...args: Args) => unknown) {
    ipcMain.handle(name, (event, ...args) => {
      if (event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== home) throw Error('Invalid origin');
      return fn(...args as Args);
    });
  }
  handle('status', () => player.state);
  handle('control', player.control.bind(player));
  handle('home', catalog.home);
  handle('film', catalog.film);
  handle('sagas', catalog.sagas);
  handle('position', catalog.position);
  handle('reopen', catalog.reopen);
  handle('recent', catalog.recent);
  handle('browse', catalog.browse);
  handle('details', catalog.details);
  handle('releases', catalog.releases);
  handle('play', catalog.play);
  handle('open', async () => {
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'Video', extensions: ['mp4', 'webm', 'm4v', 'mkv', 'avi', 'mov', 'ts'] }],
    });
    if (result.canceled) return null;
    return catalog.open(result.filePaths[0]);
  });
  await win.loadURL(home);
});
app.on('window-all-closed', () => app.quit());
