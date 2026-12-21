import { app, BrowserWindow, dialog, ipcMain, net, protocol, session } from 'electron';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { localVideo } from './media';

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
  let file = '';
  protocol.handle('cinebox', async request => {
    const { hostname, pathname } = new URL(request.url);
    if (hostname !== 'app') return new Response(null, { status: 403 });
    if (pathname === '/video' && file) return localVideo(file, request);
    if (!/^\/(index\.html|assets\/[\w.-]+)$/.test(pathname)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(join(__dirname, pathname)).href);
  });
  ipcMain.handle('open', async event => {
    if (event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== home) throw Error('Invalid origin');
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'Video', extensions: ['mp4', 'webm', 'm4v'] }],
    });
    if (result.canceled) return null;
    file = result.filePaths[0];
    return { title: basename(file), url: 'cinebox://app/video?v=' + Date.now() };
  });
  await win.loadURL(home);
});
app.on('window-all-closed', () => app.quit());
