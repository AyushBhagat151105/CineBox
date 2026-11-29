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
