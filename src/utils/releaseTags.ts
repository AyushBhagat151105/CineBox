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
 * Parses raw release filenames and metadata into structured quality, edition, codec, audio, and size tags.
 */
export function parseReleaseTags(filename?: string, extras?: ReleaseTagExtras): ParsedReleaseTags {
  const f = filename || '';
  const upper = f.toUpperCase();

  const isImax = upper.includes('IMAX');
  const isRemux = upper.includes('REMUX');
  const isDs4k = upper.includes('DS4K');
  const is60Fps = upper.includes('60FPS') || upper.includes('60 FPS');
  const is10Bit = upper.includes('10BIT') || upper.includes('10-BIT') || upper.includes('10 BIT');
  const isUncut = /\bUNCUT\b/.test(upper);
  const isHq = /\bHQ\b/.test(upper) && !upper.includes('HDTC');
  const isBluRay =
    upper.includes('BLURAY') ||
    upper.includes('BLU-RAY') ||
    upper.includes('BDRIP') ||
    upper.includes('BRRIP');
  const isWebDl =
    upper.includes('WEB-DL') ||
    upper.includes('WEBRIP') ||
    upper.includes('WEB.');
  const isHdRip = upper.includes('HDRIP') || upper.includes('DVDRIP');
  const isHdtc = upper.includes('HDTC') || upper.includes('HDCAM') || upper.includes('PREDVD');

  let edition: string | undefined;
  if (!isRemux) {
    if (isDs4k) edition = 'DS4K';
    else if (isBluRay) edition = 'BluRay';
    else if (isWebDl) edition = 'WEB-DL';
    else if (isHdRip) edition = 'HDRip';
    else if (isHdtc) edition = 'HDTC';
  }

  // 2. HDR & Color Profile
  const isDoVi =
    upper.includes('DOVI') ||
    upper.includes('DV') ||
    upper.includes('DOLBY VISION') ||
    upper.includes('DOLBYVISION');
  const isHdr10Plus = upper.includes('HDR10+') || upper.includes('HDR10PLUS');
  const isHdr = isHdr10Plus || upper.includes('HDR') || upper.includes('10BIT');

  // 3. Resolution Detection
  let resolution: '4K UHD' | '1080p' | '720p' | '480p' = '1080p';
  if (upper.includes('2160P') || upper.includes('4K') || upper.includes('UHD')) {
    resolution = '4K UHD';
  } else if (upper.includes('1080P') || upper.includes('FHD')) {
    resolution = '1080p';
  } else if (upper.includes('720P') || upper.includes('HD')) {
    resolution = '720p';
  } else if (upper.includes('480P') || upper.includes('SD')) {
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
  const sizeMatch = f.match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
  const size = sizeMatch
    ? sizeMatch[1].replace(/\s+/g, '').toUpperCase()
    : extras?.size?.replace(/\s+/g, '').toUpperCase();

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
