// Run with Electron and a short video fixture. No remote provider or user library is required.
const { app, ipcMain, dialog } = require('electron');
const { mkdtempSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

process.env.CINEBOX_HEADLESS_TEST = '1';
app.setPath('userData', mkdtempSync(join(tmpdir(), 'cinebox-smoke-')));
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [resolve(process.argv.at(-1))] });
app.on('browser-window-created', (_, window) => {
  window.hide();
  window.webContents.once('did-start-navigation', () => {
    for (const name of ['home', 'details', 'releases']) ipcMain.removeHandler(name);
    ipcMain.handle('home', () => ({ slides: [], rows: [{ title: 'Series', items: [{ key: 'show', title: 'Test series' }] }] }));
    ipcMain.handle('details', () => ({
      positions: { '2:68': { seconds: 45, duration: 100 } },
      anime: true,
      seasons: [
        { number: 1, label: 'First arc', posterUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', episodes: [
          { season: 1, number: 1 }, { season: 1, number: 2, fillerType: 'filler' },
        ] },
        { number: 2, label: 'Second arc', episodes: [{ season: 2, number: 68 }] },
      ],
    }));
    ipcMain.handle('releases', (_, key, season, episode) => [{ id: 'fixture', label: [key, season, episode].join('/') }]);
  });
  window.webContents.once('did-finish-load', async () => {
    try {
      const result = await window.webContents.executeJavaScript(`
        (async () => {
          if (window.require || !window.cinebox) throw Error('Invalid sandbox bridge');
          const api = window.cinebox;
          async function wait(check, label) {
            for (let n = 0; n < 100; n++) {
              const result = await check();
              if (result) return result;
              await new Promise(resolve => setTimeout(resolve, 100));
            }
            throw Error('Timeout waiting for ' + label + ' ' + document.body.innerText.slice(0, 150));
          }
          const find = selector => wait(() => document.querySelector(selector), selector);
          (await find('section .poster')).click();
          const arc = await find('.arcs button:nth-child(2)');
          if (arc.innerText !== 'Second arc') throw Error('Missing arc label');
          (await find('.guide-head button')).click();
          await wait(() => document.querySelectorAll('.episode').length === 1, 'hiding filler');
          arc.click();
          (await find('.episode progress')).closest('article').querySelector('.options').click();
          if ((await find('.source')).innerText.indexOf('show/2/68') < 0) throw Error('Wrong episode');
          (await find('.back')).click();
          (await find('[data-open]')).click();
          await find('.transport input');
          if (document.querySelector('video')) throw Error('Unexpected browser playback');
          await wait(async () => (await api.status()).seconds > 1, 'decoding');
          await api.control('seek', 6);
          await wait(async () => (await api.status()).seconds >= 5, 'seek');
          await api.control('pause');
          await wait(async () => (await api.status()).state === 'paused', 'pause');
          (await find('[data-stop]')).click();
          const saved = (await find('.recent progress')).value;
          if (saved < 5) throw Error('Missing timeline ' + saved);
          (await find('.recent .poster')).click();
          await find('.transport input');
          await wait(async () => {
            const state = await api.status();
            return state.duration && state.seconds >= saved - 1;
          }, 'resume');
          (await find('[data-stop]')).click();
          return saved;
        })()
      `, true);
      const timeline = JSON.parse(readFileSync(join(app.getPath('userData'), 'timeline.json'), 'utf8'));
      const [entry] = timeline.recent;
      if (timeline.positions[entry.key + ':0:0'].seconds < result - 1) throw Error('Timeline was not persisted');
      console.log('Episode selection, native playback, seek, pause and resume passed', result);
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
setTimeout(() => app.exit(1), 35000);
require(process.env.CINEBOX_ASAR ? join(resolve(process.env.CINEBOX_ASAR), 'dist/main.cjs') : '../dist/main.cjs');
