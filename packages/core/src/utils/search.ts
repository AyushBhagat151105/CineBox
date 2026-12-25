import type { CatalogItem } from '../types/models';
import { cleanDisplayTitle } from './title';

export type IntentFilter = 'all' | '4k' | 'gujarati' | 'hindi' | 'anime';
export function matchesIntent(item: CatalogItem, filter: IntentFilter) {
  if (filter === 'all') return true;
  if (filter === 'anime') return item.availableProviders.includes('zorotv');
  const text = item.title;
  if (filter === '4k') return /\b(?:4k|2160p|uhd)\b/i.test(text);
  return filter === 'hindi' ? /\bhindi\b/i.test(text) : /\bgujarati\b/i.test(text);
}

const seasonPattern = /\b(?:season\s*|s)0*(\d{1,3})\b/i;
const yearPattern = /\b(?:19|20)\d{2}\b/;
const words = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '')
  .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();

export function searchTerms(query: string) {
  return query.replace(seasonPattern, '').replace(/\s+\(?(?:19|20)\d{2}\)?\s*$/, '').trim() || query;
}

export function rankSearch(items: CatalogItem[], query: string) {
  const terms = searchTerms(query);
  const year = query !== terms && query.match(yearPattern)?.[0];
  const season = query.match(seasonPattern)?.[1];
  const expected = words(terms);
  const tokens = expected.split(' ');
  return items.flatMap(item => {
    if (year && (item.year || item.title.match(yearPattern)?.[0]) !== year) return [];
    const candidateSeason = item.title.match(seasonPattern)?.[1];
    if (season && candidateSeason && season !== candidateSeason) return [];
    const title = words(cleanDisplayTitle(item.title).replace(/\((?:19|20)\d{2}\)/g, '').replace(seasonPattern, ''));
    const candidates = title.split(' ');
    const matches = tokens.every((word, i) => candidates.some(c => c === word || (i === tokens.length - 1 && c.startsWith(word))));
    if (!matches && !item.searchAliases?.some(alias => words(alias).includes(expected))) return [];
    const score = (season && season === candidateSeason ? 10 : 0) +
      (title === expected ? 4 : title.startsWith(expected) ? 3 : title.includes(expected) ? 2 : 1);
    return [{ item, score }];
  }).sort((a, b) => b.score - a.score).map(row => row.item);
}
