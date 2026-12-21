// Generates assets/data/anime-arcs.json with curated arc ranges, official TMDB season/arc posters,
// and AnimeFillerList canon/mixed/filler tags (zero API keys).
// Run: node scripts/update-anime-arcs.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.resolve(__dirname, '../assets/data/anime-arcs.json');
const USER_AGENT = 'CineBox-AnimeArcs/1.0 (https://github.com/AyushBhagat151105/CineBox)';

// Keyed by AniList ID (matches MediaDetails.anilistId and ZorotvProvider IDs).
const SHOW_DEFS = [
  {
    anilistId: 21,
    malId: 21,
    title: 'One Piece',
    tmdbTvId: 37854,
    zorotvSlug: 'one-piece',
    fillerSlug: 'one-piece',
    arcs: [
      { name: 'East Blue', start: 1, end: 61, tmdbMatch: ['east blue'] },
      { name: 'Alabasta', start: 62, end: 135, tmdbMatch: ['alabasta', 'whiskey peak', 'drum island'] },
      { name: 'Sky Island', start: 136, end: 206, tmdbMatch: ['skypiea', 'sky island'] },
      { name: 'Water 7', start: 207, end: 263, tmdbMatch: ['water seven', 'water 7'] },
      { name: 'Enies Lobby', start: 264, end: 336, tmdbMatch: ['enies lobby'] },
      { name: 'Thriller Bark', start: 337, end: 384, tmdbMatch: ['thriller bark'] },
      { name: 'Summit War', start: 385, end: 516, tmdbMatch: ['summit war', 'marineford', 'sabaody', 'impel down'] },
      { name: 'Fish-Man Island', start: 517, end: 574, tmdbMatch: ['fish-man', 'fishman'] },
      { name: 'Punk Hazard', start: 575, end: 628, tmdbMatch: ['punk hazard'] },
      { name: 'Dressrosa', start: 629, end: 746, tmdbMatch: ['dressrosa'] },
      { name: 'Zou', start: 747, end: 782, tmdbMatch: ['zou'] },
      { name: 'Whole Cake Island', start: 783, end: 889, tmdbMatch: ['whole cake'] },
      { name: 'Wano Country', start: 890, end: 1085, tmdbMatch: ['wano'] },
      { name: 'Egghead', start: 1086, end: 1200, tmdbMatch: ['egghead'] },
    ],
  },
  {
    anilistId: 20,
    malId: 20,
    title: 'Naruto',
    tmdbTvId: 46260,
    zorotvSlug: 'naruto',
    fillerSlug: 'naruto',
    arcs: [
      { name: 'Land of Waves & Chunin Exams', start: 1, end: 67, tmdbMatch: ['season 1'] },
      { name: 'Konoha Crush & Tsunade', start: 68, end: 100, tmdbMatch: ['season 2'] },
      { name: 'Sasuke Recovery', start: 101, end: 135, tmdbMatch: ['season 3'] },
      { name: 'Filler & Departure', start: 136, end: 220, tmdbMatch: ['season 4'] },
    ],
  },
  {
    anilistId: 1735,
    malId: 1735,
    title: 'Naruto: Shippuden',
    tmdbTvId: 31910,
    zorotvSlug: 'naruto-shippuden',
    fillerSlug: 'naruto-shippuden',
    arcs: [
      { name: 'Kazekage Rescue', start: 1, end: 32, tmdbMatch: ['kazekage'] },
      { name: 'Tenchi Bridge Reunion', start: 33, end: 53, tmdbMatch: ['reunion'] },
      { name: 'Twelve Guardian Ninja', start: 54, end: 71, tmdbMatch: ['guardian'] },
      { name: 'Akatsuki Suppression', start: 72, end: 88, tmdbMatch: ['immortal', 'hidan'] },
      { name: 'Three-Tails Arrival', start: 89, end: 112, tmdbMatch: ['three tails'] },
      { name: 'Itachi Pursuit', start: 113, end: 143, tmdbMatch: ['vengeance', 'prophecy'] },
      { name: 'Six-Tails Unleashed', start: 144, end: 151, tmdbMatch: ['six tails'] },
      { name: 'Pain’s Assault', start: 152, end: 175, tmdbMatch: ['two saviors'] },
      { name: 'Past Arc', start: 176, end: 196, tmdbMatch: ['locus of the leaf', 'past arc'] },
      { name: 'Five Kage Summit', start: 197, end: 221, tmdbMatch: ['five kage'] },
      { name: 'Paradise Life on a Boat', start: 222, end: 242, tmdbMatch: ['paradise'] },
      { name: 'Nine-Tails Taming', start: 243, end: 275, tmdbMatch: ['nine-tails', 'nine tails'] },
      { name: 'Seven Swordsmen', start: 276, end: 295, tmdbMatch: ['swordsmen', 'war'] },
      { name: 'Fourth Shinobi War', start: 296, end: 348, tmdbMatch: ['war'] },
      { name: 'Kakashi ANBU', start: 349, end: 361, tmdbMatch: ['kakashi'] },
      { name: 'Ten-Tails & Madara', start: 362, end: 426, tmdbMatch: ['fourth', 'war', 'tsukuyomi'] },
      { name: 'Infinite Tsukuyomi', start: 427, end: 458, tmdbMatch: ['infinite', 'kaguya'] },
      { name: 'Kaguya & Final Battle', start: 459, end: 500, tmdbMatch: ['final', 'epilogue', 'sasuke'] },
    ],
  },
  {
    anilistId: 269,
    malId: 269,
    title: 'Bleach',
    tmdbTvId: 30984,
    zorotvSlug: 'bleach',
    fillerSlug: 'bleach',
    arcs: [
      { name: 'Substitute Shinigami', start: 1, end: 20 },
      { name: 'Soul Society', start: 21, end: 63 },
      { name: 'Bount (Filler)', start: 64, end: 109 },
      { name: 'Arrancar Arrival', start: 110, end: 131 },
      { name: 'Hueco Mundo', start: 132, end: 167 },
      { name: 'Fake Karakura Town', start: 168, end: 229 },
      { name: 'Zanpakuto Tales (Filler)', start: 230, end: 265 },
      { name: 'Arrancar Downfall', start: 266, end: 316 },
      { name: 'Invading Army (Filler)', start: 317, end: 342 },
      { name: 'Fullbring', start: 343, end: 366 },
    ],
  },
  {
    anilistId: 223,
    malId: 223,
    title: 'Dragon Ball',
    tmdbTvId: 12609,
    zorotvSlug: 'dragon-ball',
    fillerSlug: 'dragon-ball',
    arcs: [
      { name: 'Emperor Pilaf', start: 1, end: 13 },
      { name: '21st Tournament', start: 14, end: 28 },
      { name: 'Red Ribbon Army', start: 29, end: 68 },
      { name: '22nd Tournament', start: 69, end: 101 },
      { name: 'King Piccolo', start: 102, end: 122 },
      { name: 'Piccolo Jr.', start: 123, end: 153 },
    ],
  },
  {
    anilistId: 813,
    malId: 813,
    title: 'Dragon Ball Z',
    tmdbTvId: 12971,
    zorotvSlug: 'dragon-ball-z',
    fillerSlug: 'dragon-ball-z',
    arcs: [
      { name: 'Saiyan Saga', start: 1, end: 35, tmdbMatch: ['saiyan', 'season 1'] },
      { name: 'Frieza Saga', start: 36, end: 107, tmdbMatch: ['frieza', 'namek', 'season 2'] },
      { name: 'Garlic Jr. & Androids', start: 108, end: 139, tmdbMatch: ['android', 'season 4'] },
      { name: 'Cell Saga', start: 140, end: 194, tmdbMatch: ['cell', 'season 5'] },
      { name: 'Majin Buu Saga', start: 195, end: 291, tmdbMatch: ['buu', 'season 7'] },
    ],
  },
  {
    anilistId: 21175,
    malId: 30694,
    title: 'Dragon Ball Super',
    tmdbTvId: 62715,
    zorotvSlug: 'dragon-ball-super',
    fillerSlug: 'dragon-ball-super',
    arcs: [
      { name: 'Battle of Gods', start: 1, end: 14 },
      { name: 'Resurrection F', start: 15, end: 27 },
      { name: 'Universe 6', start: 28, end: 46 },
      { name: 'Future Trunks', start: 47, end: 76 },
      { name: 'Universe Survival', start: 77, end: 131 },
    ],
  },
  {
    anilistId: 11061,
    malId: 11061,
    title: 'Hunter x Hunter (2011)',
    tmdbTvId: 46298,
    zorotvSlug: 'hunter-x-hunter-2011',
    fillerSlug: 'hunter-x-hunter-2011',
    arcs: [
      { name: 'Hunter Exam', start: 1, end: 26 },
      { name: 'Heavens Arena', start: 27, end: 38 },
      { name: 'Yorknew City', start: 39, end: 58 },
      { name: 'Greed Island', start: 59, end: 75 },
      { name: 'Chimera Ant', start: 76, end: 136 },
      { name: 'Election', start: 137, end: 148 },
    ],
  },
  {
    anilistId: 6702,
    malId: 6702,
    title: 'Fairy Tail',
    tmdbTvId: 46261,
    zorotvSlug: 'fairy-tail',
    fillerSlug: 'fairy-tail',
    arcs: [
      { name: 'Early Guild & Phantom Lord', start: 1, end: 48 },
      { name: 'Oracion Seis & Edolas', start: 49, end: 95 },
      { name: 'Tenrou Island', start: 96, end: 124 },
      { name: 'Grand Magic Games', start: 125, end: 175 },
    ],
  },
  {
    anilistId: 97940,
    malId: 34572,
    title: 'Black Clover',
    tmdbTvId: 73223,
    zorotvSlug: 'black-clover',
    fillerSlug: 'black-clover',
    arcs: [
      { name: 'Magic Knights & Eye', start: 1, end: 51, tmdbMatch: ['season 1'] },
      { name: 'Royal Knights', start: 52, end: 102, tmdbMatch: ['season 2'] },
      { name: 'Elf Reincarnation', start: 103, end: 129, tmdbMatch: ['season 3'] },
      { name: 'Heart & Spade Kingdom', start: 130, end: 170, tmdbMatch: ['season 4'] },
    ],
  },
  {
    anilistId: 97938,
    malId: 34566,
    title: 'Boruto: Naruto Next Generations',
    tmdbTvId: 70881,
    zorotvSlug: 'boruto-naruto-next-generations',
    fillerSlug: 'boruto-naruto-next-generations',
    arcs: [
      { name: 'Academy & Sarada', start: 1, end: 50 },
      { name: 'Chunin Exams & Momoshiki', start: 51, end: 66 },
      { name: 'Mitsuki & Time Slip', start: 67, end: 140 },
      { name: 'Kara & Kawaki', start: 141, end: 220 },
      { name: 'Chunin & Code', start: 221, end: 293 },
    ],
  },
  {
    anilistId: 16498,
    malId: 16498,
    title: 'Attack on Titan',
    tmdbTvId: 1429,
    fillerSlug: 'attack-on-titan',
    arcs: [
      { name: 'Fall of Shiganshina & Training', start: 1, end: 4, tmdbMatch: ['season 1'] },
      { name: 'Battle of Trost', start: 5, end: 13, tmdbMatch: ['season 1'] },
      { name: 'Female Titan', start: 14, end: 25, tmdbMatch: ['season 1'] },
    ],
  },
  {
    anilistId: 20958,
    malId: 25777,
    title: 'Attack on Titan Season 2',
    tmdbTvId: 1429,
    zorotvSlug: 'attack-on-titan-season-2',
    fillerSlug: 'attack-on-titan',
    arcs: [
      { name: 'Clash of the Titans', start: 1, end: 12, tmdbMatch: ['season 2'] },
    ],
  },
  {
    anilistId: 99147,
    malId: 35760,
    title: 'Attack on Titan Season 3',
    tmdbTvId: 1429,
    zorotvSlug: 'attack-on-titan-season-3',
    fillerSlug: 'attack-on-titan',
    arcs: [
      { name: 'Royal Government', start: 1, end: 12, tmdbMatch: ['season 3'] },
    ],
  },
  {
    anilistId: 104578,
    malId: 38524,
    title: 'Attack on Titan Season 3 Part 2',
    tmdbTvId: 1429,
    fillerSlug: 'attack-on-titan',
    arcs: [
      { name: 'Return to Shiganshina', start: 1, end: 10, tmdbMatch: ['season 3'] },
    ],
  },
  {
    anilistId: 110277,
    malId: 40028,
    title: 'Attack on Titan Final Season',
    tmdbTvId: 1429,
    zorotvSlug: 'attack-on-titan-final-season-part-1',
    fillerSlug: 'attack-on-titan',
    arcs: [
      { name: 'Marley', start: 1, end: 8, tmdbMatch: ['season 4'] },
      { name: 'War for Paradis', start: 9, end: 16, tmdbMatch: ['season 4'] },
    ],
  },
  {
    anilistId: 131681,
    malId: 48583,
    title: 'Attack on Titan Final Season Part 2',
    tmdbTvId: 1429,
    zorotvSlug: 'attack-on-titan-final-season-part-2',
    fillerSlug: 'attack-on-titan',
    arcs: [
      { name: 'War for Paradis (Climax)', start: 1, end: 5, tmdbMatch: ['season 4'] },
      { name: 'The Rumbling', start: 6, end: 12, tmdbMatch: ['season 4'] },
    ],
  },
];

function decodeHtml(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function fetchTmdbSeasonPosters(tmdbTvId) {
  const result = { showPoster: '', seasons: [] };
  if (!tmdbTvId) return result;
  try {
    const res = await fetch(`https://www.themoviedb.org/tv/${tmdbTvId}/seasons`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return result;
    const html = await res.text();
    const imgMatches = [
      ...html.matchAll(/<img[^>]*src="(https?:\/\/media\.themoviedb\.org\/t\/p\/[^"]+)"[^>]*alt="([^"]*)"/g),
    ].filter((m) => !m[1].includes('filter(blur)'));

    for (let i = 0; i < imgMatches.length; i++) {
      const img = imgMatches[i][1]
        .replace('media.themoviedb.org', 'image.tmdb.org')
        .replace(/\/t\/p\/w\d+(?:_and_h\d+_[a-z]+)?\//, '/t/p/w500/');
      const alt = decodeHtml(imgMatches[i][2]).trim();
      if (i === 0) {
        result.showPoster = img;
        continue;
      }
      if (/^specials$/i.test(alt)) continue;
      result.seasons.push({ alt, posterUrl: img });
    }
  } catch {}
  return result;
}

function expandRanges(text) {
  const out = new Set();
  const clean = text.replace(/<[^>]+>/g, ' ');
  for (const m of clean.matchAll(/(\d+)\s*(?:-\s*(\d+))?/g)) {
    const start = Number.parseInt(m[1], 10);
    const end = m[2] ? Number.parseInt(m[2], 10) : start;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 500) continue;
    for (let n = start; n <= end; n++) out.add(n);
  }
  return Array.from(out).sort((a, b) => a - b);
}

async function fetchFillerTags(fillerSlug) {
  const tags = { filler: [], mixed: [], animeCanon: [] };
  if (!fillerSlug) return tags;
  try {
    const res = await fetch(`https://www.animefillerlist.com/shows/${fillerSlug}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return tags;
    const html = await res.text();
    const extract = (cls) => {
      const re = new RegExp(`class="${cls}"[^>]*>[\\s\\S]*?<span class="Episodes">([\\s\\S]*?)<\\/span>`, 'i');
      const m = html.match(re);
      return m ? expandRanges(m[1]) : [];
    };
    tags.filler = extract('filler');
    tags.mixed = extract('mixed_canon/filler');
    tags.animeCanon = extract('anime_canon');
  } catch {}
  return tags;
}

function pickPosterForArc(arc, index, tmdbData) {
  const seasons = tmdbData.seasons;
  if (arc.tmdbMatch?.length) {
    for (const needle of arc.tmdbMatch) {
      const hit = seasons.find((s) => s.alt.toLowerCase().includes(needle.toLowerCase()));
      if (hit) return hit.posterUrl;
    }
  }
  if (seasons[index]?.posterUrl) return seasons[index].posterUrl;
  return tmdbData.showPoster || '';
}

async function main() {
  const shows = {};
  for (const def of SHOW_DEFS) {
    console.log(`Fetching arcs/posters/filler for ${def.title}...`);
    const [tmdbData, fillerData] = await Promise.all([
      fetchTmdbSeasonPosters(def.tmdbTvId),
      fetchFillerTags(def.fillerSlug),
    ]);
    const arcs = def.arcs.map((arc, idx) => ({
      name: arc.name,
      start: arc.start,
      end: arc.end,
      posterUrl: pickPosterForArc(arc, idx, tmdbData),
    }));
    shows[String(def.anilistId)] = {
      title: def.title,
      malId: def.malId,
      tmdbTvId: def.tmdbTvId,
      zorotvSlug: def.zorotvSlug,
      fillerSlug: def.fillerSlug,
      showPosterUrl: tmdbData.showPoster,
      arcs,
      filler: fillerData.filler,
      mixed: fillerData.mixed,
      animeCanon: fillerData.animeCanon,
    };
    console.log(
      `  -> ${arcs.length} arcs (${arcs.filter((a) => a.posterUrl).length} w/ poster), ${fillerData.filler.length} filler, ${fillerData.mixed.length} mixed`
    );
  }

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  const payload = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    shows,
  };
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${Object.keys(shows).length} shows to ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
