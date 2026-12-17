const WIKI_API_BASE = 'https://en.wikipedia.org/w/api.php';
const COMMONS_API_BASE = 'https://commons.wikimedia.org/w/api.php';
const WIKIDATA_SPARQL_URL = 'https://query.wikidata.org/sparql';
const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const REQUEST_TIMEOUT_MS = 5000;
const MAX_CACHE_ENTRIES = 400;
const MAX_CREDITS_CACHE = 80;

export const CAST_IMAGE_HEADERS = {
  'User-Agent': 'CineBox/2.3 (https://github.com/cinebox)',
} as const;

export type CreditRole = 'Director' | 'Creator' | 'Cast';

export interface CreditPerson {
  name: string;
  role: CreditRole;
  photoUrl?: string;
}

export interface TitleCreditsQuery {
  imdbId?: string;
  title: string;
  year?: string;
  mediaType: 'movie' | 'series';
  initialStars?: string[];
  initialDirectors?: string[];
}

export interface TitleCreditsResult {
  imdbId?: string;
  people: CreditPerson[];
}

const photoCache = new Map<string, string>();
const missCache = new Set<string>();
const creditsCache = new Map<string, TitleCreditsResult>();

interface WikiPageEntry {
  title?: string;
  missing?: string;
  thumbnail?: {
    source?: string;
  };
}

interface WikiQueryPayload {
  query?: {
    normalized?: { from?: string; to?: string }[];
    redirects?: { from?: string; to?: string }[];
    pages?: Record<string, WikiPageEntry>;
  };
}

interface CommonsImageInfoPayload {
  query?: {
    normalized?: { from?: string; to?: string }[];
    pages?: Record<
      string,
      {
        title?: string;
        missing?: string;
        imageinfo?: { thumburl?: string; url?: string }[];
      }
    >;
  };
}

interface WikidataBinding {
  role?: { value?: string };
  personLabel?: { value?: string };
  img?: { value?: string };
}

function normalizeCacheKey(name: string): string {
  return name.trim().toLowerCase();
}

function cacheHit(key: string, url: string) {
  if (photoCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = photoCache.keys().next().value;
    if (oldest !== undefined) photoCache.delete(oldest);
  }
  photoCache.set(key, url);
}

function cacheMiss(key: string) {
  if (missCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = missCache.values().next().value;
    if (oldest !== undefined) missCache.delete(oldest);
  }
  missCache.add(key);
}

export function clearCastPhotosCache(): void {
  photoCache.clear();
  missCache.clear();
  creditsCache.clear();
}

/**
 * Maps a MediaWiki `prop=pageimages` payload back onto the requested actor names
 * by walking `normalized` -> `redirects` -> `pages`.
 */
export function parseWikipediaCastThumbs(
  payload: unknown,
  requestedNames: string[]
): Record<string, string> {
  const result: Record<string, string> = {};
  const query = (payload as WikiQueryPayload | null)?.query;
  if (!query?.pages) return result;

  const normalizedMap = new Map<string, string>();
  for (const entry of query.normalized || []) {
    if (entry.from && entry.to) normalizedMap.set(entry.from, entry.to);
  }

  const redirectMap = new Map<string, string>();
  for (const entry of query.redirects || []) {
    if (entry.from && entry.to) redirectMap.set(entry.from, entry.to);
  }

  const thumbByTitle = new Map<string, string>();
  for (const page of Object.values(query.pages)) {
    if (page.missing !== undefined || !page.title || !page.thumbnail?.source) continue;
    thumbByTitle.set(page.title, page.thumbnail.source);
  }

  for (const name of requestedNames) {
    const step1 = normalizedMap.get(name) ?? name;
    const step2 = redirectMap.get(step1) ?? step1;
    const thumb = thumbByTitle.get(step2) ?? thumbByTitle.get(step1);
    if (thumb) {
      result[name] = thumb;
    }
  }

  return result;
}

/**
 * Parses a Wikidata SPARQL JSON payload into deduplicated directors, creators,
 * cast names, and Wikimedia Commons `File:` titles.
 */
export function parseWikidataCredits(payload: unknown): {
  directors: string[];
  creators: string[];
  cast: string[];
  commonsFilesByPerson: Record<string, string>;
} {
  const directors: string[] = [];
  const creators: string[] = [];
  const cast: string[] = [];
  const commonsFilesByPerson: Record<string, string> = {};

  const bindings = (payload as { results?: { bindings?: WikidataBinding[] } } | null)?.results
    ?.bindings;
  if (!Array.isArray(bindings)) {
    return { directors, creators, cast, commonsFilesByPerson };
  }

  const seenDir = new Set<string>();
  const seenCreator = new Set<string>();
  const seenCast = new Set<string>();

  for (const row of bindings) {
    const role = row.role?.value;
    const name = row.personLabel?.value?.trim();
    if (!name || /^Q\d+$/i.test(name)) continue;
    const key = normalizeCacheKey(name);

    if (role === 'Director' && !seenDir.has(key)) {
      seenDir.add(key);
      directors.push(name);
    } else if (role === 'Creator' && !seenCreator.has(key)) {
      seenCreator.add(key);
      creators.push(name);
    } else if (role === 'Cast' && !seenCast.has(key)) {
      seenCast.add(key);
      cast.push(name);
    }

    const rawImg = row.img?.value;
    if (rawImg && !commonsFilesByPerson[key]) {
      const marker = 'Special:FilePath/';
      const idx = rawImg.indexOf(marker);
      if (idx !== -1) {
        try {
          const decoded = decodeURIComponent(rawImg.slice(idx + marker.length).split('?')[0]);
          if (decoded) {
            commonsFilesByPerson[key] = `File:${decoded.replace(/_/g, ' ')}`;
          }
        } catch {
          // Ignore malformed file URL
        }
      }
    }
  }

  return { directors, creators, cast, commonsFilesByPerson };
}

async function fetchJson<T>(url: string, parentSignal?: AbortSignal): Promise<T | null> {
  if (parentSignal?.aborted) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const res = await fetch(url, {
      headers: {
        ...CAST_IMAGE_HEADERS,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

function pickDisambiguatedSearchThumb(payload: WikiQueryPayload | null, actorName: string): string | undefined {
  const pages = payload?.query?.pages;
  if (!pages) return undefined;
  const lowerTokens = actorName
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  if (lowerTokens.length === 0) return undefined;

  for (const page of Object.values(pages)) {
    if (page.missing !== undefined || !page.title || !page.thumbnail?.source) continue;
    const pageTitleLower = page.title.toLowerCase();
    if (lowerTokens.every((t) => pageTitleLower.includes(t))) {
      return page.thumbnail.source;
    }
  }
  return undefined;
}

/**
 * Resolves direct zero-redirect thumbnail URLs for Wikimedia Commons `File:` titles.
 */
async function resolveCommonsThumbUrls(
  fileTitlesByPersonKey: Record<string, string>,
  signal?: AbortSignal
): Promise<Record<string, string>> {
  const resolved: Record<string, string> = {};
  const entries = Object.entries(fileTitlesByPersonKey).filter(([key]) => !photoCache.has(key));
  if (entries.length === 0 || signal?.aborted) return resolved;

  const uniqueFiles = Array.from(new Set(entries.map(([, f]) => f))).slice(0, 40);
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueFiles.length; i += 35) {
    chunks.push(uniqueFiles.slice(i, i + 35));
  }

  const thumbByFile = new Map<string, string>();
  await Promise.all(
    chunks.map(async (chunk) => {
      const url = `${COMMONS_API_BASE}?action=query&titles=${encodeURIComponent(
        chunk.join('|')
      )}&prop=imageinfo&iiprop=url&iiurlwidth=240&format=json&origin=*`;
      const payload = await fetchJson<CommonsImageInfoPayload>(url, signal);
      const query = payload?.query;
      if (!query?.pages) return;

      const normMap = new Map<string, string>();
      for (const n of query.normalized || []) {
        if (n.from && n.to) normMap.set(n.from, n.to);
      }
      const fileUrlMap = new Map<string, string>();
      for (const page of Object.values(query.pages)) {
        const thumb = page.imageinfo?.[0]?.thumburl || page.imageinfo?.[0]?.url;
        if (page.missing === undefined && page.title && thumb) {
          fileUrlMap.set(page.title, thumb);
        }
      }
      for (const f of chunk) {
        const normalized = normMap.get(f) ?? f;
        const hit = fileUrlMap.get(normalized) ?? fileUrlMap.get(f);
        if (hit) thumbByFile.set(f, hit);
      }
    })
  );

  for (const [personKey, fileTitle] of entries) {
    const thumb = thumbByFile.get(fileTitle);
    if (thumb) {
      resolved[personKey] = thumb;
      cacheHit(personKey, thumb);
    }
  }
  return resolved;
}

/**
 * Resolves thumbnail headshot URLs for a list of actor/director names using Wikipedia's
 * batched `pageimages` API, falling back to search for disambiguations.
 */
export async function fetchCastPhotos(
  names: string[],
  signal?: AbortSignal
): Promise<Record<string, string>> {
  const resolved: Record<string, string> = {};
  const missingNames: string[] = [];

  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const key = normalizeCacheKey(name);
    const cached = photoCache.get(key);
    if (cached) {
      resolved[name] = cached;
    } else if (!missCache.has(key)) {
      missingNames.push(name);
    }
  }

  if (missingNames.length === 0 || signal?.aborted) {
    return resolved;
  }

  const stillMissing: string[] = [];
  const chunks: string[][] = [];
  for (let i = 0; i < missingNames.length; i += 20) {
    chunks.push(missingNames.slice(i, i + 20));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      const batchUrl = `${WIKI_API_BASE}?action=query&titles=${encodeURIComponent(
        chunk.join('|')
      )}&prop=pageimages&pithumbsize=240&redirects=1&format=json&origin=*`;
      const batchPayload = await fetchJson<WikiQueryPayload>(batchUrl, signal);
      if (signal?.aborted) return;

      const batchMapped = parseWikipediaCastThumbs(batchPayload, chunk);
      for (const name of chunk) {
        const url = batchMapped[name];
        if (url) {
          resolved[name] = url;
          cacheHit(normalizeCacheKey(name), url);
        } else {
          stillMissing.push(name);
        }
      }
    })
  );

  if (stillMissing.length > 0 && !signal?.aborted) {
    await Promise.all(
      stillMissing.slice(0, 6).map(async (name) => {
        const searchUrl = `${WIKI_API_BASE}?action=query&generator=search&gsrsearch=${encodeURIComponent(
          `${name} actor`
        )}&gsrlimit=3&prop=pageimages&pithumbsize=240&format=json&origin=*`;
        const searchPayload = await fetchJson<WikiQueryPayload>(searchUrl, signal);
        const found = pickDisambiguatedSearchThumb(searchPayload, name);
        if (found) {
          resolved[name] = found;
          cacheHit(normalizeCacheKey(name), found);
        } else {
          cacheMiss(normalizeCacheKey(name));
        }
      })
    );
  }

  return resolved;
}

function cleanSearchTitleForImdb(raw: string): string {
  return raw
    .replace(/\s*[\(\[]?(?:Season|S)[\s.:_-]*\d+[\)\]]?/gi, '')
    .replace(/\s*\(\d{4}\)/g, '')
    .trim();
}

async function lookupImdbFromCinemeta(
  title: string,
  year: string | undefined,
  mediaType: 'movie' | 'series',
  signal?: AbortSignal
): Promise<{ imdbId?: string; cast?: string[]; directors?: string[] }> {
  const cleanTitle = cleanSearchTitleForImdb(title);
  if (!cleanTitle) return {};

  const url = `${CINEMETA_BASE}/catalog/${mediaType}/top/search=${encodeURIComponent(cleanTitle)}.json`;
  const data = await fetchJson<{
    metas?: {
      imdb_id?: string;
      id?: string;
      name?: string;
      year?: string;
      releaseInfo?: string;
      cast?: string[];
      director?: string[];
    }[];
  }>(url, signal);

  const metas = Array.isArray(data?.metas) ? data.metas : [];
  if (metas.length === 0) return {};

  const targetLower = cleanTitle.toLowerCase();
  const match =
    metas.find((m) => {
      const mName = (m.name || '').trim().toLowerCase();
      if (mName !== targetLower) return false;
      if (!year) return true;
      const mYear = `${m.year || ''} ${m.releaseInfo || ''}`;
      return mYear.includes(year);
    }) ||
    metas.find((m) => (m.name || '').trim().toLowerCase() === targetLower) ||
    metas[0];

  const imdbId = match?.imdb_id || (match?.id?.startsWith('tt') ? match.id : undefined);
  return {
    imdbId,
    cast: Array.isArray(match?.cast) ? match.cast : undefined,
    directors: Array.isArray(match?.director) ? match.director : undefined,
  };
}

/**
 * Resolves full IMDb/Wikidata directors and complete starring cast list with
 * Wikimedia/Wikipedia headshot portraits.
 */
export async function fetchTitleCredits(
  query: TitleCreditsQuery,
  signal?: AbortSignal
): Promise<TitleCreditsResult> {
  const cacheKey = query.imdbId
    ? `imdb:${query.imdbId}`
    : `title:${normalizeCacheKey(cleanSearchTitleForImdb(query.title))}:${query.year || ''}:${query.mediaType}`;
  const cachedCredits = creditsCache.get(cacheKey);
  if (cachedCredits) {
    return cachedCredits;
  }

  let resolvedImdbId = query.imdbId;
  const fallbackCast: string[] = [...(query.initialStars || [])];
  const fallbackDirectors: string[] = [...(query.initialDirectors || [])];

  if (!resolvedImdbId && !signal?.aborted) {
    const cm = await lookupImdbFromCinemeta(query.title, query.year, query.mediaType, signal);
    if (cm.imdbId) resolvedImdbId = cm.imdbId;
    if (fallbackCast.length === 0 && cm.cast) fallbackCast.push(...cm.cast);
    if (fallbackDirectors.length === 0 && cm.directors) fallbackDirectors.push(...cm.directors);
  }

  let wdDirectors: string[] = [];
  let wdCreators: string[] = [];
  let wdCast: string[] = [];
  let commonsFiles: Record<string, string> = {};

  if (resolvedImdbId && /^tt\d+$/.test(resolvedImdbId) && !signal?.aborted) {
    const sparql = `SELECT ?role ?personLabel ?img WHERE { ?work wdt:P345 "${resolvedImdbId}" . { ?work wdt:P57 ?person . BIND("Director" AS ?role) } UNION { ?work wdt:P170 ?person . BIND("Creator" AS ?role) } UNION { ?work wdt:P161 ?person . BIND("Cast" AS ?role) } OPTIONAL { ?person wdt:P18 ?img . } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 60`;
    const sparqlUrl = `${WIKIDATA_SPARQL_URL}?format=json&query=${encodeURIComponent(sparql)}`;
    const wdPayload = await fetchJson<unknown>(sparqlUrl, signal);
    const parsedWd = parseWikidataCredits(wdPayload);
    wdDirectors = parsedWd.directors;
    wdCreators = parsedWd.creators;
    wdCast = parsedWd.cast;
    commonsFiles = parsedWd.commonsFilesByPerson;
  }

  if (signal?.aborted) {
    return { imdbId: resolvedImdbId, people: [] };
  }

  const seenNames = new Set<string>();
  const people: CreditPerson[] = [];

  const addPerson = (name: string, role: CreditRole) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const key = normalizeCacheKey(trimmed);
    if (seenNames.has(key)) return;
    seenNames.add(key);
    people.push({ name: trimmed, role, photoUrl: photoCache.get(key) });
  };

  for (const d of fallbackDirectors) addPerson(d, 'Director');
  for (const d of wdDirectors) addPerson(d, 'Director');
  if (people.length === 0) {
    for (const c of wdCreators) addPerson(c, 'Creator');
  }
  for (const s of fallbackCast) addPerson(s, 'Cast');
  for (const c of wdCast) addPerson(c, 'Cast');

  if (people.length === 0) {
    return { imdbId: resolvedImdbId, people: [] };
  }

  // Resolve Commons File: titles from Wikidata directly to zero-redirect CDN thumburls
  await resolveCommonsThumbUrls(commonsFiles, signal);

  // Fill any remaining missing thumbnails (including lead actors & directors) via Wikipedia pageimages
  const namesNeedingWiki = people
    .filter((p) => !photoCache.has(normalizeCacheKey(p.name)))
    .map((p) => p.name);
  if (namesNeedingWiki.length > 0 && !signal?.aborted) {
    await fetchCastPhotos(namesNeedingWiki, signal);
  }

  const enrichedPeople = people.map((p) => ({
    ...p,
    photoUrl: p.photoUrl || photoCache.get(normalizeCacheKey(p.name)),
  }));

  const finalResult: TitleCreditsResult = { imdbId: resolvedImdbId, people: enrichedPeople };
  if (creditsCache.size >= MAX_CREDITS_CACHE) {
    const oldest = creditsCache.keys().next().value;
    if (oldest !== undefined) creditsCache.delete(oldest);
  }
  creditsCache.set(cacheKey, finalResult);
  return finalResult;
}
