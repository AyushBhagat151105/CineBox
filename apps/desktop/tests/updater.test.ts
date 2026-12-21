import { expect, test } from 'bun:test';
import {
  findDesktopUpdate,
  isAllowedDownloadUrl,
  isNewerVersion,
  parseDesktopAssetVersion,
  parseDesktopTag,
  parseSha256Sums,
  type GitHubRelease,
} from '../src/updater';

const baseRelease = (tag: string, version = '0.4.0', overrides: Partial<GitHubRelease> = {}): GitHubRelease => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  assets: [
    { name: `CineBox-${tag}.apk`, browser_download_url: `https://github.com/AyushBhagat151105/CineBox/releases/download/${tag}/CineBox-${tag}.apk`, size: 500 },
    { name: `CineBox-Desktop-${version}-x64.exe`, browser_download_url: `https://github.com/AyushBhagat151105/CineBox/releases/download/${tag}/CineBox-Desktop-${version}-x64.exe`, size: 100 },
    { name: `CineBox-Desktop-${version}-x86_64.AppImage`, browser_download_url: `https://github.com/AyushBhagat151105/CineBox/releases/download/${tag}/CineBox-Desktop-${version}-x86_64.AppImage`, size: 100 },
    { name: `CineBox-Desktop-${version}-amd64.deb`, browser_download_url: `https://github.com/AyushBhagat151105/CineBox/releases/download/${tag}/CineBox-Desktop-${version}-amd64.deb`, size: 100 },
    { name: `CineBox-Desktop-${version}-x86_64.rpm`, browser_download_url: `https://github.com/AyushBhagat151105/CineBox/releases/download/${tag}/CineBox-Desktop-${version}-x86_64.rpm`, size: 100 },
    { name: 'SHA256SUMS', browser_download_url: `https://github.com/AyushBhagat151105/CineBox/releases/download/${tag}/SHA256SUMS`, size: 50 },
  ],
  ...overrides,
});

test('parses unified vX.Y.Z and desktop-vX.Y.Z tags plus asset versions', () => {
  expect(parseDesktopTag('v2.7.0')).toBe('2.7.0');
  expect(parseDesktopTag('desktop-v0.4.0')).toBe('0.4.0');
  expect(parseDesktopTag('v2.7.0-beta')).toBeNull();
  expect(parseDesktopAssetVersion('CineBox-Desktop-0.4.0-x64.exe')).toBe('0.4.0');
  expect(parseDesktopAssetVersion('CineBox-v2.7.0.apk')).toBeNull();
  expect(isNewerVersion('0.10.0', '0.9.9')).toBe(true);
  expect(isNewerVersion('0.3.1', '0.3.1')).toBe(false);
  expect(isNewerVersion('0.3.0', '0.4.0')).toBe(false);
});

test('reads unified v* release using desktop asset version and ignores drafts', () => {
  const releases = [
    baseRelease('v9.9.9', '9.9.9', { draft: true }),
    baseRelease('v2.7.0', '0.4.0'),
  ];
  expect(findDesktopUpdate(releases, '0.3.1', { platform: 'win32', arch: 'x64' })?.assetName).toBe('CineBox-Desktop-0.4.0-x64.exe');
  expect(findDesktopUpdate(releases, '0.3.1', { platform: 'linux', arch: 'x64', isAppImage: true })?.installMode).toBe('appimage');
  expect(findDesktopUpdate(releases, '0.3.1', { platform: 'linux', arch: 'x64', preferRpm: true })?.assetName).toBe('CineBox-Desktop-0.4.0-x86_64.rpm');
  expect(findDesktopUpdate(releases, '0.3.1', { platform: 'linux', arch: 'x64', preferRpm: false })?.assetName).toBe('CineBox-Desktop-0.4.0-amd64.deb');
  expect(findDesktopUpdate(releases, '0.4.0', { platform: 'win32', arch: 'x64' })).toBeNull();
});

test('rejects missing SHA256SUMS, untrusted hosts, and parses checksum entries', () => {
  expect(isAllowedDownloadUrl('https://github.com/a/b')).toBe(true);
  expect(isAllowedDownloadUrl('https://release-assets.githubusercontent.com/a')).toBe(true);
  expect(isAllowedDownloadUrl('http://github.com/a/b')).toBe(false);
  expect(isAllowedDownloadUrl('https://evil.example/a.exe')).toBe(false);

  const hash = 'a'.repeat(64);
  const sums = `${hash}  CineBox-Desktop-0.4.0-x64.exe\n`;
  expect(parseSha256Sums(sums, 'CineBox-Desktop-0.4.0-x64.exe')).toBe(hash);
  expect(parseSha256Sums(sums, 'other.exe')).toBeNull();

  const noSums = baseRelease('v2.7.0', '0.4.0', {
    assets: baseRelease('v2.7.0', '0.4.0').assets.filter(a => a.name !== 'SHA256SUMS'),
  });
  expect(findDesktopUpdate([noSums], '0.3.1', { platform: 'win32', arch: 'x64' })).toBeNull();
});
