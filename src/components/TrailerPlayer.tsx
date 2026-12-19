import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  useImperativeHandle,
  forwardRef,
} from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import YoutubePlayer, {
  PLAYER_STATES,
  YoutubeIframeRef,
} from 'react-native-youtube-iframe';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '@/constants/theme';
import { trailerService } from '@/services';

export interface TrailerPlayerRef {
  openFullscreen: () => void;
  toggleSound: () => void;
  hasTrailer: boolean;
}

export interface TrailerPlayerProps {
  title: string;
  year?: string;
  posterUrl?: string;
  backdropUrl?: string;
  fallbackUrls?: string[];
  resetKey?: string;
  height?: number;
  width?: number;
  borderRadius?: number;
  isActive?: boolean;
  autoPlayDelay?: number;
  autoPlayInline?: boolean;
  showSoundToggle?: boolean;
  showFullscreenToggle?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

const isTVDevice = Platform.isTV;
const ANDROID_FADE_DURATION = Platform.OS === 'android' ? 0 : undefined;

export const TrailerPlayer = forwardRef<TrailerPlayerRef, TrailerPlayerProps>(
  (
    {
      title,
      year,
      posterUrl,
      backdropUrl,
      fallbackUrls,
      resetKey,
      height = 240,
      width,
      borderRadius = 0,
      isActive = true,
      autoPlayDelay = 800,
      autoPlayInline = false,
      showSoundToggle = true,
      showFullscreenToggle = true,
      style,
      children,
    },
    ref
  ) => {
    const insets = useSafeAreaInsets();
    const { width: screenWidth, height: screenHeight } = useWindowDimensions();
    const resolvedWidth = width ?? screenWidth;
    const modalVideoHeight = Math.min(screenWidth * 0.5625, Math.max(180, screenHeight - insets.top - insets.bottom - 96));
    const modalVideoWidth = Math.min(screenWidth, Math.round(modalVideoHeight * (16 / 9)));
    const [videoId, setVideoId] = useState<string | null>(null);
    const [isResolvingTrailer, setIsResolvingTrailer] = useState(false);
    const [isTrailerReady, setIsTrailerReady] = useState(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isMuted, setIsMuted] = useState(true);
    const [showFullModal, setShowFullModal] = useState(false);
    const [hasError, setHasError] = useState(false);
    const [failedImageUris, setFailedImageUris] = useState<Record<string, true>>({});
    const [lastLoadedUri, setLastLoadedUri] = useState<string | undefined>(undefined);
    const [isAppForeground, setIsAppForeground] = useState(AppState.currentState === 'active');

    useEffect(() => {
      setFailedImageUris({});
      setLastLoadedUri(undefined);
    }, [resetKey]);

    useEffect(() => {
      if (!autoPlayInline) return;
      const sub = AppState.addEventListener('change', (nextState) => {
        setIsAppForeground(nextState === 'active');
      });
      return () => sub.remove();
    }, [autoPlayInline]);

    const effectiveActive = autoPlayInline && isActive && isAppForeground && !showFullModal;

    const playerRef = useRef<YoutubeIframeRef | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const imageCandidates = useMemo(() => {
      const seen = new Set<string>();
      const ordered: string[] = [];
      for (const raw of [backdropUrl, posterUrl, ...(fallbackUrls || [])]) {
        const trimmed = typeof raw === 'string' ? raw.trim() : '';
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        ordered.push(trimmed);
      }
      return ordered;
    }, [backdropUrl, posterUrl, fallbackUrls]);
    const imageSource = imageCandidates.find((uri) => !failedImageUris[uri]);
    const markImageFailed = useCallback((uri?: string) => {
      if (!uri) return;
      setFailedImageUris((prev) => (prev[uri] ? prev : { ...prev, [uri]: true }));
    }, []);
    const handleImageError = useCallback(() => {
      markImageFailed(imageSource);
    }, [imageSource, markImageFailed]);
    const handleImageLoad = useCallback(
      (uri: string, event: { nativeEvent?: { source?: { width?: number; height?: number } } }) => {
        const src = event?.nativeEvent?.source;
        if (src && typeof src.width === 'number' && src.width <= 1) {
          markImageFailed(uri);
          return;
        }
        setLastLoadedUri(uri);
      },
      [markImageFailed]
    );

    // Avoid blanking an already-loaded poster or hanging indefinitely on a stalled backdrop host
    useEffect(() => {
      if (!imageSource || imageSource === lastLoadedUri) return;
      const hasMoreFallbacks = imageCandidates.some(
        (uri) => uri !== imageSource && !failedImageUris[uri]
      );
      if (!hasMoreFallbacks) return;
      const stallTimer = setTimeout(() => {
        markImageFailed(imageSource);
      }, 3500);
      return () => clearTimeout(stallTimer);
    }, [imageSource, lastLoadedUri, imageCandidates, failedImageUris, markImageFailed]);

    // 1. Resolve trailer video ID lazily (inline autoplay OR when user opens the fullscreen Trailer modal)
    useEffect(() => {
      if (isTVDevice || (!autoPlayInline && !showFullModal)) return;
      let isCancelled = false;
      setVideoId(null);
      setIsResolvingTrailer(true);
      setIsTrailerReady(false);
      setIsPlaying(false);
      setHasError(false);

      trailerService
        .getTrailerVideoId(title, year)
        .then((id) => {
          if (!isCancelled && id) {
            setVideoId(id);
          }
        })
        .finally(() => {
          if (!isCancelled) {
            setIsResolvingTrailer(false);
          }
        });

      return () => {
        isCancelled = true;
      };
    }, [title, year, autoPlayInline, showFullModal]);

    // 2. Delayed inline autoplay trigger (only when autoPlayInline is enabled)
    useEffect(() => {
      if (timerRef.current) clearTimeout(timerRef.current);

      if (effectiveActive && videoId && !hasError) {
        timerRef.current = setTimeout(() => {
          setIsPlaying(true);
        }, autoPlayDelay);
      } else {
        setIsPlaying(false);
      }

      return () => {
        if (timerRef.current) clearTimeout(timerRef.current);
      };
    }, [effectiveActive, videoId, hasError, autoPlayDelay]);

    // 3. YouTube State Changes & Ready handler
    const handleReady = useCallback(() => {
      if (effectiveActive && !hasError) {
        setIsPlaying(true);
      }
    }, [effectiveActive, hasError]);

    const handleStateChange = useCallback((state: PLAYER_STATES) => {
      if (state === PLAYER_STATES.PLAYING) {
        setIsTrailerReady(true);
        setIsPlaying(true);
      } else if (state === PLAYER_STATES.ENDED) {
        // Loop back to start
        playerRef.current?.seekTo(0, true);
        setIsPlaying(true);
      }
    }, []);

    const handleError = useCallback(() => {
      setHasError(true);
      setIsPlaying(false);
      setIsTrailerReady(false);
    }, []);

    const toggleSound = useCallback((e?: any) => {
      e?.stopPropagation?.();
      setIsMuted((prev) => !prev);
    }, []);

    const openFullscreen = useCallback((e?: any) => {
      e?.stopPropagation?.();
      setShowFullModal(true);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        openFullscreen,
        toggleSound,
        hasTrailer: Boolean(videoId && !hasError),
      }),
      [openFullscreen, toggleSound, videoId, hasError]
    );

    const showInlineTrailer = autoPlayInline && !isTVDevice && Boolean(videoId) && !hasError;

    return (
      <View style={[styles.container, { width: resolvedWidth, height, borderRadius }, style]}>
        {/* Background Poster/Backdrop Image (keeps prior loaded artwork underneath until upgrade decodes) */}
        {lastLoadedUri && lastLoadedUri !== imageSource && !(showInlineTrailer && isTrailerReady && isPlaying) ? (
          <Image
            key={`base_${lastLoadedUri}`}
            source={{ uri: lastLoadedUri }}
            style={[styles.backdropImage, styles.visibleImage]}
            resizeMode="cover"
            resizeMethod="resize"
            fadeDuration={ANDROID_FADE_DURATION}
          />
        ) : null}
        {imageSource ? (
          <Image
            key={`active_${imageSource}`}
            source={{ uri: imageSource }}
            style={[
              styles.backdropImage,
              showInlineTrailer && isTrailerReady && isPlaying
                ? styles.hiddenImage
                : lastLoadedUri && lastLoadedUri !== imageSource
                  ? { opacity: 0.01 }
                  : styles.visibleImage,
            ]}
            resizeMode="cover"
            resizeMethod="resize"
            fadeDuration={ANDROID_FADE_DURATION}
            onLoad={(e) => handleImageLoad(imageSource, e)}
            onError={handleImageError}
          />
        ) : !lastLoadedUri ? (
          <View style={styles.emptyArtworkStage}>
            <Ionicons name="film-outline" size={44} color={THEME.colors.textMuted} />
          </View>
        ) : null}

        {/* Inline YouTube Player (opt-in via autoPlayInline) */}
        {showInlineTrailer && videoId && (
          <View
            style={[
              styles.videoContainer,
              isTrailerReady && isPlaying ? styles.showVideo : styles.hideVideo,
            ]}>
            <YoutubePlayer
              ref={playerRef}
              height={height}
              width={resolvedWidth}
              play={effectiveActive && isPlaying}
              videoId={videoId}
              mute={isMuted}
              forceAndroidAutoplay={true}
              onReady={handleReady}
              onChangeState={handleStateChange}
              onError={handleError}
              initialPlayerParams={{
                controls: false,
                rel: false,
                loop: true,
                preventFullScreen: true,
              }}
              webViewProps={{
                androidLayerType: 'hardware',
                mediaPlaybackRequiresUserAction: false,
                allowsInlineMediaPlayback: true,
                scrollEnabled: false,
              }}
            />
          </View>
        )}

        {/* Children Content Overlay (e.g. Hero title or screen content) */}
        {children}

        {/* Bottom HUD Controls (only shown when inline playback is active) */}
        {showInlineTrailer && showSoundToggle && (
          <View style={styles.bottomControls} pointerEvents="box-none">
            {isTrailerReady && isPlaying ? (
              <View style={styles.trailerIndicator}>
                <View style={styles.livePulseDot} />
                <Text style={styles.trailerIndicatorText}>Official trailer</Text>
              </View>
            ) : (
              <View />
            )}

            <View style={styles.actionsRight} pointerEvents="box-none">
              {showFullscreenToggle ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Fullscreen trailer"
                  style={styles.controlCircle}
                  onPress={openFullscreen}
                  activeOpacity={0.75}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="expand" size={14} color={THEME.colors.text} />
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={isMuted ? 'Unmute trailer' : 'Mute trailer'}
                style={[styles.controlCircle, !isMuted && styles.controlCircleActive]}
                onPress={toggleSound}
                activeOpacity={0.75}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons
                  name={isMuted ? 'volume-mute' : 'volume-high'}
                  size={15}
                  color={isMuted ? THEME.colors.text : THEME.colors.primary}
                />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Fullscreen Cinematic Trailer Modal */}
        <Modal
          visible={showFullModal}
          transparent={false}
          animationType="fade"
          onRequestClose={() => setShowFullModal(false)}>
          <View style={styles.fullscreenModal}>
            <View style={[styles.modalHeader, { top: Math.max(16, insets.top + 8) }]}>
              <View style={styles.modalTitleRow}>
                <Ionicons name="film-outline" size={18} color={THEME.colors.primary} />
                <Text numberOfLines={1} style={styles.modalTitle}>
                  {title} — Official Trailer
                </Text>
              </View>
              <Pressable
                focusable={true}
                hasTVPreferredFocus={isTVDevice}
                accessibilityRole="button"
                accessibilityLabel="Close trailer"
                style={styles.modalCloseBtn}
                onPress={() => setShowFullModal(false)}>
                <Ionicons name="close" size={22} color={THEME.colors.text} />
              </Pressable>
            </View>

            <View style={styles.modalPlayerContainer}>
              {videoId ? (
                <YoutubePlayer
                  height={modalVideoHeight}
                  width={modalVideoWidth}
                  play={showFullModal}
                  videoId={videoId}
                  mute={false}
                  initialPlayerParams={{
                    controls: true,
                    rel: false,
                  }}
                />
              ) : isResolvingTrailer ? (
                <ActivityIndicator size="large" color={THEME.colors.primary} />
              ) : (
                <Text style={styles.unavailableText}>Official trailer unavailable for this title</Text>
              )}
            </View>
          </View>
        </Modal>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: THEME.colors.background,
  },
  backdropImage: {
    ...StyleSheet.absoluteFill,
  },
  emptyArtworkStage: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#13161c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  visibleImage: {
    opacity: 1,
  },
  hiddenImage: {
    opacity: 0,
  },
  videoContainer: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ scale: 1.18 }],
  },
  showVideo: {
    opacity: 1,
  },
  hideVideo: {
    opacity: 0,
  },
  bottomControls: {
    position: 'absolute',
    bottom: 12,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  trailerIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.scrimSoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 6,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  livePulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: THEME.colors.primary,
  },
  trailerIndicatorText: {
    color: THEME.colors.text,
    fontSize: 11,
    fontWeight: '600',
  },
  actionsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  controlCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: THEME.colors.scrimSoft,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlCircleActive: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  fullscreenModal: {
    flex: 1,
    backgroundColor: THEME.colors.background,
    justifyContent: 'center',
  },
  modalHeader: {
    position: 'absolute',
    top: 40,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 16,
  },
  modalTitle: {
    color: THEME.colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  modalCloseBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 2,
    borderColor: THEME.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPlayerContainer: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unavailableText: {
    color: THEME.colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
});
