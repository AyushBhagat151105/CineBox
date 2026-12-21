import { expect, test } from 'bun:test';
import { desktopDownloads } from './src/releases';

const desktopAssets = [
  'CineBox-Desktop-0.4.0-x64.exe',
  'CineBox-Desktop-0.4.0-amd64.deb',
  'CineBox-Desktop-0.4.0-x86_64.rpm',
  'CineBox-Desktop-0.4.0-x86_64.AppImage',
  'SHA256SUMS',
].map(name => ({
  name, browser_download_url: 'https://github.com/example/' + name, size: 100,
}));

const unifiedRelease = {
  tag_name: 'v2.7.0',
  prerelease: false,
  assets: [
    { name: 'CineBox-v2.7.0.apk', browser_download_url: 'https://github.com/example/app.apk', size: 500 },
    ...desktopAssets,
  ],
};

test('reads complete desktop sets from unified v* releases or legacy previews', () => {
  expect(desktopDownloads([unifiedRelease])).toHaveLength(5);
  expect(desktopDownloads([{ tag_name: 'v2.6.0', assets: unifiedRelease.assets.slice(0, 1) }, { tag_name: 'desktop-v0.4.0', prerelease: true, assets: desktopAssets }])).toHaveLength(5);
  expect(desktopDownloads([{ ...unifiedRelease, assets: unifiedRelease.assets.slice(0, 3) }])).toEqual([]);
  expect(desktopDownloads([{ ...unifiedRelease, draft: true }])).toEqual([]);
});
