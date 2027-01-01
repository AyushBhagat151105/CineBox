import { PreferredQuality, ProviderId, Release } from '../types/models';
import { isSampleReleaseText } from './releaseTags';

const PROVIDER_LABELS: Record<ProviderId, string> = {
  hdhub4u: 'HDHub4u',
  fourkhdhub: '4KHDHub',
  dudefilms: 'DudeFilms',
  zorotv: 'ZoroTV',
};

/** Returns the human-readable display name for a provider identifier. */
export function getProviderLabel(provider: ProviderId | string): string {
  return PROVIDER_LABELS[provider as ProviderId] ?? provider;
}

/**
 * Parses human-readable duration strings (e.g. "2h 46m", "142 min", "01:45:20") into seconds.
 */
export function parseDurationSeconds(durationStr?: string): number {
  if (!durationStr || typeof durationStr !== 'string') return 0;
  const trimmed = durationStr.trim();
  if (!trimmed) return 0;

  // HH:MM:SS or MM:SS
  const colonMatch = trimmed.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (colonMatch) {
    if (colonMatch[3] !== undefined) {
      return (
        parseInt(colonMatch[1], 10) * 3600 +
        parseInt(colonMatch[2], 10) * 60 +
        parseInt(colonMatch[3], 10)
      );
    }
    return parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10);
  }

  let totalSeconds = 0;
  const hrMatch = trimmed.match(/(\d+)\s*h(?:r|ours?)?/i);
  const minMatch = trimmed.match(/(\d+)\s*m(?:in(?:utes?)?)?/i);
  const secMatch = trimmed.match(/(\d+)\s*s(?:ec(?:onds?)?)?/i);

  if (hrMatch) totalSeconds += parseInt(hrMatch[1], 10) * 3600;
  if (minMatch) totalSeconds += parseInt(minMatch[1], 10) * 60;
  if (secMatch) totalSeconds += parseInt(secMatch[1], 10);

  if (totalSeconds > 0) return totalSeconds;

  const bareMins = trimmed.match(/^(\d+)$/);
  return bareMins ? parseInt(bareMins[1], 10) * 60 : 0;
}

/**
 * Formats seconds into MM:SS or H:MM:SS clock notation for player HUD & scrubbers.
 */
export function formatClockTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '00:00';
  const floored = Math.floor(totalSeconds);
  const hrs = Math.floor(floored / 3600);
  const mins = Math.floor((floored % 3600) / 60);
  const secs = floored % 60;

  const mm = mins < 10 ? `0${mins}` : `${mins}`;
  const ss = secs < 10 ? `0${secs}` : `${secs}`;
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Infers a media container file extension from a resolved stream URL (defaults to .mp4).
 */
export function inferVideoExtension(url?: string): '.mkv' | '.mp4' | '.webm' {
  if (!url) return '.mp4';
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.mkv')) return '.mkv';
  if (clean.endsWith('.webm')) return '.webm';
  return '.mp4';
}

/**
 * Sanitizes a media title into a safe non-empty ASCII filename stem.
 */
export function sanitizeDownloadFilenameStem(title: string): string {
  const cleaned = (title || '')
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  return cleaned.length > 0 ? cleaned.slice(0, 80) : 'CineBox_Video';
}

function getTargetResolution(quality: PreferredQuality): number {
  if (quality === '4K') return 2160;
  if (quality === '1080p') return 1080;
  if (quality === '720p') return 720;
  return 1080;
}

/**
 * Orders candidate releases cleanly by user quality + preferred language before playback/auto-failover.
 */
export function sortReleasesByPreference(
  releases: Release[],
  preferredQuality: PreferredQuality = 'Auto',
  preferredLanguage?: string
): Release[] {
  if (releases.length <= 1) return releases;
  const targetRes = getTargetResolution(preferredQuality);
  const langNeedle = (preferredLanguage || '').trim().toLowerCase();

  return [...releases].sort((a, b) => {
    const aSample = isSampleReleaseText([a.releaseName, a.filename]) ? 1 : 0;
    const bSample = isSampleReleaseText([b.releaseName, b.filename]) ? 1 : 0;
    if (aSample !== bSample) return aSample - bSample;

    const aRes = a.resolution || 0;
    const bRes = b.resolution || 0;

    if (preferredQuality === 'Auto') {
      const aScore = aRes === 1080 ? 3 : aRes === 2160 ? 2 : aRes === 720 ? 1 : 0;
      const bScore = bRes === 1080 ? 3 : bRes === 2160 ? 2 : bRes === 720 ? 1 : 0;
      if (bScore !== aScore) return bScore - aScore;
    } else {
      const aExact = aRes === targetRes ? 1 : 0;
      const bExact = bRes === targetRes ? 1 : 0;
      if (bExact !== aExact) return bExact - aExact;
      const aDiff = Math.abs(aRes - targetRes);
      const bDiff = Math.abs(bRes - targetRes);
      if (aDiff !== bDiff) return aDiff - bDiff;
    }

    if (langNeedle) {
      const aText = `${a.audioLanguage || ''} ${a.filename} ${a.releaseName || ''}`.toLowerCase();
      const bText = `${b.audioLanguage || ''} ${b.filename} ${b.releaseName || ''}`.toLowerCase();
      const aHasLang = aText.includes(langNeedle) ? 1 : 0;
      const bHasLang = bText.includes(langNeedle) ? 1 : 0;
      if (bHasLang !== aHasLang) return bHasLang - aHasLang;
    }

    // In Auto mode, prefer lighter fast-start prints over huge 25-45GB REMUX files unless resolution requires it
    if (preferredQuality === 'Auto') {
      const aRemux = /remux/i.test(`${a.filename} ${a.releaseName || ''}`) ? 1 : 0;
      const bRemux = /remux/i.test(`${b.filename} ${b.releaseName || ''}`) ? 1 : 0;
      if (aRemux !== bRemux) return aRemux - bRemux;
    }

    const aHasSize = (a.sizeBytes && a.sizeBytes > 0) || Boolean(a.size) ? 1 : 0;
    const bHasSize = (b.sizeBytes && b.sizeBytes > 0) || Boolean(b.size) ? 1 : 0;
    if (bHasSize !== aHasSize) return bHasSize - aHasSize;

    return (b.mirrors?.length || 0) - (a.mirrors?.length || 0);
  });
}

// Movie and episode files should comfortably exceed small CDN error pages.
export const MIN_VIDEO_BYTES = 64 * 1024;

/** Returns true when a stream URL or content-type represents an HLS playlist. */
export function isHlsStream(url?: string, contentType?: string): boolean {
  if (contentType && /\bmpegurl\b/i.test(contentType)) return true;
  if (!url) return false;
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  return clean.endsWith('.m3u8');
}

export function isNonVideoResponse(contentType: string): boolean {
  if (/\bmpegurl\b/i.test(contentType)) return false;
  return /^(?:text\/|image\/)|\b(?:json|xml|xhtml)\b/i.test(contentType.trim());
}

export function isValidVideoDownload(status: number, headers: Record<string, string>, size: number): boolean {
  if ((status !== 200 && status !== 206) || !(size >= MIN_VIDEO_BYTES)) return false;
  const header = (name: string) => Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];
  const contentType = header('content-type') || '';
  if (isHlsStream(undefined, contentType) || isNonVideoResponse(contentType)) return false;
  if (status === 206) {
    const range = /^bytes \d+-(\d+)\/(\d+)$/i.exec(header('content-range') || '');
    return !!range && Number(range[1]) + 1 === size && Number(range[2]) === size;
  }
  const length = header('content-length');
  return !length || !!header('content-encoding') || Number(length) === size;
}
