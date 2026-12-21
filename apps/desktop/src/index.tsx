import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState } from 'react';
import type { MediaDetails } from '@cinebox/core/types';
import { formatClockTime } from '@cinebox/core/utils/media';
import type { Card, Category, Source } from './catalog';
import { Player, progress } from './Player';
import './style.css';

const api = window.cinebox;
const sections = { all: 'Discover', movies: 'Movies', series: 'Series', anime: 'Anime' };

function Cover({ item }: { item: Card }) {
  const [missing, setMissing] = useState(false);
  const image = item.posterUrl || item.backdropUrl;
  return image && !missing ? <img src={image} alt="" loading="lazy" onError={() => setMissing(true)} />
    : <span className="placeholder">{item.title}</span>;
}

function Shelf({ items, select }: { items: Card[]; select: (item: Card) => void }) {
  return <div className="shelf">{items.map(item =>
    <button className="poster" key={item.key} onClick={() => select(item)}>
      <Cover item={item} />
      <strong>{item.title}</strong>
      <small>{[item.year, item.mediaType === 'series' ? 'Series' : 'Movie'].filter(Boolean).join(' · ')}</small>
    </button>)}</div>;
}

function Details({ item, play, back }: { item: Card; play: (source: Source) => void; back: () => void }) {
  const [details, setDetails] = useState<MediaDetails>();
  const series = item.mediaType === 'series';
  const [season, setSeason] = useState(Number(localStorage.getItem(item.key + ':season')) || (series ? 1 : 0));
  const [episode, setEpisode] = useState(Number(localStorage.getItem(item.key + ':episode')) || (series ? 1 : 0));
  const [rows, setRows] = useState<{ id: string; label: string }[]>([]);
  const [status, setStatus] = useState('');
  const [retry, setRetry] = useState(0);
  const [resolving, setResolving] = useState(false);
  useEffect(() => {
    let active = true;
    api.details(item.key).then(data => { if (active) setDetails(data); }).catch(() => {});
    return () => { active = false; };
  }, [item.key, retry]);
  useEffect(() => {
    let active = true;
    setRows([]);
    setStatus('Looking for sources…');
    const timer = setTimeout(() => {
      api.releases(item.key, season, episode).then(data => {
        if (active) { setRows(data); setStatus(data.length ? '' : 'No sources for this selection.'); }
      }).catch(() => { if (active) setStatus('Could not reach the providers.'); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [item.key, season, episode, retry]);
  const key = [item.key, season, episode].join(':');
  const resume = progress(key);
  async function start(id: string) {
    setResolving(true);
    setStatus('Connecting to the stream…');
    try {
      const source = await api.play(id);
      localStorage.setItem(item.key + ':season', String(season));
      localStorage.setItem(item.key + ':episode', String(episode));
      play({ ...source, key, title: item.title + (series ? ` · S${season} E${episode}` : '') });
    } catch {
      setStatus('Source unavailable. Try a different release.');
    } finally { setResolving(false); }
  }
  const episodes = details?.seasons?.find(row => row.number === season)?.episodes;
  return <main>
    <button onClick={back} disabled={resolving}>‹ Browse</button>
    <section className="details">
      <Cover item={item} />
      <div><small>{[item.year, details?.duration, details?.genres?.join(', ')].filter(Boolean).join(' · ')}</small>
        <h1>{item.title}</h1><p>{details?.description || item.description}</p>
        {series && <fieldset disabled={resolving}>
          <label>Season <input type="number" min="1" max="9999" value={season}
            onChange={e => { setSeason(Math.max(1, Number(e.target.value))); setEpisode(1); }} /></label>
          <label>Episode <input type="number" min="1" max="9999" value={episode}
            onChange={e => setEpisode(Math.max(1, Number(e.target.value)))} /></label>
          {episodes?.length ? <select aria-label="Episode title" value={episode} onChange={e => setEpisode(Number(e.target.value))}>
            {episodes.map(ep => <option key={ep.number} value={ep.number}>{ep.number}. {ep.title || 'Episode ' + ep.number}</option>)}
          </select> : null}
        </fieldset>}
        <h2>{resume ? 'Resume at ' + formatClockTime(resume) : 'Choose a source'}</h2>
        {status && <p role="status">{status} {!resolving && !status.endsWith('…') && <button onClick={() => setRetry(n => n + 1)}>Retry</button>}</p>}
        {rows.map(row => <button className="source" key={row.id} disabled={resolving} onClick={() => start(row.id)}>▶　{row.label}</button>)}
      </div>
    </section>
  </main>;
}

function App() {
  const [category, setCategory] = useState<Category>('all');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Card[]>([]);
  const [recent, setRecent] = useState<Card[]>([]);
  const [detail, select] = useState<Card>();
  const [source, play] = useState<Source>();
  const [status, setStatus] = useState('');
  const [retry, setRetry] = useState(0);
  const close = useCallback(() => play(undefined), []);
  useEffect(() => {
    if (!source) void api.recent().then(setRecent);
  }, [source]);
  useEffect(() => {
    let active = true;
    setItems([]);
    setStatus('Loading titles…');
    api.browse(category, search).then(data => {
      if (active) { setItems(data); setStatus(data.length ? '' : 'No titles found.'); }
    }).catch(() => { if (active) setStatus('Catalog unavailable. You can still open a local video.'); });
    return () => { active = false; };
  }, [category, search, retry]);
  if (source) return <Player source={source} close={close} />;
  if (detail) return <Details item={detail} play={play} back={() => select(undefined)} />;
  const featured = items[0];
  const watching = recent.filter(item => {
    const key = [item.key, localStorage.getItem(item.key + ':season'), localStorage.getItem(item.key + ':episode')].join(':');
    return progress(key) > 0;
  });
  return <>
    <header><strong className="brand">CineBox</strong>
      <nav>{(Object.keys(sections) as Category[]).map(tab =>
        <button aria-pressed={!search && category === tab} key={tab} onClick={() => {
          setCategory(tab); setQuery(''); setSearch('');
        }}>{sections[tab]}</button>)}</nav>
      <form onSubmit={e => { e.preventDefault(); setSearch(query.trim()); setRetry(n => n + 1); }}>
        <input type="search" aria-label="Search titles" placeholder="Search titles" maxLength={150} value={query}
          onChange={e => { setQuery(e.target.value); if (!e.target.value) setSearch(''); }} />
      </form>
      <button data-open onClick={async () => { const file = await api.open(); if (file) play(file); }}>Open file</button>
    </header>
    <main>
      {!search && featured && <div className="hero">
        <Cover item={{ ...featured, posterUrl: featured.backdropUrl || featured.posterUrl }} />
        <div><small>{featured.year}　{featured.mediaType === 'series' ? 'Series' : 'Movie'}</small>
          <h1>{featured.title}</h1><button className="primary" onClick={() => select(featured)}>View details　›</button></div>
      </div>}
      {!search && watching.length > 0 && <><h2>Continue watching</h2><Shelf items={watching} select={select} /></>}
      <h2>{search ? 'Results for “' + search + '”' : sections[category]}</h2>
      {status && <div role="status" className="status">{status}
        {!status.endsWith('…') && <button onClick={() => setRetry(n => n + 1)}>Retry</button>}</div>}
      <Shelf items={items} select={select} />
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
