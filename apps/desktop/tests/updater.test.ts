import { expect, test } from 'bun:test';
import {
  findDesktopUpdate,
  isAllowedDownloadUrl,
  isNewerVersion,
  parseDesktopTag,
  parseSha256Sums,
  type GitHubRelease,
} from '../src/updater';

const baseRelease = (tag: string, overrides: Partial<GitHubRelease> = {}): GitHubRelease => ({
  tag_name: tag,
  draft: false,
  prerelease: true,
  assets: [
    { name: 'CineBox-Desktop-0.4.0-x64.exe', browser_download_url: 'https://github.com/AyushBhagat151105/CineBox/releases/download/desktop-v0.4.0/CineBox-Desktop-0.4.0-x64.exe', size: 100 },
    { name: 'CineBox-Desktop-0.4.0-x86_64.AppImage', browser_download_url: 'https://github.com/AyushBhagat151105/CineBox/releases/download/desktop-v0.4.0/CineBox-Desktop-0.4.0-x86_64.AppImage', size: 100 },
    { name: 'CineBox-Desktop-0.4.0-amd64.deb', browser_download_url: 'https://github.com/AyushBhagat151105/CineBox/releases/download/desktop-v0.4.0/CineBox-Desktop-0.4.0-amd64.deb', size: 100 },
    { name: 'CineBox-Desktop-0.4.0-x86_64.rpm', browser_download_url: 'https://github.com/AyushBhagat151105/CineBox/releases/download/desktop-v0.4.0/CineBox-Desktop-0.4.0-x86_64.rpm', size: 100 },
    { name: 'SHA256SUMS', browser_download_url: 'https://github.com/AyushBhagat151105/CineBox/releases/download/desktop-v0.4.0/SHA256SUMS', size: 50 },
  ],
  ...overrides,
});

test('parses only desktop-vX.Y.Z tags and ignores Android v* tags', () => {
  expect(parseDesktopTag('desktop-v0.4.0')).toBe('0.4.0');
  expect(parseDesktopTag('v2.7.0')).toBeNull();
  expect(parseDesktopTag('desktop-v0.4.0-beta')).toBeNull();
  expect(isNewerVersion('0.10.0', '0.9.9')).toBe(true);
  expect(isNewerVersion('0.3.1', '0.3.1')).toBe(false);
  expect(isNewerVersion('0.3.0', '0.4.0')).toBe(false);
});

test('ignores drafts and selects platform-specific installer with SHA256SUMS', () => {
  const releases = [
    baseRelease('v9.9.9'),
    baseRelease('desktop-v0.9.0', { draft: true }),
    baseRelease('desktop-v0.4.0'),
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

  const noSums = baseRelease('desktop-v0.4.0', {
    assets: baseRelease('desktop-v0.4.0').assets.filter(a => a.name !== 'SHA256SUMS'),
  });
  expect(findDesktopUpdate([noSums], '0.3.1', { platform: 'win32', arch: 'x64' })).toBeNull();
});
