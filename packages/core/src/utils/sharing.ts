import CryptoJS from 'crypto-js';
import type { ProviderMediaId, Release } from '../types/models';
import { getActiveHDHub4uDomain } from '../providers/hdhub4u/domain';
import { getActiveDudeFilmsDomain } from '../providers/dudefilms/domain';

import { appPrefix, sharePrefix, parseRef } from './shareRef';
export type SharedTarget = { id: ProviderMediaId; season: number; episode: number; source: string };

export function sourceKey(r: Release) {
  const identity = [r.provider, r.filename, r.releaseName, r.quality, r.audioLanguage, r.audioType, r.sizeBytes];
  return CryptoJS.SHA256(JSON.stringify(identity)).toString().slice(0, 24);
}

export function makeLink(id: ProviderMediaId, release?: Release, server?: Pick<SharedTarget, 'season' | 'episode' | 'source'>) {
  const key = id.provider === 'zorotv' ? id.value.replace(/^al:/, '') :
    CryptoJS.enc.Base64url.stringify(CryptoJS.enc.Utf8.parse(new URL(id.value).pathname));
  const target = release ? { season: release.season || 0, episode: release.episode || 0, source: sourceKey(release) } : server;
  return sharePrefix + id.provider + '.' + key + (target ? `.${target.season}.${target.episode}.${target.source}` : '');
}

export async function readLink(input: string): Promise<SharedTarget | null> {
  const prefix = [sharePrefix, appPrefix].find(p => input.startsWith(p));
  if (!prefix) return null;
  const match = parseRef(input.slice(prefix.length));
  if (!match) return null;
  const [, provider, key, s, e, source = ''] = match;
  const season = Number(s || 0);
  const episode = Number(e || 0);
  let value: string;
  if (provider === 'zorotv') {
    value = 'al:' + key;
  } else {
    // Resolve paths only against CineBox's providers. Never accept a host from a shared link.
    let path: string;
    try {
      path = CryptoJS.enc.Base64url.parse(key).toString(CryptoJS.enc.Utf8);
    } catch { return null; }
    if (!/^\/[a-z0-9_-][a-z0-9_./%-]*$/i.test(path) || /\.\.|%(?:2e|2f|5c)/i.test(path)) return null;
    const origin = provider === 'fourkhdhub' ? 'https://4khdhub.one' :
      provider === 'hdhub4u' ? await getActiveHDHub4uDomain() : await getActiveDudeFilmsDomain();
    value = new URL(path, origin).href;
  }
  return { id: { provider: provider as ProviderMediaId['provider'], value }, season, episode, source };
}
