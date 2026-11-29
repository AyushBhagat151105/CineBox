import { DownloadItem, MediaType } from '@/types';
import { normalizeShowTitle } from './title';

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
  const normalizedTarget = query.title ? normalizeShowTitle(query.title) : '';
  const hasNumericEpisode = typeof query.season === 'number' && typeof query.episode === 'number';
  const isSeriesQuery = query.mediaType === 'series' || hasNumericEpisode;

  const isTitleOrIdMatch = (d: DownloadItem) => {
    if (d.mediaId === query.mediaId) return true;
    if (!normalizedTarget || !d.title) return false;
    if (normalizeShowTitle(d.title) !== normalizedTarget) return false;
    const itemIsSeries = d.season !== undefined || d.episode !== undefined;
    if (isSeriesQuery !== itemIsSeries) return false;
    return true;
  };

  return downloads.find((d) => {
    if (d.status !== 'completed' || !d.fileUri) return false;
    if (!isTitleOrIdMatch(d)) return false;

    if (hasNumericEpisode) {
      if (d.season !== query.season || d.episode !== query.episode) return false;
    } else if (typeof query.season === 'number') {
      if (d.season !== query.season) return false;
    }

    if (query.releaseName && query.strictRelease) {
      if (d.releaseName !== query.releaseName) return false;
    }

    return true;
  });
}
