import { createHash } from 'node:crypto';
import { chmodSync, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';

const RELEASES_API = 'https://api.github.com/repos/AyushBhagat151105/CineBox/releases?per_page=20';
const ALLOWED_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

export interface GitHubRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  html_url?: string;
  assets: ReleaseAsset[];
}

export interface UpdateCandidate {
  version: string;
  tag: string;
  assetName: string;
  assetUrl: string;
  assetSize: number;
  sumsUrl: string;
  installMode: 'appimage' | 'windows' | 'package';
  releaseUrl?: string;
}

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'available'; update: UpdateCandidate }
  | { state: 'downloading'; version: string; progress: number }
  | { state: 'ready'; version: string; message: string; filePath: string }
  | { state: 'error'; version?: string; message: string };

export function parseDesktopTag(tag: string): string | null {
  const match = /^(?:desktop-)?v(\d+\.\d+\.\d+)$/.exec(tag.trim());
  return match ? match[1] : null;
}

export function parseDesktopAssetVersion(assetName: string): string | null {
  const match = /^CineBox-Desktop-(\d+\.\d+\.\d+)-/.exec(basename(assetName));
  return match ? match[1] : null;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const parse = (v: string) => v.split('.').map(n => Number.parseInt(n, 10));
  const a = parse(candidate);
  const b = parse(current);
  if (a.length !== 3 || b.length !== 3 || [...a, ...b].some(n => !Number.isFinite(n))) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export function isAllowedDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function parseSha256Sums(text: string, fileName: string): string | null {
  const target = basename(fileName);
  for (const line of text.split(/\r?\n/)) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line.trim());
    if (match && basename(match[2].trim()) === target) return match[1].toLowerCase();
  }
  return null;
}

export function findDesktopUpdate(
  releases: GitHubRelease[],
  currentVersion: string,
  options: { platform: NodeJS.Platform; arch: string; isAppImage?: boolean; preferRpm?: boolean }
): UpdateCandidate | null {
  if (options.arch !== 'x64') return null;

  let expectedExt: string | null = null;
  let installMode: UpdateCandidate['installMode'] = 'package';
  if (options.platform === 'win32') {
    expectedExt = '.exe';
    installMode = 'windows';
  } else if (options.platform === 'linux') {
    if (options.isAppImage) {
      expectedExt = '.AppImage';
      installMode = 'appimage';
    } else {
      expectedExt = options.preferRpm ? '.rpm' : '.deb';
      installMode = 'package';
    }
  }
  if (!expectedExt) return null;

  let best: UpdateCandidate | null = null;
  for (const release of releases) {
    if (!release || release.draft || !parseDesktopTag(release.tag_name)) continue;
    const sums = release.assets.find(asset => asset.name === 'SHA256SUMS');
    if (!sums || !isAllowedDownloadUrl(sums.browser_download_url)) continue;
    const asset = release.assets.find(item => item.name.endsWith(expectedExt));
    if (!asset || !isAllowedDownloadUrl(asset.browser_download_url)) continue;
    const version = parseDesktopAssetVersion(asset.name) ?? (release.tag_name.startsWith('desktop-v') ? parseDesktopTag(release.tag_name) : null);
    if (!version || !isNewerVersion(version, currentVersion)) continue;
    if (!best || isNewerVersion(version, best.version)) {
      best = {
        version,
        tag: release.tag_name,
        assetName: basename(asset.name),
        assetUrl: asset.browser_download_url,
        assetSize: asset.size || 0,
        sumsUrl: sums.browser_download_url,
        installMode,
        releaseUrl: release.html_url,
      };
    }
  }
  return best;
}

function detectPreferRpm(): boolean {
  try {
    const release = readFileSync('/etc/os-release', 'utf8');
    return /\b(?:fedora|rhel|centos|rocky|almalinux|opensuse)\b/i.test(release);
  } catch {
    return false;
  }
}

export interface UpdaterHost {
  version: string;
  downloadsDir: string;
  openPath: (filePath: string) => Promise<string>;
  showItemInFolder: (filePath: string) => void;
  relaunch: (execPath: string) => void;
  quit: () => void;
  exit: (code: number) => void;
}

export function createUpdater(host: UpdaterHost) {
  let state: UpdateStatus = { state: 'idle' };
  let activeCandidate: UpdateCandidate | null = null;
  let busy = false;

  const headers = () => ({
    Accept: 'application/vnd.github+json',
    'User-Agent': `CineBox-Desktop/${host.version}`,
  });

  async function check(): Promise<UpdateStatus> {
    if (busy) return state;
    busy = true;
    state = { state: 'checking' };
    try {
      const res = await fetch(RELEASES_API, { headers: headers(), signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw Error('Could not reach GitHub releases.');
      const releases = (await res.json()) as GitHubRelease[];
      const candidate = findDesktopUpdate(Array.isArray(releases) ? releases : [], host.version, {
        platform: process.platform,
        arch: process.arch,
        isAppImage: Boolean(process.env.APPIMAGE),
        preferRpm: detectPreferRpm(),
      });
      activeCandidate = candidate;
      state = candidate ? { state: 'available', update: candidate } : { state: 'idle' };
    } catch {
      state = { state: 'idle' };
    } finally {
      busy = false;
    }
    return state;
  }

  async function downloadAndInstall(): Promise<UpdateStatus> {
    const candidate = activeCandidate;
    if (!candidate || busy) return state;
    busy = true;
    state = { state: 'downloading', version: candidate.version, progress: 0 };
    const dir = join(host.downloadsDir, 'CineBox-Updates');
    mkdirSync(dir, { recursive: true });
    const tempPath = join(dir, candidate.assetName + '.part');
    const finalPath = join(dir, candidate.assetName);

    try {
      if (!isAllowedDownloadUrl(candidate.sumsUrl) || !isAllowedDownloadUrl(candidate.assetUrl)) {
        throw Error('Untrusted update URL.');
      }
      const sumsRes = await fetch(candidate.sumsUrl, { headers: headers(), signal: AbortSignal.timeout(15_000) });
      if (!sumsRes.ok || !isAllowedDownloadUrl(sumsRes.url)) throw Error('Could not fetch SHA256SUMS.');
      const expectedHash = parseSha256Sums(await sumsRes.text(), candidate.assetName);
      if (!expectedHash) throw Error('Missing checksum for installer.');

      const assetRes = await fetch(candidate.assetUrl, { headers: headers(), signal: AbortSignal.timeout(180_000) });
      if (!assetRes.ok || !assetRes.body || !isAllowedDownloadUrl(assetRes.url)) {
        throw Error('Update download failed.');
      }
      const total = Number(assetRes.headers.get('content-length')) || candidate.assetSize || 0;
      const hash = createHash('sha256');
      const writer = createWriteStream(tempPath, { mode: 0o600 });
      let received = 0;

      const stream = Readable.fromWeb(assetRes.body as unknown as import('node:stream/web').ReadableStream);
      await new Promise<void>((resolve, reject) => {
        stream.on('data', (chunk: Buffer) => {
          received += chunk.length;
          hash.update(chunk);
          if (total > 0) {
            state = { state: 'downloading', version: candidate.version, progress: Math.min(99, Math.floor((received / total) * 100)) };
          }
        });
        stream.on('error', reject);
        writer.on('error', reject);
        writer.on('finish', resolve);
        stream.pipe(writer);
      });

      const actualHash = hash.digest('hex');
      if (actualHash !== expectedHash) throw Error('Checksum verification failed.');
      if (existsSync(finalPath)) rmSync(finalPath);
      renameSync(tempPath, finalPath);

      if (candidate.installMode === 'appimage' && process.env.APPIMAGE) {
        const target = process.env.APPIMAGE;
        const staged = target + '.new';
        const data = readFileSync(finalPath);
        const out = createWriteStream(staged, { mode: 0o755 });
        await new Promise<void>((resolve, reject) => {
          out.on('error', reject);
          out.on('finish', resolve);
          out.end(data);
        });
        chmodSync(staged, 0o755);
        renameSync(staged, target);
        state = { state: 'ready', version: candidate.version, message: 'Restarting to finish update…', filePath: target };
        setTimeout(() => {
          host.relaunch(target);
          host.exit(0);
        }, 600);
        return state;
      }

      if (candidate.installMode === 'windows') {
        state = { state: 'ready', version: candidate.version, message: 'Launching installer…', filePath: finalPath };
        const openError = await host.openPath(finalPath);
        if (openError) throw Error(openError);
        setTimeout(() => host.quit(), 800);
        return state;
      }

      host.showItemInFolder(finalPath);
      state = {
        state: 'ready',
        version: candidate.version,
        message: `Downloaded & verified ${candidate.assetName}. Install it to finish updating.`,
        filePath: finalPath,
      };
      return state;
    } catch (error) {
      try { if (existsSync(tempPath)) rmSync(tempPath); } catch {}
      state = {
        state: 'error',
        version: candidate.version,
        message: error instanceof Error ? error.message : 'Update failed.',
      };
      return state;
    } finally {
      busy = false;
    }
  }

  return {
    state: () => state,
    check,
    downloadAndInstall,
  };
}
