import type { AniDiskServer } from '@cinebox/core/providers/deadtoons/anidisk';
import { useEffect, useState } from 'react';
import { formatClockTime } from '@cinebox/core/utils/media';
import { type Card, type Guide, type Source } from './catalog';

const api = window.cinebox;
type Choice = { id: string; source: string; label: string };
type Selection = { season: number; episode: number };

function ShareButton({ copy }: { copy: () => Promise<void> }) {
  const [label, setLabel] = useState('Share');
  return <button title="Copy CineBox link" onClick={() => copy().then(() => setLabel('Copied')).catch(() => setLabel('Retry'))
    .finally(() => setTimeout(() => setLabel('Share'), 2200))}>{label}</button>;
}

function DeadToonsOption({ titleKey, episode, season, shared }: { titleKey: string; episode: number; season: number; shared?: string }) {
  const [servers, setServers] = useState<AniDiskServer[]>();
  const [playing, setPlaying] = useState<AniDiskServer>();
  const [available, setAvailable] = useState<boolean>();
  useEffect(() => {
    let active = true;
    api.deadToons(titleKey, episode).then(result => {
      if (!active) return;
      setAvailable(result);
      if (result) api.aniDisk(titleKey, episode).then(rows => {
        if (active) setServers(rows);
      }).catch(() => { if (active) setServers([]); });
    }).catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, [titleKey, episode]);
  if (available === undefined) return <small role="status">Checking DeadToons…</small>;
  if (!available) return null;
  return <>
    {!servers && <small role="status">Checking AniDisk servers…</small>}
    {servers?.map(server => <div className="source-row" key={server.name}>
      <button className="source" disabled={!server.url} onClick={() => setPlaying(server)}>
        {shared === server.name.toLowerCase() && 'Shared · '}AniDisk · {server.name}{!server.url && ' · Unavailable'}</button>
      {server.url && <ShareButton copy={() => api.copyLink(titleKey, undefined, server.name.toLowerCase(), season, episode)} />}
    </div>)}
    <button className="source" onClick={() => api.deadToons(titleKey, episode, true)
      .catch(() => setAvailable(false))}>DeadToons · Open AniDisk in browser ↗</button>
    {playing?.url && <dialog className="anidisk" ref={node => { if (node && !node.open) node.showModal(); }}
      onClose={() => setPlaying(undefined)} aria-label={playing.name}>
      <form method="dialog"><button>Close player</button>　AniDisk · {playing.name} · E{episode}</form>
      <iframe title={playing.name} src={playing.url} allowFullScreen sandbox="allow-scripts allow-same-origin" />
    </dialog>}
  </>;
}

export function Details({ item, play, back, choose }: { item: Card; choose: (item: Card) => void; play: (source: Source) => void; back: () => void }) {
  const [guide, setGuide] = useState<Guide>();
  const [tab, setTab] = useState<number | 'all' | 'packs'>(0);
  const [hideFiller, setHideFiller] = useState(false);
  const [rows, setRows] = useState<Choice[]>([]);
  const [selected, setSelected] = useState<Selection>();
  const [status, setStatus] = useState('');
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const seasons = guide?.seasons ?? [];
  const active = seasons.find(row => row.number === tab);
  const visible = tab === 'all' ? seasons : active ? [active] : [];
  const savedSeason = guide?.last?.season ?? Number(localStorage.getItem(item.key + ':season'));
  const savedEpisode = guide?.last?.episode ?? Number(localStorage.getItem(item.key + ':episode'));
  const episodes = visible.flatMap(row => row.episodes);
  const shown = episodes.filter(ep => !hideFiller || ep.fillerType !== 'filler');
  const current = shown.find(ep => ep.season === savedSeason && ep.number === savedEpisode) ?? shown[0];
  const target = current ? { season: current.season, episode: current.number } : { season: 0, episode: 0 };

  function position({ season, episode }: Selection) {
    return guide?.positions[season + ':' + episode]?.seconds ??
      (Number(localStorage.getItem(`position:${item.key}:${season}:${episode}`)) || 0);
  }
  useEffect(() => {
    let active = true;
    setStatus('Loading details…');
    setGuide(undefined);
    setRows([]);
    setSelected(undefined);
    api.details(item.key).then(async data => {
      if (!active) return;
      setGuide(data);
      const seasons = data.seasons ?? [];
      if (item.shared?.source) {
        const { season, episode, source } = item.shared;
        setTab(season || seasons[0]?.number || 0);
        setSelected({ season, episode });
        const choices = await api.releases(item.key, season, episode);
        if (!active) return;
        const match = choices.find(row => row.source === source);
        setRows(match ? [match, ...choices.filter(row => row !== match)] : choices);
        setStatus(!match && source.length === 24 ? 'Shared source unavailable. Try another source.' : '');
      } else if (seasons.length) {
        setTab(seasons.find(row => row.number === (data.last?.season ?? savedSeason))?.number ?? seasons[0].number);
        setStatus('');
      } else {
        const releases = await api.releases(item.key, 0, 0);
        if (!active) return;
        setRows(releases);
        setSelected({ season: 0, episode: 0 });
        setStatus(releases.length ? '' : 'No available sources. Try again later.');
      }
    }).catch(() => { if (active) setStatus('Unable to load this title.'); });
    return () => { active = false; };
  }, [item.key, retry]);

  async function start(row: Choice, selection: Selection) {
    setBusy(true);
    setStatus('Connecting to the stream…');
    try {
      const source = await api.play(row.id, position(selection));
      localStorage.setItem(item.key + ':season', String(selection.season));
      localStorage.setItem(item.key + ':episode', String(selection.episode));
      play(source);
    } catch (e) {
      setStatus(String(e).includes('Install VLC') ? 'Install VLC media player to play this title.' : 'Source unavailable. Choose another release.');
    } finally { setBusy(false); }
  }

  async function load(selection: Selection, autoplay: boolean) {
    setBusy(true);
    setSelected(selection);
    setRows([]);
    setStatus('Looking for sources…');
    try {
      const releases = await api.releases(item.key, selection.season, selection.episode);
      setRows(releases);
      setStatus(releases.length ? '' : 'No in-app streams for this episode.');
      if (autoplay && releases.length) await start(releases[0], selection);
    } catch { setStatus('Could not reach the providers.'); }
    finally { setBusy(false); }
  }

  function switchTab(value: typeof tab) {
    setTab(value);
    setRows([]);
    setSelected(undefined);
    setStatus('');
    if (value === 'packs') void load({ season: 0, episode: 0 }, false);
  }

  const message = status && <p role="status">{status} {!busy && !status.endsWith('…') &&
    <button onClick={() => selected ? load(selected, false) : setRetry(n => n + 1)}>Retry</button>}</p>;
  const sources = rows.map(row =>
    <div className="source-row" key={row.id}>
      <button className="source" disabled={busy} onClick={() => start(row, selected!)}>
        {row.source === item.shared?.source ? 'Shared source · ' : '▶　'}{row.label}</button>
      <ShareButton copy={() => api.copyLink(item.key, row.id)} />
    </div>);
  const resume = position(target);
  const art = guide?.backdropUrl || item.backdropUrl || guide?.posterUrl || item.posterUrl;
  const poster = guide?.posterUrl || item.posterUrl;
  const hasArcs = guide?.anime && seasons.some(row => row.posterUrl);
  return <main className="title-page">
    <section className="title-hero">
      {art && <img className="backdrop" src={art} alt="" />}
      <button className="back" onClick={back} disabled={busy}>‹ Back</button>
      {poster && <img className="cover" src={poster} alt="" />}
      <div className="synopsis">
        <small>{[guide?.year || item.year, guide?.duration, guide?.imdbRating && '★ ' + guide.imdbRating, guide?.genres?.slice(0, 3).join(' · ')].filter(Boolean).join('　')}</small>
        <h1>{guide?.title || item.title}</h1>
        <ShareButton copy={() => api.copyLink(item.key)} />
        <p>{guide?.description || item.description}</p>
        {(current || (!seasons.length && rows.length > 0)) &&
          <button className="primary" disabled={busy} onClick={() => current ? load(target, true) : start(rows[0], target)}>
            ▶　{resume ? 'Resume ' + formatClockTime(resume) : 'Play'}{current ? ` · S${target.season} E${target.episode}` : ''}
          </button>}
      </div>
    </section>
    {seasons.length > 0 && <section className="guide">
      <div className="guide-head"><h2>{hasArcs ? 'Arcs & Episodes' : 'Seasons & Episodes'}</h2>
        {guide?.nextSeries && <button disabled={busy} onClick={() => choose(guide.nextSeries!)}>
          Next series · {guide.nextSeries.title}</button>}
        {episodes.some(ep => ep.fillerType === 'filler') && <button aria-pressed={hideFiller} onClick={() => setHideFiller(!hideFiller)}>
          {hideFiller ? 'Show filler' : 'Hide filler'}</button>}
      </div>
      <div className={hasArcs ? 'tabs arcs rail' : 'tabs rail'}>
        {seasons.map(row => <button disabled={busy} key={row.number} aria-pressed={row.number === tab}
          onClick={() => switchTab(row.number)}>
          {hasArcs && row.posterUrl && <img src={row.posterUrl} alt="" />}
          <span>{row.label || 'Season ' + row.number}</span>
        </button>)}
        {guide?.packs && <button disabled={busy} aria-pressed={tab === 'packs'} onClick={() => switchTab('packs')}>Complete packs</button>}
        {!guide?.anime && seasons.length > 1 && <button disabled={busy} aria-pressed={tab === 'all'} onClick={() => switchTab('all')}>All seasons</button>}
      </div>
      {tab !== 'packs' && <div className="episode-list">
        {shown.map(ep => {
          const selection = { season: ep.season, episode: ep.number };
          const key = ep.season + ':' + ep.number;
          const point = guide?.positions[key];
          const time = position(selection);
          const expanded = selected?.season === ep.season && selected.episode === ep.number;
          const badge = time ? 'Resume ' + formatClockTime(time) : point ? 'Watched' :
            ep.fillerType === 'filler' ? 'Filler' : ep.fillerType === 'mixed' ? 'Mixed' : '';
          const info = ep.streams ? [...(ep.qualities || []).slice(0, 3), ep.streams + (ep.streams === 1 ? ' stream' : ' streams')].join(' · ') : 'Choose a stream';
          return <article className="episode" key={key}>
            <button className="episode-play" disabled={busy} onClick={() => load(selection, true)}>
              <span className="number">E{String(ep.number).padStart(2, '0')}</span>
              <span><strong>{tab === 'all' ? 'S' + ep.season + ' · ' : ''}{ep.title || 'Episode ' + ep.number}</strong>
                {badge && <em>{badge}</em>}<small>{info}</small>
                {point && time > 0 && <progress max={point.duration} value={time} />}</span>
              <span aria-hidden="true">▶</span>
            </button>
            <button className="options" aria-expanded={expanded} disabled={busy}
              onClick={() => expanded ? setSelected(undefined) : load(selection, false)}>Sources {expanded ? '⌃' : '⌄'}</button>
            {expanded && <div className="options-panel" ref={node => {
              if (
                node &&
                item.shared?.episode === ep.number &&
                (!item.shared.season || item.shared.season === ep.season) &&
                !busy
              ) node.scrollIntoView({ block: 'nearest' });
            }}>{message}{sources}
              {guide?.anime && <DeadToonsOption key={item.key + key} titleKey={item.key} episode={ep.number} season={ep.season} shared={item.shared?.episode === ep.number && (!item.shared.season || item.shared.season === ep.season) ? item.shared.source : undefined} />}
            </div>}
          </article>;
        })}
        {shown.length === 0 && <p>No episodes match this filter.</p>}
      </div>}
    </section>}
    {(!seasons.length || tab === 'packs') && <section className="releases">
      {rows.length > 0 && <h2>Choose a source</h2>}{message}{sources}
    </section>}
  </main>;
}
