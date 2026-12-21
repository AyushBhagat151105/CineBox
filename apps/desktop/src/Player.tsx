import { useEffect, useRef, useState } from 'react';
import { timelineTargetMs } from '@cinebox/core/utils/timeline';
import type { Source } from './catalog';

export function progress(key: string) {
  return Number(localStorage.getItem('position:' + key)) || 0;
}

export function Player({ source, close }: { source: Source; close: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const video = ref.current!;
    let disposed = false;
    let destroy: (() => void) | undefined;
    const fail = () => { if (!disposed) setFailed(true); };
    const save = () => {
      if (video.currentTime > 0 && Number.isFinite(video.duration)) {
        localStorage.setItem('position:' + source.key, String(video.ended ? 0 : video.currentTime));
      }
    };
    video.onloadedmetadata = () => {
      const seconds = progress(source.key);
      if (seconds && seconds < video.duration - 1) video.currentTime = seconds;
    };
    video.onerror = fail;
    video.onpause = video.onended = save;
    if (source.hls && !video.canPlayType('application/vnd.apple.mpegurl')) {
      import('hls.js').then(({ default: Hls }) => {
        if (disposed) return;
        const hls = new Hls({ maxBufferLength: 20, maxMaxBufferLength: 40 });
        destroy = () => hls.destroy();
        hls.on(Hls.Events.ERROR, (_, error) => { if (error.fatal) fail(); });
        hls.loadSource(source.url);
        hls.attachMedia(video);
      }).catch(fail);
    } else video.src = source.url;
    const timer = window.setInterval(save, 5000);
    let repeat = 0;
    function keydown(event: KeyboardEvent) {
      if (event.target instanceof HTMLButtonElement || event.altKey || event.ctrlKey || event.metaKey) return;
      if (!event.repeat) repeat = 0;
      switch (event.key.toLowerCase()) {
        case 'escape': if (!document.fullscreenElement) close(); break;
        case ' ': if (video.paused) void video.play().catch(fail); else video.pause(); break;
        case 'arrowleft': case 'arrowright':
          if (Number.isFinite(video.duration)) video.currentTime = timelineTargetMs(
            video.currentTime * 1000, video.duration * 1000, event.key === 'ArrowLeft' ? -1 : 1, repeat++
          ) / 1000;
          break;
        case 'f': if (document.fullscreenElement) void document.exitFullscreen(); else void video.requestFullscreen(); break;
        case 'm': video.muted = !video.muted; break;
        default: return;
      }
      event.preventDefault();
    }
    window.addEventListener('keydown', keydown);
    window.addEventListener('beforeunload', save);
    return () => {
      disposed = true;
      save();
      clearInterval(timer);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('beforeunload', save);
      video.onpause = video.onended = video.onerror = video.onloadedmetadata = null;
      destroy?.();
      video.removeAttribute('src');
      video.load();
    };
  }, [source, attempt, close]);
  return <main className="player">
    <header><button onClick={close}>‹ Back</button><strong>{source.title}</strong></header>
    <video controls autoPlay ref={ref} crossOrigin={source.subtitles?.length ? 'anonymous' : undefined}>
      {source.subtitles?.map(track => <track key={track.url} kind="subtitles" src={track.url} label={track.name} />)}
    </video>
    {failed && <div className="failure" role="alert">
      <h2>Playback interrupted</h2><p>Check the connection or choose another source. Some codecs are unsupported.</p>
      <button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry</button>
      <button onClick={close}>Go back</button>
    </div>}
  </main>;
}
