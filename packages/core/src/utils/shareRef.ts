export const sharePrefix = 'https://cine-box-aggregator.vercel.app/?share=';
export const appPrefix = 'cinebox://share?ref=';

export function parseRef(ref: string) {
  if (ref.length > 2000) return null;
  const match = ref.match(/^(zorotv|hdhub4u|fourkhdhub|dudefilms)\.([\w-]+)(?:\.(\d{1,4})\.(\d{1,4})\.([a-f0-9]{24}|hydrax|earnvids))?$/);
  if (!match) return null;
  const [, provider, key, , episode, source] = match;
  if (provider === 'zorotv' && !/^[1-9]\d{0,8}$/.test(key)) return null;
  if (['hydrax', 'earnvids'].includes(source) && (provider !== 'zorotv' || !Number(episode))) return null;
  return match;
}

export function appLink(ref: string) {
  return parseRef(ref) ? appPrefix + ref : null;
}
