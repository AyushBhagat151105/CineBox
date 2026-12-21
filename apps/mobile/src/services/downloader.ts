import { Platform, Alert, PermissionsAndroid, NativeModules } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { useAppStore } from '@/store';
import { CineBoxPlayerNative } from '../../modules/cinebox-player/src';
import { createVideoDownload, type VideoDownloadTask } from './videoDownload';
import { vlcService } from './vlc';
import { DownloadItem, DownloadStatus, ProviderId, Release } from '@/types';
import {
  cleanDisplayTitle,
  inferVideoExtension,
  isHlsStream,
  isValidVideoDownload,
  MIN_VIDEO_BYTES,
  sanitizeDownloadFilenameStem,
} from '@/utils';
import { aggregator } from '@cinebox/core/providers/aggregator';

const { NativePlayerLauncher } = NativeModules;

export async function requestStoragePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (typeof PermissionsAndroid?.requestMultiple !== 'function') return true;
  try {
    const sdkVersion = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
    if (sdkVersion >= 33) {
      const permissions = [
        PermissionsAndroid.PERMISSIONS?.READ_MEDIA_VIDEO,
        PermissionsAndroid.PERMISSIONS?.READ_MEDIA_AUDIO,
        PermissionsAndroid.PERMISSIONS?.READ_MEDIA_IMAGES,
        (PermissionsAndroid.PERMISSIONS as any)?.POST_NOTIFICATIONS,
      ].filter(Boolean) as any[];

      if (permissions.length === 0) return true;

      if (typeof PermissionsAndroid.check === 'function') {
        const videoPerm = PermissionsAndroid.PERMISSIONS?.READ_MEDIA_VIDEO;
        const notifPerm = (PermissionsAndroid.PERMISSIONS as any)?.POST_NOTIFICATIONS;
        const hasVideo = videoPerm ? await PermissionsAndroid.check(videoPerm) : true;
        const hasNotif = notifPerm ? await PermissionsAndroid.check(notifPerm) : true;
        if (hasVideo && hasNotif) return true;
      }

      const result = await PermissionsAndroid.requestMultiple(permissions);
      const videoPerm = PermissionsAndroid.PERMISSIONS?.READ_MEDIA_VIDEO;
      return videoPerm ? result[videoPerm] === PermissionsAndroid.RESULTS.GRANTED : true;
    } else {
      const permissions = [
        PermissionsAndroid.PERMISSIONS?.READ_EXTERNAL_STORAGE,
        PermissionsAndroid.PERMISSIONS?.WRITE_EXTERNAL_STORAGE,
      ].filter(Boolean) as any[];

      if (permissions.length === 0) return true;

      if (typeof PermissionsAndroid.check === 'function') {
        const writePerm = PermissionsAndroid.PERMISSIONS?.WRITE_EXTERNAL_STORAGE;
        const readPerm = PermissionsAndroid.PERMISSIONS?.READ_EXTERNAL_STORAGE;
        const hasWrite = writePerm ? await PermissionsAndroid.check(writePerm) : false;
        const hasRead = readPerm ? await PermissionsAndroid.check(readPerm) : false;
        if (hasWrite || hasRead) return true;
      }

      const result = await PermissionsAndroid.requestMultiple(permissions);
      return (
        result[PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE] === PermissionsAndroid.RESULTS.GRANTED ||
        result[PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE] === PermissionsAndroid.RESULTS.GRANTED
      );
    }
  } catch (err: any) {
    console.warn('[Downloader] ⚠️ Permission request error:', err?.message);
    return false;
  }
}

export interface StartDownloadParams {
  mediaId: string;
  title: string;
  provider: ProviderId;
  release?: Release;
  downloadUrl?: string;
  posterUrl?: string;
  headers?: Record<string, string>;
  sizeBytes?: number;
  quality?: string;
  season?: number;
  episode?: number;
}

export interface EnqueueSeasonEpisode {
  episodeNumber: number;
  title?: string;
  release: Release;
}

export interface EnqueueSeasonParams {
  mediaId: string;
  title: string;
  provider: ProviderId;
  seasonNumber: number;
  episodes: EnqueueSeasonEpisode[];
  posterUrl?: string;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i >= 2 ? 1 : 0)} ${units[i]}`;
}

export function formatTimeLeft(seconds: number): string {
  if (!seconds || seconds <= 0 || !isFinite(seconds)) return '';
  if (seconds < 60) return `${Math.ceil(seconds)}s left`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins < 60) return `${mins}m ${secs}s left`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hours}h ${remMins}m left`;
}

export const ANDROID_PUBLIC_DOWNLOADS_DIR = 'file:///storage/emulated/0/Download/CineBox/';

class DownloaderService {
  private activeDownloads: Map<string, VideoDownloadTask> = new Map();
  private resolvingIds: Set<string> = new Set();
  private activeAttempts: Map<string, number> = new Map();
  private cancellingIds: Set<string> = new Set();
  private attemptSeq: number = 0;
  private idSeq: number = 0;
  private progressThrottles: Map<string, { lastTime: number; lastBytes: number; lastNotifTime?: number }> = new Map();
  private maxConcurrent: number = 1;
  private isProcessingQueue: boolean = false;
  private pendingQueuePass: boolean = false;
  private initialized: boolean = false;
  private ensureDirsInFlight: Promise<void> | null = null;
  private baseDir: string = Platform.OS === 'android'
    ? ANDROID_PUBLIC_DOWNLOADS_DIR
    : `${FileSystem.documentDirectory || ''}downloads/`;
  private postersDir: string = `${FileSystem.documentDirectory || ''}downloads/posters/`;

  /**
   * Called explicitly after Zustand storage hydration completes.
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    await this.migrateLegacyDownloads().catch(() => {});
    await this.recoverPendingDownloads().catch(() => {});
  }

  private getSandboxDownloadsDir(): string {
    return `${FileSystem.documentDirectory || ''}downloads/`;
  }

  private async prepareStorage(): Promise<void> {
    const hasPermission = await requestStoragePermission();
    const sdkVersion =
      typeof Platform.Version === 'number'
        ? Platform.Version
        : parseInt(String(Platform.Version), 10);
    await this.ensureDirectories(hasPermission || sdkVersion >= 33);
  }

  private formatEpisodeLabel(season?: number, episode?: number): string {
    if (season === undefined || episode === undefined) return '';
    return ` S${season < 10 ? '0' : ''}${season}E${episode < 10 ? '0' : ''}${episode}`;
  }

  /**
   * Ensure directory structure exists; fall back to app sandbox if public storage is blocked.
   */
  async ensureDirectories(allowPublic: boolean = true) {
    if (this.ensureDirsInFlight) {
      await this.ensureDirsInFlight;
    }

    const run = async () => {
      const docDir = FileSystem.documentDirectory;
      const sandboxDir = this.getSandboxDownloadsDir();
      try {
        if (Platform.OS === 'android' && allowPublic) {
          if (NativePlayerLauncher?.ensureDirectory) {
            const ok = await NativePlayerLauncher.ensureDirectory(ANDROID_PUBLIC_DOWNLOADS_DIR);
            if (ok) {
              this.baseDir = ANDROID_PUBLIC_DOWNLOADS_DIR;
            } else {
              this.baseDir = sandboxDir;
              if (docDir) {
                await FileSystem.makeDirectoryAsync(this.baseDir, { intermediates: true });
              }
            }
          } else {
            this.baseDir = ANDROID_PUBLIC_DOWNLOADS_DIR;
            const baseInfo = await FileSystem.getInfoAsync(this.baseDir);
            if (!baseInfo.exists) {
              await FileSystem.makeDirectoryAsync(this.baseDir, { intermediates: true });
            }
          }
        } else {
          this.baseDir = sandboxDir;
          if (docDir) {
            const baseInfo = await FileSystem.getInfoAsync(this.baseDir);
            if (!baseInfo.exists) {
              await FileSystem.makeDirectoryAsync(this.baseDir, { intermediates: true });
            }
          }
        }

        if (docDir) {
          const postersInfo = await FileSystem.getInfoAsync(this.postersDir);
          if (!postersInfo.exists) {
            await FileSystem.makeDirectoryAsync(this.postersDir, { intermediates: true });
          }
        }
      } catch (err: any) {
        console.warn('[Downloader] ⚠️ Failed ensuring download dirs:', err?.message);
        this.baseDir = sandboxDir;
        if (docDir) {
          await FileSystem.makeDirectoryAsync(this.baseDir, { intermediates: true }).catch(() => {});
        }
      }
    };

    this.ensureDirsInFlight = run().finally(() => {
      this.ensureDirsInFlight = null;
    });
    await this.ensureDirsInFlight;
  }

  /**
   * Automatically migrate any legacy downloads from internal app sandbox to public Download/CineBox folder
   */
  async migrateLegacyDownloads() {
    if (Platform.OS !== 'android') return;
    try {
      const downloads = useAppStore.getState().downloads;
      const legacyItems = downloads.filter(
        (item) =>
          Boolean(item.fileUri) &&
          (item.fileUri.includes('/data/user/0/') || item.fileUri.includes('/files/downloads/'))
      );
      if (legacyItems.length === 0) return;

      await this.ensureDirectories();
      if (this.baseDir !== ANDROID_PUBLIC_DOWNLOADS_DIR) return;

      let hasUpdates = false;

      for (const item of legacyItems) {
        try {
          const fileInfo = await FileSystem.getInfoAsync(item.fileUri);
          if (!fileInfo.exists) continue;

          const fileName = item.fileUri.split('/').pop() || 'video.mp4';
          const publicPath = `${ANDROID_PUBLIC_DOWNLOADS_DIR}${decodeURIComponent(fileName)}`;

          console.log(`[Downloader] 🚚 Silently migrating legacy file "${item.title}" to public storage: ${publicPath}`);
          const publicCheck = await FileSystem.getInfoAsync(publicPath);
          if (!publicCheck.exists) {
            await FileSystem.copyAsync({ from: item.fileUri, to: publicPath });
          }
          // Delete old internal copy to free up storage space
          await FileSystem.deleteAsync(item.fileUri, { idempotent: true });

          useAppStore.getState().updateDownload(item.id, { fileUri: publicPath });
          hasUpdates = true;
        } catch (itemErr: any) {
          console.warn(`[Downloader] ⚠️ Failed migrating item ${item.id}:`, itemErr?.message);
        }
      }

      if (hasUpdates) {
        await useAppStore.getState().persistDownloads();
        console.log('[Downloader] ✅ Legacy downloads successfully migrated to public Download folder');
      }
    } catch (err: any) {
      console.warn('[Downloader] ⚠️ Migration routine error:', err?.message);
    }
  }

  private finishDownloadProgress(id: string, updates: Partial<DownloadItem>) {
    const store = useAppStore.getState();
    const live = store.downloadProgress[id];
    const syncedUpdates: Partial<DownloadItem> = live
      ? {
          bytesWritten: live.bytesWritten,
          totalBytes: live.totalBytes,
          progressPercent: live.progressPercent,
          ...updates,
        }
      : updates;
    store.updateDownload(id, syncedUpdates);
    store.clearDownloadProgress(id);
  }

  private failInvalidDownload(item: DownloadItem) {
    this.finishDownloadProgress(item.id, {
      status: 'failed',
      error: 'Missing or invalid video. Retry to download again.',
      downloadUrl: item.release ? '' : item.downloadUrl,
      headers: item.release ? undefined : item.headers,
      resumeData: undefined,
      completedAt: undefined,
      progressPercent: 0,
      bytesWritten: 0,
      totalBytes: item.release?.sizeBytes ?? 0,
      downloadSpeed: undefined,
      estimatedTimeLeft: undefined,
    });
  }

  /**
   * Recover any interrupted downloads on startup into queued state and process queue
   */
  async recoverPendingDownloads() {
    try {
      const downloads = useAppStore.getState().downloads;
      let hasChanges = false;
      for (const item of downloads) {
        if (item.status === 'completed' && (item.bytesWritten || item.totalBytes) < MIN_VIDEO_BYTES) {
          this.failInvalidDownload(item);
          hasChanges = true;
        } else if (item.status === 'downloading') {
          this.finishDownloadProgress(item.id, {
            status: 'queued',
            downloadSpeed: undefined,
            estimatedTimeLeft: undefined,
          });
          hasChanges = true;
        }
      }
      if (hasChanges) {
        await useAppStore.getState().persistDownloads();
      }
      this.processQueue();
    } catch (e) {
      console.warn('[Downloader] recoverPendingDownloads error:', e);
    }
  }

  /**
   * Get available free disk space on device in bytes
   */
  async getFreeDiskSpace(): Promise<number> {
    try {
      return await FileSystem.getFreeDiskStorageAsync();
    } catch (err: any) {
      console.warn('[Downloader] Failed checking free space:', err?.message);
      return 10 * 1024 * 1024 * 1024; // Fallback 10GB assumed
    }
  }

  /**
   * Cache poster thumbnail locally for offline viewing
   */
  async cachePosterLocally(mediaId: string, remotePosterUrl?: string): Promise<string | undefined> {
    if (!remotePosterUrl) return undefined;
    if (!FileSystem.documentDirectory) return remotePosterUrl;
    try {
      await this.ensureDirectories();
      const safeId = mediaId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const localPosterUri = `${this.postersDir}${safeId}.jpg`;

      const info = await FileSystem.getInfoAsync(localPosterUri);
      if (info.exists && (info.size ?? 0) > 1000) {
        return localPosterUri;
      }

      const result = await FileSystem.downloadAsync(remotePosterUrl, localPosterUri);
      return result.uri;
    } catch (err: any) {
      console.warn('[Downloader] ⚠️ Failed caching poster locally:', err?.message);
      return remotePosterUrl;
    }
  }

  /**
   * Initiate background download (immediately if queue empty, or queued sequentially)
   */
  async startDownload(params: StartDownloadParams): Promise<DownloadItem> {
    await this.prepareStorage();

    const {
      mediaId,
      title,
      provider,
      release,
      downloadUrl = '',
      posterUrl,
      headers = {},
      sizeBytes = release?.sizeBytes || 0,
      quality = release?.quality || '1080p',
      season = release?.season,
      episode = release?.episode,
    } = params;

    if (release?.streamType === 'hls' || isHlsStream(downloadUrl)) {
      throw new Error('HLS anime streams are streaming only right now. Use a Hindi/MKV release for offline download.');
    }

    const now = Date.now();
    const seq = ++this.idSeq;
    const id = `${provider}_${mediaId}_${season ?? 0}_${episode ?? 0}_${now}_${seq}`;
    const cleanName = sanitizeDownloadFilenameStem(title);
    const epSuffix = season !== undefined && episode !== undefined ? `_S${season}E${episode}` : '';
    const ext = inferVideoExtension(downloadUrl);
    const filename = `${cleanName}${epSuffix}_${quality}_${now}_${seq}${ext}`;
    const destinationUri = `${this.baseDir}${filename}`;

    const localPoster = await this.cachePosterLocally(mediaId, posterUrl);

    const shouldQueue = this.activeDownloads.size + this.resolvingIds.size >= this.maxConcurrent;

    const initialItem: DownloadItem = {
      id,
      mediaId,
      provider,
      title,
      releaseName: release?.releaseName || release?.filename || title,
      quality,
      sizeFormatted: release?.size || (sizeBytes > 0 ? formatBytes(sizeBytes) : undefined),
      season,
      episode,
      fileUri: destinationUri,
      localPosterUri: localPoster,
      posterUrl,
      status: shouldQueue ? 'queued' : 'downloading',
      bytesWritten: 0,
      totalBytes: sizeBytes,
      progressPercent: 0,
      downloadUrl,
      headers,
      createdAt: now,
      release,
    };

    await useAppStore.getState().addDownload(initialItem);

    if (shouldQueue) {
      console.log(`[Downloader] ⏳ Queued download "${filename}" (waiting in line)`);
    } else {
      this.executeDownload(id);
    }

    return initialItem;
  }

  /**
   * Bulk queue all episodes of a TV Series season step-by-step
   */
  async enqueueSeason(params: EnqueueSeasonParams): Promise<number> {
    await this.prepareStorage();

    const {
      mediaId,
      title,
      provider,
      seasonNumber,
      episodes,
      posterUrl,
    } = params;

    if (!episodes || episodes.length === 0) return 0;

    console.log(`[Downloader] 📦 Enqueuing Season ${seasonNumber} for "${title}" (${episodes.length} episodes)`);

    const localPoster = await this.cachePosterLocally(mediaId, posterUrl);
    const cleanName = sanitizeDownloadFilenameStem(title);
    const existingDownloads = useAppStore.getState().downloads;

    let queuedCount = 0;
    const baseTimestamp = Date.now();

    for (let i = 0; i < episodes.length; i++) {
      const ep = episodes[i];

      // Skip episodes already in library (completed, active, queued, paused, or failed) so re-queueing never duplicates rows.
      const alreadyTracked = existingDownloads.some(
        (d) =>
          d.mediaId === mediaId &&
          d.provider === provider &&
          d.season === seasonNumber &&
          d.episode === ep.episodeNumber
      );
      if (alreadyTracked) {
        console.log(`[Downloader] ⏭️ Skipping S${seasonNumber}E${ep.episodeNumber} - already in Library`);
        continue;
      }

      const quality = ep.release?.quality || '1080p';
      const seq = ++this.idSeq;
      const id = `${provider}_${mediaId}_${seasonNumber}_${ep.episodeNumber}_${baseTimestamp + i}_${seq}`;
      const epSuffix = `_S${seasonNumber}E${ep.episodeNumber}`;
      const ext = inferVideoExtension(ep.release?.filename);
      const filename = `${cleanName}${epSuffix}_${quality}_${baseTimestamp + i}_${seq}${ext}`;
      const destinationUri = `${this.baseDir}${filename}`;
      const sizeBytes = ep.release?.sizeBytes || 0;

      const item: DownloadItem = {
        id,
        mediaId,
        provider,
        title,
        releaseName: ep.release?.releaseName || ep.release?.filename || title,
        quality,
        sizeFormatted: ep.release?.size || (sizeBytes > 0 ? formatBytes(sizeBytes) : undefined),
        season: seasonNumber,
        episode: ep.episodeNumber,
        fileUri: destinationUri,
        localPosterUri: localPoster,
        posterUrl,
        status: 'queued',
        bytesWritten: 0,
        totalBytes: sizeBytes,
        progressPercent: 0,
        downloadUrl: '',
        headers: {},
        createdAt: baseTimestamp + i,
        release: ep.release,
      };

      await useAppStore.getState().addDownload(item);
      queuedCount++;
    }

    console.log(`[Downloader] 📋 Successfully queued ${queuedCount} episodes for Season ${seasonNumber}. Starting step-by-step queue...`);
    this.processQueue();
    return queuedCount;
  }

  /**
   * Sequential Queue Processor: downloads items one-by-one step-by-step
   */
  async processQueue() {
    if (this.isProcessingQueue) {
      this.pendingQueuePass = true;
      return;
    }
    this.isProcessingQueue = true;

    try {
      do {
        this.pendingQueuePass = false;

        if (this.activeDownloads.size + this.resolvingIds.size >= this.maxConcurrent) {
          return;
        }

        const downloads = useAppStore.getState().downloads;
        const queuedItems = downloads
          .filter((d) => d.status === 'queued')
          .sort((a, b) => a.createdAt - b.createdAt);

        if (queuedItems.length === 0) {
          // Queue is empty and nothing is downloading -> release CPU wake lock
          if (this.activeDownloads.size === 0 && this.resolvingIds.size === 0) {
            NativePlayerLauncher?.releaseWakeLock?.();
            NativePlayerLauncher?.cancelNotification?.(1001);
          }
          return;
        }

        const nextItem = queuedItems[0];
        await this.executeDownload(nextItem.id);
      } while (this.pendingQueuePass);
    } catch (e: any) {
      console.warn('[Downloader] ⚠️ processQueue error:', e?.message);
    } finally {
      this.isProcessingQueue = false;
    }
  }

  /**
   * Execute single download with JIT stream resolution, live notification, and background wakelock
   */
  private async executeDownload(id: string) {
    const initialItem = useAppStore.getState().downloads.find((d) => d.id === id);
    if (!initialItem) return;

    if (this.activeDownloads.has(id) || this.resolvingIds.has(id)) return;
    if (this.activeDownloads.size + this.resolvingIds.size >= this.maxConcurrent) {
      if (initialItem.status !== 'queued') {
        useAppStore.getState().updateDownload(id, { status: 'queued' });
      }
      return;
    }

    this.cancellingIds.delete(id);
    const attemptToken = ++this.attemptSeq;
    this.activeAttempts.set(id, attemptToken);
    this.resolvingIds.add(id);

    try {
      await this.prepareStorage();

      if (this.activeAttempts.get(id) !== attemptToken) {
        this.resolvingIds.delete(id);
        return;
      }

      const item = useAppStore.getState().downloads.find((d) => d.id === id);
      if (!item) {
        this.resolvingIds.delete(id);
        this.activeAttempts.delete(id);
        return;
      }

      // Acquire CPU WakeLock so Android does not sleep the download in background
      NativePlayerLauncher?.acquireWakeLock?.();

      let downloadUrl = item.downloadUrl;
      let headers = item.headers || {};
      let destinationUri = item.fileUri;

      // Just-In-Time Link Resolution right when transitioning to downloading
      if (!downloadUrl && item.release) {
        try {
          const epTag =
            item.season !== undefined && item.episode !== undefined
              ? ` S${item.season}E${item.episode}`
              : '';
          console.log(`[Downloader] 🔍 JIT resolving stream link for "${item.title}"${epTag}`);
          useAppStore.getState().updateDownload(id, {
            status: 'downloading',
            error: undefined,
          });

          // Show live preparation notification
          const epLabel = this.formatEpisodeLabel(item.season, item.episode);
          NativePlayerLauncher?.updateDownloadNotification?.(
            1001,
            `Preparing ${cleanDisplayTitle(item.title)}${epLabel}`,
            'Resolving mirror...',
            0,
            100,
            true
          );

          const source = await aggregator.resolveWithFallback([item.release]);
          if (this.activeAttempts.get(id) !== attemptToken) {
            this.resolvingIds.delete(id);
            return;
          }

          downloadUrl = source.url;
          if (isHlsStream(downloadUrl)) {
            throw new Error('HLS streams are streaming only right now.');
          }
          headers = { ...(item.headers || {}), ...(source.headers || {}) };
          const inferredExt = inferVideoExtension(downloadUrl);
          if (destinationUri.endsWith('.mp4') && inferredExt !== '.mp4') {
            destinationUri = destinationUri.replace(/\.mp4$/i, inferredExt);
          }

          useAppStore.getState().updateDownload(id, {
            downloadUrl,
            headers,
            fileUri: destinationUri,
            ...(item.releaseName ? {} : source.title ? { releaseName: source.title } : {}),
          });
        } catch (err: any) {
          this.resolvingIds.delete(id);
          if (this.activeAttempts.get(id) !== attemptToken) {
            return;
          }
          this.activeAttempts.delete(id);
          console.error(`[Downloader] ❌ Failed resolving mirror for queued item:`, err?.message);
          this.finishDownloadProgress(id, {
            status: 'failed',
            error: err?.message || 'Failed resolving mirror',
            downloadSpeed: undefined,
            estimatedTimeLeft: undefined,
          });
          await useAppStore.getState().persistDownloads();
          // Continue to next queued item so one dead link does not block the entire season
          this.processQueue();
          return;
        }
      }

      if (this.activeAttempts.get(id) !== attemptToken) {
        this.resolvingIds.delete(id);
        return;
      }

      if (!downloadUrl) {
        this.resolvingIds.delete(id);
        this.activeAttempts.delete(id);
        this.finishDownloadProgress(id, {
          status: 'failed',
          error: 'No download URL available',
          downloadSpeed: undefined,
          estimatedTimeLeft: undefined,
        });
        await useAppStore.getState().persistDownloads();
        this.processQueue();
        return;
      }

      useAppStore.getState().updateDownload(id, {
        status: 'downloading',
        error: undefined,
      });

      console.log(`[Downloader] 🚀 Active download starting for: "${item.title}" -> ${downloadUrl.slice(0, 80)}...`);

      const progress = (bytes: number, total: number, received = bytes) => {
        if (this.activeAttempts.get(id) === attemptToken) this.handleProgress(id, bytes, total, received);
      };
      const downloadResumable = createVideoDownload(
        CineBoxPlayerNative, String(attemptToken), downloadUrl, destinationUri, headers, item.resumeData, progress,
        resume => FileSystem.createDownloadResumable(
          downloadUrl, destinationUri, { headers },
          data => progress(data.totalBytesWritten, data.totalBytesExpectedToWrite), resume
        ),
        resumeData => {
          if (this.activeAttempts.get(id) !== attemptToken) return;
          const store = useAppStore.getState();
          store.updateDownload(id, { resumeData });
          void store.persistDownloads().catch(() => {});
        }
      );

      this.activeDownloads.set(id, downloadResumable);
      this.resolvingIds.delete(id);
      this.progressThrottles.set(id, { lastTime: Date.now(), lastBytes: item.bytesWritten || 0, lastNotifTime: 0 });

      downloadResumable
        .downloadAsync()
        .then(async (result) => {
          if (this.activeAttempts.get(id) !== attemptToken) {
            return;
          }
          const fileInfo = result?.uri ? await FileSystem.getInfoAsync(result.uri) : null;
          if (this.activeAttempts.get(id) !== attemptToken) return;
          const finalSize = fileInfo?.exists ? fileInfo.size : 0;
          const valid = result && isValidVideoDownload(result.status, result.headers, finalSize);
          this.activeAttempts.delete(id);
          this.activeDownloads.delete(id);
          this.progressThrottles.delete(id);

          if (valid && result) {
            console.log(`[Downloader] ✅ Download completed successfully: ${result.uri}`);

            // Register completed media file with Android MediaStore and File Manager
            const ext = inferVideoExtension(result.uri);
            const mime = ext === '.mkv' ? 'video/x-matroska' : ext === '.webm' ? 'video/webm' : 'video/mp4';
            if (NativePlayerLauncher?.scanMediaFile) {
              NativePlayerLauncher.scanMediaFile(result.uri, mime).catch(() => {});
            }

            this.finishDownloadProgress(id, {
              status: 'completed',
              progressPercent: 100,
              bytesWritten: finalSize,
              totalBytes: finalSize,
              downloadSpeed: undefined,
              estimatedTimeLeft: undefined,
              completedAt: Date.now(),
              resumeData: undefined,
            });
            await useAppStore.getState().persistDownloads();

            // Live Notification: Show completed notification
            NativePlayerLauncher?.cancelNotification?.(1001);
            const epLabel = this.formatEpisodeLabel(item.season, item.episode);
            const notifTitle = 'Download Complete';
            const notifContent = `${cleanDisplayTitle(item.title)}${epLabel} is ready offline.`;
            // Deterministic notification ID based on item ID hash to prevent episode notification collisions
            let idHash = 0;
            for (let i = 0; i < id.length; i++) {
              idHash = ((idHash << 5) - idHash + id.charCodeAt(i)) | 0;
            }
            const completeNotifId = 2000 + (Math.abs(idHash) % 10000);
            NativePlayerLauncher?.showDownloadCompleteNotification?.(completeNotifId, notifTitle, notifContent);
          } else {
            this.failInvalidDownload(item);
            await useAppStore.getState().persistDownloads();
          }

          // Advance to next queued item!
          this.processQueue();
        })
        .catch(async (err: any) => {
          if (this.activeAttempts.get(id) !== attemptToken) {
            return;
          }
          this.activeAttempts.delete(id);
          this.activeDownloads.delete(id);
          this.progressThrottles.delete(id);
          const errMsg = err?.message || 'Download interrupted';
          console.error(`[Downloader] ❌ Download failed:`, errMsg);

          this.finishDownloadProgress(id, {
            status: 'failed',
            error: errMsg,
            downloadSpeed: undefined,
            estimatedTimeLeft: undefined,
          });
          await useAppStore.getState().persistDownloads();

          // Continue to next queued item
          this.processQueue();
        });
    } catch (outerErr: any) {
      this.resolvingIds.delete(id);
      if (this.activeAttempts.get(id) === attemptToken) {
        this.activeAttempts.delete(id);
        this.activeDownloads.delete(id);
        this.progressThrottles.delete(id);
        this.finishDownloadProgress(id, {
          status: 'failed',
          error: outerErr?.message || 'Download interrupted',
          downloadSpeed: undefined,
          estimatedTimeLeft: undefined,
        });
        await useAppStore.getState().persistDownloads().catch(() => {});
        this.processQueue();
      }
      console.warn('[Downloader] executeDownload error:', outerErr?.message);
    }
  }

  /**
   * Throttled progress handler: updates downloadProgress store every 400ms and system notification every 1000ms
   */
  private handleProgress(id: string, bytesWritten: number, totalExpected: number, received: number) {
    if (this.cancellingIds.has(id)) return;
    const downloads = useAppStore.getState().downloads;
    const existing = downloads.find((d) => d.id === id);
    if (existing && existing.status !== 'downloading') return;

    const now = Date.now();
    const stats = this.progressThrottles.get(id);

    // Throttle UI store updates to once every 400ms (including unknown-length streams where totalExpected <= 0)
    if (stats && now - stats.lastTime < 400 && (totalExpected <= 0 || bytesWritten < totalExpected)) {
      return;
    }

    const timeDiffSec = stats ? (now - stats.lastTime) / 1000 : 1;
    const bytesDiff = stats ? received - stats.lastBytes : 0;
    const speedBytesPerSec = timeDiffSec > 0 ? Math.max(0, bytesDiff / timeDiffSec) : 0;
    const speedStr = speedBytesPerSec > 0 ? `${formatBytes(speedBytesPerSec)}/s` : '';

    const remainingBytes = Math.max(0, totalExpected - received);
    const estSec = speedBytesPerSec > 0 ? remainingBytes / speedBytesPerSec : 0;
    const timeLeftStr = formatTimeLeft(estSec);

    const percent = totalExpected > 0 ? Math.min(100, Math.floor((bytesWritten / totalExpected) * 100)) : 0;
    const totalBytes = totalExpected > 0 ? totalExpected : bytesWritten;

    const lastNotif = stats?.lastNotifTime || 0;
    this.progressThrottles.set(id, { lastTime: now, lastBytes: received, lastNotifTime: lastNotif });

    useAppStore.getState().updateDownloadProgress(id, {
      bytesWritten,
      totalBytes,
      progressPercent: percent,
      downloadSpeed: speedStr,
      estimatedTimeLeft: timeLeftStr,
    });

    // Update Live System Notification every ~1000ms
    if (now - lastNotif >= 1000 || percent === 100) {
      this.progressThrottles.set(id, { lastTime: now, lastBytes: received, lastNotifTime: now });
      if (existing) {
        const epLabel = this.formatEpisodeLabel(existing.season, existing.episode);
        const notifTitle = `Downloading ${cleanDisplayTitle(existing.title)}${epLabel}`;
        const queueCount = downloads.filter((d) => d.status === 'queued').length;
        const queueSuffix = queueCount > 0 ? ` (+${queueCount} queued)` : '';
        const notifContent = `${percent}% • ${speedStr || 'Downloading'} • ${timeLeftStr || 'calculating'}${queueSuffix}`;

        NativePlayerLauncher?.updateDownloadNotification?.(1001, notifTitle, notifContent, percent, 100, false);
      }
    }
  }

  /**
   * Pause an active download
   */
  async pauseDownload(id: string) {
    this.activeAttempts.delete(id);
    this.resolvingIds.delete(id);
    const resumable = this.activeDownloads.get(id);
    let capturedResumeData: string | undefined;
    if (resumable) {
      this.activeDownloads.delete(id);
      this.progressThrottles.delete(id);
      try {
        const pauseState = await resumable.pauseAsync();
        if (pauseState && pauseState.resumeData) {
          capturedResumeData = pauseState.resumeData;
        }
      } catch (err: any) {
        console.warn(`[Downloader] ⚠️ Pause error:`, err?.message);
      }
    }
    NativePlayerLauncher?.cancelNotification?.(1001);
    const prevItem = useAppStore.getState().downloads.find((d) => d.id === id);
    if (prevItem) {
      // Prefetched bytes may still be in memory. Resume only from the contiguous file.
      const info = capturedResumeData?.startsWith('range:')
        ? await FileSystem.getInfoAsync(prevItem.fileUri).catch(() => null)
        : null;
      const total = useAppStore.getState().downloadProgress[id]?.totalBytes || prevItem.totalBytes;
      this.finishDownloadProgress(id, {
        status: 'paused',
        ...(info?.exists ? {
          bytesWritten: info.size,
          progressPercent: total ? Math.floor(info.size / total * 100) : 0,
        } : {}),
        resumeData: capturedResumeData || prevItem.resumeData,
        downloadSpeed: undefined,
        estimatedTimeLeft: undefined,
      });
      await useAppStore.getState().persistDownloads();
    } else {
      useAppStore.getState().clearDownloadProgress(id);
    }

    // Trigger next item in queue
    this.processQueue();
  }

  /**
   * Resume a paused or failed download
   */
  async resumeDownload(id: string) {
    const item = useAppStore.getState().downloads.find((d) => d.id === id);
    if (!item) return;

    console.log(`[Downloader] 🔄 Resuming download for "${item.title}"`);

    // If slots are full, place back into queue
    if (this.activeDownloads.size + this.resolvingIds.size >= this.maxConcurrent) {
      useAppStore.getState().updateDownload(id, {
        status: 'queued',
        error: undefined,
      });
      await useAppStore.getState().persistDownloads();
      return;
    }

    await this.executeDownload(id);
  }

  /**
   * Cancel and discard a download
   */
  async cancelDownload(id: string) {
    this.cancellingIds.add(id);
    this.activeAttempts.delete(id);
    this.resolvingIds.delete(id);
    const resumable = this.activeDownloads.get(id);
    if (resumable) {
      this.activeDownloads.delete(id);
      this.progressThrottles.delete(id);
      try {
        await resumable.cancelAsync();
      } catch {}
    }
    NativePlayerLauncher?.cancelNotification?.(1001);

    const item = useAppStore.getState().downloads.find((d) => d.id === id);
    if (item?.fileUri) {
      if (NativePlayerLauncher?.deleteFilePermanently) {
        NativePlayerLauncher.deleteFilePermanently(item.fileUri).catch(() => {});
      } else {
        FileSystem.deleteAsync(item.fileUri, { idempotent: true }).catch(() => {});
      }
    }

    if (item?.localPosterUri) {
      FileSystem.deleteAsync(item.localPosterUri, { idempotent: true }).catch(() => {});
    }

    this.finishDownloadProgress(id, {
      status: 'cancelled',
      downloadSpeed: undefined,
      estimatedTimeLeft: undefined,
    });
    await useAppStore.getState().removeDownload(id);

    // Trigger next item in queue
    this.processQueue();
  }

  /**
   * Delete completed downloaded file from storage permanently,
   * removing from disk and clearing the Android MediaStore database
   */
  async deleteDownloadedFile(id: string) {
    const item = useAppStore.getState().downloads.find((d) => d.id === id);
    if (!item) return;

    try {
      if (item.fileUri) {
        if (NativePlayerLauncher?.deleteFilePermanently) {
          const deleted = await NativePlayerLauncher.deleteFilePermanently(item.fileUri);
          console.log(`[Downloader] 🗑️ Native permanent delete result: ${deleted} (${item.fileUri})`);
        } else {
          await FileSystem.deleteAsync(item.fileUri, { idempotent: true });
        }
      }
    } catch (err: any) {
      console.warn(`[Downloader] ⚠️ File deletion error:`, err?.message);
      try {
        await FileSystem.deleteAsync(item.fileUri, { idempotent: true });
      } catch {}
    }

    if (item.localPosterUri) {
      FileSystem.deleteAsync(item.localPosterUri, { idempotent: true }).catch(() => {});
    }

    await useAppStore.getState().removeDownload(id);

    // Trigger next item in queue if any pending
    this.processQueue();
  }

  /**
   * Verifies an offline file exists on disk and resolves an Android content:// URI if needed.
   */
  async resolveOfflinePlayableUri(fileUri: string): Promise<string | null> {
    const fileInfo = await FileSystem.getInfoAsync(fileUri);
    if (!fileInfo.exists || fileInfo.size < MIN_VIDEO_BYTES) return null;

    if (Platform.OS === 'android') {
      try {
        const contentUri = await FileSystem.getContentUriAsync(fileUri);
        if (contentUri) return contentUri;
      } catch (contentErr: any) {
        console.warn('[Downloader] ⚠️ Could not get Content URI, proceeding with URI:', contentErr?.message);
      }
    }
    return fileUri;
  }

  /**
   * Launch offline media playback via configured player (Built-In Media3 or External)
   */
  async playOffline(item: DownloadItem, resumeSeconds?: number): Promise<boolean> {
    try {
      const playableUri = await this.resolveOfflinePlayableUri(item.fileUri);
      if (!playableUri) {
        Alert.alert('Video unavailable', 'The download is missing or incomplete. Retry it in Library.');
        this.failInvalidDownload(item);
        await useAppStore.getState().persistDownloads();
        return false;
      }

      const savedProgress = useAppStore.getState().getProgress(item.mediaId, item.season, item.episode);
      const startPosition = resumeSeconds !== undefined ? resumeSeconds : (savedProgress?.positionSeconds || 0);

      console.log(`[Downloader] 🎬 Launching Offline Playback for "${item.title}": ${playableUri} (resume: ${startPosition}s)`);
      const preferredPlayer = useAppStore.getState().preferredPlayer;

      return await vlcService.launch({
        streamUrl: playableUri,
        title: cleanDisplayTitle(item.title),
        mediaId: item.mediaId,
        provider: item.provider,
        posterUrl: item.localPosterUri || item.posterUrl || '',
        releaseName: item.releaseName,
        season: item.season,
        episode: item.episode,
        resumeSeconds: startPosition,
        durationSeconds: savedProgress?.durationSeconds || 0,
        isOffline: true,
        isSeekable: true,
        headers: item.headers,
        forceChooser: preferredPlayer === 'chooser',
      });
    } catch (err: any) {
      console.error(`[Downloader] ❌ Failed to play offline file:`, err?.message);
      Alert.alert('Playback Error', err?.message || 'Could not launch offline video player');
      return false;
    }
  }
}

export const downloaderService = new DownloaderService();
