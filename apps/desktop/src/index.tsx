import { MUSIC_ENABLED } from '@cinebox/core/utils/music';
import { Music, ModeSwitch } from './Music';
import { appPrefix, sharePrefix } from '@cinebox/core/utils/shareRef';
import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Details } from './Details';
import type { MovieCollection } from '@cinebox/core/types/collections';
import { getOrderedCollectionItems } from '@cinebox/core/utils/collections';
import { formatClockTime } from '@cinebox/core/utils/media';
import { type Card, type Category, type Home, type Recent, type Source } from './catalog';
import { Player } from './Player';
import type { UpdateStatus } from './updater';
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
  const [music, showMusic] = useState(false);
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
  const [update, setUpdate] = useState<UpdateStatus>({ state: 'idle' });
  const [hideUpdate, setHideUpdate] = useState(false);
  const close = useCallback(() => play(undefined), []);
  const scroll = useRef(0);
  const front = category === 'all' && !search;
  useEffect(() => {
    const timer = setTimeout(() => {
      void api.checkUpdate().then(setUpdate).catch(() => {});
    }, 3500);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (update.state !== 'downloading') return;
    const timer = setInterval(() => {
      void api.updateStatus().then(setUpdate).catch(() => {});
    }, 400);
    return () => clearInterval(timer);
  }, [update.state]);
  async function startUpdate() {
    setUpdate(prev => prev.state === 'available' ? { state: 'downloading', version: prev.update.version, progress: 0 } : prev);
    try { setUpdate(await api.installUpdate()); }
    catch { setUpdate({ state: 'error', message: 'Update failed. Try again later.' }); }
  }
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
  const openLink = useCallback((link: string) => {
    setFileError('');
    api.fromLink(link).then(item => {
      select(item);
      window.scrollTo(0, 0);
    }).catch(() => setFileError('Cannot open this CineBox link. Check the link or try again.'));
  }, []);
  useEffect(() => api.onLink(openLink), [openLink]);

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
  if (detail) return <Details key={detail.key + JSON.stringify(detail.shared)} choose={choose} item={detail} play={play} back={() => {
    select(undefined); requestAnimationFrame(() => window.scrollTo(0, scroll.current));
  }} />;
  if (MUSIC_ENABLED && music) return <Music back={() => showMusic(false)} />;
  if (saga) return <Saga saga={saga} select={choose} back={() => showSaga(undefined)} />;
  function navigate(tab: Category) {
    setCategory(tab); setQuery(''); setSearch(''); setRetry(0); window.scrollTo(0, 0);
  }
  const filtered = sagas.filter(row => row.title.toLowerCase().includes(search.toLowerCase()) ||
    row.items.some(film => film.title.toLowerCase().includes(search.toLowerCase())));
  return <>
    <header><strong className="brand">CineBox</strong>
      {MUSIC_ENABLED && <ModeSwitch music={false} onChange={() => showMusic(true)} />}
      <nav>{Object.entries(sections).map(([tab, label]) =>
        <button aria-pressed={category === tab} key={tab} onClick={() => navigate(tab as Category)}>{label}</button>)}</nav>
      <form onSubmit={e => { e.preventDefault(); if ([appPrefix, sharePrefix].some(p => query.trim().startsWith(p))) openLink(query.trim());
        else setSearch(query.trim().slice(0, 150)); }}>
        <input type="search" aria-label="Search titles" placeholder={category === 'anime' ? 'Search anime' : category === 'sagas' ? 'Search sagas' : 'Search or paste CineBox link'}
          maxLength={2048} value={query} onChange={e => { setQuery(e.target.value); if (!e.target.value) setSearch(''); }} />
      </form>
      <button data-open onClick={() => open()}>Open file</button>
    </header>
    <main>
      {!hideUpdate && update.state !== 'idle' && update.state !== 'checking' && (
        <div className="update-bar" role="status">
          <span>
            {update.state === 'available' && `CineBox Desktop v${update.update.version} is available`}
            {update.state === 'downloading' && `Downloading v${update.version}… ${update.progress}%`}
            {(update.state === 'ready' || update.state === 'error') && update.message}
          </span>
          <div>
            {update.state === 'available' && <button className="primary" onClick={startUpdate}>
              {update.update.installMode === 'package' ? 'Download update' : 'Download & install'}
            </button>}
            {update.state !== 'downloading' && <button onClick={() => setHideUpdate(true)}>Dismiss</button>}
          </div>
        </div>
      )}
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
