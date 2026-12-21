import { SvgProps } from 'react-native-svg';

export type ProviderId = 'hdhub4u' | 'fourkhdhub' | 'dudefilms' | 'zorotv';

export interface SkipInterval {
  start: number;
  end: number;
}
export type PreferredPlayer = 'builtin' | 'ask' | 'vlc' | 'mx' | 'just' | 'mpv' | 'chooser';
export type PreferredQuality = '4K' | '1080p' | '720p' | 'Auto';

export interface ProviderMediaId {
  provider: ProviderId;
  value: string;
}

export type MediaType = 'movie' | 'series';

export interface CatalogItem {
  id: ProviderMediaId;
  providerIds?: Partial<Record<ProviderId, string>>;
  title: string;
  mediaType: MediaType;
  year?: string;
  posterUrl?: string;
  fallbackPosterUrl?: string;
  backdropUrl?: string;
  seasonCount?: number;
  rating?: string;
  description?: string;
  availableProviders: ProviderId[];
}

export interface AudioTrackOption {
  subjectId: string;
  language: string;
  label: string;
  channels?: number;
  codec?: string;
  isSelected?: boolean;
}

export interface SubtitleOption {
  name: string;
  url: string;
  language?: string;
  mimeType?: string;
  isEmbedded?: boolean;
  isSelected?: boolean;
}

export interface SourceMirror {
  label: string;
  resolverUrl: string;
  headers?: Record<string, string>;
  directFile?: boolean;
}

export interface Release {
  provider: ProviderId;
  filename: string;
  releaseName?: string;
  quality: string; // '4K' | '1080p' | '720p' | '480p' | 'HEVC'
  resolution: number; // 2160, 1080, 720, 480
  size?: string;
  sizeBytes?: number;
  season?: number;
  episode?: number;
  audioLanguage?: string;
  audioType?: 'sub' | 'dub' | 'hindi' | 'dual';
  streamType?: 'file' | 'hls';
  malId?: number;
  mirrors: SourceMirror[];
  resourceId?: string;
}

export interface Episode {
  season: number;
  number: number;
  title?: string;
  overview?: string;
  fillerType?: 'canon' | 'mixed' | 'filler' | 'anime_canon';
}

export interface Season {
  number: number;
  label?: string;
  posterUrl?: string;
  episodes: Episode[];
}

export interface MediaDetails {
  id: ProviderMediaId;
  imdbId?: string;
  malId?: number;
  anilistId?: number;
  title: string;
  mediaType: MediaType;
  year?: string;
  description?: string;
  tagline?: string;
  imdbRating?: string;
  director?: string;
  stars?: string;
  duration?: string;
  genres?: string[];
  posterUrl?: string;
  fallbackPosterUrl?: string;
  backdropUrl?: string;
  dubs?: AudioTrackOption[];
  seasons?: Season[];
}

export interface PlaybackSource {
  provider: ProviderId;
  url: string;
  headers?: Record<string, string>;
  subtitle?: string;
  subtitles?: SubtitleOption[];
  audioTracks?: AudioTrackOption[];
  isSeekable?: boolean;
  intro?: SkipInterval;
  outro?: SkipInterval;
  malId?: number;
  sourceLabel: string;
  title: string;
}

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
