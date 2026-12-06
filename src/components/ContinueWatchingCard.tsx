import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRouter } from 'expo-router';
import { THEME } from '@/constants/theme';
import { aggregator } from '@/providers';
import { downloaderService, vlcService } from '@/services';
import { useAppStore } from '@/store';
import { DownloadItem, PreferredQuality, WatchHistoryItem } from '@/types';
import {
  cleanDisplayTitle,
  findMatchingOfflineDownload,
  sortReleasesByPreference,
} from '@/utils';
import { ScaleProgressBar } from './ui/ScaleProgressBar';

export interface ResumeHistoryOptions {
  offlineDownload?: DownloadItem;
  preferredQuality: PreferredQuality;
  preferredLanguage: string;
  onFallbackDetails: () => void;
}

/**
 * Formats remaining watch time cleanly for hero badges and continue-watching stills.
 */
export function formatRemainingLabel(item: WatchHistoryItem): string {
  const duration = item.durationSeconds || 0;
  const position = item.positionSeconds || 0;
  if (duration <= 0) return 'Resume';
  const remainingMins = Math.max(1, Math.round((duration - position) / 60));
  if (remainingMins >= 60) {
    const hrs = Math.floor(remainingMins / 60);
    const mins = remainingMins % 60;
    return mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`;
  }
  return `${remainingMins}m left`;
}

/**
 * Shared resume helper for Continue Watching cards and Home hero CTAs.
 * Plays matching offline files directly, else resolves preferred release and falls back to Details.
 */
export async function resumeHistoryItem(
  item: WatchHistoryItem,
  options: ResumeHistoryOptions
): Promise<boolean> {
  const { offlineDownload, preferredQuality, preferredLanguage, onFallbackDetails } = options;

  try {
    if (offlineDownload) {
      const launchedOffline = await downloaderService.playOffline(
        offlineDownload,
        item.positionSeconds
      );
      if (launchedOffline) return true;
    }

    const season = item.season || 0;
    const episode = item.episode || 0;
    const releases = await aggregator.getAllReleases(
      [{ provider: item.provider, id: item.mediaId }],
      season,
      episode
    );

    if (releases.length > 0) {
      const sorted = sortReleasesByPreference(releases, preferredQuality, preferredLanguage);
      const source = await aggregator.resolveWithFallback(sorted);
      const launched = await vlcService.launch({
        streamUrl: source.url,
        title: cleanDisplayTitle(item.title),
        mediaId: item.mediaId,
        provider: item.provider,
        posterUrl: item.posterUrl || '',
        releaseName: source.sourceLabel || item.releaseName,
        season: item.season,
        episode: item.episode,
        resumeSeconds: item.positionSeconds,
        durationSeconds: item.durationSeconds,
        headers: source.headers,
        subtitles: source.subtitles,
        backdropUrl: item.backdropUrl,
        isSeekable: source.isSeekable,
        candidates: sorted,
        allReleases: releases,
      });
      if (launched) return true;
    }
  } catch (err: any) {
    console.warn('[ContinueWatching] Instant resume failed, opening Details:', err?.message);
  }

  onFallbackDetails();
  return false;
}

interface ContinueWatchingCardProps {
  item: WatchHistoryItem;
  width?: number;
  preferredFocus?: boolean;
  onFocus?: () => void;
  style?: StyleProp<ViewStyle>;
}

const DEFAULT_CARD_WIDTH = Platform.isTV ? 248 : 212;

/**
 * Widescreen Continue Watching card with still frame, dark scrim, episode chip, and GPU progress bar.
 */
export const ContinueWatchingCard: React.FC<ContinueWatchingCardProps> = React.memo(
  function ContinueWatchingCard({
    item,
    width = DEFAULT_CARD_WIDTH,
    preferredFocus = false,
    onFocus,
    style,
  }) {
    const router = useRouter();
    const navigation = useNavigation();
    const downloads = useAppStore((s) => s.downloads);
    const preferredQuality = useAppStore((s) => s.preferredQuality);
    const preferredLanguage = useAppStore((s) => s.preferredLanguage);
    const removeFromHistory = useAppStore((s) => s.removeFromHistory);

    const [isFocused, setIsFocused] = useState(false);
    const [isResuming, setIsResuming] = useState(false);
    const [restoreFocus, setRestoreFocus] = useState(false);
    const lastOpenedRef = useRef(false);
    const mountedRef = useRef(true);
    const reducedMotion = useReducedMotion();
    const scale = useSharedValue(1);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    useEffect(() => {
      const unsubscribe = navigation.addListener('focus', () => {
        if (lastOpenedRef.current) {
          lastOpenedRef.current = false;
          setRestoreFocus(true);
        }
      });
      return unsubscribe;
    }, [navigation]);

    const offlineDownload = useMemo(
      () =>
        findMatchingOfflineDownload(downloads, {
          mediaId: item.mediaId,
          title: item.title,
          mediaType:
            item.season !== undefined || item.episode !== undefined ? 'series' : 'movie',
          season: item.season,
          episode: item.episode,
          releaseName: item.releaseName,
        }),
      [downloads, item.mediaId, item.title, item.season, item.episode, item.releaseName]
    );

    const progressRatio = useMemo(() => {
      if (!item.durationSeconds || item.durationSeconds <= 0) return 0.08;
      const ratio = item.positionSeconds / item.durationSeconds;
      return Math.max(0.05, Math.min(1, ratio));
    }, [item.positionSeconds, item.durationSeconds]);

    const remainingLabel = useMemo(() => formatRemainingLabel(item), [item]);
    const displayTitle = useMemo(() => cleanDisplayTitle(item.title), [item.title]);
    const isSeries = item.season !== undefined && item.episode !== undefined;
    const typeTag = isSeries
      ? `S${item.season} · E${item.episode && item.episode < 10 ? `0${item.episode}` : item.episode}`
      : 'Film';

    const mediaHeight = Math.round((width * 9) / 16);
    const artworkUri = item.backdropUrl || item.posterUrl;
    const gradientId = useMemo(
      () =>
        `cwScrim_${item.provider}_${item.mediaId}_${item.season || 0}_${item.episode || 0}`.replace(
          /[^a-zA-Z0-9_-]/g,
          '_'
        ),
      [item.provider, item.mediaId, item.season, item.episode]
    );

    const animatedStyle = useAnimatedStyle(() => ({
      transform: [{ scale: reducedMotion ? 1 : scale.value }],
    }));

    const openDetailsFallback = () => {
      router.push({
        pathname: '/details',
        params: {
          provider: item.provider,
          id: item.mediaId,
          title: item.title,
          posterUrl: item.posterUrl || '',
          resumeSeconds: item.positionSeconds.toString(),
          ...(isSeries ? { mediaType: 'series' } : {}),
        },
      });
    };

    const handleResume = async () => {
      if (isResuming) return;
      lastOpenedRef.current = true;
      setIsResuming(true);
      await resumeHistoryItem(item, {
        offlineDownload,
        preferredQuality,
        preferredLanguage,
        onFallbackDetails: openDetailsFallback,
      });
      if (mountedRef.current) {
        setIsResuming(false);
      }
    };

    const handleLongPress = () => {
      Alert.alert(
        'Remove from Continue Watching',
        `Remove "${displayTitle}" from your watch history?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () => removeFromHistory(item.mediaId, item.season, item.episode),
          },
        ]
      );
    };

    return (
      <Animated.View style={[{ width }, animatedStyle, style]}>
        <Pressable
          focusable
          hasTVPreferredFocus={restoreFocus || preferredFocus}
          accessibilityRole="button"
          accessibilityLabel={`Resume ${displayTitle}, ${typeTag}, ${remainingLabel}`}
          onPress={handleResume}
          onLongPress={handleLongPress}
          onFocus={() => {
            setRestoreFocus(false);
            setIsFocused(true);
            onFocus?.();
            if (!reducedMotion) {
              scale.value = withSpring(1.03, { damping: 18, stiffness: 260 });
            }
          }}
          onBlur={() => {
            setIsFocused(false);
            if (!reducedMotion) {
              scale.value = withSpring(1, { damping: 18, stiffness: 260 });
            }
          }}
          style={({ pressed }) => [
            styles.card,
            {
              borderColor: isFocused ? THEME.colors.primary : THEME.colors.borderSubtle,
              backgroundColor: isFocused
                ? THEME.colors.surfaceElevated
                : THEME.colors.surface,
            },
            pressed && { opacity: 0.92 },
          ]}>
          <View style={[styles.mediaFrame, { height: mediaHeight }]}>
            {artworkUri ? (
              <Image source={{ uri: artworkUri }} style={styles.artwork} resizeMode="cover" />
            ) : (
              <View style={styles.fallbackFrame}>
                <Ionicons name="film-outline" size={26} color={THEME.colors.textMuted} />
              </View>
            )}

            <Svg
              pointerEvents="none"
              width="100%"
              height="100%"
              style={StyleSheet.absoluteFill}
              preserveAspectRatio="none">
              <Defs>
                <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={THEME.colors.background} stopOpacity="0.16" />
                  <Stop offset="0.5" stopColor={THEME.colors.background} stopOpacity="0.24" />
                  <Stop offset="1" stopColor={THEME.colors.background} stopOpacity="0.94" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
            </Svg>

            <View style={styles.topRow}>
              <View style={styles.tagPill}>
                <Text style={styles.tagText}>{typeTag}</Text>
              </View>
              {offlineDownload ? (
                <View style={[styles.tagPill, styles.offlinePill]}>
                  <Ionicons name="download-outline" size={10} color={THEME.colors.success} />
                  <Text style={styles.offlineText}>Offline</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.bottomRow}>
              <View style={[styles.playCircle, isFocused && styles.playCircleFocused]}>
                {isResuming ? (
                  <ActivityIndicator
                    size="small"
                    color={isFocused ? THEME.colors.background : THEME.colors.primary}
                  />
                ) : (
                  <Ionicons
                    name="play"
                    size={13}
                    color={isFocused ? THEME.colors.background : THEME.colors.text}
                    style={{ marginLeft: 1.5 }}
                  />
                )}
              </View>
              <Text style={styles.remainingOverlay}>{remainingLabel}</Text>
            </View>

            <View style={styles.progressTrackWrap}>
              <ScaleProgressBar
                progress={progressRatio}
                height={3.5}
                fillColor={THEME.colors.primary}
                trackColor="rgba(237, 233, 223, 0.2)"
                animated={false}
              />
            </View>
          </View>

          <View style={styles.footer}>
            <Text style={styles.title} numberOfLines={1}>
              {displayTitle}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {isResuming
                ? 'Preparing stream...'
                : item.episodeTitle
                  ? item.episodeTitle
                  : item.provider === 'fourkhdhub'
                    ? '4KHDHub'
                    : 'HDHub4u'}
            </Text>
          </View>
        </Pressable>
      </Animated.View>
    );
  }
);

const styles = StyleSheet.create({
  card: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 2,
    overflow: 'hidden',
  },
  mediaFrame: {
    width: '100%',
    backgroundColor: THEME.colors.background,
    position: 'relative',
    justifyContent: 'space-between',
  },
  artwork: {
    width: '100%',
    height: '100%',
  },
  fallbackFrame: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.surfaceElevated,
  },
  topRow: {
    position: 'absolute',
    top: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(23, 26, 32, 0.86)',
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 4,
  },
  tagText: {
    color: THEME.colors.text,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  offlinePill: {
    borderColor: 'rgba(84, 184, 128, 0.45)',
    backgroundColor: 'rgba(23, 26, 32, 0.9)',
  },
  offlineText: {
    color: THEME.colors.success,
    fontSize: 10,
    fontWeight: '700',
  },
  bottomRow: {
    position: 'absolute',
    left: 9,
    right: 9,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  playCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(32, 36, 42, 0.9)',
    borderWidth: 1,
    borderColor: THEME.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircleFocused: {
    backgroundColor: THEME.colors.primary,
    borderColor: THEME.colors.primary,
  },
  remainingOverlay: {
    color: THEME.colors.text,
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: 'rgba(23, 26, 32, 0.78)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  progressTrackWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  footer: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 2,
  },
  title: {
    color: THEME.colors.text,
    fontSize: 13.5,
    fontWeight: '600',
  },
  meta: {
    color: THEME.colors.textSecondary,
    fontSize: 11.5,
  },
});
