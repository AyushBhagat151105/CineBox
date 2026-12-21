// Generates assets/data/collections.json from Wikidata SPARQL + Cinemeta (zero API keys).
// Run: node scripts/update-collections.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.resolve(__dirname, '../assets/data/collections.json');
const SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql';
const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const PINGORA_SEARCH_URL = 'https://search.pingora.fyi/collections/post/documents/search';
const USER_AGENT = 'CineBox-Collections/1.0 (https://github.com/AyushBhagat151105/CineBox)';

// Verified Wikidata Q-IDs + optional curated chronological/canon overrides.
const UNIVERSE_DEFS = [
  {
    slug: 'mcu',
    title: 'Marvel Cinematic Universe',
    shortTitle: 'MCU',
    category: 'superhero',
    region: 'hollywood',
    description: 'Every Marvel Studios feature film across the Infinity and Multiverse Sagas.',
    wikidataIds: ['Q642878'],
    extraSeriesIds: [
      'tt9140560', 'tt9208876', 'tt9140554', 'tt10168312', 'tt10160804',
      'tt10234724', 'tt10857164', 'tt10857160', 'tt13157618', 'tt13966962',
      'tt15571732', 'tt18923754', 'tt13623126', 'tt21066182', 'tt23112594',
    ],
    chronologicalOrder: [
      'tt0458339', 'tt4154664', 'tt0371746', 'tt1228705', 'tt0800080', 'tt0800369',
      'tt0848228', 'tt1981115', 'tt1300854', 'tt1843866', 'tt2015381', 'tt3896198',
      'tt2395427', 'tt0478970', 'tt3498820', 'tt3480822', 'tt2250912', 'tt1825683',
      'tt1211837', 'tt3501632', 'tt5095030', 'tt4154756', 'tt4154796', 'tt9376612',
      'tt6320628', 'tt10872600', 'tt9419884', 'tt9032400', 'tt10648342', 'tt9114286',
      'tt10954600', 'tt6791350', 'tt10676048', 'tt6263850', 'tt14513804', 'tt20969586',
      'tt10676052', 'tt22084616', 'tt21357150',
    ],
  },
  {
    slug: 'dceu',
    title: 'DC Universe',
    shortTitle: 'DC',
    category: 'superhero',
    region: 'hollywood',
    description: 'DC Extended Universe films plus the new DCU launch and standalone Elseworlds.',
    wikidataIds: ['Q18281265'],
    extraImdbIds: ['tt5950044', 'tt1877830', 'tt7286456', 'tt11315808'],
    extraSeriesIds: ['tt13146488', 'tt15435876', 'tt26545355'],
  },
  {
    slug: 'dark-knight',
    title: 'The Dark Knight Trilogy',
    shortTitle: 'Dark Knight',
    category: 'superhero',
    region: 'hollywood',
    description: 'Christopher Nolan’s grounded Batman trilogy.',
    wikidataIds: ['Q12859908'],
  },
  {
    slug: 'x-men',
    title: 'X-Men Universe',
    shortTitle: 'X-Men',
    category: 'superhero',
    region: 'hollywood',
    description: 'Mutants across the original, First Class, Wolverine, and Deadpool timelines.',
    wikidataIds: ['Q2006869'],
    chronologicalOrder: [
      'tt1270798', 'tt0458525', 'tt1877832', 'tt0120903', 'tt0290334', 'tt0376994',
      'tt1430132', 'tt3385516', 'tt6565702', 'tt1431045', 'tt5463162', 'tt4682266',
      'tt3315342', 'tt6263850',
    ],
  },
  {
    slug: 'wizarding-world',
    title: 'Harry Potter & Wizarding World',
    shortTitle: 'Harry Potter',
    category: 'fantasy',
    region: 'hollywood',
    description: 'All eight Harry Potter films and the Fantastic Beasts prequel saga.',
    wikidataIds: ['Q216930', 'Q27922181'],
    chronologicalOrder: [
      'tt3183660', 'tt4123430', 'tt4123432', 'tt0241527', 'tt0295297', 'tt0304141',
      'tt0330373', 'tt0373889', 'tt0417741', 'tt0926084', 'tt1201607',
    ],
  },
  {
    slug: 'james-bond',
    title: 'James Bond (007)',
    shortTitle: '007',
    category: 'action',
    region: 'hollywood',
    description: 'Every Eon Productions 007 mission from Dr. No to No Time to Die.',
    wikidataIds: ['Q26451486'],
  },
  {
    slug: 'star-wars',
    title: 'Star Wars',
    shortTitle: 'Star Wars',
    category: 'scifi',
    region: 'hollywood',
    description: 'The Skywalker Saga and theatrical anthology films in release or timeline order.',
    wikidataIds: ['Q22092344'],
    extraSeriesIds: [
      'tt0458290', 'tt8111088', 'tt13668894', 'tt8466564',
      'tt9253284', 'tt13622776', 'tt12262202', 'tt20600980',
    ],
    chronologicalOrder: [
      'tt0120915', 'tt0121765', 'tt0121766', 'tt3778644', 'tt3748528', 'tt0076759',
      'tt0080684', 'tt0086190', 'tt2488496', 'tt2527336', 'tt2527338',
    ],
  },
  {
    slug: 'middle-earth',
    title: 'Middle-earth (LOTR & Hobbit)',
    shortTitle: 'Middle-earth',
    category: 'fantasy',
    region: 'hollywood',
    description: 'Peter Jackson’s Hobbit and The Lord of the Rings epic sagas.',
    wikidataIds: ['Q26214973'],
    extraSeriesIds: ['tt7631058'],
    chronologicalOrder: [
      'tt0903624', 'tt1170358', 'tt2310332', 'tt0120737', 'tt0167261', 'tt0167260',
    ],
  },
  {
    slug: 'fast-furious',
    title: 'Fast & Furious',
    shortTitle: 'Fast Saga',
    category: 'action',
    region: 'hollywood',
    description: 'Street racing turned globe-trotting action saga with timeline order.',
    wikidataIds: ['Q1576873'],
    chronologicalOrder: [
      'tt0232500', 'tt0322259', 'tt1013752', 'tt1596343', 'tt1905041', 'tt0463985',
      'tt2820852', 'tt4630562', 'tt6806448', 'tt5433138', 'tt5433140',
    ],
  },
  {
    slug: 'mission-impossible',
    title: 'Mission: Impossible',
    shortTitle: 'M:I',
    category: 'action',
    region: 'hollywood',
    description: 'Ethan Hunt’s IMF espionage thrillers in release order.',
    wikidataIds: ['Q1356213'],
  },
  {
    slug: 'john-wick',
    title: 'John Wick',
    shortTitle: 'John Wick',
    category: 'action',
    region: 'hollywood',
    description: 'The High Table assassin saga from Chapter 1 onward.',
    wikidataIds: ['Q106544377'],
    extraSeriesIds: ['tt6486762'],
  },
  {
    slug: 'jurassic',
    title: 'Jurassic Park & World',
    shortTitle: 'Jurassic',
    category: 'scifi',
    region: 'hollywood',
    description: 'Dinosaurs reborn across Isla Nublar and beyond.',
    wikidataIds: ['Q17862144'],
  },
  {
    slug: 'pirates',
    title: 'Pirates of the Caribbean',
    shortTitle: 'Pirates',
    category: 'fantasy',
    region: 'hollywood',
    description: 'Captain Jack Sparrow’s swashbuckling adventures on the high seas.',
    wikidataIds: ['Q194318'],
  },
  {
    slug: 'matrix',
    title: 'The Matrix',
    shortTitle: 'Matrix',
    category: 'scifi',
    region: 'hollywood',
    description: 'Neo, Trinity, and the war beyond the simulation.',
    wikidataIds: ['Q1210827'],
  },
  {
    slug: 'transformers',
    title: 'Transformers',
    shortTitle: 'Transformers',
    category: 'scifi',
    region: 'hollywood',
    description: 'Autobots vs Decepticons across the live-action and animated films.',
    wikidataIds: ['Q2073466'],
  },
  {
    slug: 'dune',
    title: 'Dune',
    shortTitle: 'Dune',
    category: 'scifi',
    region: 'hollywood',
    description: 'Denis Villeneuve’s adaptation of Frank Herbert’s Arrakis saga.',
    wikidataIds: ['Q109300883'],
    extraSeriesIds: ['tt10466872'],
  },
  {
    slug: 'conjuring',
    title: 'The Conjuring Universe',
    shortTitle: 'Conjuring',
    category: 'horror',
    region: 'hollywood',
    description: 'Ed and Lorraine Warren’s case files, Annabelle, and The Nun.',
    wikidataIds: [],
    extraImdbIds: [
      'tt1457767', 'tt3322940', 'tt3065204', 'tt5140878', 'tt5814060',
      'tt8350360', 'tt7069210', 'tt10160976', 'tt22898462',
    ],
    chronologicalOrder: [
      'tt5814060', 'tt5140878', 'tt10160976', 'tt3322940', 'tt1457767',
      'tt8350360', 'tt3065204', 'tt7069210', 'tt22898462',
    ],
  },
  {
    slug: 'resident-evil',
    title: 'Resident Evil',
    shortTitle: 'Resident Evil',
    category: 'horror',
    region: 'hollywood',
    description: 'Umbrella Corporation outbreaks across every live-action Resident Evil film.',
    wikidataIds: ['Q1276325'],
  },
  {
    slug: 'walking-dead',
    title: 'The Walking Dead Universe',
    shortTitle: 'Walking Dead',
    category: 'horror',
    region: 'hollywood',
    description: 'The flagship survival drama and every spin-off across the apocalypse.',
    wikidataIds: [],
    extraSeriesIds: [
      'tt1520211', 'tt3743822', 'tt10148174', 'tt15669534',
      'tt18546730', 'tt13062500', 'tt9859436',
    ],
  },
  {
    slug: 'final-destination',
    title: 'Final Destination',
    shortTitle: 'Final Dest.',
    category: 'horror',
    region: 'hollywood',
    description: 'Cheat Death once, and the design comes back to collect.',
    wikidataIds: ['Q223261'],
  },
  {
    slug: 'evil-dead',
    title: 'Evil Dead',
    shortTitle: 'Evil Dead',
    category: 'horror',
    region: 'hollywood',
    description: 'The Necronomicon saga from Sam Raimi’s cabin classic to Evil Dead Rise and Ash vs Evil Dead.',
    wikidataIds: ['Q921605'],
    extraSeriesIds: ['tt4189022'],
  },
  {
    slug: 'wrong-turn',
    title: 'Wrong Turn',
    shortTitle: 'Wrong Turn',
    category: 'horror',
    region: 'hollywood',
    description: 'Backwoods survival horror across all seven Wrong Turn films.',
    wikidataIds: ['Q3166407'],
  },
  {
    slug: 'saw',
    title: 'Saw',
    shortTitle: 'Saw',
    category: 'horror',
    region: 'hollywood',
    description: 'Jigsaw’s traps, twists, and legacy from the original bathroom to Saw X.',
    wikidataIds: ['Q1145690'],
  },
  {
    slug: 'scream',
    title: 'Scream',
    shortTitle: 'Scream',
    category: 'horror',
    region: 'hollywood',
    description: 'Ghostface slashes through Woodsboro and beyond.',
    wikidataIds: ['Q388659'],
  },
  {
    slug: 'insidious',
    title: 'Insidious',
    shortTitle: 'Insidious',
    category: 'horror',
    region: 'hollywood',
    description: 'Journeys into The Further with the Lambert family and Elise Rainier.',
    wikidataIds: ['Q16997013'],
  },
  {
    slug: 'a-quiet-place',
    title: 'A Quiet Place',
    shortTitle: 'Quiet Place',
    category: 'horror',
    region: 'hollywood',
    description: 'Stay silent to survive humanity’s invasion by sound-hunting predators.',
    wikidataIds: ['Q111993071'],
  },
  {
    slug: 'alien',
    title: 'Alien',
    shortTitle: 'Alien',
    category: 'scifi',
    region: 'hollywood',
    description: 'Xenomorph terror from the Nostromo to Prometheus and Romulus.',
    wikidataIds: ['Q1990792'],
  },
  {
    slug: 'predator',
    title: 'Predator',
    shortTitle: 'Predator',
    category: 'scifi',
    region: 'hollywood',
    description: 'The Yautja hunt across jungles, cities, and frontiers.',
    wikidataIds: ['Q2138108'],
  },
  {
    slug: 'terminator',
    title: 'Terminator',
    shortTitle: 'Terminator',
    category: 'scifi',
    region: 'hollywood',
    description: 'Skynet, Judgment Day, and the war to save John Connor.',
    wikidataIds: ['Q98063049'],
  },
  {
    slug: 'mad-max',
    title: 'Mad Max',
    shortTitle: 'Mad Max',
    category: 'action',
    region: 'hollywood',
    description: 'George Miller’s high-octane Wasteland saga from 1979 to Furiosa.',
    wikidataIds: ['Q3275141'],
  },
  {
    slug: 'planet-of-the-apes',
    title: 'Planet of the Apes',
    shortTitle: 'Apes Saga',
    category: 'scifi',
    region: 'hollywood',
    description: 'From Charlton Heston’s classic to Caesar and Noa’s modern trilogy.',
    wikidataIds: ['Q731663'],
    extraImdbIds: ['tt0133152', 'tt1318514', 'tt2103281', 'tt3450958'],
  },
  {
    slug: 'bourne',
    title: 'Jason Bourne',
    shortTitle: 'Bourne',
    category: 'action',
    region: 'hollywood',
    description: 'CIA black-ops espionage thriller saga led by Jason Bourne.',
    wikidataIds: ['Q868683'],
  },
  {
    slug: 'toy-story',
    title: 'Toy Story',
    shortTitle: 'Toy Story',
    category: 'animation',
    region: 'hollywood',
    description: 'Woody, Buzz Lightyear, and the Pixar classic saga.',
    wikidataIds: ['Q2316015'],
  },
  {
    slug: 'shrek',
    title: 'Shrek',
    shortTitle: 'Shrek',
    category: 'animation',
    region: 'hollywood',
    description: 'Far Far Away adventures with Shrek, Fiona, and Donkey.',
    wikidataIds: ['Q61946928'],
  },
  {
    slug: 'kung-fu-panda',
    title: 'Kung Fu Panda',
    shortTitle: 'Kung Fu Panda',
    category: 'animation',
    region: 'hollywood',
    description: 'Po’s journey from noodle shop to Dragon Warrior.',
    wikidataIds: ['Q2081372'],
  },
  {
    slug: 'yrf-spy',
    title: 'YRF Spy Universe',
    shortTitle: 'YRF Spy',
    category: 'action',
    region: 'indian',
    description: 'Tiger, Kabir, and Pathaan across India’s interconnected espionage universe.',
    wikidataIds: ['Q109255401'],
    extraImdbIds: ['tt2016894', 'tt5956100', 'tt7430722', 'tt12844910', 'tt18411490', 'tt27425164'],
  },
  {
    slug: 'cop-universe',
    title: 'Rohit Shetty Cop Universe',
    shortTitle: 'Cop Universe',
    category: 'action',
    region: 'indian',
    description: 'Singham, Simmba, and Sooryavanshi in official crossover order.',
    wikidataIds: [],
    extraImdbIds: ['tt1948150', 'tt2309764', 'tt7212726', 'tt9531772', 'tt11976134'],
  },
  {
    slug: 'maddock-horror',
    title: 'Maddock Horror-Comedy',
    shortTitle: 'Stree-verse',
    category: 'horror',
    region: 'indian',
    description: 'Stree, Bhediya, Munjya, Stree 2, and Thamma in release order.',
    wikidataIds: [],
    extraImdbIds: ['tt8108202', 'tt14099334', 'tt27995594', 'tt27510174', 'tt28102562'],
  },
  {
    slug: 'lcu',
    title: 'Lokesh Cinematic Universe',
    shortTitle: 'LCU',
    category: 'action',
    region: 'indian',
    description: 'Kaithi, Vikram, and Leo connected inside Lokesh Kanagaraj’s crime saga.',
    wikidataIds: [],
    extraImdbIds: ['tt9900782', 'tt9179430', 'tt15654328'],
  },
  {
    slug: 'baahubali',
    title: 'Baahubali',
    shortTitle: 'Baahubali',
    category: 'fantasy',
    region: 'indian',
    description: 'Mahishmati’s two-part epic saga directed by S. S. Rajamouli.',
    wikidataIds: [],
    extraImdbIds: ['tt2631186', 'tt4849438'],
  },
  {
    slug: 'kgf',
    title: 'K.G.F',
    shortTitle: 'K.G.F',
    category: 'action',
    region: 'indian',
    description: 'Rocky’s rise across the Kolar Gold Fields in Chapter 1 and Chapter 2.',
    wikidataIds: [],
    extraImdbIds: ['tt7838252', 'tt10698680'],
  },
  {
    slug: 'dhoom',
    title: 'Dhoom',
    shortTitle: 'Dhoom',
    category: 'action',
    region: 'indian',
    description: 'YRF’s high-speed heist action trilogy with Jai and Ali.',
    wikidataIds: ['Q5269743'],
  },
  {
    slug: 'krrish',
    title: 'Krrish',
    shortTitle: 'Krrish',
    category: 'superhero',
    region: 'indian',
    description: 'From Koi... Mil Gaya to Krrish and Krrish 3.',
    wikidataIds: [],
    extraImdbIds: ['tt0254481', 'tt0432637', 'tt1029231'],
  },
];

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJson(url, retries = 2) {
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) return await res.json();
      if (res.status === 429 || res.status >= 500) {
        await sleep(800 * (i + 1));
        continue;
      }
      return null;
    } catch {
      if (i < retries) await sleep(600 * (i + 1));
    }
  }
  return null;
}

async function fetchWikidataSeriesFilms(qids) {
  const uniqueQids = Array.from(new Set(qids));
  const bySeries = new Map();
  const chunkSize = 6;

  for (let i = 0; i < uniqueQids.length; i += chunkSize) {
    const chunk = uniqueQids.slice(i, i + chunkSize);
    const values = chunk.map((q) => `wd:${q}`).join(' ');
    const query = `
      SELECT ?series ?imdb (MIN(?date) AS ?release) (MIN(?ord) AS ?ordinal) (SAMPLE(?lbl) AS ?title) WHERE {
        VALUES ?series { ${values} }
        ?film wdt:P31 wd:Q11424 ; wdt:P345 ?imdb .
        { ?film wdt:P179 ?series . } UNION { ?film wdt:P361 ?series . }
        OPTIONAL { ?film wdt:P577 ?date . }
        OPTIONAL { ?film p:P179 ?st . ?st ps:P179 ?series ; pq:P1545 ?ord . }
        OPTIONAL { ?film rdfs:label ?lbl . FILTER(LANG(?lbl) = "en") }
      }
      GROUP BY ?series ?imdb
    `;
    const url = `${SPARQL_ENDPOINT}?query=${encodeURIComponent(query)}&format=json`;
    const json = await fetchJson(url, 2);
    const bindings = json?.results?.bindings ?? [];
    for (const row of bindings) {
      const qid = row.series?.value?.split('/').pop();
      const imdbId = row.imdb?.value;
      if (!qid || !imdbId || !/^tt\d+$/.test(imdbId)) continue;
      if (!bySeries.has(qid)) bySeries.set(qid, []);
      bySeries.get(qid).push({
        imdbId,
        title: row.title?.value || '',
        releaseDate: row.release?.value ? row.release.value.slice(0, 10) : '',
        ordinal: row.ordinal?.value ? Number.parseInt(row.ordinal.value, 10) : null,
      });
    }
    if (i + chunkSize < uniqueQids.length) await sleep(500);
  }

  return bySeries;
}

function normalizeArtUrl(url) {
  if (!url) return '';
  return url
    .replace('://images.metahub.space/', '://live.metahub.space/')
    .replace('/poster/small/', '/poster/medium/');
}

async function fetchCinemetaMeta(imdbId, mediaType = 'movie') {
  const data = await fetchJson(`${CINEMETA_BASE}/meta/${mediaType}/${imdbId}.json`, 1);
  const meta = data?.meta;
  if (!meta) return null;
  return {
    mediaType,
    moviedbId: meta.moviedb_id || null,
    title: meta.name || '',
    releaseDate: meta.released?.slice(0, 10) || '',
    year: meta.releaseInfo ? String(meta.releaseInfo).slice(0, 4) : '',
    posterUrl: normalizeArtUrl(meta.poster),
    backdropUrl: normalizeArtUrl(meta.background),
    rating: meta.imdbRating ? String(meta.imdbRating) : '',
    runtime: meta.runtime || '',
    description: meta.description || '',
  };
}

async function fetchTmdbBackdrop(moviedbId, mediaType = 'movie') {
  if (!moviedbId) return '';
  const kind = mediaType === 'series' ? 'tv' : 'movie';
  try {
    const res = await fetch(`https://www.themoviedb.org/${kind}/${moviedbId}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return '';
    const html = await res.text();
    const match =
      html.match(/media\.themoviedb\.org\/t\/p\/w1920_and_h800_multi_faces\/([A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp))/) ||
      html.match(/property="og:image"\s+content="https?:\/\/media\.themoviedb\.org\/t\/p\/w780\/([A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp))"/);
    if (match?.[1]) {
      return `https://image.tmdb.org/t/p/w1280/${match[1]}`;
    }
  } catch {}
  return '';
}

function getFilenameKey(url) {
  if (!url) return '';
  const clean = url.split('?')[0];
  return clean.slice(clean.lastIndexOf('/') + 1);
}

async function loadExistingCache() {
  const cache = new Map();
  const collectionBackdrops = new Map();
  const preservedCollections = [];
  try {
    const raw = JSON.parse(await fs.readFile(OUTPUT_PATH, 'utf8'));
    for (const col of raw?.collections ?? []) {
      if (col?.category === 'animation') {
        preservedCollections.push(col);
        continue;
      }
      const posterFile = getFilenameKey(col.posterUrl);
      const bdFile = getFilenameKey(col.backdropUrl);
      if (
        col.slug &&
        col.backdropUrl?.includes('image.tmdb.org') &&
        (!posterFile || bdFile !== posterFile)
      ) {
        collectionBackdrops.set(col.slug, col.backdropUrl);
      }
      for (const item of col?.items ?? []) {
        if (item.imdbId && item.posterUrl) {
          cache.set(item.imdbId, {
            title: item.title,
            year: item.year,
            releaseDate: item.releaseDate,
            posterUrl: item.posterUrl,
            backdropUrl: item.backdropUrl || '',
            rating: item.rating || '',
            runtime: item.runtime || '',
            description: item.description || '',
          });
        }
      }
    }
  } catch {}
  return { cache, collectionBackdrops, preservedCollections };
}

async function mapConcurrent(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await fn(items[current], current);
    }
  });
  await Promise.all(workers);
  return results;
}

const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'to', 'for', 'with', 'part']);
const NOISE_RE =
  /\b(season\s*\d+|s\d+(?:e\d+)?|web-?dl|webrip|hdrip|bluray|brrip|4k|2160p|1080p|720p|480p|hindi|english|eng|telugu|tamil|malayalam|kannada|dual|multi|audio|all|episodes|complete|series|x264|x265|hevc|10bit|hdhub4u|disneyplus|full|movie)\b/g;

function titleContentWords(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, ' ')
    .replace(NOISE_RE, ' ')
    .split(/[^a-z0-9]+/)
    .filter((w) => (w.length > 1 || /^\d+$/.test(w)) && !STOP_WORDS.has(w));
}

function matchesExpectedTitle(postTitle, expectedTitle) {
  const ew = titleContentWords(expectedTitle);
  const pw = titleContentWords(postTitle);
  if (!ew.length || !pw.length) return true;
  if (pw.join('').includes(ew.join(''))) return true;
  const pset = new Set(pw);
  const hits = ew.filter((w) => pset.has(w)).length;
  if (hits === 0) return false;
  if (ew.length >= 2 && hits === 1 && ew[0] !== pw[0]) return false;
  return true;
}

async function fetchPingoraThumbs(expectedByImdb) {
  const thumbs = new Map();
  const uniqueIds = Array.from(expectedByImdb.keys()).filter((id) => /^tt\d+$/.test(id));
  for (let i = 0; i < uniqueIds.length; i += 40) {
    const chunk = uniqueIds.slice(i, i + 40);
    const flt = encodeURIComponent(`imdb_id:[${chunk.join(',')}]`);
    const url = `${PINGORA_SEARCH_URL}?q=*&query_by=post_title&filter_by=${flt}&per_page=100`;
    try {
      const res = await fetch(url, {
        headers: { Referer: 'https://hdhub4u.fast/', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) continue;
      const json = await res.json();
      for (const hit of json?.hits ?? []) {
        const doc = hit?.document;
        const iid = doc?.imdb_id;
        const th = doc?.post_thumbnail;
        if (!iid || !th) continue;
        const expected = expectedByImdb.get(iid);
        if (expected && !matchesExpectedTitle(doc.post_title || '', expected)) continue;
        const prev = thumbs.get(iid);
        if (!prev || (th.includes('image.tmdb.org') && !prev.includes('image.tmdb.org'))) {
          thumbs.set(iid, th.replace('/t/p/w400/', '/t/p/w500/'));
        }
      }
    } catch {}
  }
  return thumbs;
}

async function main() {
  const { cache: existingCache, collectionBackdrops, preservedCollections } = await loadExistingCache();
  const allQids = UNIVERSE_DEFS.flatMap((u) => u.wikidataIds);
  console.log(`Querying Wikidata for ${allQids.length} series Q-IDs...`);
  const wikidataMap = await fetchWikidataSeriesFilms(allQids);

  const rawImdbSet = new Set();
  const universeDrafts = UNIVERSE_DEFS.map((def) => {
    const entryMap = new Map();
    for (const qid of def.wikidataIds) {
      for (const row of wikidataMap.get(qid) ?? []) {
        const prev = entryMap.get(row.imdbId);
        if (!prev || (!prev.releaseDate && row.releaseDate)) {
          entryMap.set(row.imdbId, row);
        }
      }
    }
    for (const imdbId of def.extraImdbIds ?? []) {
      if (!entryMap.has(imdbId)) {
        entryMap.set(imdbId, { imdbId, mediaType: 'movie', title: '', releaseDate: '', ordinal: null });
      }
    }
    for (const imdbId of def.extraSeriesIds ?? []) {
      if (!entryMap.has(imdbId)) {
        entryMap.set(imdbId, { imdbId, mediaType: 'series', title: '', releaseDate: '', ordinal: null });
      }
    }

    const items = Array.from(entryMap.values()).sort((a, b) => {
      if (a.releaseDate && b.releaseDate && a.releaseDate !== b.releaseDate) {
        return a.releaseDate.localeCompare(b.releaseDate);
      }
      if (Number.isFinite(a.ordinal) && Number.isFinite(b.ordinal) && a.ordinal !== b.ordinal) {
        return a.ordinal - b.ordinal;
      }
      if (a.releaseDate && !b.releaseDate) return -1;
      if (!a.releaseDate && b.releaseDate) return 1;
      return a.imdbId.localeCompare(b.imdbId);
    });

    for (const item of items) rawImdbSet.add(`${item.mediaType || 'movie'}:${item.imdbId}`);
    return { def, items };
  });

  const typedList = Array.from(rawImdbSet).map((key) => {
    const [mediaType, imdbId] = key.split(':');
    return { mediaType, imdbId };
  });
  const imdbList = typedList.map((x) => x.imdbId);
  const toFetch = typedList.filter((x) => !existingCache.has(x.imdbId));
  console.log(`Enriching ${toFetch.length} new titles via Cinemeta (${existingCache.size} cached)...`);

  await mapConcurrent(toFetch, 8, async ({ imdbId, mediaType }) => {
    const meta = await fetchCinemetaMeta(imdbId, mediaType);
    if (meta) existingCache.set(imdbId, meta);
  });

  const expectedByImdb = new Map();
  for (const draft of universeDrafts) {
    for (const row of draft.items) {
      const title = existingCache.get(row.imdbId)?.title || row.title;
      if (title) expectedByImdb.set(row.imdbId, title);
    }
  }
  const pingoraThumbs = await fetchPingoraThumbs(expectedByImdb);
  console.log(`Matched ${pingoraThumbs.size} ISP-safe posters via Pingora.`);

  const draftsWithItems = universeDrafts
    .map(({ def, items }) => {
      const enriched = items
        .map((row) => {
          const meta = existingCache.get(row.imdbId);
          const title = meta?.title || row.title;
          if (!title) return null;
          const releaseDate = row.releaseDate || meta?.releaseDate || '';
          const year = releaseDate.slice(0, 4) || meta?.year || '';
          const mediaType = row.mediaType || meta?.mediaType || 'movie';
          return {
            imdbId: row.imdbId,
            ...(mediaType === 'series' ? { mediaType: 'series' } : {}),
            title,
            year,
            releaseDate,
            posterUrl: pingoraThumbs.get(row.imdbId) || meta?.posterUrl || '',
            backdropUrl: meta?.backdropUrl || '',
            rating: meta?.rating || '',
            runtime: meta?.runtime || '',
            description: meta?.description || '',
          };
        })
        .filter(Boolean);

      // Re-sort using exact Cinemeta year when Wikidata lacked releaseDate.
      enriched.sort((a, b) => {
        if (a.releaseDate && b.releaseDate && a.releaseDate !== b.releaseDate) {
          return a.releaseDate.localeCompare(b.releaseDate);
        }
        const yA = Number.parseInt(a.year || '9999', 10) || 9999;
        const yB = Number.parseInt(b.year || '9999', 10) || 9999;
        if (yA !== yB) return yA - yB;
        return a.imdbId.localeCompare(b.imdbId);
      });

      const validIds = new Set(enriched.map((x) => x.imdbId));
      const baseChron = (def.chronologicalOrder ?? []).filter((id) => validIds.has(id));
      const seenChron = new Set(baseChron);
      const chronologicalOrder =
        baseChron.length > 0
          ? [...baseChron, ...enriched.map((x) => x.imdbId).filter((id) => !seenChron.has(id))]
          : undefined;

      return { def, enriched, chronologicalOrder };
    })
    .filter((entry) => entry.enriched.length > 0);

  const missingBackdrops = draftsWithItems.filter((entry) => !collectionBackdrops.has(entry.def.slug));
  console.log(`Resolving true 16:9 TMDB backdrops for ${missingBackdrops.length} collections...`);
  await mapConcurrent(missingBackdrops, 4, async ({ def, enriched }) => {
    for (const item of enriched.slice(0, 4)) {
      const mediaType = item.mediaType || 'movie';
      let moviedbId = existingCache.get(item.imdbId)?.moviedbId || null;
      if (!moviedbId) {
        const meta = await fetchCinemetaMeta(item.imdbId, mediaType);
        moviedbId = meta?.moviedbId || null;
      }
      if (!moviedbId) continue;
      const tmdbBackdrop = await fetchTmdbBackdrop(moviedbId, mediaType);
      if (tmdbBackdrop) {
        collectionBackdrops.set(def.slug, tmdbBackdrop);
        item.backdropUrl = tmdbBackdrop;
        break;
      }
    }
  });

  const collections = draftsWithItems.map(({ def, enriched, chronologicalOrder }) => {
    const bestPoster =
      enriched.find((x) => x.posterUrl && !x.posterUrl.includes('metahub.space'))?.posterUrl ||
      enriched.find((x) => x.posterUrl)?.posterUrl ||
      '';
    const realBackdrop =
      collectionBackdrops.get(def.slug) ||
      enriched.find((x) => x.backdropUrl && x.backdropUrl.includes('image.tmdb.org'))?.backdropUrl ||
      enriched.find((x) => x.backdropUrl)?.backdropUrl ||
      '';
    return {
      slug: def.slug,
      title: def.title,
      shortTitle: def.shortTitle,
      category: def.category,
      region: def.region,
      description: def.description,
      wikidataIds: def.wikidataIds,
      backdropUrl: realBackdrop,
      posterUrl: bestPoster,
      items: enriched,
      ...(chronologicalOrder ? { chronologicalOrder } : {}),
    };
  });

  const generatedSlugs = new Set(collections.map((c) => c.slug));
  for (const col of preservedCollections) {
    if (!generatedSlugs.has(col.slug)) collections.push(col);
  }

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  const payload = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    source: 'wikidata-sparql+cinemeta',
    collections,
  };
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(
    `Wrote ${collections.length} collections (${collections.reduce((n, c) => n + c.items.length, 0)} films) to ${OUTPUT_PATH}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
