import axios from 'axios';
import { parse } from 'node-html-parser';
import { decodeBase64 } from '../../utils/base64';
import { sanitizeStreamUrl } from '../../utils/url';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ROT13 cipher decryption (matching hubcloud.rs in MovieBox-Tui)
function rot13(str: string): string {
  return str.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

// 4-step GreenMotors payload decoder (base64 -> base64 -> rot13 -> base64 -> JSON -> base64(o))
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

// Extracts the obfuscated argument from s('o', '<payload>')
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

/**
 * Fast reachability check (GET Range: bytes=0-1) for Cloudflare Workers, R2 presigned URLs, and direct streams.
 * Uses GET instead of HEAD because S3/R2 presigned GET URLs (e.g. FSL Server) return 403 to HEAD
 * while returning 206 Partial Content to Range GET requests.
 */
async function probeReachableWithRange(url: string, referer?: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      Range: 'bytes=0-1',
    };
    if (referer) headers['Referer'] = referer;

    const res = await fetch(url, {
      method: 'GET',
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });
    const status = res.status;
    const contentType = res.headers.get('content-type')?.toLowerCase() || '';
    await res.body?.cancel().catch(() => {});
    clearTimeout(timer);
    controller.abort();

    if (status < 200 || status >= 400) return false;
    if (contentType.includes('text/html')) return false;
    return true;
  } catch {
    clearTimeout(timer);
    return false;
  }
}

async function verifyStreamReachable(url: string, referer?: string): Promise<boolean> {
  const isR2OrCdn =
    url.includes('cloudflarestorage.com') ||
    url.includes('.r2.dev') ||
    url.includes('googleusercontent.com') ||
    url.includes('pixeldrain.');

  // Presigned R2/S3 & major CDNs should not receive third-party Referer headers
  if (isR2OrCdn || !referer) {
    return probeReachableWithRange(url);
  }

  const withRef = await probeReachableWithRange(url, referer);
  if (withRef) return true;
  return probeReachableWithRange(url);
}

export async function resolveHubCloudStream(
  hubcloudUrl: string
): Promise<{ url: string; label: string; headers?: Record<string, string> }> {
  console.log(`[HubCloud] 🌐 Step 1: Requesting HubCloud drive link: ${hubcloudUrl}`);

  const client = axios.create({
    headers: {
      'User-Agent': BROWSER_UA,
    },
    timeout: 10000,
  });

  // Step 1: Request the HubCloud drive link
  const step1Res = await client.get(hubcloudUrl);
  const root1 = parse(step1Res.data);

  // Find the download button redirect link
  let redirectUrl = root1.querySelector(
    'a#download, a.btn-primary, a.btn-success, a.btn[href*="/download/"], a[href*="gamerxyt.com"], a[href*="hubcloud.php"]'
  )?.getAttribute('href');

  if (!redirectUrl) {
    // Check if step 1 itself contains pixeldrain direct link
    const directMatch = step1Res.data.match(/https?:\/\/pixeldrain\.(?:com|dev)\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/);
    if (directMatch) {
      console.log(`[HubCloud] 🎯 Step 1 direct match: PixelDrain link found: ${directMatch[0]}`);
      return {
        url: `https://pixeldrain.dev/api/file/${directMatch[1]}?download`,
        label: 'PixelDrain Direct',
      };
    }
    console.warn(`[HubCloud] ❌ Step 1 failed: Download redirect link missing on ${hubcloudUrl}`);
    throw new Error('HubCloud redirect link missing');
  }

  if (!redirectUrl.startsWith('http')) {
    const base = new URL(hubcloudUrl);
    redirectUrl = new URL(redirectUrl, base.origin).toString();
  }

  console.log(`[HubCloud] 🔘 Step 1 redirect button link resolved: ${redirectUrl}`);

  // Step 2: Request the final resolver page (e.g. gamerxyt.com/hubcloud.php)
  console.log(`[HubCloud] 🌐 Step 2: Fetching final stream resolver page: ${redirectUrl}`);
  const step2Res = await client.get(redirectUrl, {
    headers: {
      'User-Agent': BROWSER_UA,
    },
  });
  const root2 = parse(step2Res.data);
  const allLinks = root2.querySelectorAll('a');
  console.log(`[HubCloud] 🔎 Step 2: Found ${allLinks.length} total anchor links to scan for stream candidates`);

  // Priority 1: Direct media file (.mkv, .mp4, .webm), FSL/R2 presigned storage, or Cloudflare Worker stream
  for (const a of allLinks) {
    const href = a.getAttribute('href') || '';
    const textLower = a.text.toLowerCase();
    if (
      href.startsWith('http') &&
      (href.includes('workers.dev') ||
        href.includes('cloudflarestorage.com') ||
        href.includes('.r2.dev') ||
        href.includes('.mkv') ||
        href.includes('.mp4') ||
        href.includes('.webm')) &&
      !href.includes('google-index.workers.dev') &&
      !href.toLowerCase().includes('.zip') &&
      !href.toLowerCase().includes('.rar') &&
      !href.toLowerCase().includes('.7z') &&
      !textLower.includes('zipdisk') &&
      !textLower.includes('zip') &&
      !textLower.includes('rar')
    ) {
      const cleanUrl = sanitizeStreamUrl(href);
      const isR2 = cleanUrl.includes('cloudflarestorage.com') || cleanUrl.includes('.r2.dev');
      const isOk = await verifyStreamReachable(cleanUrl, isR2 ? undefined : redirectUrl);
      if (!isOk) {
        console.warn(`[HubCloud] ⚠️ Priority 1: Stream candidate inaccessible (403/404): ${cleanUrl.substring(0, 80)}, skipping...`);
        continue;
      }
      const label = isR2 ? 'Cloudflare R2 Fast Stream' : a.text.trim() || 'Direct Video Stream';
      console.log(`[HubCloud] 🎯 Priority 1 MATCH! Direct Media Stream: ${cleanUrl} [${label}]`);
      return {
        url: cleanUrl,
        label,
        headers: isR2
          ? { 'User-Agent': BROWSER_UA }
          : {
              'User-Agent': BROWSER_UA,
              Referer: redirectUrl,
            },
      };
    }
  }

  // Priority 2: Unpack hbplay.pages.dev/?u=<base64> (Direct Cloudflare R2 Stream)
  for (const a of allLinks) {
    const href = a.getAttribute('href') || '';
    if (href.includes('pages.dev') && href.includes('?u=')) {
      try {
        const uParam = new URL(href).searchParams.get('u');
        if (uParam) {
          const decoded = decodeBase64(uParam);
          if (decoded.startsWith('http')) {
            const cleanUrl = sanitizeStreamUrl(decoded);
            const isOk = await verifyStreamReachable(cleanUrl);
            if (isOk) {
              console.log(`[HubCloud] 🎯 Priority 2 MATCH! Unpacked Cloudflare R2 stream: ${cleanUrl}`);
              return {
                url: cleanUrl,
                label: 'Cloudflare R2 Fast Stream',
                headers: {
                  'User-Agent': BROWSER_UA,
                },
              };
            } else {
              console.warn(`[HubCloud] ⚠️ Priority 2: Unpacked R2 stream inaccessible (403/404), skipping...`);
            }
          }
        }
      } catch {}
    }
  }

  // Priority 3: Direct Cloudflare R2 / S3 storage link (.mkv / .mp4 presigned URL)
  for (const a of allLinks) {
    const href = a.getAttribute('href') || '';
    if (href.includes('cloudflarestorage.com') || href.includes('.r2.dev')) {
      const cleanUrl = sanitizeStreamUrl(href);
      const isOk = await verifyStreamReachable(cleanUrl);
      if (isOk) {
        console.log(`[HubCloud] 🎯 Priority 3 MATCH! Direct Cloudflare R2 Storage URL: ${cleanUrl}`);
        return {
          url: cleanUrl,
          label: 'Cloudflare R2 Fast Stream',
          headers: {
            'User-Agent': BROWSER_UA,
          },
        };
      } else {
        console.warn(`[HubCloud] ⚠️ Priority 3: Direct R2 storage inaccessible (403/404), skipping...`);
      }
    }
  }

  // Priority 4: PixelDrain API Direct Stream (High Speed & 100% Byte-Range Seekable in VLC)
  // Probed concurrently across candidate IDs so expired tutorial links don't stall resolution.
  const pixelIdMatches = new Set<string>();

  for (const a of allLinks) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/pixeldrain\.(?:com|dev)\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/);
    if (m) pixelIdMatches.add(m[1]);
  }

  const scriptRegex = /https?:\/\/pixeldrain\.(?:com|dev)\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/g;
  let scriptMatch;
  while ((scriptMatch = scriptRegex.exec(step2Res.data)) !== null) {
    pixelIdMatches.add(scriptMatch[1]);
  }

  const pixelIds = Array.from(pixelIdMatches);
  console.log(`[HubCloud] 🔎 Priority 4: Found ${pixelIds.length} PixelDrain candidate IDs:`, pixelIds);

  if (pixelIds.length > 0) {
    const probePixelDrainId = async (fileId: string) => {
      const hosts = ['https://pixeldrain.dev', 'https://pixeldrain.com'];
      for (const host of hosts) {
        try {
          const probe = await axios.get(`${host}/api/file/${fileId}/info`, {
            timeout: 3500,
            validateStatus: (s) => s === 200,
          });
          const fileSize = typeof probe.data?.size === 'number' ? probe.data.size : undefined;
          if (
            probe.status === 200 &&
            probe.data?.success !== false &&
            (fileSize === undefined || fileSize > 1_000_000)
          ) {
            return `${host}/api/file/${fileId}?download`;
          }
        } catch {}
      }
      throw new Error(`PixelDrain ${fileId} unavailable`);
    };

    try {
      const directUrl = await Promise.any(pixelIds.map((id) => probePixelDrainId(id)));
      console.log(`[HubCloud] 🎯 Priority 4 MATCH! PixelDrain file verified active & seekable: ${directUrl}`);
      return {
        url: directUrl,
        label: 'PixelDrain Fast Stream',
        headers: {
          'User-Agent': BROWSER_UA,
        },
      };
    } catch {
      console.warn(`[HubCloud] ⚠️ Priority 4: All PixelDrain candidate IDs expired/unavailable`);
    }
  }

  // Priority 5: 10Gbps Server / Pixel HubCloud / Google CDN Streams
  const candidate10GbpsLinks: string[] = [];
  const otherRedirectLinks: string[] = [];

  for (const a of allLinks) {
    const href = a.getAttribute('href') || '';
    const text = a.text.toLowerCase();
    if (href.includes('hubcloud.ist/tg/')) continue;

    if (href.includes('pixel.hubcloud.') || text.includes('10gbps')) {
      candidate10GbpsLinks.push(href);
    } else if (text.includes('fsl server') || text.includes('watch online')) {
      otherRedirectLinks.push(href);
    }
  }

  const prioritizedLinks = [...candidate10GbpsLinks, ...otherRedirectLinks];

  for (const href of prioritizedLinks) {
    console.log(`[HubCloud] 🔄 Priority 5: Probing 10Gbps Server link: ${href}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const probeRes = await fetch(href, {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_UA,
          Referer: redirectUrl,
          Range: 'bytes=0-10', // Request only 10 bytes for preflight
        },
        signal: controller.signal,
      });

      const finalUrl = probeRes.url || '';
      const status = probeRes.status;
      await probeRes.body?.cancel().catch(() => {});
      controller.abort();
      clearTimeout(timer);

      console.log(`[HubCloud] 📡 Priority 5 final redirect URL: ${finalUrl} (HTTP ${status})`);

      if (status >= 400) {
        console.warn(`[HubCloud] ⚠️ Priority 5: Server returned HTTP ${status}, skipping...`);
        continue;
      }

      const linkMatch = finalUrl.match(/[?&]link=(https?:\/\/[^&]+)/);
      if (linkMatch) {
        const directUrl = sanitizeStreamUrl(decodeURIComponent(linkMatch[1]));
        console.log(`[HubCloud] 🎯 Priority 5 MATCH! Unwrapped direct CDN link: ${directUrl}`);
        const omitReferer =
          directUrl.includes('googleusercontent.com') ||
          directUrl.includes('cloudflarestorage.com') ||
          directUrl.includes('.r2.dev') ||
          directUrl.includes('pixeldrain.');
        return {
          url: directUrl,
          label: '10Gbps Fast Stream',
          headers: omitReferer
            ? { 'User-Agent': BROWSER_UA }
            : {
                'User-Agent': BROWSER_UA,
                Referer: redirectUrl,
              },
        };
      }

      if (
        finalUrl.includes('googleusercontent.com') ||
        finalUrl.includes('cloudflarestorage.com') ||
        finalUrl.includes('.mkv') ||
        finalUrl.includes('.mp4')
      ) {
        const cleanFinal = sanitizeStreamUrl(finalUrl);
        console.log(`[HubCloud] 🎯 Priority 5 MATCH! Destination CDN URL: ${cleanFinal}`);
        const omitReferer =
          cleanFinal.includes('googleusercontent.com') ||
          cleanFinal.includes('cloudflarestorage.com') ||
          cleanFinal.includes('.r2.dev') ||
          cleanFinal.includes('pixeldrain.');
        return {
          url: cleanFinal,
          label: '10Gbps Fast Stream',
          headers: omitReferer
            ? { 'User-Agent': BROWSER_UA }
            : {
                'User-Agent': BROWSER_UA,
                Referer: redirectUrl,
              },
        };
      }
    } catch (e: any) {
      clearTimeout(timer);
      console.warn(`[HubCloud] ⚠️ Priority 5 probe failed on ${href}: ${e.message}`);
    }
  }

  console.warn(`[HubCloud] ❌ All 5 priority stream matchers failed on ${redirectUrl}`);
  throw new Error('No playable stream mirrors found on HubCloud');
}

export async function resolveShortenerUrl(
  shortenerUrl: string
): Promise<{ url: string; label: string; headers?: Record<string, string> }> {
  console.log(`[Resolver] 🔗 Resolving shortener / mirror URL: ${shortenerUrl}`);
  let targetUrl = shortenerUrl;

  // 1. Unpack GreenMotors / GreenMountMotors / TechnicalNow wrappers (with resilient ISP fallback)
  if (
    targetUrl.includes('greenmotors.') ||
    targetUrl.includes('greenmountmotors.') ||
    targetUrl.includes('technical-now.')
  ) {
    const domainsToTry = [targetUrl];
    if (targetUrl.includes('greenmotors.club')) {
      domainsToTry.push(targetUrl.replace('greenmotors.club', 'greenmotors.cc'));
    } else if (targetUrl.includes('greenmotors.cc')) {
      domainsToTry.push(targetUrl.replace('greenmotors.cc', 'greenmotors.club'));
    }

    console.log(`[Resolver] 🧩 Detected GreenMotors wrapper. Candidate domains to try:`, domainsToTry);

    let unpackedUrl: string | null = null;
    for (const urlToFetch of domainsToTry) {
      try {
        console.log(`[Resolver] 📥 Requesting GreenMotors page: ${urlToFetch}`);
        const res = await axios.get(urlToFetch, {
          headers: { 'User-Agent': BROWSER_UA },
          timeout: 8000,
        });
        const payload = extractGreenmotorsPayload(res.data);
        if (payload) {
          unpackedUrl = decodeGreenmotorsPayload(payload);
          if (unpackedUrl) {
            console.log(`[Resolver] 🔓 GreenMotors successfully unpacked to: ${unpackedUrl}`);
            targetUrl = unpackedUrl;
            break;
          }
        }
      } catch (err: any) {
        console.warn(`[Resolver] ⚠️ GreenMotors attempt on ${urlToFetch} failed:`, err?.message);
      }
    }

    if (!unpackedUrl) {
      console.error(`[Resolver] ❌ Failed to unpack GreenMotors shortener: ${targetUrl}`);
      throw new Error(`Failed to unpack GreenMotors shortener: ${targetUrl}`);
    }
  }

  // 2. Unpack HBLinks Archives (e.g. https://hblinks.lol/archives/12345)
  if (targetUrl.includes('hblinks.') || (targetUrl.includes('/archives/') && !targetUrl.includes('hdhub4u'))) {
    console.log(`[Resolver] 📦 Unpacking HBLinks archive page: ${targetUrl}`);
    try {
      const res = await axios.get(targetUrl, {
        headers: { 'User-Agent': BROWSER_UA },
        timeout: 15000,
      });
      const root = parse(res.data);
      const hubLink = root.querySelectorAll('a').find((a) => {
        const h = a.getAttribute('href') || '';
        return (h.includes('hubcloud.') || h.includes('hubdrive.')) && (h.includes('/drive/') || h.includes('/file/'));
      })?.getAttribute('href');

      if (hubLink) {
        console.log(`[Resolver] 🔓 HBLinks archive unpacked to: ${hubLink}`);
        targetUrl = hubLink;
      }
    } catch (err) {
      console.warn('[Resolver] ⚠️ HBLinks unpack failed:', err);
    }
  }

  // 3. Resolve HubDrive (extracts inner HubCloud drive link)
  if (targetUrl.includes('hubdrive.')) {
    console.log(`[Resolver] 🚗 Extracting inner HubCloud drive link from HubDrive: ${targetUrl}`);
    try {
      const res = await axios.get(targetUrl, {
        headers: { 'User-Agent': BROWSER_UA },
        timeout: 10000,
      });

      // Reject dead files and 404 pages on HubDrive
      if (res.data.includes('File not found') || res.data.includes('cannot be found')) {
        console.warn(`[Resolver] ❌ HubDrive reports "File not found": ${targetUrl}`);
        throw new Error('HubDrive file dead (404)');
      }

      const root = parse(res.data);
      let hcLink = root.querySelectorAll('a').find((a) => {
        const h = a.getAttribute('href') || '';
        return (h.includes('hubcloud.') || h.includes('/drive/')) && !h.includes('logout');
      })?.getAttribute('href');

      if (hcLink) {
        if (!hcLink.startsWith('http')) {
          const base = new URL(targetUrl);
          hcLink = new URL(hcLink, base.origin).toString();
        }
        console.log(`[Resolver] 🔓 HubDrive unpacked to HubCloud: ${hcLink}`);
        targetUrl = hcLink;
      } else {
        console.warn(`[Resolver] ❌ HubDrive page did not contain a valid HubCloud link: ${targetUrl}`);
        throw new Error('HubDrive inner HubCloud link not found');
      }
    } catch (err: any) {
      console.warn('[Resolver] ⚠️ HubDrive resolve failed:', err?.message);
      throw err;
    }
  }

  // 4. Resolve HubCloud drive stream
  if (targetUrl.includes('hubcloud.')) {
    console.log(`[Resolver] 🎯 Handing HubCloud drive URL to HubCloud resolver: ${targetUrl}`);
    return resolveHubCloudStream(targetUrl);
  }

  // 5. Direct PixelDrain resolution
  if (targetUrl.includes('pixeldrain.')) {
    const pdMatch = targetUrl.match(/pixeldrain\.(?:com|dev)\/(?:u|api\/file)\/([a-zA-Z0-9_-]+)/);
    const id = pdMatch ? pdMatch[1] : targetUrl.replace(/\/+$/, '').split('/').pop()?.split('?')[0];
    if (id) {
      console.log(`[Resolver] 🎯 Direct PixelDrain URL detected for ID: ${id}`);
      return {
        url: `https://pixeldrain.dev/api/file/${id}?download`,
        label: 'PixelDrain Direct',
        headers: {
          'User-Agent': BROWSER_UA,
        },
      };
    }
  }

  // Guard: NEVER return raw shorteners, hubdrive pages, or redirectors as direct video streams
  if (
    targetUrl.includes('hubdrive.') ||
    targetUrl.includes('greenmotors.') ||
    targetUrl.includes('greenmountmotors.') ||
    targetUrl.includes('cryptonewz.') ||
    targetUrl.includes('technical-now.') ||
    targetUrl.includes('/drive/') ||
    targetUrl.includes('/file/')
  ) {
    console.error(`[Resolver] ❌ Intermediate webpage URL cannot be streamed directly: ${targetUrl}`);
    throw new Error(`Intermediate webpage URL cannot be streamed directly: ${targetUrl}`);
  }

  const cleanUrl = sanitizeStreamUrl(targetUrl);
  console.log(`[Resolver] 🎯 Handing direct URL: ${cleanUrl}`);
  return {
    url: cleanUrl,
    label: 'Direct Link',
    headers: {
      'User-Agent': BROWSER_UA,
    },
  };
}
