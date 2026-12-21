import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { THEME } from '@/constants/theme';
import { aggregator } from '@cinebox/core/providers';
import { downloaderService, vlcService } from '@/services';
import { useAppStore } from '@/store';
import { DownloadItem, PreferredQuality, WatchHistoryItem } from '@/types';
import {
  cleanDisplayTitle,
  findMatchingOfflineDownload,
  optimizeImageUrl,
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
        releaseName: source.title || item.releaseName || source.sourceLabel,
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
  onFocusItem?: (item: WatchHistoryItem) => void;
  style?: StyleProp<ViewStyle>;
}

const DEFAULT_CARD_WIDTH = Platform.isTV ? 248 : 212;
const ANDROID_FADE_DURATION = Platform.OS === 'android' ? 0 : undefined;

/**
 * Widescreen Continue Watching card with still frame, dark scrim, episode chip, and GPU progress bar.
 */
export const ContinueWatchingCard: React.FC<ContinueWatchingCardProps> = React.memo(
  function ContinueWatchingCard({
    item,
    width = DEFAULT_CARD_WIDTH,
    preferredFocus = false,
    onFocus,
    onFocusItem,
    style,
  }) {
    const router = useRouter();
    const preferredQuality = useAppStore((s) => s.preferredQuality);
    const preferredLanguage = useAppStore((s) => s.preferredLanguage);
    const removeFromHistory = useAppStore((s) => s.removeFromHistory);
    const isSeries = item.season !== undefined && item.episode !== undefined;
    const offlineDownload = useAppStore(
      useCallback(
        (s) =>
          s.downloads.length > 0
            ? findMatchingOfflineDownload(s.downloads, {
                mediaId: item.mediaId,
                title: item.title,
                mediaType: isSeries ? 'series' : 'movie',
                season: item.season,
                episode: item.episode,
                releaseName: item.releaseName,
              })
            : undefined,
        [item.mediaId, item.title, isSeries, item.season, item.episode, item.releaseName]
      )
    );

    const [isFocused, setIsFocused] = useState(false);
    const [isRemoveFocused, setIsRemoveFocused] = useState(false);
    const [isResuming, setIsResuming] = useState(false);
    const mountedRef = useRef(true);
    const scrimGradId = `cwScrim_${useId().replace(/[^a-zA-Z0-9_-]/g, '_')}`;

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    const progressRatio = useMemo(() => {
      if (!item.durationSeconds || item.durationSeconds <= 0) return 0.08;
      const ratio = item.positionSeconds / item.durationSeconds;
      return Math.max(0.05, Math.min(1, ratio));
    }, [item.positionSeconds, item.durationSeconds]);

    const remainingLabel = useMemo(() => formatRemainingLabel(item), [item]);
    const displayTitle = useMemo(() => {
      const cleaned = cleanDisplayTitle(item.title);
      if (!isSeries) return cleaned;
      return cleaned.replace(/\s*\(\s*Season\s*\d+\s*\)\s*$/i, '').trim() || cleaned;
    }, [item.title, isSeries]);
    const typeTag = isSeries
      ? `S${item.season} · E${item.episode && item.episode < 10 ? `0${item.episode}` : item.episode}`
      : 'Film';

    const mediaHeight = Math.round((width * 9) / 16);
    const artworkUri = optimizeImageUrl(
      item.backdropUrl || item.posterUrl,
      width > 300 ? 'w780' : 'w342'
    );

    const openDetailsFallback = useCallback(() => {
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
    }, [router, item.provider, item.mediaId, item.title, item.posterUrl, item.positionSeconds, isSeries]);

    const handleResume = useCallback(async () => {
      if (isResuming) return;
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
    }, [isResuming, item, offlineDownload, preferredQuality, preferredLanguage, openDetailsFallback]);

    const confirmRemove = useCallback(() => {
      Alert.alert(
        'Remove from Continue Watching',
        `Remove "${displayTitle}" from your watch history?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () => removeFromHistory(item.mediaId, item.season, item.episode, item.provider),
          },
        ]
      );
    }, [displayTitle, removeFromHistory, item.mediaId, item.season, item.episode, item.provider]);

    const handleCardFocus = useCallback(() => {
      setIsFocused(true);
      onFocus?.();
      onFocusItem?.(item);
    }, [onFocus, onFocusItem, item]);

    const handleCardBlur = useCallback(() => {
      setIsFocused(false);
    }, []);

    const handleRemoveFocus = useCallback(() => {
      setIsRemoveFocused(true);
      onFocus?.();
      onFocusItem?.(item);
    }, [onFocus, onFocusItem, item]);

    const handleRemoveBlur = useCallback(() => {
      setIsRemoveFocused(false);
    }, []);

    const cardActive = isFocused || isRemoveFocused;

    return (
      <View style={[{ width }, style]}>
        <View style={styles.card}>
          <Pressable
            focusable
            hasTVPreferredFocus={preferredFocus}
            accessibilityRole="button"
            accessibilityLabel={`Resume ${displayTitle}, ${typeTag}, ${remainingLabel}`}
            onPress={handleResume}
            onLongPress={confirmRemove}
            onFocus={handleCardFocus}
            onBlur={handleCardBlur}
            style={({ pressed }) => [
              styles.mediaFrame,
              { height: mediaHeight },
              cardActive && styles.mediaFrameFocused,
              pressed && !Platform.isTV && styles.mediaFramePressed,
            ]}>
            {artworkUri ? (
              <Image
                source={{ uri: artworkUri }}
                style={styles.artwork}
                resizeMode="cover"
                resizeMethod="resize"
                fadeDuration={ANDROID_FADE_DURATION}
              />
            ) : (
              <View style={styles.fallbackFrame}>
                <Ionicons name="film-outline" size={26} color={THEME.colors.textMuted} />
              </View>
            )}

            <View pointerEvents="none" style={styles.scrimGradient}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id={scrimGradId} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor="#12151b" stopOpacity="0.1" />
                    <Stop offset="52%" stopColor="#12151b" stopOpacity="0.28" />
                    <Stop offset="100%" stopColor="#12151b" stopOpacity="0.92" />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${scrimGradId})`} />
              </Svg>
            </View>

            <View style={styles.topRow}>
              <View style={styles.tagPill}>
                <Text style={styles.tagText}>{typeTag}</Text>
              </View>
              {offlineDownload ? (
                <View style={[styles.tagPill, styles.offlinePill]}>
                  <Ionicons name="checkmark-circle" size={10} color={THEME.colors.success} />
                  <Text style={styles.offlineText}>Offline</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.bottomRow}>
              <Text style={styles.remainingOverlay}>{remainingLabel}</Text>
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
            </View>

            <View style={styles.progressTrackWrap}>
              <ScaleProgressBar
                progress={progressRatio}
                height={3}
                fillColor={THEME.colors.primary}
                trackColor="rgba(237, 233, 223, 0.22)"
                animated={false}
              />
            </View>
          </Pressable>

          <View style={styles.footer}>
            <Pressable
              focusable={false}
              accessible={false}
              onPress={handleResume}
              onLongPress={confirmRemove}
              style={styles.footerCopy}>
              <Text style={[styles.title, cardActive && styles.titleFocused]} numberOfLines={1}>
                {displayTitle}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {isResuming
                  ? 'Preparing stream...'
                  : item.episodeTitle
                    ? item.episodeTitle
                    : item.season !== undefined && item.episode !== undefined
                      ? `Season ${item.season} · Ep ${item.episode}`
                      : 'Continue watching'}
              </Text>
            </Pressable>

            <Pressable
              focusable
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${displayTitle} from Continue Watching`}
              onFocus={handleRemoveFocus}
              onBlur={handleRemoveBlur}
              onPress={confirmRemove}
              style={({ pressed }) => [
                styles.removeBtn,
                isRemoveFocused && styles.removeBtnFocused,
                pressed && { opacity: 0.7 },
              ]}>
              <Ionicons
                name="close"
                size={14}
                color={isRemoveFocused ? THEME.colors.primary : THEME.colors.textMuted}
              />
            </Pressable>
          </View>
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  card: {
    overflow: 'visible',
  },
  mediaFrame: {
    width: '100%',
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: THEME.colors.tile,
    position: 'relative',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(237, 233, 223, 0.08)',
  },
  mediaFrameFocused: {
    borderWidth: 2,
    borderColor: THEME.colors.primary,
  },
  mediaFramePressed: {
    opacity: 0.9,
    transform: [{ scale: 0.975 }],
  },
  artwork: {
    width: '100%',
    height: '100%',
  },
  scrimGradient: {
    ...StyleSheet.absoluteFill,
  },
  fallbackFrame: {
    ...StyleSheet.absoluteFill,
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
    backgroundColor: 'rgba(18, 21, 27, 0.72)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.full,
  },
  tagText: {
    color: THEME.colors.text,
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  offlinePill: {
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.4)',
    backgroundColor: 'rgba(18, 21, 27, 0.82)',
  },
  offlineText: {
    color: THEME.colors.success,
    fontSize: 10,
    fontWeight: '600',
  },
  bottomRow: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  playCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(28, 32, 40, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(237, 233, 223, 0.2)',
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
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  progressTrackWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    paddingLeft: 2,
    gap: 6,
  },
  footerCopy: {
    flex: 1,
    gap: 2,
  },
  removeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeBtnFocused: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  title: {
    color: THEME.colors.text,
    fontSize: 13.5,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  titleFocused: {
    color: THEME.colors.primary,
  },
  meta: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
  },
});
