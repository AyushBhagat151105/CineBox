import React, { useCallback, useState } from 'react';
import {
  Image,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { CatalogItem } from '@/types';
import { useAppStore } from '@/store';
import { THEME } from '@/constants/theme';
import { cleanDisplayTitle, findMatchingOfflineDownload, optimizeImageUrl } from '@/utils';

interface MovieCardProps {
  item: CatalogItem;
  width?: number;
  height?: number;
  showProviders?: boolean;
  preferredFocus?: boolean;
  focusTag?: string;
  onFocus?: () => void;
  onFocusItem?: (item: CatalogItem, focusTag?: string) => void;
  onOpen?: () => void;
  style?: StyleProp<ViewStyle>;
}

const ANDROID_FADE_DURATION = Platform.OS === 'android' ? 0 : undefined;

export const MovieCard: React.FC<MovieCardProps> = React.memo(function MovieCard({
  item,
  width,
  height,
  showProviders = true,
  preferredFocus = false,
  focusTag,
  onFocus,
  onFocusItem,
  onOpen,
  style,
}) {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const resolvedWidth =
    width ?? (Platform.isTV || windowWidth > 800 ? 150 : Math.floor((windowWidth - 48) / 3));

  const [isFocused, setIsFocused] = useState(false);
  const [failedPrimaryUri, setFailedPrimaryUri] = useState<string | undefined>(undefined);
  const [failedFallbackUri, setFailedFallbackUri] = useState<string | undefined>(undefined);
  const activePosterUri =
    item.posterUrl && failedPrimaryUri !== item.posterUrl
      ? item.posterUrl
      : item.fallbackPosterUrl && failedFallbackUri !== item.fallbackPosterUrl
        ? item.fallbackPosterUrl
        : undefined;
  const displayPosterUri = optimizeImageUrl(activePosterUri, resolvedWidth > 260 ? 'w780' : 'w342');
  const isOffline = useAppStore(
    useCallback(
      (s) =>
        s.downloads.length > 0 &&
        Boolean(
          findMatchingOfflineDownload(s.downloads, {
            mediaId: item.id.value,
            title: item.title,
            mediaType: item.mediaType,
          })
        ),
      [item.id.value, item.title, item.mediaType]
    )
  );

  const cardHeight = height || Math.round(resolvedWidth * 1.48);
  const cleanedTitle = cleanDisplayTitle(item.title);

  const topRightBadge = isOffline
    ? { label: 'Offline', color: THEME.colors.success, icon: 'checkmark-circle' as const }
    : item.rating
      ? { label: Number(item.rating).toFixed(1), color: THEME.colors.primary, icon: 'star' as const }
      : item.mediaType === 'series'
        ? { label: 'Series', color: THEME.colors.text, icon: undefined }
        : null;

  const providerLabel =
    showProviders && item.availableProviders?.length
      ? item.availableProviders[0] === 'fourkhdhub'
        ? '4KHDHub'
        : 'HDHub4u'
      : null;

  const typeLabel = item.mediaType === 'series' ? 'Series' : 'Movie';
  const metaParts = [item.year, typeLabel, providerLabel].filter(Boolean).join(' · ');

  const handlePress = useCallback(() => {
    onOpen?.();
    router.push({
      pathname: '/details',
      params: {
        provider: item.id.provider,
        id: item.id.value,
        title: cleanedTitle,
        year: item.year || '',
        posterUrl: item.posterUrl || '',
        mediaType: item.mediaType,
        ...(item.providerIds ? { providerIds: JSON.stringify(item.providerIds) } : {}),
      },
    });
  }, [
    onOpen,
    router,
    item.id.provider,
    item.id.value,
    item.providerIds,
    cleanedTitle,
    item.year,
    item.posterUrl,
    item.mediaType,
  ]);

  const handleFocus = useCallback(() => {
    setIsFocused(true);
    onFocus?.();
    onFocusItem?.(item, focusTag);
  }, [onFocus, onFocusItem, item, focusTag]);

  const handleBlur = useCallback(() => {
    setIsFocused(false);
  }, []);

  return (
    <Pressable
      focusable
      accessibilityRole="button"
      accessibilityLabel={`${cleanedTitle}${metaParts ? `, ${metaParts}` : ''}`}
      hasTVPreferredFocus={preferredFocus}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.container,
        { width: resolvedWidth },
        isFocused && styles.containerFocused,
        pressed && !Platform.isTV && styles.containerPressed,
        style,
      ]}>
      <View
        style={[
          styles.posterContainer,
          { height: cardHeight },
          isFocused && styles.posterFocused,
        ]}>
        {displayPosterUri ? (
          <Image
            source={{ uri: displayPosterUri }}
            style={styles.poster}
            resizeMode="cover"
            resizeMethod="resize"
            fadeDuration={ANDROID_FADE_DURATION}
            onError={() => {
              if (activePosterUri === item.posterUrl) {
                setFailedPrimaryUri(item.posterUrl);
              } else if (activePosterUri === item.fallbackPosterUrl) {
                setFailedFallbackUri(item.fallbackPosterUrl);
              }
            }}
          />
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
    </Pressable>
  );
});

const styles = StyleSheet.create({
  container: {
    marginBottom: 14,
  },
  containerFocused: {
    zIndex: 10,
  },
  containerPressed: {
    opacity: 0.86,
    transform: [{ scale: 0.97 }],
  },
  posterContainer: {
    borderRadius: THEME.borderRadius.sm,
    overflow: 'hidden',
    backgroundColor: THEME.colors.tile,
    position: 'relative',
    borderWidth: 2,
    borderColor: THEME.colors.borderSubtle,
  },
  posterFocused: {
    borderColor: THEME.colors.primary,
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
    backgroundColor: THEME.colors.scrim,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.xs,
  },
  cornerPillText: {
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  title: {
    color: THEME.colors.textSecondary,
    fontSize: Platform.isTV ? 15 : 13.5,
    fontWeight: '500',
    marginTop: 7,
    letterSpacing: 0,
  },
  titleFocused: {
    color: THEME.colors.text,
    fontWeight: '600',
  },
  metaText: {
    color: THEME.colors.textMuted,
    fontSize: Platform.isTV ? 12.5 : 11.5,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
});
