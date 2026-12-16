import React, {
  ComponentRef,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  FlatList,
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ContinueWatchingCard,
  GlowingCapsule,
  MovieCard,
  RuledEyebrow,
  ScaleProgressBar,
  formatRemainingLabel,
  resumeHistoryItem,
} from '@/components';
import { THEME } from '@/constants/theme';
import { aggregator } from '@/providers';
import {
  HomeCuratedFeeds,
  buildHomeSpotlightDeck,
  downloaderService,
  fetchHomeCuratedFeeds,
  vlcService,
} from '@/services';
import { useAppStore } from '@/store';
import { CatalogItem, FavoriteItem, ProviderId, WatchHistoryItem } from '@/types';
import {
  cleanDisplayTitle,
  findMatchingOfflineDownload,
  optimizeImageUrl,
  sortReleasesByPreference,
} from '@/utils';
import { useResponsiveLayout } from '@/utils/responsive';

const ANDROID_FADE_DURATION = Platform.OS === 'android' ? 0 : undefined;
const HERO_AUTO_ADVANCE_MS = 6000;

const EMPTY_FEEDS: HomeCuratedFeeds = {
  topRatedImdb: [],
  trendingMovies: [],
  popularSeries: [],
  latestReleases: [],
  fourKUhd: [],
  actionThrillers: [],
  sciFiPicks: [],
  bollywoodHindi: [],
  gujaratiMovies: [],
};

function hasAnyFeedItems(feeds: HomeCuratedFeeds): boolean {
  return Object.values(feeds).some((shelf) => shelf.length > 0);
}

interface HeroTarget {
  key: string;
  eyebrow: string;
  title: string;
  mediaId: string;
  provider: CatalogItem['id']['provider'];
  providerIds?: CatalogItem['providerIds'];
  mediaType: CatalogItem['mediaType'];
  posterUrl?: string;
  backdropUrl?: string;
  year?: string;
  rating?: string;
  description?: string;
  availableProviders: CatalogItem['availableProviders'];
  historyItem?: WatchHistoryItem;
}

function catalogToHero(item: CatalogItem, eyebrow: string): HeroTarget {
  return {
    key: `cat-${item.id.provider}-${item.id.value}`,
    eyebrow,
    title: cleanDisplayTitle(item.title),
    mediaId: item.id.value,
    provider: item.id.provider,
    providerIds: item.providerIds,
    mediaType: item.mediaType,
    posterUrl: item.posterUrl,
    backdropUrl: item.backdropUrl,
    year: item.year,
    rating: item.rating,
    description: item.description,
    availableProviders: item.availableProviders,
  };
}

function historyToHero(item: WatchHistoryItem): HeroTarget {
  const isSeries = item.season !== undefined && item.episode !== undefined;
  return {
    key: `hist-${item.provider}-${item.mediaId}-${item.season || 0}-${item.episode || 0}`,
    eyebrow: 'Resume watching',
    title: cleanDisplayTitle(item.title),
    mediaId: item.mediaId,
    provider: item.provider,
    mediaType: isSeries ? 'series' : 'movie',
    posterUrl: item.posterUrl,
    backdropUrl: item.backdropUrl,
    description: item.episodeTitle
      ? `Episode: ${item.episodeTitle}`
      : 'Pick up right where you paused.',
    availableProviders: [item.provider],
    historyItem: item,
  };
}

function favoriteToCatalog(fav: FavoriteItem): CatalogItem {
  return {
    id: { provider: fav.provider, value: fav.mediaId },
    title: fav.title,
    mediaType: fav.mediaType,
    year: fav.year,
    posterUrl: fav.posterUrl,
    availableProviders: [fav.provider],
  };
}

interface HeroShowcaseRef {
  schedulePreview: (target: HeroTarget) => void;
}

interface HeroShowcaseProps {
  spotlightTargets: HeroTarget[];
  isScreenFocused: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  isWide: boolean;
  isTV: boolean;
  horizontalPadding: number;
  onRefresh: () => void;
  onScrollToTop: () => void;
}

const HeroShowcase = React.memo(
  forwardRef<HeroShowcaseRef, HeroShowcaseProps>(function HeroShowcase(
    {
      spotlightTargets,
      isScreenFocused,
      isLoading,
      isRefreshing,
      isWide,
      isTV,
      horizontalPadding,
      onRefresh,
      onScrollToTop,
    },
    ref
  ) {
    const router = useRouter();
    const preferredQuality = useAppStore((s) => s.preferredQuality);
    const preferredLanguage = useAppStore((s) => s.preferredLanguage);
    const toggleFavorite = useAppStore((s) => s.toggleFavorite);

    const [slideIndex, setSlideIndex] = useState(0);
    const [manualInteractionTick, setManualInteractionTick] = useState(0);
    const [focusedHero, setFocusedHero] = useState<HeroTarget | null>(null);
    const [isHeroLaunching, setIsHeroLaunching] = useState(false);
    const [failedBackdropUri, setFailedBackdropUri] = useState<string | undefined>(undefined);
    const [failedPosterUri, setFailedPosterUri] = useState<string | undefined>(undefined);

    const mountedRef = useRef(true);
    const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        if (previewTimerRef.current) {
          clearTimeout(previewTimerRef.current);
        }
      };
    }, []);

    useEffect(() => {
      setSlideIndex((prev) => (spotlightTargets.length > 0 ? prev % spotlightTargets.length : 0));
    }, [spotlightTargets.length]);

    useEffect(() => {
      if (
        !isScreenFocused ||
        focusedHero !== null ||
        spotlightTargets.length <= 1 ||
        isHeroLaunching
      ) {
        return;
      }

      const timer = setInterval(() => {
        setSlideIndex((prev) => (prev + 1) % spotlightTargets.length);
      }, HERO_AUTO_ADVANCE_MS);

      return () => clearInterval(timer);
    }, [
      isScreenFocused,
      focusedHero,
      spotlightTargets.length,
      isHeroLaunching,
      manualInteractionTick,
    ]);

    useImperativeHandle(
      ref,
      () => ({
        schedulePreview: (target: HeroTarget) => {
          if (previewTimerRef.current) {
            clearTimeout(previewTimerRef.current);
          }
          previewTimerRef.current = setTimeout(() => {
            if (!mountedRef.current) return;
            setFocusedHero((prev) =>
              prev?.key === target.key && prev?.eyebrow === target.eyebrow ? prev : target
            );
          }, 180);
        },
      }),
      []
    );

    const safeIndex =
      spotlightTargets.length > 0 ? Math.min(slideIndex, spotlightTargets.length - 1) : 0;
    const hero = focusedHero ?? spotlightTargets[safeIndex] ?? null;

    const selectSlide = useCallback(
      (idx: number) => {
        if (spotlightTargets.length === 0) return;
        const wrapped = ((idx % spotlightTargets.length) + spotlightTargets.length) % spotlightTargets.length;
        setFocusedHero(null);
        setSlideIndex(wrapped);
        setManualInteractionTick((t) => t + 1);
      },
      [spotlightTargets.length]
    );

    const heroSaved = useAppStore(
      useCallback(
        (s) => (hero ? s.favorites.some((f) => f.mediaId === hero.mediaId) : false),
        [hero]
      )
    );

    const heroOfflineDownload = useAppStore(
      useCallback(
        (s) =>
          hero && s.downloads.length > 0
            ? findMatchingOfflineDownload(s.downloads, {
                mediaId: hero.mediaId,
                title: hero.title,
                mediaType: hero.mediaType,
                season: hero.historyItem?.season,
                episode: hero.historyItem?.episode,
                releaseName: hero.historyItem?.releaseName,
              })
            : undefined,
        [hero]
      )
    );

    const openHeroDetails = useCallback(() => {
      if (!hero) return;
      router.push({
        pathname: '/details',
        params: {
          provider: hero.provider,
          id: hero.mediaId,
          title: hero.title,
          year: hero.year || '',
          posterUrl: hero.posterUrl || '',
          mediaType: hero.mediaType,
          ...(hero.providerIds ? { providerIds: JSON.stringify(hero.providerIds) } : {}),
          ...(hero.historyItem
            ? { resumeSeconds: hero.historyItem.positionSeconds.toString() }
            : {}),
        },
      });
    }, [hero, router]);

    const handleHeroPrimaryPress = useCallback(async () => {
      if (!hero || isHeroLaunching) return;
      if (hero.historyItem) {
        setIsHeroLaunching(true);
        await resumeHistoryItem(hero.historyItem, {
          offlineDownload: heroOfflineDownload,
          preferredQuality,
          preferredLanguage,
          onFallbackDetails: openHeroDetails,
        });
        if (mountedRef.current) {
          setIsHeroLaunching(false);
        }
        return;
      }

      if (hero.mediaType === 'series') {
        openHeroDetails();
        return;
      }

      setIsHeroLaunching(true);
      try {
        if (heroOfflineDownload) {
          const launchedOffline = await downloaderService.playOffline(heroOfflineDownload, 0);
          if (launchedOffline) return;
        }

        const targets: { provider: ProviderId; id: string }[] = [
          { provider: hero.provider, id: hero.mediaId },
        ];
        if (hero.providerIds) {
          for (const [prov, val] of Object.entries(hero.providerIds)) {
            if (
              typeof val === 'string' &&
              val.length > 0 &&
              !targets.some((t) => t.provider === prov && t.id === val)
            ) {
              targets.push({ provider: prov as ProviderId, id: val });
            }
          }
        }

        const releases = await aggregator.getAllReleases(targets, 0, 0);
        if (releases.length > 0) {
          const sorted = sortReleasesByPreference(releases, preferredQuality, preferredLanguage);
          const source = await aggregator.resolveWithFallback(sorted);
          const launched = await vlcService.launch({
            streamUrl: source.url,
            title: hero.title,
            mediaId: hero.mediaId,
            provider: hero.provider,
            posterUrl: hero.posterUrl || '',
            backdropUrl: hero.backdropUrl || hero.posterUrl || '',
            releaseName: source.title || sorted[0]?.filename,
            resumeSeconds: 0,
            isSeekable: source.isSeekable,
            candidates: sorted,
            allReleases: releases,
            headers: source.headers,
          });
          if (launched) return;
        }
      } catch {
        // Fall through to Details on any resolution issue
      } finally {
        if (mountedRef.current) {
          setIsHeroLaunching(false);
        }
      }
      openHeroDetails();
    }, [
      hero,
      isHeroLaunching,
      heroOfflineDownload,
      preferredQuality,
      preferredLanguage,
      openHeroDetails,
    ]);

    const handleHeroToggleSave = useCallback(() => {
      if (!hero) return;
      toggleFavorite({
        mediaId: hero.mediaId,
        provider: hero.provider,
        title: hero.title,
        posterUrl: hero.posterUrl,
        year: hero.year,
        mediaType: hero.mediaType,
      });
    }, [hero, toggleFavorite]);

    const heroPosterWidth = isWide ? 124 : 98;
    const heroPosterHeight = Math.round(heroPosterWidth * 1.48);

    const useTrueBackdrop = Boolean(
      hero?.backdropUrl && failedBackdropUri !== hero.backdropUrl
    );
    const rawHeroBackdrop = useTrueBackdrop
      ? hero?.backdropUrl
      : hero?.posterUrl && failedPosterUri !== hero.posterUrl
        ? hero.posterUrl
        : undefined;
    const heroBackdrop = optimizeImageUrl(rawHeroBackdrop, 'w780');
    const rawHeroPoster =
      hero?.posterUrl && failedPosterUri !== hero.posterUrl
        ? hero.posterUrl
        : hero?.backdropUrl && failedBackdropUri !== hero.backdropUrl
          ? hero.backdropUrl
          : undefined;
    const heroPoster = optimizeImageUrl(rawHeroPoster, 'w342');
    const heroProgress = useMemo(() => {
      const h = hero?.historyItem;
      if (!h || !h.durationSeconds || h.durationSeconds <= 0) return 0;
      return Math.max(0.04, Math.min(1, h.positionSeconds / h.durationSeconds));
    }, [hero?.historyItem]);

    if (isLoading && !hero) {
      return (
        <View
          style={[
            styles.heroSkeleton,
            {
              marginHorizontal: horizontalPadding,
              minHeight: isWide ? 228 : 244,
            },
          ]}>
          <View style={styles.heroSkeletonInfo}>
            <View style={[styles.skeletonBar, { width: 120, height: 14 }]} />
            <View style={[styles.skeletonBar, { width: '78%', height: 32 }]} />
            <View style={[styles.skeletonBar, { width: '52%', height: 18 }]} />
            <View style={styles.skeletonCtas}>
              <View style={[styles.skeletonBar, { width: 132, height: 48, borderRadius: 24 }]} />
              <View style={[styles.skeletonBar, { width: 108, height: 48, borderRadius: 24 }]} />
            </View>
          </View>
          <View
            style={[
              styles.skeletonPoster,
              { width: heroPosterWidth, height: heroPosterHeight },
            ]}
          />
        </View>
      );
    }

    if (!hero) return null;

    return (
      <View
        style={[
          styles.heroCard,
          {
            marginHorizontal: horizontalPadding,
            minHeight: isWide ? 228 : undefined,
          },
        ]}>
        {heroBackdrop ? (
          <Image
            source={{ uri: heroBackdrop }}
            style={[
              StyleSheet.absoluteFill,
              useTrueBackdrop ? styles.heroBackdropImage : styles.heroFallbackBackdropImage,
            ]}
            resizeMode="cover"
            resizeMethod="resize"
            fadeDuration={ANDROID_FADE_DURATION}
            onError={() => {
              if (rawHeroBackdrop === hero?.backdropUrl) {
                setFailedBackdropUri(hero.backdropUrl);
              } else if (rawHeroBackdrop === hero?.posterUrl) {
                setFailedPosterUri(hero.posterUrl);
              }
            }}
          />
        ) : null}

        <View pointerEvents="none" style={styles.heroScrimFull} />

        <View style={[styles.heroInner, isWide ? styles.heroInnerWide : styles.heroInnerPhone]}>
          <View style={styles.heroContentCol}>
            <View style={styles.heroTopMeta}>
              <View style={styles.eyebrowPill}>
                <View style={styles.eyebrowDot} />
                <Text style={styles.eyebrowText}>{hero.eyebrow}</Text>
              </View>
              {hero.historyItem?.season !== undefined && hero.historyItem?.episode !== undefined ? (
                <View style={styles.episodeChip}>
                  <Text style={styles.episodeChipText}>
                    S{hero.historyItem.season} · E
                    {hero.historyItem.episode < 10
                      ? `0${hero.historyItem.episode}`
                      : hero.historyItem.episode}
                  </Text>
                </View>
              ) : null}
              {heroOfflineDownload ? (
                <View style={styles.offlineChip}>
                  <Ionicons name="checkmark-circle" size={12} color={THEME.colors.success} />
                  <Text style={styles.offlineChipText}>Offline</Text>
                </View>
              ) : null}
            </View>

            <Text style={[styles.heroTitle, isWide && styles.heroTitleWide]} numberOfLines={2}>
              {hero.title}
            </Text>

            <View style={styles.metaBadgesRow}>
              {hero.rating ? (
                <View style={styles.ratingBadge}>
                  <Ionicons name="star" size={12} color={THEME.colors.primary} />
                  <Text style={styles.ratingText}>{hero.rating}</Text>
                </View>
              ) : null}
              {hero.year ? <Text style={styles.metaLabel}>{hero.year}</Text> : null}
              {hero.year ? <Text style={styles.metaDot}>·</Text> : null}
              <Text style={styles.metaLabel}>
                {hero.mediaType === 'series' ? 'Series' : 'Film'}
              </Text>
              {hero.historyItem ? (
                <>
                  <Text style={styles.metaDot}>·</Text>
                  <Text style={styles.metaRemaining}>
                    {formatRemainingLabel(hero.historyItem)}
                  </Text>
                </>
              ) : null}
            </View>

            {hero.description ? (
              <Text style={styles.heroSummary} numberOfLines={2}>
                {hero.description}
              </Text>
            ) : null}

            {hero.historyItem ? (
              <View style={styles.heroProgressWrap}>
                <ScaleProgressBar
                  progress={heroProgress}
                  height={4}
                  fillColor={THEME.colors.primary}
                  trackColor="rgba(237, 233, 223, 0.2)"
                  animated={false}
                />
              </View>
            ) : null}

            <View style={styles.heroActions}>
              <GlowingCapsule
                label={
                  isHeroLaunching
                    ? 'Preparing...'
                    : hero.historyItem
                      ? 'Resume'
                      : 'Watch now'
                }
                icon={hero.historyItem || hero.mediaType === 'movie' ? 'play' : 'film-outline'}
                variant="primary"
                size={isWide ? 'lg' : 'sm'}
                disabled={isHeroLaunching}
                hasTVPreferredFocus={isTV || isWide}
                onFocus={onScrollToTop}
                onPress={() => void handleHeroPrimaryPress()}
              />
              <GlowingCapsule
                label="Details"
                icon="information-circle-outline"
                size={isWide ? 'lg' : 'sm'}
                onFocus={onScrollToTop}
                onPress={openHeroDetails}
              />
              <GlowingCapsule
                label={isWide ? (heroSaved ? 'Saved' : 'Watchlist') : undefined}
                accessibilityLabel={heroSaved ? 'Remove from watchlist' : 'Add to watchlist'}
                icon={heroSaved ? 'bookmark' : 'bookmark-outline'}
                active={heroSaved}
                size={isWide ? 'lg' : 'sm'}
                onFocus={onScrollToTop}
                onPress={handleHeroToggleSave}
              />
              {isTV ? (
                <GlowingCapsule
                  accessibilityLabel="Refresh feed"
                  icon="refresh"
                  size="lg"
                  disabled={isRefreshing}
                  onFocus={onScrollToTop}
                  onPress={onRefresh}
                />
              ) : null}
            </View>

            {spotlightTargets.length > 1 && !focusedHero ? (
              <View style={styles.heroCarouselControls}>
                <Pressable
                  focusable
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Previous spotlight"
                  onPress={() => selectSlide(safeIndex - 1)}
                  style={styles.slideNavBtn}>
                  <Ionicons name="chevron-back" size={14} color={THEME.colors.textSecondary} />
                </Pressable>
                <View style={styles.slideDotsRow}>
                  {spotlightTargets.map((slide, idx) => {
                    const active = idx === safeIndex;
                    return (
                      <Pressable
                        key={slide.key}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Spotlight ${idx + 1}: ${slide.eyebrow}`}
                        onPress={() => selectSlide(idx)}
                        style={[styles.slideDot, active && styles.slideDotActive]}
                      />
                    );
                  })}
                </View>
                <Pressable
                  focusable
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Next spotlight"
                  onPress={() => selectSlide(safeIndex + 1)}
                  style={styles.slideNavBtn}>
                  <Ionicons name="chevron-forward" size={14} color={THEME.colors.textSecondary} />
                </Pressable>
              </View>
            ) : null}
          </View>

          {heroPoster ? (
            <View
              style={[
                styles.heroPosterFrame,
                {
                  width: heroPosterWidth,
                  height: heroPosterHeight,
                },
              ]}>
              <Image
                source={{ uri: heroPoster }}
                style={styles.heroPosterImage}
                resizeMode="cover"
                resizeMethod="resize"
                fadeDuration={ANDROID_FADE_DURATION}
                onError={() => {
                  if (rawHeroPoster === hero?.posterUrl) {
                    setFailedPosterUri(hero.posterUrl);
                  } else if (rawHeroPoster === hero?.backdropUrl) {
                    setFailedBackdropUri(hero.backdropUrl);
                  }
                }}
              />
            </View>
          ) : null}
        </View>
      </View>
    );
  })
);

interface ContinueWatchingShelfProps {
  items: WatchHistoryItem[];
  cardWidth: number;
  cardSpacing: number;
  horizontalPadding: number;
  isWide: boolean;
  onPreviewItem: (item: WatchHistoryItem) => void;
}

const ContinueWatchingShelf = React.memo(function ContinueWatchingShelf({
  items,
  cardWidth,
  cardSpacing,
  horizontalPadding,
  isWide,
  onPreviewItem,
}: ContinueWatchingShelfProps) {
  const cwStride = cardWidth + cardSpacing;
  const getCwItemLayout = useCallback(
    (_: ArrayLike<WatchHistoryItem> | null | undefined, index: number) => ({
      length: cwStride,
      offset: cwStride * index,
      index,
    }),
    [cwStride]
  );

  const keyExtractor = useCallback(
    (hw: WatchHistoryItem) =>
      `cw-${hw.provider}-${hw.mediaId}-${hw.season || 0}-${hw.episode || 0}`,
    []
  );

  const contentContainerStyle = useMemo(
    () => ({
      paddingHorizontal: horizontalPadding,
      gap: cardSpacing,
      paddingVertical: 4,
    }),
    [horizontalPadding, cardSpacing]
  );

  const renderCwItem = useCallback(
    ({ item: cwItem }: { item: WatchHistoryItem }) => (
      <ContinueWatchingCard
        item={cwItem}
        width={cardWidth}
        onFocusItem={onPreviewItem}
      />
    ),
    [cardWidth, onPreviewItem]
  );

  if (items.length === 0) return null;

  return (
    <View style={styles.section}>
      <RuledEyebrow
        label="Continue watching"
        style={{ paddingHorizontal: horizontalPadding }}
      />
      <FlatList
        horizontal
        data={items}
        keyExtractor={keyExtractor}
        showsHorizontalScrollIndicator={false}
        removeClippedSubviews={false}
        initialNumToRender={isWide ? 4 : 3}
        maxToRenderPerBatch={4}
        windowSize={3}
        getItemLayout={getCwItemLayout}
        contentContainerStyle={contentContainerStyle}
        renderItem={renderCwItem}
      />
    </View>
  );
});

interface CatalogShelfProps {
  label: string;
  actionLabel?: string;
  onActionPress?: () => void;
  items: CatalogItem[];
  cardWidth: number;
  cardHeight: number;
  cardSpacing: number;
  horizontalPadding: number;
  isWide: boolean;
  onPreviewItem: (item: CatalogItem, focusTag?: string) => void;
  eyebrowTag: string;
}

const CatalogShelf: React.FC<CatalogShelfProps> = React.memo(function CatalogShelf({
  label,
  actionLabel,
  onActionPress,
  items,
  cardWidth,
  cardHeight,
  cardSpacing,
  horizontalPadding,
  isWide,
  onPreviewItem,
  eyebrowTag,
}) {
  const itemStride = cardWidth + cardSpacing;
  const getItemLayout = useCallback(
    (_: ArrayLike<CatalogItem> | null | undefined, index: number) => ({
      length: itemStride,
      offset: itemStride * index,
      index,
    }),
    [itemStride]
  );

  const keyExtractor = useCallback(
    (item: CatalogItem) => `${label}-${item.id.provider}-${item.id.value}`,
    [label]
  );

  const contentContainerStyle = useMemo(
    () => ({
      paddingHorizontal: horizontalPadding,
      gap: cardSpacing,
      paddingVertical: 4,
    }),
    [horizontalPadding, cardSpacing]
  );

  const renderShelfItem = useCallback(
    ({ item }: { item: CatalogItem }) => (
      <MovieCard
        item={item}
        width={cardWidth}
        height={cardHeight}
        focusTag={eyebrowTag}
        onFocusItem={onPreviewItem}
      />
    ),
    [cardWidth, cardHeight, onPreviewItem, eyebrowTag]
  );

  if (items.length === 0) return null;

  return (
    <View style={styles.section}>
      <RuledEyebrow
        label={label}
        actionLabel={actionLabel}
        onActionPress={onActionPress}
        style={{ paddingHorizontal: horizontalPadding }}
      />
      <FlatList
        horizontal
        data={items}
        keyExtractor={keyExtractor}
        showsHorizontalScrollIndicator={false}
        removeClippedSubviews={false}
        initialNumToRender={isWide ? 6 : 4}
        maxToRenderPerBatch={4}
        windowSize={3}
        getItemLayout={getItemLayout}
        contentContainerStyle={contentContainerStyle}
        renderItem={renderShelfItem}
      />
    </View>
  );
});

type HomeSection =
  | { id: 'cw' }
  | {
      id: string;
      type: 'shelf';
      label: string;
      actionLabel: string;
      onActionPress: () => void;
      items: CatalogItem[];
      eyebrowTag: string;
    }
  | { id: 'skeleton' };

export default function HomeScreen() {
  const router = useRouter();
  const isScreenFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { isWide, isTV, horizontalPadding, cardSpacing, cardWidth, cardHeight } =
    useResponsiveLayout();

  const watchHistory = useAppStore((s) => s.watchHistory);
  const favorites = useAppStore((s) => s.favorites);

  const [feeds, setFeeds] = useState<HomeCuratedFeeds>(EMPTY_FEEDS);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const heroRef = useRef<HeroShowcaseRef>(null);
  const listRef = useRef<ComponentRef<typeof FlatList<HomeSection>>>(null);
  const scrollYRef = useRef(0);

  const scrollToHero = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: !Platform.isTV });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadFeeds = useCallback(async (forceRefresh = false) => {
    const reqId = ++requestIdRef.current;
    try {
      const next = await fetchHomeCuratedFeeds(forceRefresh, (revalidated) => {
        if (!mountedRef.current || reqId !== requestIdRef.current) return;
        setFeeds(revalidated);
        setLoadFailed(!hasAnyFeedItems(revalidated));
      });
      if (!mountedRef.current || reqId !== requestIdRef.current) return;
      setFeeds(next);
      setLoadFailed(!hasAnyFeedItems(next));
    } catch {
      if (!mountedRef.current || reqId !== requestIdRef.current) return;
      setLoadFailed(true);
    } finally {
      if (mountedRef.current && reqId === requestIdRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    void loadFeeds(true);
  }, [loadFeeds]);

  useEffect(() => {
    void loadFeeds(false);
  }, [loadFeeds]);

  const activeContinueWatching = useMemo(
    () => watchHistory.filter((item) => !item.completed).slice(0, 12),
    [watchHistory]
  );

  const watchlistCatalog = useMemo(
    () => favorites.slice(0, 16).map(favoriteToCatalog),
    [favorites]
  );

  const spotlightTargets = useMemo<HeroTarget[]>(() => {
    const slides = buildHomeSpotlightDeck(feeds, 7).map((slide) =>
      catalogToHero(slide.item, slide.eyebrow)
    );
    if (slides.length > 0) return slides;
    if (watchlistCatalog.length > 0) {
      return [catalogToHero(watchlistCatalog[0], 'Your watchlist')];
    }
    return [];
  }, [feeds, watchlistCatalog]);

  const handleShelfItemFocus = useCallback((item: CatalogItem, focusTag?: string) => {
    if (scrollYRef.current > 140) return;
    heroRef.current?.schedulePreview(catalogToHero(item, focusTag || 'Featured'));
  }, []);

  const handleCwItemFocus = useCallback((cwItem: WatchHistoryItem) => {
    if (scrollYRef.current > 140) return;
    heroRef.current?.schedulePreview(historyToHero(cwItem));
  }, []);

  const goDiscover = useCallback(() => {
    router.push('/(tabs)/discover');
  }, [router]);

  const goDiscoverGujarati = useCallback(() => {
    router.push({ pathname: '/(tabs)/discover', params: { category: 'gujarati' } });
  }, [router]);

  const goVault = useCallback(() => {
    router.push('/(tabs)/favorites');
  }, [router]);

  const cwCardWidth = isWide ? 248 : 212;

  const handleListScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollYRef.current = event.nativeEvent.contentOffset.y;
  }, []);

  const homeSections = useMemo<HomeSection[]>(() => {
    const sections: HomeSection[] = [];
    if (activeContinueWatching.length > 0) {
      sections.push({ id: 'cw' });
    }
    if (watchlistCatalog.length > 0) {
      sections.push({
        id: 'watchlist',
        type: 'shelf',
        label: 'Your watchlist',
        actionLabel: 'Open vault',
        onActionPress: goVault,
        items: watchlistCatalog,
        eyebrowTag: 'In your watchlist',
      });
    }
    if (feeds.topRatedImdb.length > 0) {
      sections.push({
        id: 'imdb',
        type: 'shelf',
        label: 'Top Rated on IMDb',
        actionLabel: 'Discover',
        onActionPress: goDiscover,
        items: feeds.topRatedImdb,
        eyebrowTag: 'Top Rated on IMDb',
      });
    }
    if (feeds.popularSeries.length > 0) {
      sections.push({
        id: 'series',
        type: 'shelf',
        label: 'Binge-worthy series',
        actionLabel: 'All series',
        onActionPress: goDiscover,
        items: feeds.popularSeries,
        eyebrowTag: 'Binge-worthy series',
      });
    }
    if (feeds.latestReleases.length > 0) {
      sections.push({
        id: 'latest',
        type: 'shelf',
        label: 'Latest releases',
        actionLabel: 'Discover',
        onActionPress: goDiscover,
        items: feeds.latestReleases,
        eyebrowTag: 'Latest releases',
      });
    }
    if (feeds.trendingMovies.length > 0) {
      sections.push({
        id: 'trending',
        type: 'shelf',
        label: 'Trending cinema',
        actionLabel: 'Browse all',
        onActionPress: goDiscover,
        items: feeds.trendingMovies,
        eyebrowTag: 'Trending cinema',
      });
    }
    if (feeds.actionThrillers.length > 0) {
      sections.push({
        id: 'action',
        type: 'shelf',
        label: 'Action & thrillers',
        actionLabel: 'Explore',
        onActionPress: goDiscover,
        items: feeds.actionThrillers,
        eyebrowTag: 'Action & Thriller',
      });
    }
    if (feeds.sciFiPicks.length > 0) {
      sections.push({
        id: 'scifi',
        type: 'shelf',
        label: 'Sci-Fi & mind-bending',
        actionLabel: 'Sci-Fi',
        onActionPress: goDiscover,
        items: feeds.sciFiPicks,
        eyebrowTag: 'Sci-Fi spotlight',
      });
    }
    if (feeds.fourKUhd.length > 0) {
      sections.push({
        id: '4k',
        type: 'shelf',
        label: '4K Ultra HD',
        actionLabel: 'Explore 4K',
        onActionPress: goDiscover,
        items: feeds.fourKUhd,
        eyebrowTag: '4K Ultra HD',
      });
    }
    if (feeds.bollywoodHindi.length > 0) {
      sections.push({
        id: 'bollywood',
        type: 'shelf',
        label: 'Bollywood & Hindi',
        actionLabel: 'Hindi',
        onActionPress: goDiscover,
        items: feeds.bollywoodHindi,
        eyebrowTag: 'Bollywood & Hindi',
      });
    }
    if (feeds.gujaratiMovies.length > 0) {
      sections.push({
        id: 'gujarati',
        type: 'shelf',
        label: 'Gujarati Cinema',
        actionLabel: 'All Gujarati',
        onActionPress: goDiscoverGujarati,
        items: feeds.gujaratiMovies,
        eyebrowTag: 'Gujarati Cinema',
      });
    }
    if (isLoading && !hasAnyFeedItems(feeds)) {
      sections.push({ id: 'skeleton' });
    }
    return sections;
  }, [
    activeContinueWatching.length,
    watchlistCatalog,
    feeds,
    isLoading,
    goVault,
    goDiscover,
    goDiscoverGujarati,
  ]);

  const listHeader = useMemo(
    () => (
      <View style={styles.headerBlock}>
        <HeroShowcase
          ref={heroRef}
          spotlightTargets={spotlightTargets}
          isScreenFocused={isScreenFocused}
          isLoading={isLoading}
          isRefreshing={isRefreshing}
          isWide={isWide}
          isTV={isTV}
          horizontalPadding={horizontalPadding}
          onRefresh={handleRefresh}
          onScrollToTop={scrollToHero}
        />

        {loadFailed && !isLoading ? (
          <View style={[styles.errorCard, { marginHorizontal: horizontalPadding }]}>
            <Ionicons name="cloud-offline-outline" size={28} color={THEME.colors.primary} />
            <View style={styles.errorCopy}>
              <Text style={styles.errorTitle}>Could not load catalog feeds</Text>
              <Text style={styles.errorSubtitle}>
                Check your network connection or try refreshing.
              </Text>
            </View>
            <GlowingCapsule
              label="Retry"
              icon="refresh"
              variant="primary"
              hasTVPreferredFocus={spotlightTargets.length === 0}
              onPress={handleRefresh}
            />
          </View>
        ) : null}
      </View>
    ),
    [
      spotlightTargets,
      isScreenFocused,
      isLoading,
      isRefreshing,
      isWide,
      isTV,
      horizontalPadding,
      handleRefresh,
      scrollToHero,
      loadFailed,
    ]
  );

  const sectionKeyExtractor = useCallback((section: HomeSection) => section.id, []);

  const renderHomeSection = useCallback(
    ({ item }: { item: HomeSection }) => {
      if (item.id === 'cw') {
        return (
          <ContinueWatchingShelf
            items={activeContinueWatching}
            cardWidth={cwCardWidth}
            cardSpacing={cardSpacing}
            horizontalPadding={horizontalPadding}
            isWide={isWide}
            onPreviewItem={handleCwItemFocus}
          />
        );
      }

      if (item.id === 'skeleton') {
        return (
          <View style={styles.section}>
            <RuledEyebrow label="Curating shelves" style={{ paddingHorizontal: horizontalPadding }} />
            <View
              style={{
                flexDirection: 'row',
                paddingHorizontal: horizontalPadding,
                gap: cardSpacing,
              }}>
              {[0, 1, 2, 3, 4].map((idx) => (
                <View
                  key={`skel-card-${idx}`}
                  style={[styles.skeletonCard, { width: cardWidth, height: cardHeight }]}
                />
              ))}
            </View>
          </View>
        );
      }

      if ('type' in item && item.type === 'shelf') {
        return (
          <CatalogShelf
            label={item.label}
            actionLabel={item.actionLabel}
            onActionPress={item.onActionPress}
            items={item.items}
            cardWidth={cardWidth}
            cardHeight={cardHeight}
            cardSpacing={cardSpacing}
            horizontalPadding={horizontalPadding}
            isWide={isWide}
            onPreviewItem={handleShelfItemFocus}
            eyebrowTag={item.eyebrowTag}
          />
        );
      }

      return null;
    },
    [
      activeContinueWatching,
      cardHeight,
      cardSpacing,
      cardWidth,
      cwCardWidth,
      handleCwItemFocus,
      handleShelfItemFocus,
      horizontalPadding,
      isWide,
    ]
  );

  const listContentStyle = useMemo(
    () => [styles.scrollContent, { paddingBottom: isWide ? 48 : 34 }],
    [isWide]
  );

  return (
    <View style={[styles.screen, { paddingTop: isWide ? 4 : insets.top }]}>
      <FlatList
        ref={listRef}
        data={homeSections}
        keyExtractor={sectionKeyExtractor}
        renderItem={renderHomeSection}
        ListHeaderComponent={listHeader}
        style={styles.screen}
        contentContainerStyle={listContentStyle}
        showsVerticalScrollIndicator={false}
        onScroll={handleListScroll}
        scrollEventThrottle={100}
        initialNumToRender={isWide ? 3 : 4}
        maxToRenderPerBatch={2}
        windowSize={isWide ? 4 : 5}
        removeClippedSubviews={false}
        refreshControl={
          !Platform.isTV ? (
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={THEME.colors.primary}
              colors={[THEME.colors.primary]}
            />
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  scrollContent: {
    paddingTop: 10,
    gap: 18,
  },
  headerBlock: {
    gap: 14,
  },
  heroCard: {
    borderRadius: THEME.borderRadius.lg,
    overflow: 'hidden',
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    position: 'relative',
  },
  heroBackdropImage: {
    opacity: 0.56,
  },
  heroFallbackBackdropImage: {
    opacity: 0.22,
  },
  heroScrimFull: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(23, 26, 32, 0.72)',
  },
  heroInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 18,
  },
  heroInnerWide: {
    paddingHorizontal: 24,
    paddingVertical: 14,
    gap: 22,
  },
  heroInnerPhone: {
    paddingHorizontal: 16,
    paddingVertical: 18,
    gap: 14,
  },
  heroContentCol: {
    flex: 1,
    gap: 8,
  },
  heroTopMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(23, 26, 32, 0.8)',
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: THEME.borderRadius.full,
  },
  eyebrowDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: THEME.colors.primary,
  },
  eyebrowText: {
    color: THEME.colors.primary,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  episodeChip: {
    backgroundColor: 'rgba(41, 45, 52, 0.9)',
    borderWidth: 1,
    borderColor: THEME.colors.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  episodeChipText: {
    color: THEME.colors.text,
    fontSize: 11.5,
    fontWeight: '700',
  },
  offlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(23, 26, 32, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(84, 184, 128, 0.4)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: THEME.borderRadius.full,
  },
  offlineChipText: {
    color: THEME.colors.success,
    fontSize: 11,
    fontWeight: '700',
  },
  heroTitle: {
    fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
    color: THEME.colors.text,
  },
  heroTitleWide: {
    fontSize: 34,
    lineHeight: 41,
  },
  metaBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(246, 199, 82, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(246, 199, 82, 0.35)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  ratingText: {
    color: THEME.colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  metaLabel: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  metaDot: {
    color: THEME.colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  metaRemaining: {
    color: THEME.colors.text,
    fontSize: 12.5,
    fontWeight: '600',
  },
  heroSummary: {
    color: THEME.colors.textSecondary,
    fontSize: 13.5,
    lineHeight: 19,
    maxWidth: 640,
  },
  heroProgressWrap: {
    maxWidth: 340,
    marginTop: 2,
  },
  heroActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  heroCarouselControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  slideNavBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(23, 26, 32, 0.72)',
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
  },
  slideDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  slideDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(237, 233, 223, 0.28)',
  },
  slideDotActive: {
    width: 18,
    backgroundColor: THEME.colors.primary,
  },
  heroPosterFrame: {
    borderRadius: THEME.borderRadius.md,
    overflow: 'hidden',
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1.5,
    borderColor: 'rgba(237, 233, 223, 0.22)',
  },
  heroPosterImage: {
    width: '100%',
    height: '100%',
  },
  heroSkeleton: {
    borderRadius: THEME.borderRadius.lg,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
    padding: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 18,
  },
  heroSkeletonInfo: {
    flex: 1,
    gap: 12,
  },
  skeletonBar: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderRadius: 6,
  },
  skeletonCtas: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  skeletonPoster: {
    borderRadius: THEME.borderRadius.md,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  skeletonCard: {
    borderRadius: THEME.borderRadius.md,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 14,
    padding: 18,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  errorCopy: {
    flex: 1,
    minWidth: 180,
    gap: 3,
  },
  errorTitle: {
    color: THEME.colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  errorSubtitle: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
  },
  section: {
    gap: 10,
  },
});
