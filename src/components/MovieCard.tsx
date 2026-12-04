import React, { useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useNavigation, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { CatalogItem } from '@/types';
import { useAppStore } from '@/store';
import { THEME } from '@/constants/theme';
import { cleanDisplayTitle, findMatchingOfflineDownload } from '@/utils';

interface MovieCardProps {
  item: CatalogItem;
  width?: number;
  height?: number;
  showProviders?: boolean;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const isTV = Platform.isTV || SCREEN_WIDTH > 800;
const DEFAULT_WIDTH = isTV ? 150 : Math.floor((SCREEN_WIDTH - 48) / 3);
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const MovieCard: React.FC<MovieCardProps> = React.memo(
  ({ item, width = DEFAULT_WIDTH, height, showProviders = true }) => {
    const router = useRouter();
    const navigation = useNavigation();
    const returnListener = useRef<(() => void) | undefined>(undefined);
    const [restoreFocus, setRestoreFocus] = useState(false);
    useEffect(() => () => returnListener.current?.(), []);
    const [isFocused, setIsFocused] = useState(false);
    const scale = useSharedValue(1);
    const isOffline = useAppStore((s) =>
      Boolean(
        findMatchingOfflineDownload(s.downloads, {
          mediaId: item.id.value,
          title: item.title,
          mediaType: item.mediaType,
        })
      )
    );

    const cardHeight = height || Math.round(width * 1.48);
    const cleanedTitle = cleanDisplayTitle(item.title);

    // Strictly cap poster overlays to ONE frosted top-right indicator (no badge soup)
    const topRightBadge = isOffline
      ? { label: 'Offline', color: THEME.colors.success, icon: 'checkmark-circle' as const }
      : item.rating
        ? { label: Number(item.rating).toFixed(1), color: THEME.colors.headingLight, icon: 'star' as const }
        : item.mediaType === 'series'
          ? { label: 'Series', color: THEME.colors.headingBlue, icon: undefined }
          : null;

    const providerLabel =
      showProviders && item.availableProviders?.length
        ? item.availableProviders[0] === 'fourkhdhub'
          ? '4KHDHub'
          : 'HDHub4u'
        : null;

    const metaParts = [item.year, item.mediaType === 'series' ? 'Series' : undefined, providerLabel]
      .filter(Boolean)
      .join(' · ');

    const animatedStyle = useAnimatedStyle(() => ({
      transform: [{ scale: scale.value }],
    }));

    const handlePress = () => {
      if (Platform.isTV) {
        returnListener.current?.();
        returnListener.current = navigation.addListener('focus', () => {
          returnListener.current?.();
          returnListener.current = undefined;
          setRestoreFocus(true);
        });
      }
      router.push({
        pathname: '/details',
        params: {
          provider: item.id.provider,
          id: item.id.value,
          title: cleanedTitle,
          year: item.year || '',
          posterUrl: item.posterUrl || '',
          mediaType: item.mediaType,
        },
      });
    };

    return (
      <AnimatedPressable
        focusable
        hasTVPreferredFocus={restoreFocus}
        onFocus={() => {
          setRestoreFocus(false);
          setIsFocused(true);
          scale.value = withSpring(1.04, { damping: 16, stiffness: 260 });
        }}
        onBlur={() => {
          setIsFocused(false);
          scale.value = withSpring(1, { damping: 16, stiffness: 260 });
        }}
        onPressIn={() => {
          scale.value = withSpring(THEME.motion.pressScale, { damping: 18, stiffness: 320 });
        }}
        onPressOut={() => {
          scale.value = withSpring(isFocused ? 1.04 : 1, { damping: 16, stiffness: 260 });
        }}
        onPress={handlePress}
        style={[styles.container, { width }, isFocused && styles.containerFocused, animatedStyle]}>
        <View
          style={[
            styles.posterContainer,
            { height: cardHeight },
            isFocused && styles.posterFocused,
          ]}>
          {/* Cool upper rim highlight */}
          <View pointerEvents="none" style={styles.upperRim} />

          {item.posterUrl ? (
            <Image source={{ uri: item.posterUrl }} style={styles.poster} resizeMode="cover" />
          ) : (
            <View style={styles.fallbackPoster}>
              <Ionicons name="film-outline" size={28} color={THEME.colors.textMuted} />
            </View>
          )}

          {topRightBadge ? (
            <View style={styles.cornerPill}>
              {topRightBadge.icon ? (
                <Ionicons name={topRightBadge.icon} size={10} color={topRightBadge.color} />
              ) : null}
              <Text style={[styles.cornerPillText, { color: topRightBadge.color }]}>
                {topRightBadge.label}
              </Text>
            </View>
          ) : null}
        </View>

        <Text numberOfLines={1} style={[styles.title, isFocused && styles.titleFocused]}>
          {cleanedTitle}
        </Text>

        {metaParts ? (
          <Text numberOfLines={1} style={styles.metaText}>
            {metaParts}
          </Text>
        ) : null}
      </AnimatedPressable>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    marginRight: 10,
    marginBottom: 14,
  },
  containerFocused: {
    zIndex: 10,
  },
  posterContainer: {
    borderRadius: THEME.borderRadius.lg,
    overflow: 'hidden',
    backgroundColor: THEME.colors.tile,
    position: 'relative',
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  posterFocused: {
    borderColor: THEME.colors.buttonGlow,
    borderWidth: 2,
  },
  upperRim: {
    position: 'absolute',
    top: 0,
    left: 12,
    right: 12,
    height: 1,
    backgroundColor: THEME.colors.upperRim,
    zIndex: 2,
    opacity: 0.7,
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  fallbackPoster: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.tile,
  },
  cornerPill: {
    position: 'absolute',
    top: 7,
    right: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(5, 6, 15, 0.82)',
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
  },
  cornerPillText: {
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  title: {
    color: THEME.colors.textQuote,
    fontSize: 13,
    fontWeight: '500',
    marginTop: 7,
    letterSpacing: 0,
  },
  titleFocused: {
    color: THEME.colors.headingLight,
  },
  metaText: {
    color: THEME.colors.textMuted,
    fontSize: 11,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
});
