import { DownloadItem, MediaType } from '@/types';
import { normalizeShowTitle } from '@cinebox/core/utils/title';

export interface OfflineMatchQuery {
  mediaId: string;
  title?: string;
  mediaType?: MediaType;
  season?: number;
  episode?: number;
  releaseName?: string;
  /** When true, movies also require matching releaseName so choosing 4K won't play a 720p download. */
  strictRelease?: boolean;
}

/**
 * Finds a completed offline download matching a movie, series, or specific episode/release.
 * Handles 'all'/undefined filters safely without failing on string-vs-number comparisons.
 */
export function findMatchingOfflineDownload(
  downloads: DownloadItem[],
  query: OfflineMatchQuery
): DownloadItem | undefined {
  if (downloads.length === 0) return undefined;

  const hasNumericSeason = typeof query.season === 'number';
  const hasNumericEpisode = typeof query.episode === 'number';
  const isSeriesQuery =
    query.mediaType === 'series' || hasNumericSeason || hasNumericEpisode;
  const checkStrictRelease = Boolean(query.releaseName && query.strictRelease);

  let normalizedTarget: string | undefined;
  const getNormalizedTarget = () => {
    if (normalizedTarget === undefined) {
      const rawTitle = query.title;
      normalizedTarget = rawTitle ? normalizeShowTitle(rawTitle) : '';
    }
    return normalizedTarget;
  };

  for (let i = 0; i < downloads.length; i++) {
    const d = downloads[i];
    if (d.status !== 'completed' || !d.fileUri) continue;

    if (hasNumericSeason && d.season !== query.season) continue;
    if (hasNumericEpisode && d.episode !== query.episode) continue;
    if (checkStrictRelease && d.releaseName !== query.releaseName) continue;

    if (d.mediaId === query.mediaId) return d;

    const itemIsSeries = d.season !== undefined || d.episode !== undefined;
    if (isSeriesQuery !== itemIsSeries) continue;
    if (!d.title) continue;

    const target = getNormalizedTarget();
    if (!target) continue;
    if (normalizeShowTitle(d.title) === target) return d;
  }

  return undefined;
}
