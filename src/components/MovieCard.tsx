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
import {
  cleanDisplayTitle,
  findMatchingOfflineDownload,
  optimizeImageUrl,
} from '@/utils';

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
  const formattedRating =
    item.rating && Number.isFinite(Number(item.rating)) && Number(item.rating) > 0
      ? Number(item.rating).toFixed(1)
      : null;

  const secondaryLabel = formattedRating
    ? null
    : item.mediaType === 'series'
      ? 'Series'
      : !item.year
        ? 'Movie'
        : null;
  const accessibilityMeta = [item.year, formattedRating ? `Rated ${formattedRating}` : secondaryLabel]
    .filter(Boolean)
    .join(', ');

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
      accessibilityLabel={`${cleanedTitle}${accessibilityMeta ? `, ${accessibilityMeta}` : ''}`}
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

        {isOffline ? (
          <View style={styles.offlinePill}>
            <Ionicons name="checkmark-circle" size={11} color={THEME.colors.success} />
            <Text style={styles.offlinePillText}>Offline</Text>
          </View>
        ) : null}
      </View>

      <Text numberOfLines={1} style={[styles.title, isFocused && styles.titleFocused]}>
        {cleanedTitle}
      </Text>

      {item.year || formattedRating || secondaryLabel ? (
        <View style={styles.metaRow}>
          {item.year ? <Text style={styles.metaText}>{item.year}</Text> : null}
          {item.year && (formattedRating || secondaryLabel) ? (
            <Text style={styles.metaDot}>·</Text>
          ) : null}
          {formattedRating ? (
            <View style={styles.ratingInline}>
              <Ionicons name="star" size={10.5} color={THEME.colors.primary} />
              <Text style={styles.ratingValue}>{formattedRating}</Text>
            </View>
          ) : secondaryLabel ? (
            <Text style={styles.metaText}>{secondaryLabel}</Text>
          ) : null}
        </View>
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
    transform: [{ scale: 1.03 }],
  },
  containerPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.965 }],
  },
  posterContainer: {
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: THEME.colors.tile,
    position: 'relative',
    borderWidth: 1,
    borderColor: 'rgba(237, 233, 223, 0.08)',
  },
  posterFocused: {
    borderWidth: 2,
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
  offlinePill: {
    position: 'absolute',
    top: 7,
    right: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(18, 21, 27, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.35)',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: THEME.borderRadius.full,
  },
  offlinePillText: {
    color: THEME.colors.success,
    fontSize: 10,
    fontWeight: '600',
  },
  title: {
    color: THEME.colors.text,
    fontSize: Platform.isTV ? 15 : 13.5,
    fontWeight: '600',
    marginTop: 8,
    letterSpacing: -0.1,
  },
  titleFocused: {
    color: THEME.colors.primary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2.5,
  },
  metaText: {
    color: THEME.colors.textMuted,
    fontSize: Platform.isTV ? 12.5 : 11.5,
    fontVariant: ['tabular-nums'],
  },
  metaDot: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
  },
  ratingInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  ratingValue: {
    color: THEME.colors.textQuote,
    fontSize: Platform.isTV ? 12.5 : 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
