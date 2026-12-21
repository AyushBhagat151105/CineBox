import { expect, test } from 'bun:test';
import { desktopDownloads } from './src/releases';

const release = {
  tag_name: 'desktop-v0.1.0',
  prerelease: true,
  assets: ['x64.exe', 'amd64.deb', 'x86_64.rpm', 'x86_64.AppImage', 'SHA256SUMS'].map(name => ({
    name, browser_download_url: 'https://github.com/example/' + name, size: 100,
  })),
};

test('only complete desktop previews get download links', () => {
  expect(desktopDownloads([{ ...release, tag_name: 'v2.6.0' }, release])).toHaveLength(5);
  expect(desktopDownloads([{ ...release, assets: release.assets.slice(1) }])).toEqual([]);
  expect(desktopDownloads([{ ...release, draft: true }])).toEqual([]);
});
