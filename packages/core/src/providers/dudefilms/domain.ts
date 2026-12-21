import { parse } from 'node-html-parser';
import { fetchHtmlText } from '../hdhub4u/resolver';

const DEFAULT_DUDEFILMS_DOMAIN = 'https://dudefilms.tours';
const GATEWAY_URL = 'https://dudefilms.to/';
const PROBE_TTL_MS = 15 * 60 * 1000;

let activeDomain = DEFAULT_DUDEFILMS_DOMAIN;
let lastProbeTime = 0;
let inFlightProbe: Promise<string> | null = null;

/** Extracts the live DudeFilms origin from the dudefilms.to gateway HTML. */
export function extractDudeFilmsOriginFromGateway(html: string): string | null {
  const root = parse(html);
  const links = root.querySelectorAll('a[href]');

  for (const link of links) {
    const href = (link.getAttribute('href') || '').trim();
    if (!href.startsWith('http')) continue;
    try {
      const parsed = new URL(href);
      if (
        /^([a-z0-9-]+\.)*dudefilms\.[a-z0-9-]+$/i.test(parsed.hostname) &&
        parsed.hostname.toLowerCase() !== 'dudefilms.to'
      ) {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed hrefs
    }
  }

  return null;
}

/** Resolves the active DudeFilms domain from dudefilms.to with a 15-minute memory cache. */
export async function getActiveDudeFilmsDomain(forceRefresh = false): Promise<string> {
  const now = Date.now();
  if (!forceRefresh && now - lastProbeTime < PROBE_TTL_MS && activeDomain) {
    return activeDomain;
  }

  if (inFlightProbe) {
    return inFlightProbe;
  }

  inFlightProbe = (async () => {
    try {
      const html = await fetchHtmlText(GATEWAY_URL, { timeoutMs: 4500 });
      const resolved = extractDudeFilmsOriginFromGateway(html);
      if (resolved) {
        activeDomain = resolved;
        lastProbeTime = Date.now();
        return activeDomain;
      }
    } catch {
      // Keep last known active domain on transient gateway failure
    }
    return activeDomain;
  })().finally(() => {
    inFlightProbe = null;
  });

  return inFlightProbe;
}

export function resetDudeFilmsDomainCache(): void {
  activeDomain = DEFAULT_DUDEFILMS_DOMAIN;
  lastProbeTime = 0;
  inFlightProbe = null;
}
