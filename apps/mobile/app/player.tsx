import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  BackHandler,
  Platform,
  StatusBar,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { NavigationBar } from 'expo-navigation-bar';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import {
  GestureDetector,
  useCompetingGestures,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useTapGesture,
} from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import {
  CineBoxPlayerNative,
  CineBoxPlayerSurface,
  isBuiltinPlayerAvailable,
  type CineBoxPlayerViewMethods,
  type NativeAudioTrack,
  type NativeErrorEvent,
  type NativePlaybackStateEvent,
  type NativeProgressEvent,
  type NativeSubtitleTrack,
  type NativeTracksChangedEvent,
  type ResizeMode,
} from '../modules/cinebox-player/src';
import {
  GestureFeedbackOverlay,
  PlayerHudOverlay,
  TrackSelectorModal,
  type GestureFeedbackOverlayRef,
  type TrackDrawerTab,
} from '@/components/player';
import { timelineTargetMs } from '@cinebox/core/utils/timeline';
import { createPlaybackDeadline } from '@/utils/playbackDeadline';
import { aggregator } from '@cinebox/core/providers';
import { downloaderService, fetchAniSkipTimes, vlcService } from '@/services';
import { useAppStore } from '@/store';
import { ProviderId, Release, SkipInterval } from '@/types';
import {
  cleanDisplayTitle,
  clearPendingPlayerSession,
  findMatchingOfflineDownload,
  getPendingPlayerSession,
  type ActivePlayerSession,
} from '@/utils';

const SEEK_TIMEOUT_MS = 15_000;
const BUFFERING_TIMEOUT_MS = 35_000;
const STARTUP_TIMEOUT_MS = 35_000;
const FAILOVER_TIMEOUT_MS = 25_000;

type PlaybackError = { message: string; isCodecError: boolean };

export default function PlayerScreen() {
  const router = useRouter();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isTV = Platform.isTV;

  const params = useLocalSearchParams<{
    title?: string;
    streamUrl?: string;
    mediaId?: string;
    provider?: ProviderId;
    posterUrl?: string;
    backdropUrl?: string;
    releaseName?: string;
    season?: string;
    episode?: string;
    resumeSeconds?: string;
    durationSeconds?: string;
  }>();

  const skipSeconds = useAppStore((s) => s.skipSeconds) || 10;
  const preferredLanguage = useAppStore((s) => s.preferredLanguage) || 'Hindi';
  const gesturesEnabled = useAppStore((s) => s.gesturesEnabled);
  const autoFailoverEnabled = useAppStore((s) => s.autoFailoverEnabled);
  const saveProgress = useAppStore((s) => s.saveProgress);

  // Initialize session once from pending memory store or route params
  const initialSession = useMemo<ActivePlayerSession | null>(() => {
    const pending = getPendingPlayerSession();
    if (pending) {
      return pending;
    }
    if (!params.streamUrl) return null;
    return {
      streamUrl: params.streamUrl,
      title: cleanDisplayTitle(params.title || 'Video Player'),
      mediaId: params.mediaId || 'unknown',
      provider: (params.provider as ProviderId) || 'hdhub4u',
      posterUrl: params.posterUrl,
      backdropUrl: params.backdropUrl,
      releaseName: params.releaseName,
      season: params.season ? parseInt(params.season, 10) : undefined,
      episode: params.episode ? parseInt(params.episode, 10) : undefined,
      resumeSeconds: params.resumeSeconds ? parseInt(params.resumeSeconds, 10) : 0,
      durationSeconds: params.durationSeconds ? parseInt(params.durationSeconds, 10) : 0,
      isSeekable: true,
    };
  }, []);

  const [session, setSession] = useState<ActivePlayerSession | null>(initialSession);

  const playerRef = useRef<CineBoxPlayerViewMethods | null>(null);

  // 60fps UI-thread SharedValues
  const positionMsSV = useSharedValue(0);
  const durationMsSV = useSharedValue(0);
  const bufferedMsSV = useSharedValue(0);
  const scrubMsSV = useSharedValue(0);
  const isScrubbingSV = useSharedValue(false);
  const hudOpacitySV = useSharedValue(1);
  const resizeModeSV = useSharedValue<ResizeMode>('contain');

  // Coarse UI State (updated only on meaningful changes / 1Hz clock tick when HUD visible)
  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(true);
  const [isSeekable, setIsSeekable] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [isInPipMode, setIsInPipMode] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const [resizeMode, setResizeMode] = useState<ResizeMode>('contain');
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [audioTracks, setAudioTracks] = useState<NativeAudioTrack[]>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<NativeSubtitleTrack[]>([]);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [drawerTab, setDrawerTab] = useState<TrackDrawerTab>('audio');
  const [switchingRelease, setSwitchingRelease] = useState<string | null>(null);
  const [displayPositionSec, setDisplayPositionSec] = useState(initialSession?.resumeSeconds || 0);
  const [displayDurationSec, setDisplayDurationSec] = useState(initialSession?.durationSeconds || 0);
  const [errorState, setErrorState] = useState<PlaybackError | null>(null);
  const [upNextSecondsLeft, setUpNextSecondsLeft] = useState<number | null>(null);
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [skipIntervals, setSkipIntervals] = useState<{ intro?: SkipInterval; outro?: SkipInterval }>({
    intro: initialSession?.intro,
    outro: initialSession?.outro,
  });
  const [activeSkip, setActiveSkip] = useState<{ kind: 'intro' | 'outro'; end: number } | null>(null);

  // Mutable tracking refs (no re-renders)
  const latestPosMsRef = useRef((initialSession?.resumeSeconds || 0) * 1000);
  const latestDurMsRef = useRef((initialSession?.durationSeconds || 0) * 1000);
  const lastDisplaySecRef = useRef(-1);
  const lastDisplayDurSecRef = useRef(initialSession?.durationSeconds || 0);
  const lastSaveTimeRef = useRef(0);
  const attemptedCandidatesRef = useRef(new Set<Release>());
  const [playbackDeadline] = useState(createPlaybackDeadline);
  const pendingSeekRef = useRef<{ targetMs: number; buffered: boolean; wasPlaying: boolean } | null>(null);
  const acceptsPlaybackEventsRef = useRef(false);
  const playbackStatusRef = useRef<NativePlaybackStateEvent['status']>('idle');
  const playingRef = useRef(false);
  const handlePlaybackFailureRef = useRef<(error: PlaybackError) => void>(() => {});
  const failoverAttemptsRef = useRef(0);
  const triedUrlsRef = useRef<Set<string>>(new Set());
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackRef = useRef<GestureFeedbackOverlayRef | null>(null);
  const resolveAbortRef = useRef<AbortController | null>(null);
  const isInPipRef = useRef(false);
  const enteringPipRef = useRef(false);
  const enteringPipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hudVisibleRef = useRef(hudVisible);
  hudVisibleRef.current = hudVisible;
  const drawerVisibleRef = useRef(drawerVisible);
  drawerVisibleRef.current = drawerVisible;
  const resizeModeRef = useRef<ResizeMode>(resizeMode);
  resizeModeRef.current = resizeMode;
  const skipSecondsRef = useRef(skipSeconds);
  skipSecondsRef.current = skipSeconds;
  const isSeekableRef = useRef(false);
  const upNextDismissedRef = useRef(false);
  upNextDismissedRef.current = upNextDismissed;
  const upNextSecondsLeftRef = useRef<number | null>(null);
  upNextSecondsLeftRef.current = upNextSecondsLeft;
  const skipIntervalsRef = useRef(skipIntervals);
  skipIntervalsRef.current = skipIntervals;
  const activeSkipKeyRef = useRef('');
  const sessionRef = useRef(session);
  sessionRef.current = session;

  // Brightness / Volume gesture baseline refs
  const verticalBaseValueRef = useRef(0.5);
  const lastVerticalApplyRef = useRef(0);
  const lastVerticalFeedbackPctRef = useRef(-1);

  // Next Episode discovery (supports preloaded allReleases and lazy anime episodeQueue across arcs)
  const nextEpisodeRelease = useMemo(() => {
    if (!session || session.season === undefined || session.episode === undefined) return null;
    const targetEp = session.episode + 1;
    const pool = (session.allReleases || []).filter(
      (r) => r.season === session.season && r.episode === targetEp
    );
    return pool.length > 0 ? pool : null;
  }, [session]);

  const nextQueuedEpisode = useMemo(() => {
    if (nextEpisodeRelease || !session?.episodeQueue?.length || session.episode === undefined) {
      return null;
    }
    const idx = session.episodeQueue.findIndex(
      (entry) =>
        entry.episode === session.episode &&
        (session.season === undefined || entry.season === session.season)
    );
    if (idx === -1 || idx + 1 >= session.episodeQueue.length) return null;
    return session.episodeQueue[idx + 1];
  }, [nextEpisodeRelease, session]);

  const hasNextEpisode = Boolean(nextEpisodeRelease || nextQueuedEpisode);
  const nextEpisodeInfo = nextEpisodeRelease
    ? { season: session?.season ?? 1, episode: (session?.episode || 0) + 1 }
    : nextQueuedEpisode;

  const flushWatchProgress = useCallback(
    (forceCompleted = false) => {
      const s = sessionRef.current;
      if (!s) return;
      const posSec = Math.floor(latestPosMsRef.current / 1000);
      const durSec = Math.floor(latestDurMsRef.current / 1000);
      if (posSec <= 0 && !forceCompleted) return;

      lastSaveTimeRef.current = Date.now();
      saveProgress({
        mediaId: s.mediaId,
        provider: s.provider,
        title: s.title,
        posterUrl: s.posterUrl,
        backdropUrl: s.backdropUrl,
        releaseName: s.releaseName,
        season: s.season,
        episode: s.episode,
        positionSeconds: posSec,
        durationSeconds: durSec,
        completed:
          forceCompleted || (durSec > 0 && posSec / durSec >= 0.9),
      }).catch(() => {});
    },
    [saveProgress]
  );

  // Fallback immediately if native Media3 view is unavailable (Expo Go / Web / iOS)
  useEffect(() => {
    clearPendingPlayerSession();
    if (!session) {
      router.back();
      return;
    }
    if (!isBuiltinPlayerAvailable()) {
      vlcService
        .launch({
          streamUrl: session.streamUrl,
          title: session.title,
          mediaId: session.mediaId,
          provider: session.provider,
          posterUrl: session.posterUrl,
          backdropUrl: session.backdropUrl,
          releaseName: session.releaseName,
          season: session.season,
          episode: session.episode,
          resumeSeconds: session.resumeSeconds,
          headers: session.headers,
          skipAdGate: true,
        })
        .finally(() => {
          router.back();
        });
    }
  }, []);

  const flushWatchProgressRef = useRef(flushWatchProgress);
  flushWatchProgressRef.current = flushWatchProgress;

  // Orientation, Immersive Nav Bar, KeepScreenOn, and PiP setup (runs once per mount)
  useEffect(() => {
    if (!isBuiltinPlayerAvailable()) return;

    let mounted = true;
    CineBoxPlayerNative?.setKeepScreenOn(true);
    CineBoxPlayerNative?.setPlayerActiveForPip(true, 16, 9, skipSecondsRef.current);
    CineBoxPlayerNative?.isPictureInPictureSupported().then((ok) => {
      if (mounted) setPipSupported(ok);
    });

    if (Platform.OS === 'android' && !isTV) {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
      try {
        NavigationBar.setHidden(true);
      } catch {}
    }

    return () => {
      mounted = false;
      if (enteringPipTimerRef.current) clearTimeout(enteringPipTimerRef.current);
      resolveAbortRef.current?.abort();
      resolveAbortRef.current = null;
      acceptsPlaybackEventsRef.current = false;
      playbackDeadline.finish();
      flushWatchProgressRef.current();
      playerRef.current?.pause().catch(() => {});
      playerRef.current?.releasePlayer().catch(() => {});
      CineBoxPlayerNative?.setPlayerActiveForPip(false);
      CineBoxPlayerNative?.setKeepScreenOn(false);
      CineBoxPlayerNative?.setWindowBrightness(-1);
      if (Platform.OS === 'android' && !isTV) {
        try {
          NavigationBar.setHidden(false);
        } catch {}
        ScreenOrientation.unlockAsync().catch(() => {});
      }
    };
  }, [isTV, playbackDeadline]);

  useEffect(() => {
    if (!isBuiltinPlayerAvailable()) return;
    CineBoxPlayerNative?.setPlayerActiveForPip(true, 16, 9, skipSeconds);
  }, [skipSeconds]);

  // Fetch AniSkip OP/ED timestamps when missing (covers Hindi MKVs and MegaPlay gaps)
  useEffect(() => {
    if (!session || (session.intro && session.outro) || !session.malId || !session.episode) return;
    let active = true;
    const malId = session.malId;
    const ep = session.episode;
    fetchAniSkipTimes(malId, ep, session.durationSeconds || 0).then((found) => {
      if (!active || (!found.intro && !found.outro)) return;
      setSkipIntervals((prev) => ({
        intro: prev.intro ?? found.intro,
        outro: prev.outro ?? found.outro,
      }));
    });
    return () => {
      active = false;
    };
  }, [session?.malId, session?.episode, session?.intro, session?.outro, session?.durationSeconds]);

  // Load current session into Media3 view (retries briefly until Fabric view ref & nativeTag mount)
  useEffect(() => {
    if (!session || !isBuiltinPlayerAvailable()) return;
    setErrorState(null);
    setIsBuffering(true);
    isSeekableRef.current = false;
    setIsSeekable(false);
    pendingSeekRef.current = null;
    acceptsPlaybackEventsRef.current = false;
    playbackStatusRef.current = 'idle';
    playingRef.current = false;
    setUpNextSecondsLeft(null);
    setUpNextDismissed(false);
    setActiveSkip(null);
    activeSkipKeyRef.current = '';
    setSkipIntervals({ intro: session.intro, outro: session.outro });
    triedUrlsRef.current.add(session.streamUrl);

    const resumeMs = session.isSeekable === false ? 0 : Math.max(0, (session.resumeSeconds || 0) * 1000);
    latestPosMsRef.current = resumeMs;
    latestDurMsRef.current = Math.max(0, (session.durationSeconds || 0) * 1000);
    positionMsSV.value = resumeMs;
    durationMsSV.value = latestDurMsRef.current;

    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const invokeLoad = () => {
      if (cancelled) return;
      const view = playerRef.current as (CineBoxPlayerViewMethods & { nativeTag?: number | null }) | null;
      if (!view || typeof view.loadSource !== 'function' || view.nativeTag == null) {
        if (attempts < 25) {
          attempts += 1;
          timer = setTimeout(invokeLoad, 32);
        } else {
          console.error('[CineBoxPlayer] ❌ Native surface ref did not attach in time');
          setIsBuffering(false);
          setErrorState({
            message: 'Native video surface failed to initialize. Try External Player.',
            isCodecError: false,
          });
        }
        return;
      }

      console.log(
        `[CineBoxPlayer] ▶ Loading source (seekable=${session.isSeekable !== false}, resume=${Math.round(resumeMs / 1000)}s): ${session.streamUrl.slice(0, 80)}...`
      );
      acceptsPlaybackEventsRef.current = true;
      const command = playbackDeadline.start(STARTUP_TIMEOUT_MS, () => {
        if (sessionRef.current !== session) return;
        handlePlaybackFailureRef.current({ message: 'Playback took too long to start', isCodecError: false });
      });
      view
        .loadSource(
          session.streamUrl,
          session.headers || null,
          resumeMs,
          session.subtitles || null,
          preferredLanguage,
          session.isSeekable !== false
        )
        .catch((err: unknown) => {
          if (cancelled || sessionRef.current !== session || !playbackDeadline.finish(command)) return;
          handlePlaybackFailureRef.current({
            message: err instanceof Error ? err.message : 'Could not start video playback',
            isCodecError: false,
          });
        });
    };

    timer = setTimeout(invokeLoad, 16);

    return () => {
      cancelled = true;
      acceptsPlaybackEventsRef.current = false;
      playbackDeadline.finish();
      if (timer) clearTimeout(timer);
    };
  }, [session, playbackDeadline]);

  const timelinePreview = useRef<number | null>(null);
  const [previewMs, setPreviewMs] = useState<number | null>(null);
  const cancelPreview = useCallback(() => {
    if (timelinePreview.current === null) return;
    timelinePreview.current = null;
    setPreviewMs(null);
    isScrubbingSV.set(false);
    positionMsSV.set(latestPosMsRef.current);
  }, [isScrubbingSV, positionMsSV]);

  useEffect(() => cancelPreview(), [session?.streamUrl, cancelPreview]);

  const syncDisplayClock = useCallback(() => {
    const posSec = Math.floor(latestPosMsRef.current / 1000);
    const durSec = Math.floor(latestDurMsRef.current / 1000);
    if (posSec !== lastDisplaySecRef.current) {
      lastDisplaySecRef.current = posSec;
      setDisplayPositionSec(posSec);
    }
    if (durSec > 0 && durSec !== lastDisplayDurSecRef.current) {
      lastDisplayDurSecRef.current = durSec;
      setDisplayDurationSec(durSec);
    }
  }, []);

  // HUD Auto-Hide timer
  const resetHudTimer = useCallback(
    (forceShow = false) => {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      if (forceShow) {
        hudVisibleRef.current = true;
        syncDisplayClock();
        setHudVisible(true);
        hudOpacitySV.value = withTiming(1, { duration: 180 });
      }
      if (isPlaying && !drawerVisible) {
        hudTimerRef.current = setTimeout(() => {
          if (timelinePreview.current !== null) return;
          hudVisibleRef.current = false;
          setHudVisible(false);
          hudOpacitySV.value = withTiming(0, { duration: 220 });
        }, 4000);
      }
    },
    [isPlaying, drawerVisible, hudOpacitySV, syncDisplayClock]
  );

  useEffect(() => {
    resetHudTimer(false);
    return () => {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    };
  }, [isPlaying, drawerVisible, resetHudTimer]);

  const showFeedback = useCallback((fb: { type: 'brightness' | 'volume' | 'seek_back' | 'seek_forward'; label: string }) => {
    feedbackRef.current?.show(fb);
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      playerRef.current?.pause();
      CineBoxPlayerNative?.setKeepScreenOn(false);
      flushWatchProgress();
    } else {
      playerRef.current?.play();
      CineBoxPlayerNative?.setKeepScreenOn(true);
    }
  }, [isPlaying, flushWatchProgress]);

  const handleSeekCommit = useCallback(
    (targetMs: number) => {
      const view = playerRef.current;
      if (!view || !isSeekableRef.current || !acceptsPlaybackEventsRef.current || resolveAbortRef.current) {
        positionMsSV.set(latestPosMsRef.current);
        return false;
      }
      const dur = latestDurMsRef.current;
      const clamped = dur > 0 ? Math.max(0, Math.min(dur, targetMs)) : Math.max(0, targetMs);
      pendingSeekRef.current = { targetMs: clamped, buffered: false, wasPlaying: playingRef.current };
      positionMsSV.set(clamped);
      setDisplayPositionSec(Math.floor(clamped / 1000));
      const command = playbackDeadline.start(SEEK_TIMEOUT_MS, () => {
        handlePlaybackFailureRef.current({ message: 'Seeking took too long', isCodecError: false });
      });
      view.seekTo(clamped).catch((err: unknown) => {
        if (!playbackDeadline.finish(command)) return;
        handlePlaybackFailureRef.current({
          message: err instanceof Error ? err.message : 'Could not seek in this stream',
          isCodecError: false,
        });
      });
      return true;
    },
    [playbackDeadline, positionMsSV]
  );

  const handleSeekRelative = useCallback(
    (deltaSec: number) => {
      const targetMs = (pendingSeekRef.current?.targetMs ?? latestPosMsRef.current) + deltaSec * 1000;
      if (!handleSeekCommit(targetMs)) return;
      showFeedback({
        type: deltaSec < 0 ? 'seek_back' : 'seek_forward',
        label: deltaSec < 0 ? `-${Math.abs(deltaSec)}s` : `+${deltaSec}s`,
      });
    },
    [handleSeekCommit, showFeedback]
  );

  const handleTogglePlayRef = useRef(handleTogglePlay);
  handleTogglePlayRef.current = handleTogglePlay;
  const handleSeekRelativeRef = useRef(handleSeekRelative);
  handleSeekRelativeRef.current = handleSeekRelative;
  const resetHudTimerRef = useRef(resetHudTimer);
  resetHudTimerRef.current = resetHudTimer;
  const cancelPreviewRef = useRef(cancelPreview);
  cancelPreviewRef.current = cancelPreview;

  const stopAndReleasePlayer = useCallback(() => {
    acceptsPlaybackEventsRef.current = false;
    playbackDeadline.finish();
    resolveAbortRef.current?.abort();
    resolveAbortRef.current = null;
    playerRef.current?.pause().catch(() => {});
    playerRef.current?.releasePlayer().catch(() => {});
    CineBoxPlayerNative?.setKeepScreenOn(false);
    CineBoxPlayerNative?.setPlayerActiveForPip(false);
    flushWatchProgressRef.current();
  }, [playbackDeadline]);

  // Listen to PiP & hardware media keys + AppState lifecycle once per mount
  useEffect(() => {
    if (!CineBoxPlayerNative?.addListener) return;

    const pipSub = CineBoxPlayerNative.addListener('onPipModeChanged', (e) => {
      const inPip = Boolean(e?.isInPictureInPicture);
      isInPipRef.current = inPip;
      enteringPipRef.current = false;
      if (enteringPipTimerRef.current) {
        clearTimeout(enteringPipTimerRef.current);
        enteringPipTimerRef.current = null;
      }
      setIsInPipMode(inPip);
      if (inPip) {
        setDrawerVisible(false);
        hudVisibleRef.current = false;
        setHudVisible(false);
        hudOpacitySV.value = 0;
      } else {
        resetHudTimerRef.current(true);
      }
    });

    const pipActionSub = CineBoxPlayerNative.addListener('onPipAction', (e) => {
      const action = e?.action;
      if (action === 'toggle_play') handleTogglePlayRef.current();
      else if (action === 'rewind') handleSeekRelativeRef.current(-skipSecondsRef.current);
      else if (action === 'forward') handleSeekRelativeRef.current(skipSecondsRef.current);
    });

    const mediaKeySub = CineBoxPlayerNative.addListener('onMediaKey', (e) => {
      const action = e?.action;
      if (action === 'timeline_left' || action === 'timeline_right') {
        if (!isSeekableRef.current || latestDurMsRef.current <= 0) return;
        const target = timelineTargetMs(timelinePreview.current ?? latestPosMsRef.current,
          latestDurMsRef.current, action === 'timeline_left' ? -1 : 1, e.repeatCount);
        timelinePreview.current = target;
        scrubMsSV.value = target;
        isScrubbingSV.value = true;
        setPreviewMs(target);
        resetHudTimerRef.current(true);
        return;
      }
      if (action === 'play_pause') handleTogglePlayRef.current();
      else if (action === 'play') playerRef.current?.play();
      else if (action === 'pause') playerRef.current?.pause();
      else if (action === 'rewind') handleSeekRelativeRef.current(-skipSecondsRef.current);
      else if (action === 'forward') handleSeekRelativeRef.current(skipSecondsRef.current);
      resetHudTimerRef.current(true);
    });

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        flushWatchProgressRef.current();
        if (!isInPipRef.current && !enteringPipRef.current) {
          playerRef.current?.pause().catch(() => {});
        }
      } else if (nextState === 'active') {
        enteringPipRef.current = false;
      }
    });

    return () => {
      pipSub.remove();
      pipActionSub.remove();
      mediaKeySub.remove();
      appSub.remove();
    };
  }, [hudOpacitySV, isScrubbingSV, scrubMsSV]);

  // Android Hardware Back handler (deps stabilized via refs)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (drawerVisibleRef.current) {
        setDrawerVisible(false);
        return true;
      }
      if (timelinePreview.current !== null) {
        cancelPreviewRef.current();
        resetHudTimerRef.current(true);
        return true;
      }
      if (isTV && hudVisibleRef.current) {
        hudVisibleRef.current = false;
        setHudVisible(false);
        hudOpacitySV.value = withTiming(0, { duration: 180 });
        return true;
      }
      stopAndReleasePlayer();
      return false;
    });
    return () => sub.remove();
  }, [isTV, hudOpacitySV, stopAndReleasePlayer]);

  // Next Episode playback (preloaded series or lazy-loaded anime episodeQueue)
  const handlePlayNextEpisode = useCallback(async () => {
    if (!session || (!nextEpisodeRelease && !nextQueuedEpisode)) return;
    const targetSeason = nextEpisodeRelease ? session.season : nextQueuedEpisode!.season;
    const nextEpNum = nextEpisodeRelease ? (session.episode || 0) + 1 : nextQueuedEpisode!.episode;
    setUpNextSecondsLeft(null);
    setIsBuffering(true);
    flushWatchProgress(true);
    playbackDeadline.finish();
    acceptsPlaybackEventsRef.current = false;
    resolveAbortRef.current?.abort();
    const controller = new AbortController();
    resolveAbortRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), FAILOVER_TIMEOUT_MS);

    try {
      let candidates = nextEpisodeRelease || [];
      if (candidates.length === 0 && nextQueuedEpisode) {
        const fetched = await aggregator.getAllReleases(
          [{ provider: session.provider, id: session.mediaId }],
          nextQueuedEpisode.season,
          nextQueuedEpisode.episode
        );
        if (controller.signal.aborted) return;
        const preferred = session.audioType;
        candidates = preferred
          ? [...fetched].sort(
              (a, b) => Number(b.audioType === preferred) - Number(a.audioType === preferred)
            )
          : fetched;
        if (candidates.length === 0) {
          throw new Error(`No streams available for Episode ${nextEpNum}`);
        }
      }

      const currentDownloads = useAppStore.getState().downloads;
      const offline = findMatchingOfflineDownload(currentDownloads, {
        mediaId: session.mediaId,
        title: session.title,
        mediaType: 'series',
        season: targetSeason,
        episode: nextEpNum,
      });

      if (offline) {
        const uri = await downloaderService.resolveOfflinePlayableUri(offline.fileUri);
        if (controller.signal.aborted) throw new Error('Episode took too long to resolve');
        if (uri) {
          failoverAttemptsRef.current = 0;
          attemptedCandidatesRef.current.clear();
          triedUrlsRef.current.clear();
          setSession({
            ...session,
            streamUrl: uri,
            season: targetSeason,
            episode: nextEpNum,
            releaseName: offline.releaseName,
            resumeSeconds: 0,
            isOffline: true,
            isSeekable: true,
            candidates,
          });
          return;
        }
      }

      const source = await aggregator.resolveWithFallback(candidates, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const chosen = candidates.find((r) => (r.releaseName || r.filename) === source.title || r.filename === source.title) || candidates[0];
      failoverAttemptsRef.current = 0;
      attemptedCandidatesRef.current.clear();
      triedUrlsRef.current.clear();
      setSession({
        ...session,
        streamUrl: source.url,
        headers: source.headers,
        subtitles: source.subtitles,
        season: targetSeason,
        episode: nextEpNum,
        releaseName: source.title || chosen?.releaseName || chosen?.filename,
        resumeSeconds: 0,
        isOffline: false,
        isSeekable: source.isSeekable ?? true,
        intro: source.intro,
        outro: source.outro,
        malId: source.malId ?? session.malId,
        audioType: chosen?.audioType ?? session.audioType,
        candidates,
      });
    } catch (error) {
      if (resolveAbortRef.current !== controller) return;
      setErrorState({
        message: controller.signal.aborted ? 'Episode took too long to resolve'
          : error instanceof Error ? error.message : `Failed loading Episode ${nextEpNum}`,
        isCodecError: false,
      });
    } finally {
      clearTimeout(timeout);
      if (resolveAbortRef.current === controller) {
        resolveAbortRef.current = null;
        setIsBuffering(false);
      }
    }
  }, [nextEpisodeRelease, nextQueuedEpisode, session, flushWatchProgress, playbackDeadline]);

  // Up Next countdown ticker
  useEffect(() => {
    if (upNextSecondsLeft === null) return;
    if (upNextSecondsLeft <= 0) {
      handlePlayNextEpisode();
      return;
    }
    const t = setTimeout(() => {
      setUpNextSecondsLeft((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearTimeout(t);
  }, [upNextSecondsLeft, handlePlayNextEpisode]);

  // Native player event handlers
  const handleProgress = useCallback(
    (e: { nativeEvent: NativeProgressEvent }) => {
      if (!acceptsPlaybackEventsRef.current || resolveAbortRef.current) return;
      const { positionMs, durationMs, bufferedMs, isPlaying: playing, isSeekable } = e.nativeEvent;
      const seekOk = isSeekable && sessionRef.current?.isSeekable !== false;
      const pendingSeek = pendingSeekRef.current;
      if (pendingSeek) {
        if (
          playbackStatusRef.current !== 'ready' ||
          (pendingSeek.wasPlaying && !playing) ||
          Math.abs(positionMs - pendingSeek.targetMs) > 2000
        ) return;
        latestPosMsRef.current = positionMs;
        pendingSeekRef.current = null;
        playbackDeadline.finish();
        setIsBuffering(false);
      }
      if (playing) latestPosMsRef.current = positionMs;
      if (durationMs > 0) latestDurMsRef.current = durationMs;

      if (!isScrubbingSV.value) {
        positionMsSV.value = positionMs;
      }
      if (durationMs > 0) durationMsSV.value = durationMs;
      bufferedMsSV.value = bufferedMs;

      const posSec = Math.floor(positionMs / 1000);
      const durSec = Math.floor((durationMs || latestDurMsRef.current) / 1000);
      if (hudVisibleRef.current) {
        if (posSec !== lastDisplaySecRef.current) {
          lastDisplaySecRef.current = posSec;
          setDisplayPositionSec(posSec);
        }
        if (durSec > 0 && durSec !== lastDisplayDurSecRef.current) {
          lastDisplayDurSecRef.current = durSec;
          setDisplayDurationSec(durSec);
        }
      }

      if (playing && seekOk !== isSeekableRef.current) {
        isSeekableRef.current = seekOk;
        setIsSeekable(seekOk);
      }

      const { intro, outro } = skipIntervalsRef.current;
      let nextSkip: { kind: 'intro' | 'outro'; end: number } | null = null;
      if (intro && posSec >= intro.start && posSec < intro.end - 1) {
        nextSkip = { kind: 'intro', end: intro.end };
      } else if (outro && posSec >= outro.start && posSec < outro.end - 1) {
        nextSkip = { kind: 'outro', end: outro.end };
      }
      const nextSkipKey = nextSkip ? `${nextSkip.kind}:${Math.round(nextSkip.end)}` : '';
      if (nextSkipKey !== activeSkipKeyRef.current) {
        activeSkipKeyRef.current = nextSkipKey;
        setActiveSkip(nextSkip);
      }

      // Throttled progress persistence every 10 seconds
      if (playing && Date.now() - lastSaveTimeRef.current >= 10000) {
        flushWatchProgressRef.current();
      }

      // Trigger Up Next near completion (>= 92%)
      if (
        playing &&
        hasNextEpisode &&
        !upNextDismissedRef.current &&
        upNextSecondsLeftRef.current === null &&
        durSec > 60 &&
        posSec / durSec >= 0.92
      ) {
        setUpNextSecondsLeft(8);
      }
    },
    [isScrubbingSV, positionMsSV, durationMsSV, bufferedMsSV, hasNextEpisode, playbackDeadline]
  );

  const handlePlaybackStateChanged = useCallback(
    (e: { nativeEvent: NativePlaybackStateEvent }) => {
      if (!acceptsPlaybackEventsRef.current || resolveAbortRef.current) return;
      const { status, isPlaying: playing, isSeekable, durationMs, positionMs } = e.nativeEvent;
      const seekOk = isSeekable && sessionRef.current?.isSeekable !== false;
      const ready = status === 'ready' || status === 'ended';
      const pendingSeek = pendingSeekRef.current;
      if (status === 'buffering' && pendingSeek) pendingSeek.buffered = true;
      if (
        status === 'ready' &&
        pendingSeek &&
        !pendingSeek.buffered &&
        Math.abs(positionMs - pendingSeek.targetMs) > 2000
      ) {
        return;
      }

      playbackStatusRef.current = status;
      playingRef.current = playing;
      setIsPlaying(playing);
      if (ready) {
        playbackDeadline.finish();
        pendingSeekRef.current = null;
        setIsBuffering(false);
      } else if (status === 'buffering') {
        setIsBuffering(true);
        playbackDeadline.startIfIdle(BUFFERING_TIMEOUT_MS, () => {
          handlePlaybackFailureRef.current({ message: 'Playback took too long to resume', isCodecError: false });
        });
      }

      if (ready && seekOk !== isSeekableRef.current) {
        isSeekableRef.current = seekOk;
        setIsSeekable(seekOk);
      }
      if (durationMs > 0) {
        latestDurMsRef.current = durationMs;
        durationMsSV.value = durationMs;
        const durSec = Math.floor(durationMs / 1000);
        if (hudVisibleRef.current && durSec !== lastDisplayDurSecRef.current) {
          lastDisplayDurSecRef.current = durSec;
          setDisplayDurationSec(durSec);
        }
      }
      if (ready && positionMs >= 0) {
        latestPosMsRef.current = positionMs;
        if (!isScrubbingSV.get()) positionMsSV.set(positionMs);
      }
      CineBoxPlayerNative?.setKeepScreenOn(playing);

      if (status === 'ended') {
        flushWatchProgressRef.current(true);
        if (nextEpisodeRelease && !upNextDismissedRef.current && upNextSecondsLeftRef.current === null) {
          setUpNextSecondsLeft(6);
        }
      }
    },
    [durationMsSV, positionMsSV, isScrubbingSV, nextEpisodeRelease, playbackDeadline]
  );

  const handleTracksChanged = useCallback((e: { nativeEvent: NativeTracksChangedEvent }) => {
    setAudioTracks(e.nativeEvent.audioTracks || []);
    setSubtitleTracks(e.nativeEvent.subtitleTracks || []);
  }, []);

  const handleOpenExternalPlayer = useCallback(async () => {
    if (!session) return;
    const resumeSec = Math.floor(latestPosMsRef.current / 1000);
    stopAndReleasePlayer();
    await vlcService.launch({
      streamUrl: session.streamUrl,
      title: session.title,
      mediaId: session.mediaId,
      provider: session.provider,
      posterUrl: session.posterUrl,
      backdropUrl: session.backdropUrl,
      releaseName: session.releaseName,
      season: session.season,
      episode: session.episode,
      resumeSeconds: resumeSec,
      headers: session.headers,
      targetPlayer: 'ask',
      skipAdGate: true,
    });
    router.back();
  }, [session, stopAndReleasePlayer, router]);

  const trySwitchNextCandidate = useCallback(async (
    isCodecError: boolean,
    targetMs = latestPosMsRef.current
  ): Promise<boolean> => {
    if (resolveAbortRef.current) return true;
    const current = sessionRef.current;
    if (!current || current.isOffline) return false;

    const remaining = (current.candidates || []).filter(
      (candidate) => !attemptedCandidatesRef.current.has(candidate)
    );
    if (!remaining.length) return false;
    if (isCodecError || /\b(?:2160p|4k|remux|dv|dovi)\b/i.test(current.releaseName || '')) {
      remaining.sort((a, b) => Number(b.resolution === 1080) - Number(a.resolution === 1080));
    }

    const controller = new AbortController();
    resolveAbortRef.current = controller;
    failoverAttemptsRef.current += 1;
    setErrorState(null);
    setIsBuffering(true);
    const timeout = setTimeout(() => controller.abort(), FAILOVER_TIMEOUT_MS);
    const isCurrent = () => resolveAbortRef.current === controller && sessionRef.current === current;
    try {
      const source = await aggregator.resolveWithFallback(remaining.slice(0, 5), {
        signal: controller.signal,
        excludeUrls: triedUrlsRef.current,
        onStatus: ({ release }) => {
          if (isCurrent()) attemptedCandidatesRef.current.add(release);
        },
      });
      if (!isCurrent()) return true;
      if (controller.signal.aborted) return false;

      triedUrlsRef.current.add(source.url);
      setSession({
        ...current,
        streamUrl: source.url,
        headers: source.headers,
        releaseName: source.title || current.releaseName,
        resumeSeconds: Math.floor(targetMs / 1000),
        isSeekable: source.isSeekable ?? true,
      });
      return true;
    } catch (error) {
      if (!isCurrent()) return true;
      if (!controller.signal.aborted) console.warn('[CineBoxPlayer] Stream failover failed', error);
      return false;
    } finally {
      clearTimeout(timeout);
      if (resolveAbortRef.current === controller) resolveAbortRef.current = null;
    }
  }, []);

  const handlePlaybackFailure = useCallback(async (error: PlaybackError) => {
    if (!acceptsPlaybackEventsRef.current || resolveAbortRef.current) return;

    acceptsPlaybackEventsRef.current = false;
    playbackDeadline.finish();
    const targetMs = pendingSeekRef.current?.targetMs ?? latestPosMsRef.current;
    pendingSeekRef.current = null;
    positionMsSV.set(latestPosMsRef.current);
    setDisplayPositionSec(Math.floor(latestPosMsRef.current / 1000));
    isSeekableRef.current = false;
    setIsSeekable(false);
    setIsPlaying(false);
    playerRef.current?.releasePlayer().catch(() => {});
    CineBoxPlayerNative?.setKeepScreenOn(false);

    if (autoFailoverEnabled && failoverAttemptsRef.current < 3) {
      if (await trySwitchNextCandidate(error.isCodecError, targetMs)) return;
    }

    setIsBuffering(false);
    setErrorState(error);
  }, [autoFailoverEnabled, playbackDeadline, positionMsSV, trySwitchNextCandidate]);
  useEffect(() => {
    handlePlaybackFailureRef.current = handlePlaybackFailure;
  }, [handlePlaybackFailure]);

  const handleNativeError = useCallback((e: { nativeEvent: NativeErrorEvent }) => {
    const { code, message, isCodecError } = e.nativeEvent;
    console.error(`[CineBoxPlayer] Native error [${code}]: ${message}`);
    void handlePlaybackFailure({ message: message || 'Unable to play this video stream', isCodecError });
  }, [handlePlaybackFailure]);

  // Switch mirror manually from drawer
  const handleSelectRelease = useCallback(
    async (rel: Release) => {
      if (!session) return;
      setSwitchingRelease(rel.filename);
      resolveAbortRef.current?.abort();
      const controller = new AbortController();
      resolveAbortRef.current = controller;
      const timeout = setTimeout(() => controller.abort(), FAILOVER_TIMEOUT_MS);
      try {
        const source = await aggregator.resolveWithFallback([rel], {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const resumeSec = Math.floor(latestPosMsRef.current / 1000);
        failoverAttemptsRef.current = 0;
        attemptedCandidatesRef.current.clear();
        triedUrlsRef.current.clear();
        acceptsPlaybackEventsRef.current = false;
        setDrawerVisible(false);
        setSession({
          ...session,
          streamUrl: source.url,
          headers: source.headers,
          releaseName: rel.releaseName || rel.filename,
          resumeSeconds: resumeSec,
          isOffline: false,
          isSeekable: source.isSeekable ?? true,
        });
      } catch (error) {
        if (resolveAbortRef.current !== controller) return;
        setDrawerVisible(false);
        setIsBuffering(false);
        setErrorState({
          message: controller.signal.aborted ? 'Mirror took too long to resolve'
            : error instanceof Error ? error.message : 'Failed switching mirror',
          isCodecError: false,
        });
      } finally {
        clearTimeout(timeout);
        if (resolveAbortRef.current === controller) {
          resolveAbortRef.current = null;
          setSwitchingRelease(null);
        }
      }
    },
    [session]
  );

  // Touch Gesture Helpers (called via scheduleOnRN)
  const beginVerticalGesture = useCallback(async (mode: 'brightness' | 'volume') => {
    lastVerticalFeedbackPctRef.current = -1;
    if (mode === 'brightness') {
      const cur = (await CineBoxPlayerNative?.getWindowBrightness()) ?? -1;
      verticalBaseValueRef.current = cur >= 0 ? cur : 0.5;
    } else {
      const cur = (await CineBoxPlayerNative?.getStreamVolume()) ?? 0.5;
      verticalBaseValueRef.current = cur;
    }
  }, []);

  const updateVerticalGesture = useCallback(
    (mode: 'brightness' | 'volume', deltaRatio: number) => {
      const now = Date.now();
      if (now - lastVerticalApplyRef.current < 48) return;
      lastVerticalApplyRef.current = now;

      const nextVal = Math.max(0.01, Math.min(1.0, verticalBaseValueRef.current + deltaRatio));
      const pct = Math.round(nextVal * 100);
      if (mode === 'brightness') {
        CineBoxPlayerNative?.setWindowBrightness(nextVal);
        if (pct !== lastVerticalFeedbackPctRef.current) {
          lastVerticalFeedbackPctRef.current = pct;
          feedbackRef.current?.show({ type: 'brightness', label: `Brightness ${pct}%` });
        }
      } else {
        CineBoxPlayerNative?.setStreamVolume(nextVal);
        if (pct !== lastVerticalFeedbackPctRef.current) {
          lastVerticalFeedbackPctRef.current = pct;
          feedbackRef.current?.show({ type: 'volume', label: `Volume ${pct}%` });
        }
      }
    },
    []
  );

  const toggleHudFromTap = useCallback(() => {
    const next = !hudVisibleRef.current;
    hudVisibleRef.current = next;
    if (next) {
      resetHudTimer(true);
    } else {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      setHudVisible(false);
      hudOpacitySV.value = withTiming(0, { duration: 180 });
    }
  }, [hudOpacitySV, resetHudTimer]);

  const handleDoubleTapZone = useCallback(
    (tapX: number) => {
      if (tapX < screenWidth * 0.42) {
        handleSeekRelative(-skipSeconds);
      } else if (tapX > screenWidth * 0.58) {
        handleSeekRelative(skipSeconds);
      } else {
        handleTogglePlay();
        resetHudTimer(true);
      }
    },
    [screenWidth, skipSeconds, handleSeekRelative, handleTogglePlay, resetHudTimer]
  );

  const applyPinchResize = useCallback(
    (mode: ResizeMode) => {
      if (resizeModeRef.current === mode) return;
      resizeModeRef.current = mode;
      resizeModeSV.value = mode;
      setResizeMode(mode);
      playerRef.current?.setResizeMode(mode);
    },
    [resizeModeSV]
  );

  const touchActive = !isTV && gesturesEnabled && !isInPipMode;

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    maxDelay: 250,
    enabled: touchActive && !isLocked,
    onActivate: (e) => {
      'worklet';
      scheduleOnRN(handleDoubleTapZone, e.x);
    },
  });

  const singleTap = useTapGesture({
    numberOfTaps: 1,
    enabled: !isTV && !isInPipMode,
    onActivate: () => {
      'worklet';
      scheduleOnRN(toggleHudFromTap);
    },
  });

  const verticalEnabledSV = useSharedValue(false);
  const verticalSide = useSharedValue<'brightness' | 'volume'>('brightness');
  const verticalPan = usePanGesture({
    enabled: touchActive && !isLocked,
    activeOffsetY: [-14, 14],
    failOffsetX: [-18, 18],
    onBegin: (e) => {
      'worklet';
      // Leave edge margins free for Android notification shade, back swipe, and nav bar gestures.
      const inEdgeZone =
        e.y < 36 || e.y > screenHeight - 36 || e.x < 24 || e.x > screenWidth - 24;
      verticalEnabledSV.value = !inEdgeZone;
      if (inEdgeZone) return;
      const side = e.x < screenWidth / 2 ? 'brightness' : 'volume';
      verticalSide.value = side;
      scheduleOnRN(beginVerticalGesture, side);
    },
    onUpdate: (e) => {
      'worklet';
      if (!verticalEnabledSV.value) return;
      const delta = -e.translationY / Math.max(200, screenHeight * 0.65);
      scheduleOnRN(updateVerticalGesture, verticalSide.value, delta);
    },
  });

  const pinchGesture = usePinchGesture({
    enabled: touchActive && !isLocked,
    onUpdate: (e) => {
      'worklet';
      if (e.scale > 1.15 && resizeModeSV.value !== 'cover') {
        resizeModeSV.value = 'cover';
        scheduleOnRN(applyPinchResize, 'cover');
      } else if (e.scale < 0.88 && resizeModeSV.value !== 'contain') {
        resizeModeSV.value = 'contain';
        scheduleOnRN(applyPinchResize, 'contain');
      }
    },
  });

  const tapComposition = useExclusiveGestures(doubleTap, singleTap);
  const rootGesture = useCompetingGestures(verticalPan, pinchGesture, tapComposition);

  const handleHudInteraction = useCallback(() => {
    resetHudTimer(true);
  }, [resetHudTimer]);

  const handleBackPress = useCallback(() => {
    stopAndReleasePlayer();
    router.back();
  }, [stopAndReleasePlayer, router]);

  const handleToggleLock = useCallback(() => setIsLocked((p) => !p), []);

  const handleCycleResizeMode = useCallback(() => {
    const prev = resizeModeRef.current;
    const next: ResizeMode =
      prev === 'contain' ? 'cover' : prev === 'cover' ? 'stretch' : 'contain';
    resizeModeRef.current = next;
    resizeModeSV.value = next;
    setResizeMode(next);
    playerRef.current?.setResizeMode(next);
  }, [resizeModeSV]);

  const handleEnterPip = useCallback(async () => {
    enteringPipRef.current = true;
    try {
      const entered = await CineBoxPlayerNative?.enterPictureInPicture();
      if (!entered) {
        enteringPipRef.current = false;
      } else {
        if (enteringPipTimerRef.current) clearTimeout(enteringPipTimerRef.current);
        enteringPipTimerRef.current = setTimeout(() => {
          enteringPipRef.current = false;
          enteringPipTimerRef.current = null;
        }, 2000);
      }
    } catch {
      enteringPipRef.current = false;
    }
  }, []);

  const handleOpenDrawer = useCallback((tab: TrackDrawerTab) => {
    setDrawerTab(tab);
    setDrawerVisible(true);
  }, []);

  const handleCancelUpNext = useCallback(() => {
    setUpNextDismissed(true);
    setUpNextSecondsLeft(null);
  }, []);

  const handleSkipSegment = useCallback(() => {
    if (!activeSkip) return;
    handleSeekCommit(activeSkip.end * 1000);
    activeSkipKeyRef.current = '';
    setActiveSkip(null);
  }, [activeSkip, handleSeekCommit]);

  const handleRetryStream = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || await trySwitchNextCandidate(false) || sessionRef.current !== current) return;

    setSession({ ...current, resumeSeconds: Math.floor(latestPosMsRef.current / 1000) });
  }, [trySwitchNextCandidate]);

  if (!session || !isBuiltinPlayerAvailable() || !CineBoxPlayerSurface) {
    return <View style={styles.root} />;
  }

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <GestureDetector gesture={rootGesture}>
        <View style={styles.surfaceContainer}>
          <CineBoxPlayerSurface
            ref={playerRef}
            style={styles.surface}
            onProgress={handleProgress}
            onPlaybackStateChanged={handlePlaybackStateChanged}
            onTracksChanged={handleTracksChanged}
            onError={handleNativeError}
          />
        </View>
      </GestureDetector>

      {!isInPipMode && (
        <>
          <GestureFeedbackOverlay ref={feedbackRef} />
          <PlayerHudOverlay
            title={session.title}
            season={session.season}
            episode={session.episode}
            isPlaying={isPlaying}
            isBuffering={isBuffering}
            isSeekable={isSeekable}
            isLocked={isLocked}
            hudVisible={hudVisible}
            isTV={isTV}
            pipSupported={pipSupported}
            resizeMode={resizeMode}
            playbackSpeed={playbackSpeed}
            skipSeconds={skipSeconds}
            audioCount={audioTracks.length}
            subtitleCount={subtitleTracks.length}
            hasNextEpisode={hasNextEpisode}
            nextEpisodeLabel={
              nextEpisodeInfo ? `S${nextEpisodeInfo.season} · Episode ${nextEpisodeInfo.episode}` : undefined
            }
            upNextSecondsLeft={upNextSecondsLeft}
            skipSegment={activeSkip}
            errorState={errorState}
            displayPositionSec={previewMs === null ? displayPositionSec : Math.floor(previewMs / 1000)}
            previewMs={previewMs}
            onTimelineBlur={() => {
              cancelPreview();
              resetHudTimer(false);
            }}
            onTimelineSelect={() => {
              const target = timelinePreview.current;
              cancelPreview();
              if (target !== null) handleSeekCommit(target);
              resetHudTimer(true);
            }}
            displayDurationSec={displayDurationSec}
            hudOpacitySV={hudOpacitySV}
            positionMsSV={positionMsSV}
            durationMsSV={durationMsSV}
            bufferedMsSV={bufferedMsSV}
            scrubMsSV={scrubMsSV}
            isScrubbingSV={isScrubbingSV}
            onInteraction={handleHudInteraction}
            onBack={handleBackPress}
            onTogglePlay={handleTogglePlay}
            onSeekRelative={handleSeekRelative}
            onSeekCommit={handleSeekCommit}
            onToggleLock={handleToggleLock}
            onCycleResizeMode={handleCycleResizeMode}
            onEnterPip={handleEnterPip}
            onOpenDrawer={handleOpenDrawer}
            onOpenExternalPlayer={handleOpenExternalPlayer}
            onPlayNextEpisode={handlePlayNextEpisode}
            onCancelUpNext={handleCancelUpNext}
            onSkipSegment={handleSkipSegment}
            onRetryStream={handleRetryStream}
          />
        </>
      )}

      <TrackSelectorModal
        visible={drawerVisible}
        initialTab={drawerTab}
        onClose={() => setDrawerVisible(false)}
        audioTracks={audioTracks}
        subtitleTracks={subtitleTracks}
        candidates={session.candidates || []}
        activeReleaseName={session.releaseName}
        playbackSpeed={playbackSpeed}
        resizeMode={resizeMode}
        switchingRelease={switchingRelease}
        onSelectAudio={(track) => {
          playerRef.current?.selectAudioTrack(track.groupIndex, track.trackIndex);
        }}
        onSelectSubtitle={(track) => {
          if (!track) {
            playerRef.current?.selectSubtitleTrack(-1, -1);
          } else {
            playerRef.current?.selectSubtitleTrack(track.groupIndex, track.trackIndex);
          }
        }}
        onAddExternalSubtitle={(url, label) => {
          playerRef.current?.addExternalSubtitle(url, null, null, label || 'Custom');
        }}
        onSelectRelease={handleSelectRelease}
        onSelectSpeed={(spd) => {
          setPlaybackSpeed(spd);
          playerRef.current?.setPlaybackSpeed(spd);
        }}
        onSelectResizeMode={(mode) => {
          resizeModeRef.current = mode;
          resizeModeSV.value = mode;
          setResizeMode(mode);
          playerRef.current?.setResizeMode(mode);
        }}
        onOpenExternalPlayer={handleOpenExternalPlayer}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  surfaceContainer: {
    ...StyleSheet.absoluteFill,
  },
  surface: {
    flex: 1,
  },
});
