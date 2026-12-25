import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { library } from './library';
import { NativePlayer } from './native';
import { createUpdater } from './updater';

const findLink = (args: string[]) => args.find(arg => arg.startsWith('cinebox://share?ref='));
let pending = findLink(process.argv);
let receiver: BrowserWindow | undefined;
function deliver(link?: string) {
  if (!link) return;
  if (!receiver || receiver.isDestroyed()) pending = link;
  else receiver.webContents.send('shared-link', link);
}
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_event, args) => {
  deliver(findLink(args));
  receiver?.restore();
  receiver?.focus();
});
app.on('open-url', (event, url) => { event.preventDefault(); deliver(findLink([url])); });

const home = 'cinebox://app/index.html';
protocol.registerSchemesAsPrivileged([{
  scheme: 'cinebox', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1220, height: 800, minWidth: 740, minHeight: 520,
    backgroundColor: '#101111', autoHideMenuBar: true,
    icon: join(__dirname, 'icon.png'),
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
  const updater = createUpdater({
    version: app.getVersion(),
    downloadsDir: app.getPath('downloads'),
    openPath: filePath => shell.openPath(filePath),
    showItemInFolder: filePath => shell.showItemInFolder(filePath),
    relaunch: execPath => app.relaunch({ execPath }),
    quit: () => app.quit(),
    exit: code => app.exit(code),
  });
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
  handle('update-status', updater.state);
  handle('update-check', updater.check);
  handle('update-install', updater.downloadAndInstall);
  handle('home', catalog.home);
  handle('film', catalog.film);
  handle('sagas', catalog.sagas);
  handle('reopen', catalog.reopen);
  handle('recent', catalog.recent);
  handle('from-link', catalog.fromLink);
  handle('copy-link', catalog.copyLink);
  handle('pending-link', () => {
    receiver = win;
    const link = pending;
    pending = undefined;
    return link;
  });
  handle('browse', catalog.browse);
  handle('details', catalog.details);
  handle('anidisk', catalog.aniDisk);
  handle('deadtoons', catalog.deadToons);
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
