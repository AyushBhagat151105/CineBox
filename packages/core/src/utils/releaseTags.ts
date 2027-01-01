import { cleanMovieTitle } from './title';

export type ReleaseTagType =
  | 'imax'
  | 'remux'
  | 'edition'
  | 'resolution'
  | 'hdr'
  | 'codec'
  | 'audio'
  | 'language'
  | 'size';

export interface ParsedReleaseTags {
  isImax: boolean;
  isRemux: boolean;
  isBluRay: boolean;
  isWebDl: boolean;
  isDoVi: boolean;
  isHdr: boolean;
  isHdr10Plus: boolean;
  is60Fps: boolean;
  is10Bit: boolean;
  resolution: '4K UHD' | '1080p' | '720p' | '480p';
  edition?: string;
  audio?: string;
  language?: string;
  size?: string;
  codec?: string;
  primaryEdition: string;
  tags: {
    label: string;
    type: ReleaseTagType;
  }[];
}

const EXPLICIT_SAMPLE_RE = /\[\s*sample\s*\]|\(\s*sample\s*\)|\bsample[\s._-]*(?:clip|video|file)\b/i;
const STANDALONE_SAMPLE_RE = /(?:^|[\s._\-\[\(/])sample(?:[\s._\-\]\)/]|$)/i;

/**
 * Detects sample, clip, or preview entries from release labels/URLs without false-positives on titles containing "Sample".
 */
export function isSampleReleaseText(
  parts: readonly (string | undefined)[],
  mediaTitle?: string
): boolean {
  const titleHasSample = Boolean(mediaTitle && STANDALONE_SAMPLE_RE.test(mediaTitle));
  const titleStem = titleHasSample
    ? cleanMovieTitle(mediaTitle!)
        .replace(/\(\s*(?:19\d\d|20\d\d)\s*\)/g, ' ')
        .replace(/\b(?:season|s)\s*\d+\b/gi, ' ')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
    : '';

  for (const raw of parts) {
    if (!raw) continue;
    if (EXPLICIT_SAMPLE_RE.test(raw)) return true;
    if (!titleHasSample) {
      if (STANDALONE_SAMPLE_RE.test(raw)) return true;
      continue;
    }
    const scrubbed = raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(titleStem, ' ');
    if (/\bsample\b/.test(scrubbed)) return true;
  }
  return false;
}

export interface ReleaseTagExtras {
  audioLanguage?: string;
  size?: string;
}

function normalizeLanguageTag(rawLang?: string, upperFilename = ''): string | undefined {
  const source = `${rawLang || ''} ${upperFilename}`.trim();
  if (!source) return undefined;
  const hasHindi = /\bhindi\b/i.test(source);
  const hasGujarati = /\bgujarati\b/i.test(source);
  const hasEnglish = /\b(?:english|eng)\b/i.test(source);
  const hasTamil = /\btamil\b/i.test(source);
  const hasTelugu = /\btelugu\b/i.test(source);
  const hasMalayalam = /\bmalayalam\b/i.test(source);
  const hasKannada = /\bkannada\b/i.test(source);

  const langs: string[] = [];
  if (hasGujarati) langs.push('Gujarati');
  if (hasHindi) langs.push('Hindi');
  if (hasEnglish) langs.push('Eng');
  if (hasTamil) langs.push('Tamil');
  if (hasTelugu) langs.push('Telugu');
  if (hasMalayalam) langs.push('Malayalam');
  if (hasKannada) langs.push('Kannada');

  if (langs.length > 0) return langs.slice(0, 2).join(' · ');
  if (rawLang && rawLang.trim()) return rawLang.trim();
  return undefined;
}

/**
 * Parses human-readable file sizes (e.g. "2.7 GB", "950MB", "4.2 GiB") into bytes.
 */
export function parseSizeBytes(sizeStr?: string): number | undefined {
  if (!sizeStr) return undefined;
  const match = sizeStr.match(/(\d+(?:\.\d+)?)\s*(TB|GB|GiB|MB|MiB|KB|KiB)\b/i);
  if (!match) return undefined;
  const value = parseFloat(match[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const unit = match[2].toUpperCase();
  if (unit === 'TB') return Math.round(value * 1024 ** 4);
  if (unit === 'GB' || unit === 'GIB') return Math.round(value * 1024 ** 3);
  if (unit === 'MB' || unit === 'MIB') return Math.round(value * 1024 ** 2);
  return Math.round(value * 1024);
}

/**
 * Returns true only for genuine multi-language / dual-audio releases (never Hindi-only single audio).
 */
export function isDualAudioRelease(text?: string, audioLanguage?: string): boolean {
  const combined = `${audioLanguage || ''} ${text || ''}`;
  if (/\b(?:dual[\s._-]*audio|multi[\s._-]*audio|dual)\b/i.test(combined)) return true;
  const langMatches = [
    /\bhindi\b/i,
    /\bgujarati\b/i,
    /\b(?:english|eng)\b/i,
    /\btamil\b/i,
    /\btelugu\b/i,
    /\bmalayalam\b/i,
    /\bkannada\b/i,
    /\bpunjabi\b/i,
    /\bbengali\b/i,
    /\bmarathi\b/i,
  ].filter((re) => re.test(combined));
  return langMatches.length >= 2;
}

/**
 * Parses raw release filenames and metadata into structured quality, edition, codec, audio, and size tags.
 */
export function parseReleaseTags(filename?: string, extras?: ReleaseTagExtras): ParsedReleaseTags {
  const f = filename || '';
  const upper = f.toUpperCase();

  const isImax = /\bIMAX\b/.test(upper);
  const isRemux = /\bREMUX\b/.test(upper);
  const isDs4k = /\bDS4K\b/.test(upper);
  const is60Fps = /\b60\s*FPS\b/.test(upper);
  const is10Bit = /\b10[\s._-]?BIT\b/.test(upper);
  const isUncut = /\bUNCUT\b/.test(upper);
  const isHq = /\bHQ\b/.test(upper) && !/\bHDTC\b/.test(upper);
  const isBluRay = /\b(?:BLU[\s._-]?RAY|BDRIP|BRRIP)\b/.test(upper);
  const isWebDl = /\b(?:WEB[\s._-]?DL|WEBRIP|WEB\.)/.test(upper);
  const isHdRip = /\b(?:HDRIP|DVDRIP)\b/.test(upper);
  const isHdtc = /\b(?:HDTC|HDCAM|PREDVD)\b/.test(upper);

  let edition: string | undefined;
  if (!isRemux) {
    if (isDs4k) edition = 'DS4K';
    else if (isBluRay) edition = 'BluRay';
    else if (isWebDl) edition = 'WEB-DL';
    else if (isHdRip) edition = 'HDRip';
    else if (isHdtc) edition = 'HDTC';
  }

  // 2. HDR & Color Profile (strict word boundaries so DVDRip != DV and HDRip != HDR; 10-bit alone is NOT HDR)
  const isDoVi = /\b(?:DOVI|DV|DOLBY[\s._-]?VISION|DOLBYVISION)\b/.test(upper);
  const isHdr10Plus = /\bHDR10\s*\+|\bHDR10PLUS\b/.test(upper);
  const isHdr = isHdr10Plus || /\bHDR(?:10)?\b/.test(upper);

  // 3. Resolution Detection (explicit 2160p/4K first, then 1080p before UHD/DS4K so "1080p UHD" stays 1080p)
  let resolution: '4K UHD' | '1080p' | '720p' | '480p' = '1080p';
  if (/\b(?:2160P|4K)\b/.test(upper)) {
    resolution = '4K UHD';
  } else if (/\b(?:1080P|FHD)\b/.test(upper)) {
    resolution = '1080p';
  } else if (/\b(?:UHD|DS4K)\b/.test(upper)) {
    resolution = '4K UHD';
  } else if (/\b(?:720P|HD)\b/.test(upper) && !/\b(?:HDTC|HDTV|HDRIP|HDCAM)\b/.test(upper)) {
    resolution = '720p';
  } else if (/\b(?:480P|SD)\b/.test(upper)) {
    resolution = '480p';
  }

  // 4. Audio Quality
  let audio: string | undefined;
  if (upper.includes('TRUEHD') || upper.includes('ATMOS')) {
    audio = 'Atmos 7.1';
  } else if (upper.includes('DTS-HD') || upper.includes('DTS-HDMA') || upper.includes('DTS')) {
    audio = 'DTS-HD MA';
  } else if (upper.includes('DDP 7.1') || upper.includes('DDP7.1')) {
    audio = 'DDP 7.1';
  } else if (upper.includes('DDP 5.1') || upper.includes('DDP5.1') || upper.includes('EAC3')) {
    audio = 'DDP 5.1';
  } else if (upper.includes('DD 5.1') || upper.includes('AC3')) {
    audio = 'DD 5.1';
  } else if (upper.includes('DDP 2.0') || upper.includes('DDP2.0')) {
    audio = 'DDP 2.0';
  }

  // 5. Codec
  let codec: string | undefined;
  if (upper.includes('AV1')) codec = 'AV1';
  else if (upper.includes('HEVC') || upper.includes('X265') || upper.includes('H.265')) codec = 'HEVC';
  else if (upper.includes('X264') || upper.includes('H.264')) codec = 'x264';

  // 6. Audio Language & Size
  const language = normalizeLanguageTag(extras?.audioLanguage, upper);
  const sizeMatch = f.match(/\b(\d+(?:\.\d+)?\s*(?:GB|GiB|MB|MiB))\b/i);
  const size = sizeMatch
    ? sizeMatch[1].replace(/\s+/g, '').replace(/GiB/i, 'GB').replace(/MiB/i, 'MB').toUpperCase()
    : extras?.size?.replace(/\s+/g, '').replace(/GiB/i, 'GB').replace(/MiB/i, 'MB').toUpperCase();

  // Build Tags List
  const tags: ParsedReleaseTags['tags'] = [];

  if (isImax) {
    tags.push({ label: 'IMAX', type: 'imax' });
  }
  if (isRemux) {
    tags.push({ label: 'REMUX', type: 'remux' });
  }

  tags.push({ label: resolution, type: 'resolution' });

  if (isDoVi) {
    tags.push({ label: 'Dolby Vision', type: 'hdr' });
  } else if (isHdr10Plus) {
    tags.push({ label: 'HDR10+', type: 'hdr' });
  } else if (isHdr) {
    tags.push({ label: 'HDR', type: 'hdr' });
  }

  if (edition) {
    tags.push({ label: edition, type: 'edition' });
  }
  if (is60Fps) {
    tags.push({ label: '60fps', type: 'edition' });
  }
  if (is10Bit) {
    tags.push({ label: '10-Bit', type: 'codec' });
  }
  if (isUncut) {
    tags.push({ label: 'Uncut', type: 'edition' });
  } else if (isHq) {
    tags.push({ label: 'HQ', type: 'edition' });
  }

  if (codec) {
    tags.push({ label: codec, type: 'codec' });
  }

  if (audio) {
    tags.push({ label: audio, type: 'audio' });
  }

  if (language) {
    tags.push({ label: language, type: 'language' });
  }

  if (size) {
    tags.push({ label: size, type: 'size' });
  }

  // Primary Edition Title
  let primaryEdition: string = resolution;
  if (isImax && isRemux) primaryEdition = 'IMAX 4K REMUX';
  else if (isImax) primaryEdition = 'IMAX Enhanced';
  else if (isRemux) primaryEdition = `${resolution} REMUX`;
  else if (isBluRay) primaryEdition = `${resolution} BluRay`;
  else if (isWebDl) primaryEdition = `${resolution} WEB-DL`;
  else if (isHdRip) primaryEdition = `${resolution} HDRip`;
  else if (isHdtc) primaryEdition = `${resolution} HDTC`;

  return {
    isImax,
    isRemux,
    isBluRay,
    isWebDl,
    isDoVi,
    isHdr,
    isHdr10Plus,
    is60Fps,
    is10Bit,
    resolution,
    edition,
    audio,
    language,
    size,
    codec,
    primaryEdition,
    tags,
  };
}
