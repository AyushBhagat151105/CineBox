import { Alert, AppState, Linking, NativeModules, Platform } from 'react-native';
import * as IntentLauncher from 'expo-intent-launcher';
import * as FileSystem from 'expo-file-system/legacy';
import { PreferredPlayer, ProviderId, Release, SkipInterval, SubtitleOption } from '@/types';
import { useAppStore } from '@/store';
import { sanitizeStreamUrl, setPendingPlayerSession } from '@/utils';
import { isBuiltinPlayerAvailable } from '../../modules/cinebox-player/src';
import { adService } from './ads';

const { NativePlayerLauncher } = NativeModules;

export interface VlcPlaybackOptions {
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
  episodeQueue?: { season: number; episode: number }[];
  skipAdGate?: boolean;
  candidates?: Release[];
  allReleases?: Release[];
  forceChooser?: boolean;
  targetPlayer?: PreferredPlayer;
}

class VlcService {
  private appRouter: { push: (href: '/player') => void } | null = null;
  private activeExternalSession: {
    options: VlcPlaybackOptions;
    startedAtMs: number;
    initialResumeSeconds: number;
  } | null = null;
  private appStateSubscription: ReturnType<typeof AppState.addEventListener> | null = null;

  registerRouter(router: { push: (href: '/player') => void }): () => void {
    this.appRouter = router;
    return () => {
      if (this.appRouter === router) {
        this.appRouter = null;
      }
    };
  }

  /**
   * Primary playback entry point:
   * - Routes through RewardedAdModal for online streams (unless VIP or already unlocked via skipAdGate).
   * - Launches built-in 60fps Media3 player when preferredPlayer === 'builtin', or dispatches external player intent.
   */
  async launch(options: VlcPlaybackOptions): Promise<boolean> {
    if (!options.isOffline && !options.skipAdGate) {
      const isUnlocked = await adService.isAdUnlocked();
      if (!isUnlocked) {
        return new Promise<boolean>((resolve) => {
          adService.ensureUnlockedOrPrompt(
            options.title,
            async () => {
              const launched = await this.executeLaunch(options);
              resolve(launched);
            },
            () => resolve(false)
          );
        });
      }
    }

    return this.executeLaunch(options);
  }

  private async executeLaunch(options: VlcPlaybackOptions): Promise<boolean> {
    const streamUrl = sanitizeStreamUrl(options.streamUrl);

    if (!streamUrl) {
      Alert.alert('Error', 'Stream URL is missing or unreachable');
      return false;
    }

    this.clearExternalSidecar();

    const store = useAppStore.getState();
    const targetPlayer = options.targetPlayer || store.preferredPlayer || 'builtin';
    const existingProgress = store.getProgress(options.mediaId, options.season, options.episode);
    const initialResume =
      options.resumeSeconds !== undefined
        ? options.resumeSeconds
        : existingProgress?.positionSeconds || 0;
    const knownDuration = options.durationSeconds || existingProgress?.durationSeconds || 0;

    // 1. Route to built-in 60fps Media3 player when selected and natively compiled
    if (targetPlayer === 'builtin' && !options.forceChooser && isBuiltinPlayerAvailable()) {
      setPendingPlayerSession({
        streamUrl,
        title: options.title,
        mediaId: options.mediaId,
        provider: options.provider,
        releaseName: options.releaseName,
        posterUrl: options.posterUrl,
        backdropUrl: options.backdropUrl,
        season: options.season,
        episode: options.episode,
        resumeSeconds: initialResume,
        durationSeconds: knownDuration,
        headers: options.headers,
        subtitles: options.subtitles,
        isSeekable: options.isSeekable ?? true,
        isOffline: options.isOffline,
        intro: options.intro,
        outro: options.outro,
        malId: options.malId,
        audioType: options.audioType,
        episodeQueue: options.episodeQueue,
        candidates: options.candidates,
        allReleases: options.allReleases,
      });
      if (!this.appRouter) {
        Alert.alert('Playback Unavailable', 'App navigation is still starting. Please try again.');
        return false;
      }
      this.appRouter.push('/player');
      return true;
    }

    // 2. External Player path: preserve existing progress instead of overwriting with 0
    try {
      await store.saveProgress({
        mediaId: options.mediaId,
        title: options.title,
        provider: options.provider,
        posterUrl: options.posterUrl,
        backdropUrl: options.backdropUrl,
        releaseName: options.releaseName,
        season: options.season,
        episode: options.episode,
        positionSeconds: initialResume,
        durationSeconds: knownDuration,
        completed: existingProgress?.completed ?? false,
      });
    } catch (saveErr: any) {
      console.warn('[Player] ⚠️ Could not save watch history:', saveErr?.message);
    }

    // Start AppState sidecar to track elapsed external watch time on return
    this.startExternalSidecar(options, initialResume, knownDuration);

    let launched = false;
    if (Platform.OS === 'android') {
      launched = await this.launchAndroidIntent(streamUrl, {
        ...options,
        resumeSeconds: initialResume,
        targetPlayer: targetPlayer === 'builtin' ? 'ask' : targetPlayer,
      });
    } else if (Platform.OS === 'ios') {
      launched = await this.launchIosPlayer(streamUrl, initialResume);
    } else {
      try {
        await Linking.openURL(streamUrl);
        launched = true;
      } catch (err: any) {
        Alert.alert('Unable to Open Player', err?.message || 'Failed opening media URL');
      }
    }

    if (!launched) {
      this.clearExternalSidecar();
    }
    return launched;
  }

  private startExternalSidecar(
    options: VlcPlaybackOptions,
    initialResumeSeconds: number,
    knownDuration: number
  ) {
    this.clearExternalSidecar();
    if (typeof AppState?.addEventListener !== 'function') return;
    this.activeExternalSession = {
      options: { ...options, durationSeconds: knownDuration },
      startedAtMs: Date.now(),
      initialResumeSeconds,
    };

    let sawBackground = false;
    this.appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        sawBackground = true;
        return;
      }

      if (nextState === 'active' && sawBackground && this.activeExternalSession) {
        const session = this.activeExternalSession;
        this.clearExternalSidecar();

        const elapsedSec = Math.floor((Date.now() - session.startedAtMs) / 1000);
        if (elapsedSec < 5) return;

        const dur = session.options.durationSeconds || 0;
        const rawNextPos = session.initialResumeSeconds + elapsedSec;
        const nextPos = dur > 0 ? Math.min(dur, rawNextPos) : rawNextPos;

        useAppStore
          .getState()
          .saveProgress({
            mediaId: session.options.mediaId,
            provider: session.options.provider,
            title: session.options.title,
            posterUrl: session.options.posterUrl,
            backdropUrl: session.options.backdropUrl,
            releaseName: session.options.releaseName,
            season: session.options.season,
            episode: session.options.episode,
            positionSeconds: nextPos,
            durationSeconds: dur,
            completed: dur > 0 && nextPos / dur >= 0.9,
          })
          .catch(() => {});
      }
    });
  }

  private clearExternalSidecar() {
    this.activeExternalSession = null;
    if (this.appStateSubscription) {
      this.appStateSubscription.remove();
      this.appStateSubscription = null;
    }
  }

  private async launchAndroidIntent(
    streamUrl: string,
    options: VlcPlaybackOptions
  ): Promise<boolean> {
    let cleanUrl = sanitizeStreamUrl(streamUrl);

    if (cleanUrl.startsWith('file://')) {
      try {
        const contentUri = await FileSystem.getContentUriAsync(cleanUrl);
        if (contentUri) {
          cleanUrl = contentUri;
        }
      } catch (e: any) {
        console.warn('[Player] ⚠️ Could not convert file URI to Content URI:', e?.message);
      }
    }

    const storePreferred = useAppStore.getState().preferredPlayer;
    const rawTarget = options.targetPlayer || storePreferred;
    const targetPlayer = rawTarget === 'builtin' ? 'ask' : rawTarget;
    const forceChooser =
      !!options.forceChooser || targetPlayer === 'ask' || targetPlayer === 'chooser';
    const resumeSec = Math.max(0, options.resumeSeconds || 0);
    const subtitleUrl = options.subtitles?.[0]?.url || null;

    if (NativePlayerLauncher) {
      try {
        let handled = false;
        if (typeof NativePlayerLauncher.playVideoWithOptions === 'function') {
          await NativePlayerLauncher.playVideoWithOptions(
            cleanUrl,
            options.title,
            subtitleUrl,
            options.headers || null,
            forceChooser,
            targetPlayer,
            resumeSec
          );
          handled = true;
        } else if (typeof NativePlayerLauncher.playVideoWithTarget === 'function') {
          await NativePlayerLauncher.playVideoWithTarget(
            cleanUrl,
            options.title,
            subtitleUrl,
            options.headers || null,
            forceChooser,
            targetPlayer
          );
          handled = true;
        } else if (typeof NativePlayerLauncher.playVideo === 'function') {
          await NativePlayerLauncher.playVideo(
            cleanUrl,
            options.title,
            subtitleUrl,
            options.headers || null,
            forceChooser
          );
          handled = true;
        }
        if (handled) return true;
      } catch (nativeErr: any) {
        this.clearExternalSidecar();
        console.warn('[Player] ⚠️ NativePlayerLauncher threw error:', nativeErr?.message);
        Alert.alert(
          'No Video Player Found',
          'Please install VLC, MX Player, or Just Player from the Google Play Store.'
        );
        return false;
      }
    }

    const isContentUri = cleanUrl.startsWith('content://');
    const flags = isContentUri ? 0x10000001 : 0x10000000;

    try {
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: cleanUrl,
        type: 'video/*',
        flags,
        extra: {
          title: options.title,
          position: resumeSec * 1000,
          from_start: resumeSec <= 0,
        },
      });
      return true;
    } catch (err: any) {
      this.clearExternalSidecar();
      console.warn('[Player] ⚠️ IntentLauncher failed:', err?.message);
      Alert.alert(
        'Playback Failed',
        'Could not launch a video player. Please ensure VLC or another video player is installed.'
      );
      return false;
    }
  }

  private async launchIosPlayer(streamUrl: string, resumeSeconds = 0): Promise<boolean> {
    const cleanUrl = sanitizeStreamUrl(streamUrl);
    const encodedUrl = encodeURIComponent(cleanUrl);
    const posParam = resumeSeconds > 0 ? `&position=${Math.floor(resumeSeconds)}` : '';

    const vlcCallbackUri = `vlc-x-callback://x-callback-url/stream?url=${encodedUrl}${posParam}`;
    const vlcDirectUri = `vlc://${cleanUrl.replace(/^https?:\/\//, '')}`;
    const outplayerUri = `outplayer://${cleanUrl.replace(/^https?:\/\//, '')}`;
    const infuseUri = `infuse://x-callback-url/play?url=${encodedUrl}`;

    try {
      for (const candidate of [vlcCallbackUri, vlcDirectUri, outplayerUri, infuseUri]) {
        if (await Linking.canOpenURL(candidate)) {
          await Linking.openURL(candidate);
          return true;
        }
      }
    } catch (checkErr) {
      console.warn('[Player] ⚠️ iOS URL scheme probe failed:', checkErr);
    }

    return new Promise((resolve) => {
      Alert.alert(
        'VLC for iOS Recommended',
        'VLC for Mobile (Free on App Store) is recommended for smooth playback with multi-audio & subtitles.',
        [
          {
            text: 'Get VLC (Free)',
            style: 'default',
            onPress: async () => {
              this.clearExternalSidecar();
              try {
                await Linking.openURL('https://apps.apple.com/app/vlc-for-mobile/id650377962');
              } catch {}
              resolve(false);
            },
          },
          {
            text: 'Open in Safari',
            style: 'default',
            onPress: async () => {
              try {
                await Linking.openURL(cleanUrl);
                resolve(true);
              } catch {
                this.clearExternalSidecar();
                resolve(false);
              }
            },
          },
          {
            text: 'Cancel',
            style: 'cancel',
            onPress: () => {
              this.clearExternalSidecar();
              resolve(false);
            },
          },
        ]
      );
    });
  }
}

export const vlcService = new VlcService();
