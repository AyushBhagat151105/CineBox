import type { ProviderId, MediaType, Release } from '@cinebox/core/types';
export * from '@cinebox/core/types';

export interface WatchHistoryItem {
  mediaId: string;
  provider: ProviderId;
  title: string;
  posterUrl?: string;
  backdropUrl?: string;
  positionSeconds: number;
  progressSeconds?: number;
  durationSeconds: number;
  releaseName?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  timestamp: number;
  completed?: boolean;
}

export interface FavoriteItem {
  mediaId: string;
  provider: ProviderId;
  title: string;
  posterUrl?: string;
  year?: string;
  mediaType: MediaType;
  addedAt: number;
}

export interface SearchHistoryItem {
  id: string;
  query: string;
  timestamp: number;
}

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadItem {
  id: string;
  mediaId: string;
  provider: ProviderId;
  title: string;
  releaseName: string;
  quality?: string;
  sizeFormatted?: string;
  season?: number;
  episode?: number;
  fileUri: string;
  localPosterUri?: string;
  posterUrl?: string;
  status: DownloadStatus;
  bytesWritten: number;
  totalBytes: number;
  progressPercent: number;
  downloadSpeed?: string;
  estimatedTimeLeft?: string;
  downloadUrl: string;
  headers?: Record<string, string>;
  resumeData?: string;
  error?: string;
  completedAt?: number;
  createdAt: number;
  release?: Release;
}
