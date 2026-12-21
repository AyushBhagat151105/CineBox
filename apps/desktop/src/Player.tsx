import { useEffect, useState } from 'react';
import { formatClockTime } from '@cinebox/core/utils/media';
import type { Source } from './catalog';
import type { PlayerState } from './native';

const api = window.cinebox;
export function Player({ source, close }: { source: Source; close: () => void }) {
  const [status, setStatus] = useState<PlayerState>({ state: 'opening', seconds: 0, duration: 0 });
  const [seek, setSeek] = useState<number>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const timer = setInterval(async () => {
      const next = await api.status();
      if (!active) return;
      if (next.state === 'closed') close();
      else setStatus(next);
    }, 450);
    return () => { active = false; clearInterval(timer); };
  }, [close]);
  async function stop() {
    await api.control('stop');
    close();
  }
  const ready = status.state === 'playing' || status.state === 'paused';
  return <main className="transport">
    <div>
      <small>Native playback · VLC</small>
      <h1>{source.title}</h1>
      {status.state === 'failed' ? <p role="alert">VLC could not play this video. Check the file or try another source.</p> :
        <p>{ready ? 'Use the VLC window for video, audio tracks and subtitles.' : 'Opening VLC…'}</p>}
      {ready && <>
        <input type="range" aria-label="Playback position" min={0} max={status.duration} disabled={!status.duration}
          value={seek ?? status.seconds} onChange={e => setSeek(+e.target.value)}
          onPointerUp={e => { void api.control('seek', +e.currentTarget.value).catch(() => setError('Seek failed.')); setSeek(undefined); }}
          onKeyUp={e => { void api.control('seek', +e.currentTarget.value).catch(() => setError('Seek failed.')); setSeek(undefined); }} />
        <p>{formatClockTime(seek ?? status.seconds)} / {formatClockTime(status.duration)}</p>
        <button className="primary" onClick={() => api.control('pause').catch(() => setError('VLC is unavailable.'))}>
          {status.state === 'paused' ? 'Resume' : 'Pause'}
        </button>
      </>}
      <button data-stop onClick={stop}>{ready ? 'Stop and return' : 'Back'}</button>
      {error && <p role="alert">{error}</p>}
    </div>
  </main>;
}
