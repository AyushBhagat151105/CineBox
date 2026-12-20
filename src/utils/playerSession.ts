import { ProviderId, Release, SkipInterval, SubtitleOption } from '@/types';

export interface ActivePlayerSession {
  streamUrl: string;
  title: string;
  mediaId: string;
  provider: ProviderId;
  releaseName?: string;
  posterUrl?: string;
  backdropUrl?: string;
  season?: number;
  episode?: number;
  resumeSeconds?: number;
  durationSeconds?: number;
  headers?: Record<string, string>;
  subtitles?: SubtitleOption[];
  isSeekable?: boolean;
  isOffline?: boolean;
  intro?: SkipInterval;
  outro?: SkipInterval;
  malId?: number;
  audioType?: Release['audioType'];
  /** Ordered episode list for lazy-loaded providers (e.g., anime across arcs) */
  episodeQueue?: { season: number; episode: number }[];
  /** Remaining candidate releases for in-player mirror/quality switching & failover */
  candidates?: Release[];
  /** All releases for this title to enable Next Episode playback */
  allReleases?: Release[];
}

let pendingSession: ActivePlayerSession | null = null;

export function setPendingPlayerSession(session: ActivePlayerSession | null): void {
  pendingSession = session;
}

export function getPendingPlayerSession(): ActivePlayerSession | null {
  return pendingSession;
}

export function clearPendingPlayerSession(): void {
  pendingSession = null;
}
