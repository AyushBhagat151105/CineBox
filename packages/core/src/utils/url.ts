/**
 * Sanitizes and encodes raw media stream URLs for native video players (VLC, ExoPlayer, MX Player).
 *
 * Direct stream URLs extracted from pirate indexers often contain unencoded characters
 * (spaces, square brackets, curly braces) in their file paths.
 * Android's Uri.parse() and VLC's native C++ player require strict RFC 3986 encoding;
 * unencoded spaces or brackets cause VLC to throw MRL parse errors and exit immediately.
 */
export function sanitizeStreamUrl(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;

  return rawUrl
    .trim()
    .replace(/ /g, '%20')
    .replace(/\[/g, '%5B')
    .replace(/\]/g, '%5D')
    .replace(/\{/g, '%7B')
    .replace(/\}/g, '%7D')
    .replace(/\|/g, '%7C')
    .replace(/\\/g, '%5C')
    .replace(/\^/g, '%5E')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
    .replace(/"/g, '%22')
    .replace(/`/g, '%60');
}

const TMDB_IMAGE_SIZE_RE =
  /^(https?:\/\/image\.tmdb\.org\/t\/p\/)(?:original|w1280|w780|w500)(\/)/i;

/**
 * Downsizes oversized TMDB artwork URLs to match card/backdrop targets and limit GPU texture RAM.
 */
export function optimizeImageUrl(
  url?: string,
  maxSize: 'w342' | 'w780' = 'w342'
): string | undefined {
  if (!url) return undefined;
  return url.replace(TMDB_IMAGE_SIZE_RE, `$1${maxSize}$2`);
}

/**
 * Normalizes a candidate artwork URI and filters out placeholders or invalid values.
 */
export function normalizeArtworkUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  let cleaned = raw.trim();
  if (!cleaned) return undefined;
  if (cleaned.startsWith('//')) cleaned = `https:${cleaned}`;
  if (!/^https?:\/\/\S+$/i.test(cleaned)) return undefined;
  if (/(?:joinwhatsapp|hdhub4ulogo|favicon\.|placeholder)/i.test(cleaned)) return undefined;
  return cleaned;
}
