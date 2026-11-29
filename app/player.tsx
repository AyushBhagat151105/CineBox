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
  PlayerHudOverlay,
  TrackSelectorModal,
  type GestureFeedbackState,
  type TrackDrawerTab,
} from '@/components/player';
import { aggregator } from '@/providers';
import { downloaderService, vlcService } from '@/services';
import { useAppStore } from '@/store';
import { ProviderId, Release } from '@/types';
import {
  cleanDisplayTitle,
  clearPendingPlayerSession,
  findMatchingOfflineDownload,
  getPendingPlayerSession,
  type ActivePlayerSession,
} from '@/utils';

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
  const downloads = useAppStore((s) => s.downloads);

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

  // Coarse UI State (updated only on meaningful changes / 1Hz clock tick)
  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(true);
  const [isSeekable, setIsSeekable] = useState(initialSession?.isSeekable ?? true);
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
  const [gestureFeedback, setGestureFeedback] = useState<GestureFeedbackState | null>(null);
  const [errorState, setErrorState] = useState<{ message: string; isCodecError: boolean } | null>(
    null
  );
  const [upNextSecondsLeft, setUpNextSecondsLeft] = useState<number | null>(null);
  const [upNextDismissed, setUpNextDismissed] = useState(false);

  // Mutable tracking refs (no re-renders)
  const latestPosMsRef = useRef((initialSession?.resumeSeconds || 0) * 1000);
  const latestDurMsRef = useRef((initialSession?.durationSeconds || 0) * 1000);
  const lastDisplaySecRef = useRef(-1);
  const lastSaveTimeRef = useRef(0);
  const failedCandidateIndexRef = useRef(0);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isInPipRef = useRef(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  // Brightness / Volume gesture baseline refs
  const verticalBaseValueRef = useRef(0.5);
  const lastVerticalApplyRef = useRef(0);

  // Next Episode discovery (for series)
  const nextEpisodeRelease = useMemo(() => {
    if (!session || session.season === undefined || session.episode === undefined) return null;
    const targetEp = session.episode + 1;
    const pool = (session.allReleases || []).filter(
      (r) => r.season === session.season && r.episode === targetEp
    );
    return pool.length > 0 ? pool : null;
  }, [session]);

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

  // Orientation, Immersive Nav Bar, KeepScreenOn, and PiP setup
  useEffect(() => {
    if (!isBuiltinPlayerAvailable()) return;

    let mounted = true;
    CineBoxPlayerNative?.setKeepScreenOn(true);
    CineBoxPlayerNative?.setPlayerActiveForPip(true, 16, 9, skipSeconds);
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
      flushWatchProgress();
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
  }, [isTV, skipSeconds, flushWatchProgress]);

  // Load current session into Media3 view
  useEffect(() => {
    if (!session || !isBuiltinPlayerAvailable()) return;
    setErrorState(null);
    setIsBuffering(true);
    setUpNextSecondsLeft(null);
    setUpNextDismissed(false);
    const resumeMs = Math.max(0, (session.resumeSeconds || 0) * 1000);
    latestPosMsRef.current = resumeMs;
    latestDurMsRef.current = Math.max(0, (session.durationSeconds || 0) * 1000);
    positionMsSV.value = resumeMs;
    durationMsSV.value = latestDurMsRef.current;

    const timer = setTimeout(() => {
      playerRef.current
        ?.loadSource(
          session.streamUrl,
          session.headers || null,
          resumeMs,
          session.subtitles || null,
          preferredLanguage
        )
        .catch((err) => {
          setErrorState({
            message: err?.message || 'Could not start video playback',
            isCodecError: false,
          });
        });
    }, 60);

    return () => clearTimeout(timer);
  }, [session?.streamUrl]);

  // HUD Auto-Hide timer
  const resetHudTimer = useCallback(
    (forceShow = false) => {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      if (forceShow) {
        setHudVisible(true);
        hudOpacitySV.value = withTiming(1, { duration: 180 });
      }
      if (isPlaying && !drawerVisible && !isTV) {
        hudTimerRef.current = setTimeout(() => {
          setHudVisible(false);
          hudOpacitySV.value = withTiming(0, { duration: 220 });
        }, 4000);
      }
    },
    [isPlaying, drawerVisible, isTV, hudOpacitySV]
  );

  useEffect(() => {
    resetHudTimer(false);
    return () => {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    };
  }, [isPlaying, drawerVisible, resetHudTimer]);

  const showFeedback = useCallback((fb: GestureFeedbackState) => {
    setGestureFeedback(fb);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setGestureFeedback(null);
    }, 900);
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
      const dur = latestDurMsRef.current;
      const clamped = dur > 0 ? Math.max(0, Math.min(dur, targetMs)) : Math.max(0, targetMs);
      latestPosMsRef.current = clamped;
      positionMsSV.value = clamped;
      setDisplayPositionSec(Math.floor(clamped / 1000));
      playerRef.current?.seekTo(clamped);
      flushWatchProgress();
    },
    [flushWatchProgress, positionMsSV]
  );

  const handleSeekRelative = useCallback(
    (deltaSec: number) => {
      if (!isSeekable) return;
      const targetMs = latestPosMsRef.current + deltaSec * 1000;
      handleSeekCommit(targetMs);
      showFeedback({
        type: deltaSec < 0 ? 'seek_back' : 'seek_forward',
        label: deltaSec < 0 ? `-${Math.abs(deltaSec)}s` : `+${deltaSec}s`,
      });
    },
    [isSeekable, handleSeekCommit, showFeedback]
  );

  // Listen to PiP & hardware media keys + AppState lifecycle
  useEffect(() => {
    if (!CineBoxPlayerNative?.addListener) return;

    const pipSub = CineBoxPlayerNative.addListener('onPipModeChanged', (e) => {
      const inPip = Boolean(e?.isInPictureInPicture);
      isInPipRef.current = inPip;
      setIsInPipMode(inPip);
      if (inPip) {
        setDrawerVisible(false);
        setHudVisible(false);
        hudOpacitySV.value = 0;
      } else {
        resetHudTimer(true);
      }
    });

    const pipActionSub = CineBoxPlayerNative.addListener('onPipAction', (e) => {
      const action = e?.action;
      if (action === 'toggle_play') handleTogglePlay();
      else if (action === 'rewind') handleSeekRelative(-skipSeconds);
      else if (action === 'forward') handleSeekRelative(skipSeconds);
    });

    const mediaKeySub = CineBoxPlayerNative.addListener('onMediaKey', (e) => {
      const action = e?.action;
      if (action === 'play_pause') handleTogglePlay();
      else if (action === 'play') playerRef.current?.play();
      else if (action === 'pause') playerRef.current?.pause();
      else if (action === 'rewind') handleSeekRelative(-skipSeconds);
      else if (action === 'forward') handleSeekRelative(skipSeconds);
      resetHudTimer(true);
    });

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        flushWatchProgress();
        if (!isInPipRef.current) {
          playerRef.current?.pause();
        }
      }
    });

    return () => {
      pipSub.remove();
      pipActionSub.remove();
      mediaKeySub.remove();
      appSub.remove();
    };
  }, [handleTogglePlay, handleSeekRelative, skipSeconds, flushWatchProgress, resetHudTimer, hudOpacitySV]);

  // Android Hardware Back handler
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (drawerVisible) {
        setDrawerVisible(false);
        return true;
      }
      if (isTV && hudVisible) {
        setHudVisible(false);
        hudOpacitySV.value = withTiming(0, { duration: 180 });
        return true;
      }
      flushWatchProgress();
      return false;
    });
    return () => sub.remove();
  }, [drawerVisible, isTV, hudVisible, flushWatchProgress, hudOpacitySV]);

  // Next Episode playback
  const handlePlayNextEpisode = useCallback(async () => {
    if (!nextEpisodeRelease || !session) return;
    const nextEpNum = (session.episode || 0) + 1;
    setUpNextSecondsLeft(null);
    setIsBuffering(true);
    flushWatchProgress(true);

    try {
      const offline = findMatchingOfflineDownload(downloads, {
        mediaId: session.mediaId,
        title: session.title,
        mediaType: 'series',
        season: session.season,
        episode: nextEpNum,
      });

      if (offline) {
        const uri = await downloaderService.resolveOfflinePlayableUri(offline.fileUri);
        if (uri) {
          setSession({
            ...session,
            streamUrl: uri,
            episode: nextEpNum,
            releaseName: offline.releaseName,
            resumeSeconds: 0,
            isOffline: true,
            isSeekable: true,
            candidates: nextEpisodeRelease,
          });
          return;
        }
      }

      const source = await aggregator.resolveWithFallback(nextEpisodeRelease);
      setSession({
        ...session,
        streamUrl: source.url,
        headers: source.headers,
        episode: nextEpNum,
        releaseName: nextEpisodeRelease[0]?.releaseName || nextEpisodeRelease[0]?.filename,
        resumeSeconds: 0,
        isOffline: false,
        isSeekable: source.isSeekable ?? true,
        candidates: nextEpisodeRelease,
      });
    } catch (err: any) {
      setErrorState({
        message: err?.message || `Failed loading Episode ${nextEpNum}`,
        isCodecError: false,
      });
    } finally {
      setIsBuffering(false);
    }
  }, [nextEpisodeRelease, session, downloads, flushWatchProgress]);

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
      const { positionMs, durationMs, bufferedMs, isSeekable: seekOk } = e.nativeEvent;
      latestPosMsRef.current = positionMs;
      if (durationMs > 0) latestDurMsRef.current = durationMs;

      if (!isScrubbingSV.value) {
        positionMsSV.value = positionMs;
      }
      if (durationMs > 0) durationMsSV.value = durationMs;
      bufferedMsSV.value = bufferedMs;

      const posSec = Math.floor(positionMs / 1000);
      const durSec = Math.floor((durationMs || latestDurMsRef.current) / 1000);
      if (posSec !== lastDisplaySecRef.current) {
        lastDisplaySecRef.current = posSec;
        setDisplayPositionSec(posSec);
        if (durSec > 0) setDisplayDurationSec(durSec);
      }

      if (typeof seekOk === 'boolean' && seekOk !== isSeekable) {
        setIsSeekable(seekOk);
      }

      // Throttled progress persistence every 10 seconds
      if (Date.now() - lastSaveTimeRef.current >= 10000) {
        flushWatchProgress();
      }

      // Trigger Up Next near completion (>= 92%)
      if (
        nextEpisodeRelease &&
        !upNextDismissed &&
        upNextSecondsLeft === null &&
        durSec > 60 &&
        posSec / durSec >= 0.92
      ) {
        setUpNextSecondsLeft(8);
      }
    },
    [
      isScrubbingSV,
      positionMsSV,
      durationMsSV,
      bufferedMsSV,
      isSeekable,
      flushWatchProgress,
      nextEpisodeRelease,
      upNextDismissed,
      upNextSecondsLeft,
    ]
  );

  const handlePlaybackStateChanged = useCallback(
    (e: { nativeEvent: NativePlaybackStateEvent }) => {
      const { status, isPlaying: playing, isSeekable: seekOk, durationMs, positionMs } =
        e.nativeEvent;
      setIsPlaying(playing);
      setIsBuffering(status === 'buffering');
      if (typeof seekOk === 'boolean') setIsSeekable(seekOk);
      if (durationMs > 0) {
        latestDurMsRef.current = durationMs;
        durationMsSV.value = durationMs;
        setDisplayDurationSec(Math.floor(durationMs / 1000));
      }
      if (positionMs >= 0 && !isScrubbingSV.value) {
        latestPosMsRef.current = positionMs;
        positionMsSV.value = positionMs;
      }
      CineBoxPlayerNative?.setKeepScreenOn(playing);

      if (status === 'ended') {
        flushWatchProgress(true);
        if (nextEpisodeRelease && !upNextDismissed && upNextSecondsLeft === null) {
          setUpNextSecondsLeft(6);
        }
      }
    },
    [
      durationMsSV,
      positionMsSV,
      isScrubbingSV,
      flushWatchProgress,
      nextEpisodeRelease,
      upNextDismissed,
      upNextSecondsLeft,
    ]
  );

  const handleTracksChanged = useCallback((e: { nativeEvent: NativeTracksChangedEvent }) => {
    setAudioTracks(e.nativeEvent.audioTracks || []);
    setSubtitleTracks(e.nativeEvent.subtitleTracks || []);
  }, []);

  const handleOpenExternalPlayer = useCallback(async () => {
    if (!session) return;
    playerRef.current?.pause();
    flushWatchProgress();
    const resumeSec = Math.floor(latestPosMsRef.current / 1000);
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
  }, [session, flushWatchProgress, router]);

  const handleNativeError = useCallback(
    async (e: { nativeEvent: NativeErrorEvent }) => {
      const { message, isCodecError } = e.nativeEvent;
      const s = sessionRef.current;
      const pool = s?.candidates || [];

      if (
        autoFailoverEnabled &&
        !isCodecError &&
        !s?.isOffline &&
        failedCandidateIndexRef.current + 1 < pool.length
      ) {
        const remaining = pool.slice(failedCandidateIndexRef.current + 1);
        failedCandidateIndexRef.current += 1;
        setIsBuffering(true);
        try {
          const fallbackSource = await aggregator.resolveWithFallback(remaining);
          const resumeSec = Math.floor(latestPosMsRef.current / 1000);
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  streamUrl: fallbackSource.url,
                  headers: fallbackSource.headers,
                  resumeSeconds: resumeSec,
                  isSeekable: fallbackSource.isSeekable ?? true,
                }
              : prev
          );
          return;
        } catch {
          // Fall through to error screen
        } finally {
          setIsBuffering(false);
        }
      }

      setErrorState({
        message: message || 'Unable to play this video stream',
        isCodecError,
      });
    },
    [autoFailoverEnabled]
  );

  // Switch mirror manually from drawer
  const handleSelectRelease = useCallback(
    async (rel: Release) => {
      if (!session) return;
      setSwitchingRelease(rel.filename);
      try {
        const source = await aggregator.resolveWithFallback([rel]);
        const resumeSec = Math.floor(latestPosMsRef.current / 1000);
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
      } catch (err: any) {
        setErrorState({
          message: err?.message || 'Failed switching mirror',
          isCodecError: false,
        });
      } finally {
        setSwitchingRelease(null);
      }
    },
    [session]
  );

  // Touch Gesture Helpers (called via scheduleOnRN)
  const beginVerticalGesture = useCallback(async (mode: 'brightness' | 'volume') => {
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
      if (now - lastVerticalApplyRef.current < 32) return;
      lastVerticalApplyRef.current = now;

      const nextVal = Math.max(0.01, Math.min(1.0, verticalBaseValueRef.current + deltaRatio));
      if (mode === 'brightness') {
        CineBoxPlayerNative?.setWindowBrightness(nextVal);
        showFeedback({ type: 'brightness', label: `Brightness ${Math.round(nextVal * 100)}%` });
      } else {
        CineBoxPlayerNative?.setStreamVolume(nextVal);
        showFeedback({ type: 'volume', label: `Volume ${Math.round(nextVal * 100)}%` });
      }
    },
    [showFeedback]
  );

  const toggleHudFromTap = useCallback(() => {
    setHudVisible((prev) => {
      const next = !prev;
      hudOpacitySV.value = withTiming(next ? 1 : 0, { duration: 180 });
      if (next) resetHudTimer(true);
      return next;
    });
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

  const applyPinchResize = useCallback((mode: ResizeMode) => {
    setResizeMode(mode);
    playerRef.current?.setResizeMode(mode);
  }, []);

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

  const verticalSide = useSharedValue<'brightness' | 'volume'>('brightness');
  const verticalPan = usePanGesture({
    enabled: touchActive && !isLocked,
    activeOffsetY: [-14, 14],
    failOffsetX: [-18, 18],
    onBegin: (e) => {
      'worklet';
      const side = e.x < screenWidth / 2 ? 'brightness' : 'volume';
      verticalSide.value = side;
      scheduleOnRN(beginVerticalGesture, side);
    },
    onUpdate: (e) => {
      'worklet';
      const delta = -e.translationY / Math.max(200, screenHeight * 0.65);
      scheduleOnRN(updateVerticalGesture, verticalSide.value, delta);
    },
  });

  const pinchGesture = usePinchGesture({
    enabled: touchActive && !isLocked,
    onUpdate: (e) => {
      'worklet';
      if (e.scale > 1.15) {
        scheduleOnRN(applyPinchResize, 'cover');
      } else if (e.scale < 0.88) {
        scheduleOnRN(applyPinchResize, 'contain');
      }
    },
  });

  const tapComposition = useExclusiveGestures(doubleTap, singleTap);
  const rootGesture = useCompetingGestures(verticalPan, pinchGesture, tapComposition);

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
          hasNextEpisode={Boolean(nextEpisodeRelease)}
          nextEpisodeLabel={
            nextEpisodeRelease ? `S${session.season} · Episode ${(session.episode || 0) + 1}` : undefined
          }
          upNextSecondsLeft={upNextSecondsLeft}
          errorState={errorState}
          gestureFeedback={gestureFeedback}
          displayPositionSec={displayPositionSec}
          displayDurationSec={displayDurationSec}
          hudOpacitySV={hudOpacitySV}
          positionMsSV={positionMsSV}
          durationMsSV={durationMsSV}
          bufferedMsSV={bufferedMsSV}
          scrubMsSV={scrubMsSV}
          isScrubbingSV={isScrubbingSV}
          onInteraction={() => resetHudTimer(true)}
          onBack={() => {
            flushWatchProgress();
            router.back();
          }}
          onTogglePlay={handleTogglePlay}
          onSeekRelative={handleSeekRelative}
          onSeekCommit={handleSeekCommit}
          onToggleLock={() => setIsLocked((p) => !p)}
          onCycleResizeMode={() => {
            const next: ResizeMode =
              resizeMode === 'contain' ? 'cover' : resizeMode === 'cover' ? 'stretch' : 'contain';
            setResizeMode(next);
            playerRef.current?.setResizeMode(next);
          }}
          onEnterPip={() => {
            CineBoxPlayerNative?.enterPictureInPicture();
          }}
          onOpenDrawer={(tab) => {
            setDrawerTab(tab);
            setDrawerVisible(true);
          }}
          onOpenExternalPlayer={handleOpenExternalPlayer}
          onPlayNextEpisode={handlePlayNextEpisode}
          onCancelUpNext={() => {
            setUpNextDismissed(true);
            setUpNextSecondsLeft(null);
          }}
          onRetryStream={() => {
            setErrorState(null);
            setIsBuffering(true);
            const resumeMs = Math.max(0, latestPosMsRef.current);
            playerRef.current?.loadSource(
              session.streamUrl,
              session.headers || null,
              resumeMs,
              session.subtitles || null,
              preferredLanguage
            );
          }}
        />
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
