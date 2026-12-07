import axios from 'axios';
import { decodeBase64 } from '../../utils/base64';
import { fetchHtmlText, hasNativeFetchText } from './resolver';

let activeDomain = 'https://hdhub4u.eco';
let lastProbeTime = 0;
let inFlightProbe: Promise<string> | null = null;
const PROBE_TTL = 15 * 60 * 1000; // 15 minutes cache

const FALLBACK_DOMAINS = [
  'https://hdhub4u.eco',
  'https://hdhub4u.ms',
  'https://hdhub4u.guru',
];

const ROUTER_HOSTS = [
  'https://h4.suncdn.org/host/',
  'https://points.topapii.com/host/',
  'https://ml.theapii.org/host/',
  'https://dns.pingora.fyi/v2/host',
  'https://cdn.hub4u.cloud/host/',
];

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export async function getActiveHDHub4uDomain(): Promise<string> {
  const now = Date.now();
  if (now - lastProbeTime < PROBE_TTL && activeDomain) {
    return activeDomain;
  }

  if (inFlightProbe) {
    return inFlightProbe;
  }

  inFlightProbe = (async () => {
    const d = new Date();
    const v =
      1000000 * d.getUTCFullYear() +
      10000 * (d.getUTCMonth() + 1) +
      100 * d.getUTCDate() +
      d.getUTCHours() +
      1;

    try {
      const origin = await Promise.any(
        ROUTER_HOSTS.map(async (host) => {
          const url = host.includes('?') ? `${host}&v=${v}` : `${host}?v=${v}`;
          const payload = hasNativeFetchText()
            ? JSON.parse(await fetchHtmlText(url, { timeoutMs: 3200 }))
            : (
                await axios.get(url, {
                  timeout: 3200,
                  headers: { 'User-Agent': BROWSER_UA },
                })
              ).data;
          if (payload?.c) {
            const decoded = decodeBase64(payload.c);
            const parsed = new URL(decoded);
            return parsed.origin;
          }
          throw new Error('Missing router host payload');
        })
      );

      activeDomain = origin;
      lastProbeTime = Date.now();
      return activeDomain;
    } catch {
      // Fall back concurrently across static fallback origins
    }

    try {
      const fallbackOrigin = await Promise.any(
        FALLBACK_DOMAINS.map(async (fallback) => {
          const res = await axios.head(fallback, {
            timeout: 2500,
            validateStatus: (s) => s >= 200 && s < 400,
          });
          if (res.status >= 200 && res.status < 400) {
            return fallback;
          }
          throw new Error(`Fallback HTTP ${res.status}`);
        })
      );

      activeDomain = fallbackOrigin;
      lastProbeTime = Date.now();
      return activeDomain;
    } catch {
      return activeDomain;
    }
  })().finally(() => {
    inFlightProbe = null;
  });

  return inFlightProbe;
}
