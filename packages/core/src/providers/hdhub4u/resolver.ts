import { parseSeasonEpisode } from '../../utils/seasonEpisode';
import { parse } from 'node-html-parser';
import type { NativeProbeResult } from '../../types/models';
import type { SourceMirror } from '../../types/models';
import { MIN_VIDEO_BYTES, isNonVideoResponse } from '../../utils/media';
import { decodeBase64 } from '../../utils/base64';
import { sanitizeStreamUrl } from '../../utils/url';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const MIRROR_UNPACK_TIMEOUT_MS = 22000;
const HOP_FETCH_TIMEOUT_MS = 15000;
const GREENMOTORS_TIMEOUT_MS = 8000;
const PREFLIGHT_TIMEOUT_MS = 3500;
const SEEKABLE_GRACE_TIMEOUT_MS = 3500;
const MAX_CONCURRENT_PREFLIGHTS = 6;
const MAX_HTML_SNIPPET_BYTES = 32768;

const EXPIRED_HTML_MARKERS = [
  'failed to extract link',
  'token expired',
  'file not found',
  'cannot be found',
  'downloadquotaexceeded',
  'link has expired',
  'access denied',
  'generate link again',
  '404 not found',
];

const ARCHIVE_EXTENSION_RE = /\.(?:zip|rar|7z|tar)(?:\?|$)/i;

export interface ResolvedStream {
  url: string;
  label: string;
  headers?: Record<string, string>;
  isSeekable?: boolean;
}

export interface MirrorCandidate {
  url: string;
  label: string;
  headers?: Record<string, string>;
  score: number;
  pixeldrainId?: string;
}

export interface PreflightResult {
  isHealthy: boolean;
  isSeekable: boolean;
  status: number;
  finalUrl: string;
  headers?: Record<string, string>;
}

export interface FetchHtmlOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
  maxBytes?: number;
}

export interface ResolveMirrorsOptions {
  seekableGraceMs?: number;
  excludeUrls?: ReadonlySet<string>;
}

export function createAbortError(message = 'Request aborted'): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

// ROT13 cipher decryption (matching hubcloud.rs in MovieBox-Tui)
function rot13(str: string): string {
  return str.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

/** 4-step GreenMotors payload decoder (base64 -> base64 -> rot13 -> base64 -> JSON -> base64(o)). */
export function decodeGreenmotorsPayload(payload: string): string | null {
  try {
    const s1 = decodeBase64(payload);
    const s2 = decodeBase64(s1);
    const s3 = rot13(s2);
    const s4 = decodeBase64(s3);
    const json = JSON.parse(s4);
    if (json && json.o) {
      const target = decodeBase64(json.o);
      return target.startsWith('http') ? target : null;
    }
    return null;
  } catch {
    return null;
  }
}

/** Extracts the obfuscated argument from `s('o', '<payload>')`. */
export function extractGreenmotorsPayload(html: string): string | null {
  const needle = "s('o',";
  const altNeedle = 's("o",';

  let idx = html.indexOf(needle);
  let needleLen = needle.length;
  if (idx === -1) {
    idx = html.indexOf(altNeedle);
    needleLen = altNeedle.length;
  }
  if (idx === -1) {
    const regex = /s\(\s*['"]o['"]\s*,\s*['"]([^'"]+)['"]\s*\)/;
    const match = html.match(regex);
    return match ? match[1] : null;
  }

  const startPos = idx + needleLen;
  const slice = html.slice(startPos).trim();
  const quote = slice[0];
  if (quote === "'" || quote === '"') {
    const end = slice.indexOf(quote, 1);
    if (end !== -1) {
      return slice.slice(1, end);
    }
  }

  return null;
}

export function createTimedController(timeoutMs: number, parentSignal?: AbortSignal): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();

  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    controller,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

interface NativeNetBridge {
  probeStream?: (
    url: string,
    headers?: Record<string, string> | null,
    timeoutMs?: number
  ) => Promise<NativeProbeResult>;
  fetchText?: (
    url: string,
    headers?: Record<string, string> | null,
    timeoutMs?: number,
    maxBytes?: number
  ) => Promise<string>;
}

function getNativeNetBridge(): NativeNetBridge | null {
  const g = globalThis as {
    __cineBoxNativePlayer?: NativeNetBridge;
    expo?: { modules?: { CineBoxPlayer?: NativeNetBridge } };
  };
  return g.__cineBoxNativePlayer ?? g.expo?.modules?.CineBoxPlayer ?? null;
}

export function hasNativeFetchText(): boolean {
  return typeof getNativeNetBridge()?.fetchText === 'function';
}

export function withAbortSignal<T>(promise: Promise<T>, parentSignal?: AbortSignal): Promise<T> {
  if (!parentSignal) return promise;
  if (parentSignal.aborted) {
    return Promise.reject(createAbortError('Fetch request has been canceled'));
  }
  return new Promise<T>((resolve, reject) => {
    let finished = false;
    const onAbort = () => {
      if (finished) return;
      finished = true;
      reject(createAbortError('Fetch request has been canceled'));
    };
    parentSignal.addEventListener('abort', onAbort, { once: true });
    promise
      .then((val) => {
        if (!finished) {
          finished = true;
          resolve(val);
        }
      })
      .catch((err) => {
        if (!finished) {
          finished = true;
          reject(err);
        }
      })
      .finally(() => {
        parentSignal.removeEventListener('abort', onAbort);
      });
  });
}

/**
 * Fetches HTML/JSON text preferring Android's IPv4-first OkHttp native bridge (`CineBoxPlayerNative.fetchText`)
 * when available, falling back to bounded `fetch()` in web/test environments.
 */
export async function fetchHtmlText(
  url: string,
  timeoutOrOptions: number | FetchHtmlOptions = HOP_FETCH_TIMEOUT_MS,
  parentSignal?: AbortSignal
): Promise<string> {
  const opts: FetchHtmlOptions =
    typeof timeoutOrOptions === 'number'
      ? { timeoutMs: timeoutOrOptions, signal: parentSignal }
      : timeoutOrOptions;
  const timeoutMs = opts.timeoutMs ?? HOP_FETCH_TIMEOUT_MS;
  const signal = opts.signal ?? parentSignal;
  const maxBytes = opts.maxBytes ?? 1_572_864;
  const requestHeaders: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    ...(opts.headers || {}),
  };

  if (signal?.aborted) {
    throw createAbortError('Fetch request has been canceled');
  }

  const nativeBridge = getNativeNetBridge();
  if (nativeBridge?.fetchText) {
    return withAbortSignal(
      nativeBridge.fetchText(url, requestHeaders, timeoutMs, maxBytes),
      signal
    );
  }

  const { controller, cleanup } = createTimedController(timeoutMs, signal);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: requestHeaders,
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${res.status} on ${url}`);
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      contentType.startsWith('video/') ||
      contentType.startsWith('audio/') ||
      contentType.startsWith('image/') ||
      contentType.includes('application/octet-stream') ||
      contentType.includes('matroska')
    ) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Refused binary response (${contentType}) on ${url}`);
    }
    return await res.text();
  } finally {
    cleanup();
  }
}

export function matchesProbeRange(probe: NativeProbeResult): boolean {
  const match = /^bytes 1-1\/(\d+|\*)$/i.exec(probe.contentRange.trim());
  return probe.status === 206 && !!match && (match[1] === '*' || Number(match[1]) >= MIN_VIDEO_BYTES);
}

export function isHealthyVideoProbe(probe: NativeProbeResult): boolean {
  if (isNonVideoResponse(probe.contentType)) return false;
  if (probe.status !== 200) return matchesProbeRange(probe);
  const length = probe.contentLength ?? -1;
  return length < 0 || length >= MIN_VIDEO_BYTES;
}

/**
 * Performs a memory-safe `GET Range: bytes=1-1` probe using Android's native OkHttp module
 * when available (bypassing `expo/fetch`'s unbounded body buffer pump) or falling back to `fetch`.
 */
export async function probeRangeTransport(
  url: string,
  headers?: Record<string, string>,
  timeoutMs = PREFLIGHT_TIMEOUT_MS,
  parentSignal?: AbortSignal
): Promise<NativeProbeResult> {
  const nativeBridge = getNativeNetBridge();
  if (nativeBridge?.probeStream) {
    try {
      return await withAbortSignal(
        nativeBridge.probeStream(url, headers || null, timeoutMs),
        parentSignal
      );
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError' || /abort|timeout|canceled/i.test(String(err?.message));
      return {
        status: 0,
        finalUrl: url,
        contentType: '',
        contentRange: '',
        acceptRanges: '',
        htmlSnippet: '',
        timedOut: isTimeout,
        error: err?.message || 'Probe aborted',
      };
    }
  }

  const { controller, cleanup } = createTimedController(timeoutMs, parentSignal);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_UA,
        ...(headers || {}),
        Range: 'bytes=1-1',
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    const status = res.status;
    const finalUrl = res.url || url;
    const contentType = res.headers.get('content-type') || '';
    const contentRange = res.headers.get('content-range') || '';
    const acceptRanges = res.headers.get('accept-ranges') || '';
    let htmlSnippet = '';

    if (status >= 200 && status < 400 && contentType.toLowerCase().includes('text/html')) {
      htmlSnippet = await readHtmlSnippet(res);
    } else {
      await res.body?.cancel().catch(() => {});
    }

    return {
      status,
      finalUrl,
      contentLength: Number(res.headers.get('content-length') ?? -1),
      contentType,
      contentRange,
      acceptRanges,
      htmlSnippet,
    };
  } catch (err: any) {
    const isTimeout = err?.name === 'AbortError' || /abort|timeout/i.test(String(err?.message));
    return {
      status: 0,
      finalUrl: url,
      contentType: '',
      contentRange: '',
      acceptRanges: '',
      htmlSnippet: '',
      timedOut: isTimeout,
      error: err?.message || 'Network error',
    };
  } finally {
    cleanup();
  }
}

function shouldOmitReferer(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('cloudflarestorage.com') ||
    lower.includes('.r2.dev') ||
    lower.includes('googleusercontent.com') ||
    lower.includes('googlevideo.com') ||
    lower.includes('pixeldrain.') ||
    lower.includes('storage.googleapis.com')
  );
}

export function isIntermediateWebUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('cryptonewz.online') ||
    lower.includes('snvhost.com') ||
    lower.includes('greenmotors.') ||
    lower.includes('greenmountmotors.') ||
    lower.includes('technical-now.') ||
    lower.includes('login.php') ||
    lower.includes('gamerxyt.com') ||
    lower.includes('hubcloud.php') ||
    lower.includes('hubdrive.') ||
    lower.includes('hblinks.') ||
    lower.includes('dflinks.') ||
    lower.includes('gdflix.') ||
    lower.includes('fxslink.') ||
    lower.includes('filepress.') ||
    lower.includes('1cloudfile.') ||
    lower.includes('pandafiles.') ||
    lower.includes('mixdrop.') ||
    lower.includes('profitableratecpm.') ||
    lower.includes('profitablecpmratenetwork.') ||
    lower.includes('effectivegatecpm.') ||
    (lower.includes('hubcloud.') && (lower.includes('/drive/') || lower.includes('/file/'))) ||
    lower.endsWith('.html') ||
    lower.endsWith('.php')
  );
}

/**
 * Scores a HubCloud/mirror candidate from 0 (highest) to 4 (lowest),
 * aligning with MovieBox-Tui's host/label ranking.
 */
export function scoreMirrorCandidate(url: string, label = ''): number {
  const lowerUrl = url.toLowerCase();
  const lowerLabel = label.toLowerCase();

  if (
    lowerUrl.includes('cloudflarestorage.com') ||
    lowerUrl.includes('.r2.dev') ||
    lowerLabel.includes('cloudflare r2') ||
    lowerUrl.includes('pixel.hubcloud.') ||
    lowerUrl.includes('googleusercontent.com') ||
    lowerUrl.includes('googlevideo.com') ||
    lowerLabel.includes('fsl server') ||
    lowerLabel.includes('10gbps') ||
    lowerLabel.includes('watch online')
  ) {
    return 0;
  }

  if (
    lowerUrl.includes('workers.dev') ||
    lowerUrl.includes('storage.googleapis.com') ||
    lowerUrl.includes('hubcloud.cx/re/') ||
    lowerUrl.includes('hubcloud.fans/re/')
  ) {
    return 1;
  }

  if (lowerUrl.includes('pixeldrain.')) {
    return 2;
  }

  if (
    lowerUrl.includes('testzip.php') ||
    lowerUrl.includes('vcloud.php') ||
    lowerUrl.includes('drive.php') ||
    lowerUrl.includes('gpdl.')
  ) {
    return 3;
  }

  return 4;
}

function isDirectR2Candidate(candidate: MirrorCandidate): boolean {
  const lowerUrl = candidate.url.toLowerCase();
  return lowerUrl.includes('cloudflarestorage.com') || lowerUrl.includes('.r2.dev');
}

function candidateSubRank(candidate: MirrorCandidate): number {
  const lowerUrl = candidate.url.toLowerCase();
  if (isDirectR2Candidate(candidate)) {
    return 0;
  }
  if (lowerUrl.includes('googleusercontent.com') || lowerUrl.includes('googlevideo.com')) {
    return 2;
  }
  return 1;
}

async function readHtmlSnippet(res: Response): Promise<string> {
  const contentLength = Number(res.headers.get('content-length') || '0');
  if (contentLength > 524_288) {
    await res.body?.cancel().catch(() => {});
    return '';
  }

  const reader = res.body?.getReader?.();
  if (!reader) {
    return (await res.text().catch(() => '')).slice(0, MAX_HTML_SNIPPET_BYTES);
  }

  let totalBytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (totalBytes < MAX_HTML_SNIPPET_BYTES) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
  if (decoder) {
    return chunks.map((c) => decoder.decode(c, { stream: true })).join('');
  }
  return chunks.map((c) => String.fromCharCode(...c)).join('');
}

function buildStreamHeaders(url: string, existing?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    ...(existing || {}),
  };
  if (shouldOmitReferer(url)) {
    delete headers.Referer;
    delete headers.referer;
  }
  return headers;
}

function extractWrappedLinkUrl(url: string): string | null {
  const match = url.match(/[?&](?:link|url)=([^&\s]+)/i);
  if (!match) return null;
  let candidate = match[1];
  try {
    candidate = decodeURIComponent(candidate);
  } catch {}
  return /^https?:\/\//i.test(candidate) ? sanitizeStreamUrl(candidate) : null;
}

/**
 * Probes a candidate URL using `GET Range: bytes=1-1` (3.5s timeout),
 * detecting HTML error landing pages and unwrapping `?link=` wrappers cleanly.
 */
export async function preflightWithSeekable(
  url: string,
  headers?: Record<string, string>,
  parentSignal?: AbortSignal,
  depth = 0
): Promise<PreflightResult> {
  const cleanTarget = sanitizeStreamUrl(url);
  if (!cleanTarget.startsWith('http') || ARCHIVE_EXTENSION_RE.test(cleanTarget)) {
    return { isHealthy: false, isSeekable: false, status: 0, finalUrl: cleanTarget };
  }

  const requestHeaders = buildStreamHeaders(cleanTarget, headers);
  const res = await probeRangeTransport(
    cleanTarget,
    requestHeaders,
    PREFLIGHT_TIMEOUT_MS,
    parentSignal
  );

  const status = res.status;
  const rawFinalUrl = res.finalUrl || cleanTarget;
  const finalUrl = sanitizeStreamUrl(rawFinalUrl);
  const contentType = res.contentType.toLowerCase();

  if (status === 403 && (requestHeaders.Referer || requestHeaders.referer) && depth < 1) {
    const noRef = { ...requestHeaders };
    delete noRef.Referer;
    delete noRef.referer;
    return preflightWithSeekable(cleanTarget, noRef, parentSignal, depth + 1);
  }

  if (status < 200 || status >= 400) {
    return { isHealthy: false, isSeekable: false, status, finalUrl };
  }

  const unwrappedLink = depth < 1 ? extractWrappedLinkUrl(rawFinalUrl) : null;

  if (contentType.includes('text/html')) {
    const snippetLower = (res.htmlSnippet || '').toLowerCase();
    const hasExpiredMarker = EXPIRED_HTML_MARKERS.some((marker) => snippetLower.includes(marker));
    if (hasExpiredMarker || !unwrappedLink) {
      return { isHealthy: false, isSeekable: false, status, finalUrl };
    }
    return preflightWithSeekable(
      unwrappedLink,
      buildStreamHeaders(unwrappedLink, headers),
      parentSignal,
      depth + 1
    );
  }

  if (unwrappedLink) {
    return preflightWithSeekable(
      unwrappedLink,
      buildStreamHeaders(unwrappedLink, headers),
      parentSignal,
      depth + 1
    );
  }

  if (isIntermediateWebUrl(finalUrl) || ARCHIVE_EXTENSION_RE.test(finalUrl)) {
    return { isHealthy: false, isSeekable: false, status, finalUrl };
  }

  const isSeekable = matchesProbeRange(res);
  if (!isHealthyVideoProbe(res)) {
    return { isHealthy: false, isSeekable: false, status, finalUrl };
  }
  return {
    isHealthy: true,
    isSeekable,
    status,
    finalUrl,
    headers: buildStreamHeaders(finalUrl, requestHeaders),
  };
}

async function probePixelDrainCandidate(
  fileId: string,
  parentSignal?: AbortSignal
): Promise<PreflightResult> {
  const hosts = ['https://pixeldrain.dev', 'https://pixeldrain.com'];

  for (const host of hosts) {
    if (parentSignal?.aborted) break;
    try {
      const jsonText = await fetchHtmlText(
        `${host}/api/file/${fileId}/info`,
        PREFLIGHT_TIMEOUT_MS,
        parentSignal
      );
      const data = JSON.parse(jsonText);
      const fileSize = typeof data?.size === 'number' ? data.size : undefined;
      if (data?.success !== false && (fileSize === undefined || fileSize > 1_000_000)) {
        const streamUrl = `${host}/api/file/${fileId}?download`;
        const preflight = await preflightWithSeekable(
          streamUrl,
          { 'User-Agent': BROWSER_UA },
          parentSignal
        );
        if (preflight.isHealthy) return preflight;
      }
    } catch {}
  }

  return {
    isHealthy: false,
    isSeekable: false,
    status: 0,
    finalUrl: `https://pixeldrain.dev/api/file/${fileId}?download`,
  };
}

async function probeCandidate(
  candidate: MirrorCandidate,
  parentSignal?: AbortSignal
): Promise<PreflightResult> {
  if (candidate.pixeldrainId) {
    return probePixelDrainCandidate(candidate.pixeldrainId, parentSignal);
  }
  return preflightWithSeekable(candidate.url, candidate.headers, parentSignal);
}

/**
 * Extracts and ranks playable stream candidates from a HubCloud Step 2 HTML page
 * (e.g., `gamerxyt.com/hubcloud.php`).
 */
export function extractHubCloudCandidatesFromHtml(
  html: string,
  refererUrl: string
): MirrorCandidate[] {
  const root = parse(html);
  const allLinks = root.querySelectorAll('a');
  const candidateMap = new Map<string, MirrorCandidate>();
  const pixelIds = new Set<string>();

  const addCandidate = (candidate: MirrorCandidate) => {
    const cleanUrl = sanitizeStreamUrl(candidate.url);
    if (!cleanUrl.startsWith('http') || ARCHIVE_EXTENSION_RE.test(cleanUrl)) return;
    const normalized: MirrorCandidate = { ...candidate, url: cleanUrl };
    const existing = candidateMap.get(cleanUrl);
    if (
      !existing ||
      normalized.score < existing.score ||
      (normalized.score === existing.score && candidateSubRank(normalized) < candidateSubRank(existing))
    ) {
      candidateMap.set(cleanUrl, normalized);
    }
  };

  for (const a of allLinks) {
    const rawHref = (a.getAttribute('href') || '').trim();
    if (!rawHref.startsWith('http')) continue;

    const lowerHref = rawHref.toLowerCase();
    const labelText = a.text.trim();
    const lowerText = labelText.toLowerCase();

    if (
      lowerHref.includes('hubcloud.ist/tg/') ||
      lowerHref.includes('google-index.workers.dev') ||
      lowerHref.includes('t.me/') ||
      ARCHIVE_EXTENSION_RE.test(lowerHref) ||
      lowerText.includes('zipdisk') ||
      lowerText.includes('create zip') ||
      /\bzip\b|\brar\b/.test(lowerText) ||
      lowerText.includes('telegram') ||
      lowerText.includes('how to')
    ) {
      continue;
    }

    if (lowerHref.includes('pages.dev') && rawHref.includes('?u=')) {
      try {
        const uParam = new URL(rawHref).searchParams.get('u');
        if (uParam) {
          const decoded = decodeBase64(uParam);
          if (decoded.startsWith('http') && !ARCHIVE_EXTENSION_RE.test(decoded)) {
            const label = 'Cloudflare R2 Fast Stream';
            addCandidate({
              url: decoded,
              label,
              headers: { 'User-Agent': BROWSER_UA },
              score: scoreMirrorCandidate(decoded, label),
            });
            continue;
          }
        }
      } catch {}
    }

    const pdMatch = rawHref.match(/pixeldrain\.(?:com|dev)\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/i);
    if (pdMatch) {
      pixelIds.add(pdMatch[1]);
      continue;
    }

    const isKnownHostOrMedia =
      lowerHref.includes('workers.dev') ||
      lowerHref.includes('cloudflarestorage.com') ||
      lowerHref.includes('.r2.dev') ||
      lowerHref.includes('.mkv') ||
      lowerHref.includes('.mp4') ||
      lowerHref.includes('.webm') ||
      lowerHref.includes('pixel.hubcloud.') ||
      lowerHref.includes('storage.googleapis.com') ||
      lowerHref.includes('hubcloud.cx/re/') ||
      lowerHref.includes('hubcloud.fans/re/') ||
      lowerHref.includes('googleusercontent.com') ||
      lowerHref.includes('googlevideo.com') ||
      lowerHref.includes('testzip.php') ||
      lowerHref.includes('vcloud.php') ||
      lowerHref.includes('drive.php') ||
      lowerHref.includes('gpdl.') ||
      lowerText.includes('10gbps') ||
      lowerText.includes('fsl server') ||
      lowerText.includes('watch online');

    if (isKnownHostOrMedia) {
      const isR2 = lowerHref.includes('cloudflarestorage.com') || lowerHref.includes('.r2.dev');
      const label = isR2 ? 'Cloudflare R2 Fast Stream' : labelText || 'Direct Video Stream';
      const headers: Record<string, string> = shouldOmitReferer(rawHref)
        ? { 'User-Agent': BROWSER_UA }
        : { 'User-Agent': BROWSER_UA, Referer: refererUrl };
      addCandidate({
        url: rawHref,
        label,
        headers,
        score: scoreMirrorCandidate(rawHref, label),
      });
    }
  }

  const scriptRegex = /https?:\/\/pixeldrain\.(?:com|dev)\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptRegex.exec(html)) !== null) {
    pixelIds.add(scriptMatch[1]);
  }

  for (const id of pixelIds) {
    const pdUrl = `https://pixeldrain.dev/api/file/${id}?download`;
    addCandidate({
      url: pdUrl,
      label: 'PixelDrain Fast Stream',
      headers: { 'User-Agent': BROWSER_UA },
      score: 2,
      pixeldrainId: id,
    });
  }

  return Array.from(candidateMap.values()).sort(
    (a, b) => a.score - b.score || candidateSubRank(a) - candidateSubRank(b)
  );
}

async function unpackGreenMotors(url: string, parentSignal?: AbortSignal): Promise<string> {
  const domainsToTry = [url];
  if (url.includes('greenmotors.club')) {
    domainsToTry.push(url.replace('greenmotors.club', 'greenmotors.cc'));
  } else if (url.includes('greenmotors.cc')) {
    domainsToTry.push(url.replace('greenmotors.cc', 'greenmotors.club'));
  }

  const { controller, cleanup } = createTimedController(GREENMOTORS_TIMEOUT_MS, parentSignal);
  try {
    return await Promise.any(
      domainsToTry.map(async (urlToFetch) => {
        const html = await fetchHtmlText(urlToFetch, GREENMOTORS_TIMEOUT_MS, controller.signal);
        const payload = extractGreenmotorsPayload(html);
        if (!payload) {
          throw new Error(`Missing GreenMotors payload on ${urlToFetch}`);
        }
        const unpacked = decodeGreenmotorsPayload(payload);
        if (!unpacked) {
          throw new Error(`Invalid GreenMotors payload on ${urlToFetch}`);
        }
        console.log(`[Resolver] 🔓 GreenMotors unpacked: ${unpacked}`);
        return unpacked;
      })
    );
  } catch (err: any) {
    console.warn(
      `[Resolver] ⚠️ GreenMotors unpack failed (${url}):`,
      err?.errors?.[0]?.message || err?.message
    );
    throw new Error(`Failed to unpack GreenMotors shortener: ${url}`);
  } finally {
    controller.abort();
    cleanup();
  }
}

export function matchesHubEpisode(query: string, name: string): boolean {
  const title = query.match(/^(.+?)\s+S\d+\s+Episode\s+\d+/i)?.[1];
  const quality = query.match(/\b\d{3,4}p\b/i)?.[0];
  if (!title || !quality || !/\.(mkv|mp4)$/i.test(name)) return false;
  const expected = parseSeasonEpisode(query);
  const actual = parseSeasonEpisode(name);
  const normalize = (text: string) => text.toLowerCase().replace(/[\s._-]+/g, ' ').trim();
  return expected.season === actual.season && expected.episode === actual.episode &&
    normalize(name.split(/\bS\d+/i)[0]) === normalize(title) &&
    name.match(/\b\d{3,4}p\b/i)?.[0].toLowerCase() === quality.toLowerCase();
}

async function findHubEpisode(url: string, html: string, signal?: AbortSignal) {
  const target = new URL(url);
  const query = html.match(/const Q_INITIAL\s*=\s*"([^"]+)"/)?.[1];
  const token = target.searchParams.get('from_ac');
  if (!query || !token || !/\bS\d+ Episode \d+/i.test(query)) return;
  // The first page often contains whole-season archives before individual files.
  for (let page = 1; page <= 7; page++) {
    target.search = new URLSearchParams({ api: 'search', q: query, page: String(page), from_ac: token }).toString();
    const data = JSON.parse(await fetchHtmlText(target.href, { headers: { Accept: 'application/json' }, signal }));
    if (!Array.isArray(data.hits) || !data.hits.length) break;
    for (const hit of data.hits) {
      if (!matchesHubEpisode(query, hit.file_name || '')) continue;
      const link = new URL(hit.url, target);
      if (link.origin === target.origin && /^\/drive\/[\w-]+$/.test(link.pathname) && !link.search &&
          link.pathname !== target.pathname) return link.href;
    }
    if (page * 20 >= data.found) break;
  }
}

async function unpackHubCloudCandidates(
  hubcloudUrl: string,
  parentSignal?: AbortSignal
): Promise<MirrorCandidate[]> {
  console.log(`[HubCloud] 🌐 Step 1: Requesting HubCloud drive link: ${hubcloudUrl}`);
  let step1Html = await fetchHtmlText(hubcloudUrl, HOP_FETCH_TIMEOUT_MS, parentSignal);
  if (step1Html.includes('HubCloud - File Search')) {
    const episodeUrl = await findHubEpisode(hubcloudUrl, step1Html, parentSignal);
    if (!episodeUrl) throw new Error('No matching episode on HubCloud');
    step1Html = await fetchHtmlText(episodeUrl, HOP_FETCH_TIMEOUT_MS, parentSignal);
  }
  const root1 = parse(step1Html);

  let redirectUrl = root1
    .querySelector(
      'a#download, a.btn-primary, a.btn-success, a.btn[href*="/download/"], a[href*="gamerxyt.com"], a[href*="hubcloud.php"]'
    )
    ?.getAttribute('href');

  if (!redirectUrl) {
    const directPd = step1Html.match(
      /https?:\/\/pixeldrain\.(?:com|dev)\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/i
    );
    if (directPd) {
      const pdUrl = `https://pixeldrain.dev/api/file/${directPd[1]}?download`;
      return [
        {
          url: pdUrl,
          label: 'PixelDrain Direct',
          headers: { 'User-Agent': BROWSER_UA },
          score: 2,
          pixeldrainId: directPd[1],
        },
      ];
    }
    throw new Error('HubCloud redirect link missing');
  }

  if (!redirectUrl.startsWith('http')) {
    redirectUrl = new URL(redirectUrl, new URL(hubcloudUrl).origin).toString();
  }

  console.log(`[HubCloud] 🌐 Step 2: Fetching stream candidates page: ${redirectUrl}`);
  const step2Html = await fetchHtmlText(redirectUrl, HOP_FETCH_TIMEOUT_MS, parentSignal);
  const candidates = extractHubCloudCandidatesFromHtml(step2Html, redirectUrl);
  console.log(`[HubCloud] 🔎 Extracted ${candidates.length} candidate(s) from ${redirectUrl}`);

  if (candidates.length === 0) {
    throw new Error('No playable stream candidates found on HubCloud');
  }
  return candidates;
}

/** Extracts direct CDN stream candidates from a GDFlix file page. */
export function extractGdFlixCandidatesFromHtml(html: string): MirrorCandidate[] {
  const root = parse(html);
  const candidates: MirrorCandidate[] = [];
  const seen = new Set<string>();

  for (const a of root.querySelectorAll('a[href]')) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href.startsWith('http')) continue;
    const lowerHref = href.toLowerCase();
    const text = a.text.trim();
    const lowerText = text.toLowerCase();

    if (
      lowerHref.includes('instadl.') ||
      lowerHref.includes('busycdn.') ||
      lowerHref.includes('googleusercontent.com') ||
      lowerHref.includes('googlevideo.com') ||
      lowerText.includes('instant dl')
    ) {
      const cleanUrl = sanitizeStreamUrl(href);
      if (seen.has(cleanUrl)) continue;
      seen.add(cleanUrl);
      candidates.push({
        url: cleanUrl,
        label: text || 'GDFlix Instant DL',
        headers: { 'User-Agent': BROWSER_UA },
        score: 1,
      });
    }
  }

  return candidates;
}

async function unpackGdFlixCandidates(
  gdflixUrl: string,
  parentSignal?: AbortSignal
): Promise<MirrorCandidate[]> {
  const html = await fetchHtmlText(gdflixUrl, HOP_FETCH_TIMEOUT_MS, parentSignal);
  const candidates = extractGdFlixCandidatesFromHtml(html);
  if (candidates.length === 0) {
    throw new Error('No playable stream candidates found on GDFlix');
  }
  return candidates;
}

async function unpackMirrorToCandidates(
  mirrorUrl: string,
  backups: Set<string>,
  parentSignal?: AbortSignal
): Promise<MirrorCandidate[]> {
  let targetUrl = mirrorUrl;
  let gdflixFallbackUrl: string | undefined;

  if (
    targetUrl.includes('greenmotors.') ||
    targetUrl.includes('greenmountmotors.') ||
    targetUrl.includes('technical-now.')
  ) {
    targetUrl = await unpackGreenMotors(targetUrl, parentSignal);
  }

  if (
    targetUrl.includes('hblinks.') ||
    (targetUrl.includes('/archives/') && !targetUrl.includes('hdhub4u'))
  ) {
    const html = await fetchHtmlText(targetUrl, HOP_FETCH_TIMEOUT_MS, parentSignal);
    const root = parse(html);
    const allHrefs = root.querySelectorAll('a').map((a) => a.getAttribute('href') || '');
    const hubLinks = allHrefs.filter(
      (h) => (h.includes('hubcloud.') || h.includes('hubdrive.')) && (h.includes('/drive/') || h.includes('/file/'))
    );
    const gdLinks = allHrefs.filter((h) => h.includes('gdflix.') && h.includes('/file/'));
    if (gdLinks[0]) {
      gdflixFallbackUrl = gdLinks[0].startsWith('http')
        ? gdLinks[0]
        : new URL(gdLinks[0], new URL(targetUrl).origin).toString();
    }

    const preferred = hubLinks.find((h) => h.includes('hubcloud.')) || hubLinks[0];
    if (preferred) {
      targetUrl = preferred.startsWith('http')
        ? preferred
        : new URL(preferred, new URL(targetUrl).origin).toString();
    } else if (gdflixFallbackUrl) {
      targetUrl = gdflixFallbackUrl;
    }
  }

  if (targetUrl.includes('hubdrive.')) {
    try {
      const html = await fetchHtmlText(targetUrl, HOP_FETCH_TIMEOUT_MS, parentSignal);
      if (html.includes('File not found') || html.includes('cannot be found')) {
        throw new Error('HubDrive file dead (404)');
      }
      const root = parse(html);
      const hcLink = root
        .querySelectorAll('a')
        .find((a) => {
          const h = a.getAttribute('href') || '';
          return (h.includes('hubcloud.') || h.includes('/drive/')) && !h.includes('logout');
        })
        ?.getAttribute('href');

      if (!hcLink) {
        throw new Error('HubDrive inner HubCloud link not found');
      }
      targetUrl = hcLink.startsWith('http')
        ? hcLink
        : new URL(hcLink, new URL(targetUrl).origin).toString();
    } catch (err) {
      if (gdflixFallbackUrl) {
        return unpackGdFlixCandidates(gdflixFallbackUrl, parentSignal);
      }
      throw err;
    }
  }

  if (targetUrl.includes('hubcloud.')) {
    try {
      const candidates = await unpackHubCloudCandidates(targetUrl, parentSignal);
      if (gdflixFallbackUrl) backups.add(gdflixFallbackUrl);
      return candidates;
    } catch (err) {
      if (gdflixFallbackUrl) {
        return unpackGdFlixCandidates(gdflixFallbackUrl, parentSignal);
      }
      throw err;
    }
  }

  if (targetUrl.includes('gdflix.')) {
    return unpackGdFlixCandidates(targetUrl, parentSignal);
  }

  const pdMatch = targetUrl.match(/pixeldrain\.(?:com|dev)\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/i);
  if (pdMatch) {
    const id = pdMatch[1];
    return [
      {
        url: `https://pixeldrain.dev/api/file/${id}?download`,
        label: 'PixelDrain Direct',
        headers: { 'User-Agent': BROWSER_UA },
        score: 2,
        pixeldrainId: id,
      },
    ];
  }

  if (isIntermediateWebUrl(targetUrl)) {
    throw new Error(`Intermediate webpage URL cannot be streamed directly: ${targetUrl}`);
  }

  const cleanUrl = sanitizeStreamUrl(targetUrl);
  return [
    {
      url: cleanUrl,
      label: 'Direct Link',
      headers: { 'User-Agent': BROWSER_UA },
      score: scoreMirrorCandidate(cleanUrl, 'Direct Link'),
    },
  ];
}

/**
 * Unpacks all release mirrors concurrently (22s per-mirror timeout) and races up to 6
 * simultaneous Range preflight probes (`bytes=1-1`, 3.5s each).
 * Direct Cloudflare R2 (`score = 0`) wins immediately; `score <= 1` (`workers.dev`, etc.)
 * wins early once no `score = 0` R2 probe remains queued or in flight. Once any seekable
 * mirror (e.g. PixelDrain) is verified, a 3.5s grace timeout prevents slower mirrors from stalling.
 */
export async function resolveMirrorsInParallel(
  mirrors: SourceMirror[],
  parentSignal?: AbortSignal,
  options?: ResolveMirrorsOptions
): Promise<ResolvedStream> {
  if (!mirrors || mirrors.length === 0) {
    throw new Error('No mirror available on release');
  }
  if (parentSignal?.aborted) {
    throw createAbortError('Mirror resolution cancelled');
  }

  type QueuedCandidate = { candidate: MirrorCandidate; mirrorIndex: number };
  type HealthyCandidate = QueuedCandidate & { preflight: PreflightResult };

  const backups = new Set<string>();
  const raceController = new AbortController();
  const seenUrls = new Set(options?.excludeUrls);
  const pendingQueue: QueuedCandidate[] = [];
  const activeItems = new Set<QueuedCandidate>();
  const healthyResults: HealthyCandidate[] = [];
  const graceMs = Math.max(0, options?.seekableGraceMs ?? SEEKABLE_GRACE_TIMEOUT_MS);

  let activeProbes = 0;
  let mirrorsRemaining = mirrors.length;
  let settled = false;
  let lastError: Error | null = null;
  let seekableGraceTimer: ReturnType<typeof setTimeout> | null = null;

  const sortHealthyResults = (list: HealthyCandidate[]) =>
    list.sort((a, b) => {
      if (a.preflight.isSeekable !== b.preflight.isSeekable) {
        return a.preflight.isSeekable ? -1 : 1;
      }
      return (
        a.candidate.score - b.candidate.score ||
        candidateSubRank(a.candidate) - candidateSubRank(b.candidate) ||
        a.mirrorIndex - b.mirrorIndex
      );
    });

  return new Promise<ResolvedStream>((resolve, reject) => {
    const onParentAbort = () => {
      if (settled) return;
      settled = true;
      cleanupAll();
      raceController.abort();
      reject(createAbortError('Mirror resolution cancelled'));
    };

    const cleanupAll = () => {
      if (seekableGraceTimer) {
        clearTimeout(seekableGraceTimer);
        seekableGraceTimer = null;
      }
      parentSignal?.removeEventListener('abort', onParentAbort);
    };

    if (parentSignal) {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }

    const resolveWithWinner = (best: HealthyCandidate, reason: string) => {
      if (settled) return;
      settled = true;
      cleanupAll();
      raceController.abort();
      console.log(
        `[Resolver] ${reason}: ${best.preflight.finalUrl.slice(0, 80)} (${best.candidate.label}, score=${best.candidate.score}, seekable=${best.preflight.isSeekable})`
      );
      resolve({
        url: best.preflight.finalUrl,
        label: best.candidate.label,
        headers: best.preflight.headers || best.candidate.headers,
        isSeekable: best.preflight.isSeekable,
      });
    };

    const tryEarlyResolve = () => {
      if (settled || healthyResults.length === 0) return;

      const hasPendingR2 =
        pendingQueue.some((q) => isDirectR2Candidate(q.candidate)) ||
        Array.from(activeItems).some((a) => isDirectR2Candidate(a.candidate));

      const seekableFast = healthyResults.filter(
        (r) =>
          r.preflight.isSeekable &&
          (isDirectR2Candidate(r.candidate) || (r.candidate.score <= 1 && !hasPendingR2))
      );
      if (seekableFast.length === 0) return;

      sortHealthyResults(seekableFast);
      resolveWithWinner(seekableFast[0], '⚡ Early fast seekable winner');
    };

    const scheduleSeekableGrace = () => {
      if (settled || seekableGraceTimer !== null) return;
      const hasSeekable = healthyResults.some((r) => r.preflight.isSeekable);
      if (!hasSeekable) return;
      if (mirrorsRemaining === 0 && activeProbes === 0 && pendingQueue.length === 0) return;

      seekableGraceTimer = setTimeout(() => {
        seekableGraceTimer = null;
        if (settled) return;
        sortHealthyResults(healthyResults);
        const bestSeekable = healthyResults.find((r) => r.preflight.isSeekable);
        if (bestSeekable) {
          resolveWithWinner(
            bestSeekable,
            '⏱️ Early-accepted verified seekable mirror after grace timeout'
          );
        }
      }, graceMs);
    };

    const finishIfDone = () => {
      if (settled || mirrorsRemaining > 0 || activeProbes > 0 || pendingQueue.length > 0) {
        return;
      }

      if (healthyResults.length === 0) {
        settled = true;
        cleanupAll();
        raceController.abort();
        if (backups.size) {
          const mirrors = Array.from(backups, resolverUrl => ({ label: 'GDFlix', resolverUrl }));
          resolve(resolveMirrorsInParallel(mirrors, parentSignal, options));
          return;
        }
        reject(lastError || new Error('All release mirrors failed preflight checks'));
        return;
      }

      sortHealthyResults(healthyResults);
      resolveWithWinner(healthyResults[0], '✅ Selected mirror stream');
    };

    const pumpQueue = () => {
      while (!settled && activeProbes < MAX_CONCURRENT_PREFLIGHTS && pendingQueue.length > 0) {
        const nextItem = pendingQueue.shift()!;
        activeProbes++;
        activeItems.add(nextItem);

        probeCandidate(nextItem.candidate, raceController.signal)
          .then((preflight) => {
            if (settled) return;
            if (
              preflight.isHealthy &&
              !options?.excludeUrls?.has(preflight.finalUrl) &&
              !ARCHIVE_EXTENSION_RE.test(preflight.finalUrl)
            ) {
              healthyResults.push({ ...nextItem, preflight });
            }
          })
          .catch((err) => {
            if (!lastError && err instanceof Error) lastError = err;
          })
          .finally(() => {
            activeItems.delete(nextItem);
            activeProbes--;
            tryEarlyResolve();
            pumpQueue();
            finishIfDone();
            scheduleSeekableGrace();
          });
      }
    };

    mirrors.forEach((mirror, mirrorIndex) => {
      const { controller, cleanup } = createTimedController(
        MIRROR_UNPACK_TIMEOUT_MS,
        raceController.signal
      );

      unpackMirrorToCandidates(mirror.resolverUrl, backups, controller.signal)
        .then((candidates) => {
          if (settled) return;
          for (const candidate of candidates) {
            if (seenUrls.has(candidate.url)) continue;
            seenUrls.add(candidate.url);
            pendingQueue.push({ candidate, mirrorIndex });
          }
          pendingQueue.sort(
            (a, b) =>
              a.candidate.score - b.candidate.score ||
              candidateSubRank(a.candidate) - candidateSubRank(b.candidate) ||
              a.mirrorIndex - b.mirrorIndex
          );
          pumpQueue();
        })
        .catch((err: any) => {
          if (!settled) {
            lastError = err instanceof Error ? err : new Error(String(err));
            console.warn(
              `[Resolver] ⚠️ Mirror [${mirrorIndex + 1}/${mirrors.length}] failed: ${lastError.message}`
            );
          }
        })
        .finally(() => {
          cleanup();
          mirrorsRemaining--;
          pumpQueue();
          finishIfDone();
          scheduleSeekableGrace();
        });
    });
  });
}

/** Resolves a HubCloud `/drive/...` URL using parallel candidate preflight probing. */
export async function resolveHubCloudStream(
  hubcloudUrl: string,
  parentSignal?: AbortSignal
): Promise<ResolvedStream> {
  return resolveMirrorsInParallel([{ label: 'HubCloud', resolverUrl: hubcloudUrl }], parentSignal);
}

/**
 * Resolves a single shortener, mirror, or direct PixelDrain URL into a verified stream.
 */
export async function resolveShortenerUrl(
  shortenerUrl: string,
  parentSignal?: AbortSignal
): Promise<ResolvedStream> {
  if (shortenerUrl.includes('pixeldrain.')) {
    const pdMatch = shortenerUrl.match(/pixeldrain\.(?:com|dev)\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/i);
    const id = pdMatch
      ? pdMatch[1]
      : shortenerUrl.replace(/\/+$/, '').split('/').pop()?.split('?')[0];
    if (id) {
      return {
        url: `https://pixeldrain.dev/api/file/${id}?download`,
        label: 'PixelDrain Direct',
        headers: { 'User-Agent': BROWSER_UA },
      };
    }
  }

  return resolveMirrorsInParallel([{ label: 'Mirror', resolverUrl: shortenerUrl }], parentSignal);
}
