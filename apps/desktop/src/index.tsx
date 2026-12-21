import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MediaDetails } from '@cinebox/core/types';
import type { MovieCollection } from '@cinebox/core/types/collections';
import { getOrderedCollectionItems } from '@cinebox/core/utils/collections';
import { formatClockTime } from '@cinebox/core/utils/media';
import { initialEpisode, type Card, type Category, type Home, type Recent, type Source } from './catalog';
import { Player } from './Player';
import './style.css';

const api = window.cinebox;
const sections = { all: 'Home', movies: 'Movies', series: 'Series', anime: 'Anime', sagas: 'Sagas' };
const filters = { '4k': '4K Ultra HD', bollywood: 'Bollywood', gujarati: 'Gujarati' };
const headings = { ...sections, ...filters };

function Cover({ item, wide = false }: { item: Pick<Card, 'title' | 'posterUrl' | 'backdropUrl' | 'fallbackPosterUrl'>; wide?: boolean }) {
  const [failed, setFailed] = useState(0);
  const urls = wide ? [item.backdropUrl, item.posterUrl] : [item.posterUrl, item.fallbackPosterUrl, item.backdropUrl];
  const url = urls.filter(Boolean)[failed];
  return url ? <img src={url} alt="" loading={wide ? 'eager' : 'lazy'} onError={() => setFailed(n => n + 1)} />
    : <span className="placeholder">{item.title}</span>;
}

function Shelf({ items, select, rail = false }: { items: Card[]; select: (item: Card) => void; rail?: boolean }) {
  return <div className={rail ? 'shelf rail' : 'shelf'}>{items.map(item =>
    <button className="poster" key={item.key} onClick={() => select(item)}>
      <Cover item={item} />
      <strong>{item.title}</strong>
      <small>{[item.year, item.mediaType === 'series' ? 'Series' : 'Movie', item.rating && '★ ' + item.rating].filter(Boolean).join(' · ')}</small>
    </button>)}</div>;
}

function Continue({ items, select }: { items: Recent[]; select: (item: Recent) => void }) {
  if (!items.length) return null;
  return <><h2>Continue watching</h2><div className="rail recent">{items.map(item =>
    <button className="poster" key={item.key} onClick={() => select(item)}>
      <Cover item={item} wide />
      <progress aria-label={'Progress for ' + item.title} max={item.duration} value={item.seconds} />
      <strong>{item.title}</strong>
      <small>{item.episode ? `S${item.season} · E${item.episode}　` : ''}
        {formatClockTime(item.seconds)} / {formatClockTime(item.duration)}</small>
    </button>)}</div></>;
}

function Spotlight({ slides, select }: { slides: Home['slides']; select: (item: Card) => void }) {
  const [slide, setSlide] = useState(0);
  if (!slides.length) return null;
  const { item, eyebrow } = slides[slide % slides.length];
  return <section className="hero">
    <Cover key={item.key} item={item} wide />
    <div><small>{[eyebrow, item.year, item.rating && '★ ' + item.rating].filter(Boolean).join('　·　')}</small>
      <h1>{item.title}</h1><p>{item.description}</p>
      <button className="primary" onClick={() => select(item)}>View details　›</button>
    </div>
    <nav aria-label="Spotlight">{slides.map((row, i) =>
      <button key={row.item.key} aria-label={row.item.title} aria-pressed={slide === i} onClick={() => setSlide(i)} />)}</nav>
  </section>;
}

function Details({ item, play, back }: { item: Card; play: (source: Source) => void; back: () => void }) {
  const [details, setDetails] = useState<MediaDetails>();
  const [series, setSeries] = useState(item.mediaType === 'series');
  const [season, setSeason] = useState(Number(localStorage.getItem(item.key + ':season')) || (series ? 1 : 0));
  const [episode, setEpisode] = useState(Number(localStorage.getItem(item.key + ':episode')) || (series ? 1 : 0));
  const [rows, setRows] = useState<{ id: string; label: string }[]>([]);
  const [status, setStatus] = useState('');
  const [metadataError, setMetadataError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [resolving, setResolving] = useState(false);
  const [resume, setResume] = useState(0);
  const current = details?.seasons?.find(row => row.number === season);
  useEffect(() => {
    let active = true;
    setMetadataError(false);
    api.details(item.key).then(data => {
      if (!active) return;
      setDetails(data);
      if (data.seasons?.length) {
        const first = data.seasons.find(row => row.number === season) ?? data.seasons[0];
        setSeries(true);
        setSeason(first.number);
        setEpisode(previous => initialEpisode(first, previous));
      }
    }).catch(() => { if (active) setMetadataError(true); });
    return () => { active = false; };
  }, [item.key, retry]);
  useEffect(() => {
    let active = true;
    setRows([]);
    setResume(0);
    setStatus('Looking for sources…');
    api.position(item.key, season, episode).then(point => {
      if (active) setResume(point?.seconds ?? (Number(localStorage.getItem(`position:${item.key}:${season}:${episode}`)) || 0));
    });
    const timer = setTimeout(() => {
      api.releases(item.key, season, episode).then(data => {
        if (active) { setRows(data); setStatus(data.length ? '' : 'No sources for this selection.'); }
      }).catch(() => { if (active) setStatus('Could not reach the providers.'); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [item.key, season, episode, retry]);
  async function start(id: string) {
    setResolving(true);
    setStatus('Connecting to the stream…');
    try {
      const source = await api.play(id, resume);
      localStorage.setItem(item.key + ':season', String(season));
      localStorage.setItem(item.key + ':episode', String(episode));
      play(source);
    } catch (e) {
      setStatus(String(e).includes('Install VLC') ? 'Install VLC media player to play this title.' : 'Source unavailable. Try another release.');
    } finally { setResolving(false); }
  }
  return <main>
    <button onClick={back} disabled={resolving}>‹ Back</button>
    <section className="details">
      <Cover item={item} />
      <div><small>{[item.year, details?.duration, details?.genres?.join(', ')].filter(Boolean).join(' · ')}</small>
        <h1>{item.title}</h1><p>{details?.description || item.description}</p>
        {metadataError && <p>Episode information unavailable. <button onClick={() => setRetry(n => n + 1)}>Retry</button></p>}
        {series && <fieldset disabled={resolving}>
          {current ? <>
            <label>Season or arc <select value={season} onChange={e => {
              const next = details!.seasons!.find(row => row.number === +e.target.value)!;
              setSeason(next.number); setEpisode(initialEpisode(next, 0));
            }}>{details!.seasons!.map(row => <option key={row.number} value={row.number}>{row.label || 'Season ' + row.number}</option>)}</select></label>
            <div className="episodes" aria-label="Episodes">{current.episodes.map(ep =>
              <button key={ep.number} aria-pressed={episode === ep.number} onClick={() => setEpisode(ep.number)}
                title={ep.title || ep.fillerType || 'Episode ' + ep.number}>E{ep.number}{ep.title && ' · ' + ep.title}</button>)}</div>
          </> : <>
            <label>Season <input type="number" min="1" max="9999" value={season}
              onChange={e => { setSeason(Math.max(1, Number(e.target.value))); setEpisode(1); }} /></label>
            <label>Episode <input type="number" min="1" max="9999" value={episode}
              onChange={e => setEpisode(Math.max(1, Number(e.target.value)))} /></label>
          </>}
        </fieldset>}
        <h2>{series ? 'Episode ' + episode + ' · ' : ''}{resume ? 'Resume at ' + formatClockTime(resume) : 'Choose a source'}</h2>
        {status && <p role="status">{status} {!resolving && !status.endsWith('…') && <button onClick={() => setRetry(n => n + 1)}>Retry</button>}</p>}
        {rows.map(row => <button className="source" key={row.id} disabled={resolving} onClick={() => start(row.id)}>▶　{row.label}</button>)}
      </div>
    </section>
  </main>;
}

function Saga({ saga, select, back }: { saga: MovieCollection; select: (item: Card) => void; back: () => void }) {
  const [chronological, setOrder] = useState(false);
  const [status, setStatus] = useState('');
  const [matches, setMatches] = useState<Card[]>([]);
  const [busy, setBusy] = useState(false);
  const films = getOrderedCollectionItems(saga, chronological ? 'chronological' : 'release');
  async function find(imdbId: string) {
    setBusy(true); setStatus('Finding releases…'); setMatches([]);
    try {
      const results = await api.film(imdbId);
      if (results.length === 1) select(results[0]);
      else { setMatches(results); setStatus(results.length ? 'Choose a season' : 'No match found. Try another film.'); }
    } catch { setStatus('Lookup failed. Select the film to retry.'); }
    finally { setBusy(false); }
  }
  return <main>
    <button onClick={back}>‹ All sagas</button><h1>{saga.title}</h1><p>{saga.description}</p>
    {saga.chronologicalOrder?.length ? <nav className="order">
      <button aria-pressed={!chronological} onClick={() => setOrder(false)}>Release order</button>
      <button aria-pressed={chronological} onClick={() => setOrder(true)}>Chronological</button>
    </nav> : null}
    {status && <div role="status" className="notice">{status}{matches.map((row, i) => <button key={row.key} onClick={() => select(row)}>Season {i + 1}</button>)}</div>}
    <div className="shelf films">{films.map((film, i) =>
      <button className="poster" key={film.imdbId} disabled={busy} onClick={() => find(film.imdbId)}>
        <Cover item={film} /><strong>{i + 1}. {film.title}</strong><small>{film.year} · {film.runtime}</small>
      </button>)}</div>
  </main>;
}

function App() {
  const [category, setCategory] = useState<Category>('all');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Card[]>([]);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [home, setHome] = useState<Home>();
  const [sagas, setSagas] = useState<MovieCollection[]>([]);
  const [saga, showSaga] = useState<MovieCollection>();
  const [detail, select] = useState<Card>();
  const [source, play] = useState<Source>();
  const [status, setStatus] = useState('');
  const [retry, setRetry] = useState(0);
  const [fileError, setFileError] = useState('');
  const close = useCallback(() => play(undefined), []);
  const scroll = useRef(0);
  const front = category === 'all' && !search;
  useEffect(() => {
    if (!source) void api.recent().then(setRecent);
  }, [source]);
  useEffect(() => { void api.sagas().then(setSagas); }, []);
  useEffect(() => {
    let active = true;
    setItems([]);
    if (category === 'sagas') { setStatus(''); return; }
    setStatus('Loading titles…');
    const load = async () => {
      if (front) {
        const feeds = await api.home(retry > 0);
        if (active) { setHome(feeds); setStatus(feeds.rows.length ? '' : 'Catalog unavailable.'); }
      } else {
        const data = await api.browse(category, search);
        if (active) { setItems(data); setStatus(data.length ? '' : 'No titles found.'); }
      }
    };
    load().catch(() => { if (active) setStatus('Catalog unavailable. You can still open a local video.'); });
    return () => { active = false; };
  }, [category, search, retry]);
  function choose(item: Card) {
    scroll.current = window.scrollY;
    select(item); window.scrollTo(0, 0);
  }
  async function open(key?: string) {
    setFileError('');
    try { const file = key ? await api.reopen(key) : await api.open(); if (file) play(file); }
    catch { setFileError('Could not start VLC. Install VLC media player and check your file.'); }
  }
  if (source) return <Player source={source} close={close} />;
  if (detail) return <Details item={detail} play={play} back={() => {
    select(undefined); requestAnimationFrame(() => window.scrollTo(0, scroll.current));
  }} />;
  if (saga) return <Saga saga={saga} select={choose} back={() => showSaga(undefined)} />;
  function navigate(tab: Category) {
    setCategory(tab); setQuery(''); setSearch(''); setRetry(0); window.scrollTo(0, 0);
  }
  const filtered = sagas.filter(row => row.title.toLowerCase().includes(search.toLowerCase()) ||
    row.items.some(film => film.title.toLowerCase().includes(search.toLowerCase())));
  return <>
    <header><strong className="brand">CineBox</strong>
      <nav>{Object.entries(sections).map(([tab, label]) =>
        <button aria-pressed={category === tab} key={tab} onClick={() => navigate(tab as Category)}>{label}</button>)}</nav>
      <form onSubmit={e => { e.preventDefault(); setSearch(query.trim()); }}>
        <input type="search" aria-label="Search titles" placeholder={category === 'anime' ? 'Search anime' : category === 'sagas' ? 'Search sagas' : 'Search titles'}
          maxLength={150} value={query} onChange={e => { setQuery(e.target.value); if (!e.target.value) setSearch(''); }} />
      </form>
      <button data-open onClick={() => open()}>Open file</button>
    </header>
    <main>
      {fileError && <p role="alert">{fileError}</p>}
      {front && home && <Spotlight slides={home.slides} select={choose} />}
      {front && <nav className="filters">{Object.entries(filters).map(([key, label]) =>
        <button key={key} onClick={() => navigate(key as Category)}>{label}</button>)}</nav>}
      {front && <Continue items={recent} select={row => row.local ? open(row.key) : choose(row)} />}
      {!front && <h2>{search ? 'Results for “' + search + '”' : headings[category]}</h2>}
      {status && <div role="status" className="status">{status}
        {!status.endsWith('…') && <button onClick={() => setRetry(n => n + 1)}>Retry</button>}</div>}
      {front && home?.rows.map(row => <section key={row.title}><h2>{row.title}</h2><Shelf rail items={row.items} select={choose} /></section>)}
      {(front || category === 'sagas') && <section>
        {front && <h2><button className="more" onClick={() => navigate('sagas')}>Sagas　›</button></h2>}
        <div className={front ? 'shelf rail' : 'shelf'}>{(front ? sagas.slice(0, 12) : filtered).map(row =>
          <button className="poster" key={row.slug} onClick={() => { showSaga(row); window.scrollTo(0, 0); }}>
            <Cover item={row} /><strong>{row.title}</strong><small>{row.items.length} titles</small>
          </button>)}</div>
        {!front && !filtered.length && <p>No matching sagas.</p>}
      </section>}
      {!front && category !== 'sagas' && <Shelf items={items} select={choose} />}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
