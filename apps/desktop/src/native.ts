import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { PlaybackSource } from '@cinebox/core/types';

export type Position = { seconds: number; duration: number };
export type Transport = 'pause' | 'stop' | 'seek';
export type PlayerState = Position & { state: 'opening' | 'playing' | 'paused' | 'closed' | 'failed' };
type VlcStatus = { state: string; position: number; length: number };
export const historyKey = (key: string, season: number, episode: number) => [key, season, episode].join(':');

export function sample(status: VlcStatus): Position | null {
  const { position, length } = status;
  if (!['paused', 'playing'].includes(status.state) || !Number.isFinite(length) || length <= 0 ||
      !Number.isFinite(position) || position < 0 || position > 1) return null;
  const seconds = position * length;
  return { seconds: length - seconds < Math.min(3, length * .05) ? 0 : seconds, duration: length };
}

function executable() {
  if (process.platform !== 'win32') return 'vlc';
  for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
    if (!root) continue;
    const binary = join(root, 'VideoLAN', 'VLC', 'vlc.exe');
    if (existsSync(binary)) return binary;
  }
  return 'vlc.exe';
}

function localPort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      server.close(() => typeof addr === 'object' && addr ? resolve(addr.port) : reject(Error('No player port')));
    });
  });
}

export class NativePlayer {
  private child?: ChildProcess;
  private command?: (query: string) => Promise<void>;
  state: PlayerState = { state: 'closed', seconds: 0, duration: 0 };

  async start(source: Pick<PlaybackSource, 'url' | 'headers' | 'subtitles'>, start: number,
              save: (position: Position) => void) {
    const port = await localPort();
    this.stop();
    const password = randomBytes(24).toString('hex');
    const args = ['--ignore-config', '--no-one-instance', '--play-and-exit', '--no-qt-privacy-ask',
      '--qt-continue=0', '--extraintf=http', '--http-host=127.0.0.1', '--http-port=' + port,
      '--http-password=' + password, '--start-time=' + start];
    if (process.env.CINEBOX_HEADLESS_TEST === '1') args.push('--intf=dummy', '--vout=dummy', '--aout=dummy', '--avcodec-threads=1');
    for (const [name, value] of Object.entries(source.headers ?? {})) {
      if (name.toLowerCase() === 'referer') args.push('--http-referrer=' + value);
      if (name.toLowerCase() === 'user-agent') args.push('--http-user-agent=' + value);
    }
    const subtitle = source.subtitles?.find(track => track.isSelected) ?? source.subtitles?.[0];
    if (subtitle?.url?.startsWith('https://')) args.push('--sub-file=' + subtitle.url);
    const child = spawn(executable(), [...args, '--', source.url], { stdio: 'ignore', windowsHide: true });
    this.child = child;
    this.state = { state: 'opening', seconds: start, duration: 0 };
    const deadline = Date.now() + 45000;
    let started = false;
    let lastSaved = -1;
    let failures = 0;
    let pending = false;
    const update = async (query: string) => {
      const res = await fetch(`http://127.0.0.1:${port}/requests/status.json${query}`, {
        headers: { Authorization: 'Basic ' + Buffer.from(':' + password).toString('base64') },
        signal: AbortSignal.timeout(1200), redirect: 'error',
      });
      if (!res.ok) throw Error('Player status unavailable');
      const status = await res.json() as VlcStatus;
      if (this.child !== child) return;
      failures = 0;
      if (status.state !== 'paused' && status.state !== 'playing') return;
      started = true;
      const point = sample(status);
      this.state = { ...(point || this.state), state: status.state };
      if (point && (point.seconds > 0 || status.position > .95) && Math.floor(point.seconds) !== lastSaved) {
        lastSaved = Math.floor(point.seconds);
        save(point);
      }
    };
    this.command = update;
    const timer = setInterval(async () => {
      if (pending || this.child !== child) return;
      if (!started && Date.now() > deadline) {
        this.stop();
        this.state.state = 'failed';
        return;
      }
      pending = true;
      try { await update(''); } catch {
        if (++failures >= 15 && this.child === child) {
          this.stop();
          this.state.state = 'failed';
        }
      } finally { pending = false; }
    }, 500);
    const finished = () => {
      clearInterval(timer);
      if (this.child !== child) return;
      this.child = undefined;
      this.command = undefined;
      this.state.state = started ? 'closed' : 'failed';
    };
    child.once('exit', finished);
    child.once('error', finished);
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', () => reject(Error('Install VLC media player to play videos.')));
    });
  }

  async control(action: Transport, seconds?: number) {
    if (action === 'stop') return this.stop();
    if (action === 'pause') return this.command?.('?command=pl_pause');
    if (action !== 'seek' || !Number.isFinite(seconds) || seconds! < 0 || seconds! > this.state.duration) throw Error('Invalid seek');
    await this.command?.('?command=seek&val=' + Math.floor(seconds!));
  }

  stop() {
    this.child?.kill();
    this.child = undefined;
    this.command = undefined;
    this.state.state = 'closed';
  }
}
