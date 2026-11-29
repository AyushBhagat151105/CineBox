import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { aggregator } from '@/providers';
import { downloaderService, vlcService } from '@/services';
import { useAppStore } from '@/store';
import { WatchHistoryItem } from '@/types';
import { THEME } from '@/constants/theme';
import {
  cleanDisplayTitle,
  findMatchingOfflineDownload,
  sortReleasesByPreference,
} from '@/utils';
import { ScaleProgressBar } from './ui/ScaleProgressBar';

interface ContinueWatchingCardProps {
  item: WatchHistoryItem;
  onPress?: () => void;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const ContinueWatchingCard: React.FC<ContinueWatchingCardProps> = React.memo(({ item }) => {
  const router = useRouter();
  const [isResuming, setIsResuming] = useState(false);
  const [isCardFocused, setIsCardFocused] = useState(false);
  const scale = useSharedValue(1);

  const removeFromHistory = useAppStore((s) => s.removeFromHistory);
  const preferredPlayer = useAppStore((s) => s.preferredPlayer);
  const preferredQuality = useAppStore((s) => s.preferredQuality);
  const preferredLanguage = useAppStore((s) => s.preferredLanguage);
  const isSeriesItem = item.season !== undefined && item.episode !== undefined;
  const offlineDownload = useAppStore((s) =>
    findMatchingOfflineDownload(s.downloads, {
      mediaId: item.mediaId,
      title: item.title,
      mediaType: isSeriesItem ? 'series' : 'movie',
      season: item.season,
      episode: item.episode,
    })
  );

  const isOffline = !!offlineDownload;
  const progressFraction =
    item.durationSeconds > 0
      ? Math.max(0.03, Math.min(1, item.positionSeconds / item.durationSeconds))
      : 0;

  const isSeries = item.season !== undefined && item.episode !== undefined;
  const imageUri = item.backdropUrl || item.posterUrl;

  const formatTimeLeft = (secs: number) => {
    const mins = Math.max(1, Math.floor(secs / 60));
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return hrs > 0 ? `${hrs}h ${remMins}m left` : `${mins}m left`;
  };

  const timeLeft = Math.max(0, item.durationSeconds - item.positionSeconds);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handleResume = async () => {
    if (isResuming) return;
    setIsResuming(true);
    try {
      if (offlineDownload) {
        const launched = await downloaderService.playOffline(offlineDownload, item.positionSeconds);
        if (launched) return;
      }

      const releases = await aggregator.getAllReleases([
        { provider: item.provider, id: item.mediaId },
      ]);

      if (releases.length > 0) {
        let candidates = releases;
        if (item.episode !== undefined) {
          const epMatches = releases.filter(
            (r) =>
              r.episode === item.episode && (item.season === undefined || r.season === item.season)
          );
          if (epMatches.length > 0) candidates = epMatches;
        }

        const sortedCandidates = sortReleasesByPreference(
          candidates,
          preferredQuality,
          preferredLanguage
        );
        const source = await aggregator.resolveWithFallback(sortedCandidates);
        const matchedRelease =
          sortedCandidates.find((r) => r.filename === source.title) || sortedCandidates[0];

        await vlcService.launch({
          streamUrl: source.url,
          title: cleanDisplayTitle(item.title),
          mediaId: item.mediaId,
          provider: item.provider,
          posterUrl: item.posterUrl,
          backdropUrl: item.backdropUrl,
          releaseName: matchedRelease?.releaseName || matchedRelease?.filename || item.releaseName,
          season: item.season,
          episode: item.episode,
          resumeSeconds: item.positionSeconds,
          durationSeconds: item.durationSeconds,
          isSeekable: source.isSeekable,
          candidates: sortedCandidates,
          allReleases: releases,
          headers: source.headers,
          forceChooser: preferredPlayer === 'chooser' || preferredPlayer === 'ask',
        });
        return;
      }
    } catch {
      // Seamless fallback to details screen
    } finally {
      setIsResuming(false);
    }

    router.push({
      pathname: '/details',
      params: {
        provider: item.provider,
        id: item.mediaId,
        title: item.title,
        posterUrl: item.posterUrl || '',
        resumeSeconds: item.positionSeconds.toString(),
      },
    });
  };

  const handleLongPress = () => {
    Alert.alert(
      'Remove from Continue Watching',
      `Remove "${cleanDisplayTitle(item.title)}" from your continue watching list?`,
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
    <AnimatedPressable
      focusable={true}
      onFocus={() => {
        setIsCardFocused(true);
        scale.value = withSpring(1.03, { damping: 16, stiffness: 260 });
      }}
      onBlur={() => {
        setIsCardFocused(false);
        scale.value = withSpring(1, { damping: 16, stiffness: 260 });
      }}
      onPressIn={() => {
        scale.value = withSpring(THEME.motion.pressScale, { damping: 18, stiffness: 320 });
      }}
      onPressOut={() => {
        scale.value = withSpring(isCardFocused ? 1.03 : 1, { damping: 16, stiffness: 260 });
      }}
      onPress={handleResume}
      onLongPress={handleLongPress}
      style={[styles.card, isCardFocused && styles.cardFocused, animatedStyle]}>
      <View pointerEvents="none" style={styles.upperRim} />

      <View style={styles.thumbnailContainer}>
        {imageUri ? (
          <Image source={{ uri: imageUri }} style={styles.thumbnail} resizeMode="cover" />
        ) : (
          <View style={styles.fallbackThumbnail}>
            <Ionicons name="film-outline" size={28} color={THEME.colors.textMuted} />
          </View>
        )}

        <View style={styles.topBadgeRow}>
          {isSeries ? (
            <View style={styles.topPill}>
              <Text style={styles.topPillText}>
                S{item.season}:E{item.episode}
              </Text>
            </View>
          ) : (
            <View />
          )}

          {isOffline ? (
            <View style={styles.topPill}>
              <Ionicons name="arrow-down-circle" size={11} color={THEME.colors.success} />
              <Text style={[styles.topPillText, { color: THEME.colors.success }]}>Offline</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.playOrb}>
          {isResuming ? (
            <ActivityIndicator size="small" color={THEME.colors.headingLight} />
          ) : (
            <Ionicons name="play" size={16} color={THEME.colors.headingLight} style={{ marginLeft: 2 }} />
          )}
        </View>
      </View>

      <View style={styles.progressWrap}>
        <ScaleProgressBar
          progress={progressFraction}
          height={3}
          fillColor={THEME.colors.buttonGlow}
          trackColor="rgba(186, 207, 247, 0.14)"
          animated={false}
        />
      </View>

      <View style={styles.info}>
        <Text numberOfLines={1} style={styles.title}>
          {cleanDisplayTitle(item.title)}
        </Text>
        <View style={styles.subRow}>
          <Text numberOfLines={1} style={styles.subtitle}>
            {isSeries
              ? item.episodeTitle
                ? `Ep ${item.episode} · ${item.episodeTitle}`
                : `Episode ${item.episode}`
              : item.provider === 'fourkhdhub'
                ? '4KHDHub'
                : 'HDHub4u'}
          </Text>
          {timeLeft > 0 ? <Text style={styles.timeLeft}>{formatTimeLeft(timeLeft)}</Text> : null}
        </View>
      </View>
    </AnimatedPressable>
  );
});

const styles = StyleSheet.create({
  card: {
    width: 226,
    backgroundColor: THEME.colors.tile,
    borderRadius: THEME.borderRadius.lg,
    marginRight: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: THEME.colors.border,
    position: 'relative',
  },
  cardFocused: {
    borderColor: THEME.colors.buttonGlow,
    borderWidth: 2,
    zIndex: 10,
  },
  upperRim: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    height: 1,
    backgroundColor: THEME.colors.upperRim,
    zIndex: 3,
    opacity: 0.7,
  },
  thumbnailContainer: {
    width: '100%',
    height: 126,
    position: 'relative',
    backgroundColor: '#070811',
  },
  thumbnail: {
    width: '100%',
    height: '100%',
  },
  fallbackThumbnail: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBadgeRow: {
    position: 'absolute',
    top: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  topPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(5, 6, 15, 0.84)',
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
    borderRadius: THEME.borderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  topPillText: {
    color: THEME.colors.actionInk,
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  playOrb: {
    position: 'absolute',
    alignSelf: 'center',
    top: '50%',
    marginTop: -19,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(16, 18, 29, 0.85)',
    borderWidth: 1,
    borderColor: THEME.colors.upperRim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressWrap: {
    paddingHorizontal: 0,
  },
  info: {
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 3,
  },
  title: {
    color: THEME.colors.headingLight,
    fontSize: 13.5,
    fontWeight: '500',
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  subtitle: {
    flex: 1,
    color: THEME.colors.textMuted,
    fontSize: 11.5,
  },
  timeLeft: {
    color: THEME.colors.headingBlue,
    fontSize: 11,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
});
