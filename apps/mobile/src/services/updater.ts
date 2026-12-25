import { Alert, Platform } from 'react-native';
import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import Constants from 'expo-constants';
import axios from 'axios';
import { CineBoxPlayerNative } from '../../modules/cinebox-player/src';
import { ADS_ENABLED } from './ads';
import { createVideoDownload, type VideoDownloadTask } from './videoDownload';

export const GITHUB_REPO = 'AyushBhagat151105/CineBox';
const UPDATE_HEADERS = {
  'Accept-Encoding': 'identity',
  'User-Agent': 'CineBox-App',
};
const PROGRESS_THROTTLE_MS = 250;
const STALL_TIMEOUT_MS = 45_000;

export interface UpdateInfo {
  version: string;
  tagName: string;
  releaseNotes: string;
  downloadUrl: string;
  apkSizeMb?: number;
  apkSizeBytes: number;
  digest: string;
}

export type UpdateProgressListener = (
  progress: number,
  receivedBytes?: number,
  totalBytes?: number,
  speedBytesPerSec?: number
) => void;

class UpdaterService {
  private downloads = new Map<string, Promise<string>>();
  private activeTasks = new Map<string, VideoDownloadTask>();
  private cancelled = new Set<string>();
  private currentVersion: string = Constants.expoConfig?.version || '2.3.0';
  stallTimeoutMs = STALL_TIMEOUT_MS;

  /**
   * Compares two semantic version strings (e.g. "1.0.1" > "1.0.0")
   */
  private isNewerVersion(latest: string, current: string): boolean {
    const cleanLatest = latest.replace(/^v/, '').trim();
    const cleanCurrent = current.replace(/^v/, '').trim();

    const [lMajor = 0, lMinor = 0, lPatch = 0] = cleanLatest
      .split('.')
      .map((part) => parseInt(part, 10) || 0);
    const [cMajor = 0, cMinor = 0, cPatch = 0] = cleanCurrent
      .split('.')
      .map((part) => parseInt(part, 10) || 0);

    if (lMajor > cMajor) return true;
    if (lMajor < cMajor) return false;
    if (lMinor > cMinor) return true;
    if (lMinor < cMinor) return false;
    return lPatch > cPatch;
  }

  /**
   * Queries GitHub Releases for the latest version
   */
  async checkForUpdates(): Promise<UpdateInfo | null> {
    if (Platform.OS !== 'android') return null;

    // Disable OTA updates for VIP / Ad-free builds to prevent overwriting with public builds
    if (!ADS_ENABLED) {
      console.log('[Updater] 👑 VIP build detected: OTA updates disabled');
      return null;
    }

    try {
      console.log(`[Updater] 🔍 Checking GitHub for updates (current: v${this.currentVersion})...`);
      const res = await axios.get(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
        timeout: 6000,
        headers: {
          Accept: 'application/vnd.github.v3+json',
          'User-Agent': 'CineBox-App',
        },
      });

      const release = res.data;
      const tagName = release.tag_name || '';
      const isNewer = this.isNewerVersion(tagName, this.currentVersion);

      if (!isNewer) {
        console.log(`[Updater] ✅ Already running latest version (v${this.currentVersion})`);
        return null;
      }

      // Find APK asset
      const apkAsset = release.assets?.find(
        (a: any) => a.name === `CineBox-${tagName}.apk`
      );

      if (!apkAsset || !/^sha256:[a-f0-9]{64}$/.test(apkAsset.digest) || !(apkAsset.size > 0)) {
        console.warn(`[Updater] ⚠️ Release ${tagName} found but no APK asset attached`);
        return null;
      }

      const updateInfo: UpdateInfo = {
        version: tagName.replace(/^v/, ''),
        tagName,
        releaseNotes: release.body || 'Performance improvements and bug fixes.',
        downloadUrl: apkAsset.browser_download_url,
        apkSizeMb: apkAsset.size ? Math.round((apkAsset.size / (1024 * 1024)) * 10) / 10 : undefined,
        apkSizeBytes: apkAsset.size,
        digest: apkAsset.digest,
      };

      console.log(`[Updater] 🚀 New update found: v${updateInfo.version} (${updateInfo.apkSizeMb || '?'} MB)`);
      return updateInfo;
    } catch (err: any) {
      console.warn('[Updater] Check failed:', err?.message || err);
      return null;
    }
  }

  /**
   * Local file path for downloaded APK
   */
  getApkPath(version: string): string {
    return `${FileSystem.cacheDirectory}CineBox-${version}.apk`;
  }

  /**
   * Checks if an APK for the specified version has already been fully downloaded
   */
  async isApkAlreadyDownloaded(update: UpdateInfo, uri = this.getApkPath(update.version)): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    const file = new File(uri);
    return file.exists && file.size === update.apkSizeBytes &&
      `sha256:${await file.digest('SHA-256')}` === update.digest;
  }

  /**
   * Cleans up older downloaded APKs from the cache directory to prevent storage leaks
   */
  async cleanOldApks(keepVersion?: string): Promise<void> {
    try {
      if (!FileSystem.cacheDirectory) return;
      const files = await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory);
      const keepFileName = keepVersion ? `CineBox-${keepVersion}.apk` : '';
      for (const file of files) {
        if (file.startsWith('CineBox-') && file.endsWith('.apk') && file !== keepFileName) {
          await FileSystem.deleteAsync(`${FileSystem.cacheDirectory}${file}`, { idempotent: true });
          console.log(`[Updater] 🧹 Removed obsolete APK from cache: ${file}`);
        }
      }
    } catch (e: any) {
      console.warn('[Updater] Failed to clean old APKs:', e?.message);
    }
  }

  /**
   * Downloads APK with progress reporting (skips if already downloaded)
   */
  async downloadApk(
    updateInfo: UpdateInfo,
    onProgress?: UpdateProgressListener
  ): Promise<string> {
    const existing = this.downloads.get(updateInfo.version);
    if (existing) return existing;
    const download = this.fetchApk(updateInfo, onProgress).finally(() => {
      this.downloads.delete(updateInfo.version);
    });
    this.downloads.set(updateInfo.version, download);
    return download;
  }

  async cancelDownload(version: string): Promise<void> {
    this.cancelled.add(version);
    const task = this.activeTasks.get(version);
    if (task) {
      await task.cancelAsync().catch(() => {});
    }
  }

  private async fetchApk(updateInfo: UpdateInfo, onProgress?: UpdateProgressListener): Promise<string> {
    this.cancelled.delete(updateInfo.version);
    // Purge old APKs from previous updates
    await this.cleanOldApks(updateInfo.version);

    const destinationUri = this.getApkPath(updateInfo.version);

    const alreadyDownloaded = await this.isApkAlreadyDownloaded(updateInfo);
    if (alreadyDownloaded) {
      console.log(`[Updater] ⚡ Cached APK found at ${destinationUri}, skipping re-download!`);
      onProgress?.(1, updateInfo.apkSizeBytes, updateInfo.apkSizeBytes);
      return destinationUri;
    }

    console.log(`[Updater] 📥 Downloading APK from: ${updateInfo.downloadUrl}`);
    const temporaryUri = destinationUri + '.part';
    const expectedTotal = updateInfo.apkSizeBytes > 0 ? updateInfo.apkSizeBytes : 0;
    let lastEmitAt = 0;
    let lastReceived = 0;
    let lastSpeedAt = Date.now();
    let lastSpeedBytes = 0;
    let speedBytesPerSec = 0;
    let stalled = false;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    let task: VideoDownloadTask | undefined;
    let rejectStall: ((err: Error) => void) | undefined;

    const resetStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        stalled = true;
        void task?.cancelAsync().catch(() => {});
        rejectStall?.(new Error('Download stalled. Retry or download from GitHub.'));
      }, this.stallTimeoutMs);
    };

    const emitProgress = (written: number, total: number, force = false) => {
      const denom = total > 0 ? total : expectedTotal;
      if (written > lastReceived) {
        lastReceived = written;
        resetStallTimer();
      }
      if (!onProgress) return;
      const now = Date.now();
      if (!force && now - lastEmitAt < PROGRESS_THROTTLE_MS && (denom <= 0 || written < denom)) return;
      const dt = (now - lastSpeedAt) / 1000;
      if (dt >= 0.4 && written >= lastSpeedBytes) {
        speedBytesPerSec = (written - lastSpeedBytes) / dt;
        lastSpeedAt = now;
        lastSpeedBytes = written;
      }
      lastEmitAt = now;
      const ratio = denom > 0 ? Math.min(1, written / denom) : 0;
      onProgress(ratio, written, denom, speedBytesPerSec);
    };

    // Reuse CineBox's IPv4-first parallel HTTP 206 reader (GitHub release assets support byte ranges & strong ETags),
    // falling back automatically to expo-file-system/legacy if native download is unavailable.
    task = createVideoDownload(
      CineBoxPlayerNative,
      `ota-${updateInfo.version}`,
      updateInfo.downloadUrl,
      temporaryUri,
      UPDATE_HEADERS,
      undefined,
      (_bytes, total, received) => emitProgress(received, total),
      () => {
        const resumable = FileSystem.createDownloadResumable(
          updateInfo.downloadUrl,
          temporaryUri,
          { headers: UPDATE_HEADERS },
          (downloadProgress) => {
            emitProgress(downloadProgress.totalBytesWritten, downloadProgress.totalBytesExpectedToWrite);
          }
        );
        return {
          async downloadAsync() {
            const res = await resumable.downloadAsync();
            if (!res) return undefined;
            return { uri: res.uri, status: res.status, headers: res.headers ?? {} };
          },
          async pauseAsync() {
            const res = await resumable.pauseAsync();
            return { resumeData: res?.resumeData };
          },
          async cancelAsync() {
            if (typeof resumable.cancelAsync === 'function') {
              await resumable.cancelAsync();
            } else {
              await resumable.pauseAsync();
            }
          },
        };
      },
      () => {}
    );
    this.activeTasks.set(updateInfo.version, task);

    try {
      const stallPromise = new Promise<never>((_resolve, reject) => {
        rejectStall = reject;
      });
      resetStallTimer();
      const result = await Promise.race([task.downloadAsync(), stallPromise]);
      if (this.cancelled.has(updateInfo.version)) {
        throw new Error('Download cancelled.');
      }
      if (stalled) {
        throw new Error('Download stalled. Retry or download from GitHub.');
      }
      if (result?.status !== 200 || !(await this.isApkAlreadyDownloaded(updateInfo, temporaryUri))) {
        throw new Error('APK integrity check failed. Please retry the download.');
      }
      emitProgress(updateInfo.apkSizeBytes, updateInfo.apkSizeBytes, true);
      await FileSystem.deleteAsync(destinationUri, { idempotent: true });
      await FileSystem.moveAsync({ from: temporaryUri, to: destinationUri });
      return destinationUri;
    } catch (err) {
      if (this.cancelled.has(updateInfo.version)) {
        throw new Error('Download cancelled.');
      }
      throw err;
    } finally {
      if (stallTimer) clearTimeout(stallTimer);
      this.activeTasks.delete(updateInfo.version);
      this.cancelled.delete(updateInfo.version);
      await FileSystem.deleteAsync(temporaryUri, { idempotent: true });
    }
  }

  /**
   * Dispatches Intent to open the Android Package Installer for the specified version
   */
  async launchInstaller(update: UpdateInfo): Promise<boolean> {
    if (Platform.OS !== 'android') return false;

    const fileUri = this.getApkPath(update.version);
    if (!(await this.isApkAlreadyDownloaded(update))) {
      throw new Error('APK integrity check failed. Download the update again.');
    }

    // Convert file URI to Android content URI using FileProvider
    const contentUri = await FileSystem.getContentUriAsync(fileUri);
    console.log(`[Updater] 🚀 Launching Android Package Installer for: ${contentUri}`);

    // FLAG_GRANT_READ_URI_PERMISSION (1) | FLAG_ACTIVITY_NEW_TASK (268435456)
    const flags = 0x10000001;

    try {
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: contentUri,
        type: 'application/vnd.android.package-archive',
        flags,
      });
      return true;
    } catch (viewErr: any) {
      console.warn('[Updater] VIEW intent failed, trying INSTALL_PACKAGE fallback:', viewErr?.message);
      try {
        await IntentLauncher.startActivityAsync('android.intent.action.INSTALL_PACKAGE', {
          data: contentUri,
          flags,
        });
        return true;
      } catch (fallbackErr: any) {
        console.error('[Updater] Failed to launch installer:', fallbackErr);
        throw fallbackErr;
      }
    }
  }

  /**
   * Opens Android Settings page for "Install unknown apps"
   */
  async openInstallPermissionSettings(): Promise<void> {
    if (Platform.OS !== 'android') return;
    try {
      await IntentLauncher.startActivityAsync(
        'android.settings.MANAGE_UNKNOWN_APP_SOURCES',
        { data: 'package:com.ayushbhagat.cinebox' }
      );
    } catch (e) {
      console.warn('[Updater] Could not open unknown sources settings:', e);
      try {
        await IntentLauncher.startActivityAsync(
          'android.settings.APPLICATION_DETAILS_SETTINGS',
          { data: 'package:com.ayushbhagat.cinebox' }
        );
      } catch (err) {
        console.error('[Updater] Could not open application details:', err);
      }
    }
  }

  /**
   * Downloads and launches Android Package Installer
   */
  async downloadAndInstall(
    updateInfo: UpdateInfo,
    onProgress?: UpdateProgressListener
  ): Promise<boolean> {
    if (Platform.OS !== 'android' || !ADS_ENABLED) return false;

    try {
      await this.downloadApk(updateInfo, onProgress);
      return await this.launchInstaller(updateInfo);
    } catch (err: any) {
      console.error('[Updater] Download & install error:', err);
      Alert.alert(
        'Update Failed',
        `Unable to install update: ${err?.message || 'Unknown error'}. You can download the APK directly from GitHub.`
      );
      return false;
    }
  }
}

export const updaterService = new UpdaterService();
