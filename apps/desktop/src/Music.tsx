import { onlineSongs, searchSongs, songLength } from '@cinebox/core/utils/onlineMusic';
import { useEffect, useMemo, useRef, useState } from 'react';
import { listenCredit, musicQueue, radioModes, recordListen, songFromName, type RadioMode, type Song, type Taste } from '@cinebox/core/utils/music';

const tasteKey = 'cinebox.music.taste';
function readTaste(): Taste {
  try { return JSON.parse(localStorage.getItem(tasteKey) || '{}') ?? {}; }
  catch { return {}; }
}

export function ModeSwitch({ music, onChange }: { music: boolean; onChange: () => void }) {
  return <nav className="mode-switch" aria-label="Media">
    <button aria-pressed={!music} onClick={() => music && onChange()}>OTT</button>
    <button aria-pressed={music} onClick={() => !music && onChange()}>Music</button>
  </nav>;
}

export function Music({ back }: { back: () => void }) {
  const [songs, setSongs] = useState<Song[]>([]);
  const [taste, setTaste] = useState(readTaste);
  const [mode, setMode] = useState<RadioMode>('Balanced');
  const [recent, setRecent] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [privateMode, setPrivateMode] = useState(false);
  const [tab, setTab] = useState('My mix');
  const [error, setError] = useState('');
  const [db, setDb] = useState<IDBDatabase>();
  const audio = useRef<HTMLAudioElement>(null);
  const catalog = useMemo(() => [...songs, ...onlineSongs], [songs]);
  const active = catalog.find(s => s.id === recent[0]);
  const queue = useMemo(() => musicQueue(catalog, taste, mode, recent), [catalog, taste, mode, recent]);
  const source = tab === 'Library' ? songs : tab === 'Liked' ? catalog.filter(song => taste[song.id]?.liked)
    : tab === 'Online' ? onlineSongs : query.trim() ? catalog : queue;
  const filtered = query.trim() ? searchSongs(source, query) : source;

  useEffect(() => {
    const request = indexedDB.open('cinebox-music', 1);
    let closed = false;
    request.onupgradeneeded = () => request.result.createObjectStore('songs');
    request.onerror = () => setError('Cannot open the local library.');
    request.onsuccess = () => {
      if (closed) return request.result.close();
      const keys = request.result.transaction('songs').objectStore('songs').getAllKeys();
      keys.onsuccess = () => {
        setSongs(keys.result.map(id => songFromName(String(id))));
        setDb(request.result);
      };
    };
    return () => {
      closed = true;
      if (request.readyState === 'done') request.result?.close();
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const element = audio.current!;
    let url = '';
    let disposed = false;
    function start(src: string) {
      element.src = src;
      void element.play().catch(() => { if (!disposed) setError('Playback failed. Check your connection or try another song.'); });
    }
    if (active.provider) start(active.id);
    else if (db) {
      const read = db.transaction('songs').objectStore('songs').get(active.id);
      read.onsuccess = () => {
        if (disposed || !read.result) return;
        url = URL.createObjectURL(read.result);
        start(url);
      };
    }
    return () => {
      disposed = true;
      element.pause();
      element.removeAttribute('src');
      element.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [active, db]);

  function save(value: Taste) {
    setTaste(value);
    localStorage.setItem(tasteKey, JSON.stringify(value));
  }

  function play(song?: Song, skipped = true) {
    const element = audio.current!;
    if (active && song === active) {
      element.currentTime = 0;
      void element.play();
      return;
    }
    if (!privateMode && active && !element.error) {
      let heard = 0;
      for (let i = 0; i < element.played.length; i++) heard += element.played.end(i) - element.played.start(i);
      save(recordListen(taste, active.id, listenCredit(heard, element.duration, skipped)));
    }
    setRecent(song ? [song.id, ...recent.filter(id => id !== song.id)].slice(0, 21) : []);
    setError('');
  }

  function importFiles(files: File[]) {
    if (!db || !files.length) return;
    const transaction = db.transaction('songs', 'readwrite');
    const store = transaction.objectStore('songs');
    const added: Song[] = [];
    const ids = new Set(songs.map(s => s.id));
    for (const file of files) {
      if (ids.has(file.name) || !file.type.startsWith('audio/')) continue;
      store.add(file, file.name);
      ids.add(file.name);
      added.push(songFromName(file.name));
    }
    transaction.oncomplete = () => {
      setSongs(existing => [...existing, ...added]);
      setTab('Library');
      setQuery('');
      setError(added.length ? '' : 'No new audio files. Files with matching names are skipped.');
    };
    transaction.onabort = () => setError('Could not save the files. Check available storage.');
  }

  return <>
    <header><strong className="brand">CineBox</strong><ModeSwitch music onChange={back} /></header>
    <main className="music">
    <h1>Music</h1>
    <p>Stream {onlineSongs.length} free recordings from Internet Archive and Wikimedia Commons.</p>
    <input type="search" aria-label="Search music" placeholder="Songs, artists or genres" value={query} onChange={e => setQuery(e.target.value)} />
    <nav>{['My mix', 'Online', 'Liked', 'Library'].map(name =>
      <button key={name} aria-pressed={tab === name} onClick={() => { setTab(name); setQuery(''); }}>{name}</button>)}</nav>
    {tab === 'Library' && <input type="file" accept="audio/*" multiple disabled={!db} aria-label="Add songs"
      onChange={event => { importFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }} />}
    {error && <p role="alert">{error}</p>}
    <nav>{radioModes.map(value => <button key={value} aria-pressed={mode === value} onClick={() => setMode(value)}>{value}</button>)}

      <button aria-pressed={privateMode} onClick={() => setPrivateMode(!privateMode)}>{privateMode ? 'Resume history' : 'Pause history'}</button>
      <button onClick={() => {
        if (window.confirm('Clear listening history and keep likes?')) {
          save(Object.fromEntries(songs.filter(s => taste[s.id]?.liked).map(s => [s.id, { liked: true }])));
          setRecent(active ? [active.id] : []);
        }
      }}>Clear history</button>
    </nav>
    <div className="music-controls">
      <strong>{active?.title ?? 'My mix'}</strong>
      <audio controls ref={audio} onEnded={() => play(queue[0], false)} />
      {active && queue.length > 0 && <button className="primary" onClick={() => play(queue[0])}>Next · {queue[0].title}</button>}
      {!active && filtered.length > 0 && <button className="primary" onClick={() => play(filtered[0])}>Play · {filtered[0].title}</button>}
    </div>
    {!filtered.length && <p>{query ? 'No matches in this catalog.' : tab === 'Liked' ? 'Like a song to save it here.' : 'Add audio files from your device.'}</p>}
    {filtered.map(song => <div key={song.id} className="music-row">
      <button aria-pressed={song === active} onClick={() => play(song)}>{song.title} {song.artist && ' · ' + song.artist}</button>
      {song.provider && <small>{song.provider} · CC0 · {songLength(song.duration ?? 0)}</small>}
      <button aria-pressed={!!taste[song.id]?.liked} onClick={() => save({ ...taste, [song.id]: { ...taste[song.id], liked: !taste[song.id]?.liked } })}>
        {taste[song.id]?.liked ? 'Liked' : 'Like'}</button>
      {!song.provider && <button onClick={() => {
        if (!db) return;
        const remove = db.transaction('songs', 'readwrite').objectStore('songs').delete(song.id);
        remove.transaction!.oncomplete = () => {
          setSongs(rows => rows.filter(s => s.id !== song.id));
          setRecent(ids => ids[0] === song.id ? [] : ids.filter(id => id !== song.id));
          const updated = { ...taste };
          delete updated[song.id];
          save(updated);
        };
      }}>Remove</button>}
    </div>)}
  </main></>;
}
