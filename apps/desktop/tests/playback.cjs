// Run with Electron and a short video fixture. No remote provider or user library is required.
const { app, ipcMain, dialog } = require('electron');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

app.setPath('userData', mkdtempSync(join(tmpdir(), 'cinebox-smoke-')));
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [resolve(process.argv.at(-1))] });
app.on('browser-window-created', (_, window) => {
  window.hide();
  window.webContents.once('did-start-navigation', () => {
    for (const name of ['browse', 'details', 'releases']) ipcMain.removeHandler(name);
    ipcMain.handle('browse', () => [{ key: 'series', mediaType: 'series', title: 'Test series' }]);
    ipcMain.handle('details', () => ({ seasons: [{ number: 1, episodes: [{ number: 1 }, { number: 2 }] }] }));
    ipcMain.handle('releases', (_, key, season, episode) =>
      [{ id: 'fixture', label: [key, season, episode].join('/') }]);
  });
  window.webContents.once('did-finish-load', async () => {
    try {
      const result = await window.webContents.executeJavaScript(`
        (async () => {
          if (window.require || !window.cinebox) throw Error('Invalid sandbox bridge');
          async function waitFor(selector, text = '') {
            for (let n = 0; n < 80; n++) {
              const node = document.querySelector(selector);
              if (node && node.textContent.includes(text)) return node;
              await new Promise(r => setTimeout(r, 50));
            }
            throw Error('Missing ' + selector + ' ' + text);
          }
          (await waitFor('.poster')).click();
          await waitFor('.source', 'series/1/1');
          const episodes = await waitFor('select');
          episodes.value = '2';
          episodes.dispatchEvent(new Event('change', { bubbles: true }));
          await waitFor('.source', 'series/1/2');
          document.querySelector('main > button').click();
          (await waitFor('button[data-open]')).click();
          for (let i = 0; i < 100; i++) {
            await new Promise(r => setTimeout(r, 100));
            const video = document.querySelector('video');
            if (video?.error) throw Error(video.error.message);
            if (video?.currentTime > 0) {
              video.pause();
              video.currentTime = 1.5;
              await new Promise(resolve => video.onseeked = resolve);
              if (Math.abs(video.currentTime - 1.5) > 0.1) throw Error('Seek failed');
              await video.play();
              const dimensions = [video.videoWidth, video.videoHeight, video.duration];
              document.querySelector('.player button').click();
              await new Promise(r => setTimeout(r, 100));
              document.querySelector('button[data-open]').click();
              for (let j = 0; j < 20; j++) {
                await new Promise(r => setTimeout(r, 50));
                const reopened = document.querySelector('video');
                if (reopened?.currentTime > 0 && reopened.currentTime < 1.4) throw Error('Restarted from zero');
                if (reopened?.currentTime >= 1.4) return dimensions;
              }
              throw Error('Resume failed');
            }
          }
          throw Error('Playback timed out');
        })()
      `, true);
      console.log('Episode selection, playback, seek and resume passed', result);
      app.exit(0);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
setTimeout(() => app.exit(1), 25000);
require(process.env.CINEBOX_ASAR ? join(resolve(process.env.CINEBOX_ASAR), 'dist/main.cjs') : '../dist/main.cjs');
