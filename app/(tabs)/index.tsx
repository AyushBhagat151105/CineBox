import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ContinueWatchingCard,
  GlowingCapsule,
  MovieCard,
  ProviderBadge,
  RuledEyebrow,
  ScaleProgressBar,
  formatRemainingLabel,
  resumeHistoryItem,
} from '@/components';
import { THEME } from '@/constants/theme';
import { HomeCuratedFeeds, fetchHomeCuratedFeeds } from '@/services';
import { useAppStore } from '@/store';
import { CatalogItem, FavoriteItem, WatchHistoryItem } from '@/types';
import { cleanDisplayTitle, findMatchingOfflineDownload } from '@/utils';
import { useResponsiveLayout } from '@/utils/responsive';

const EMPTY_FEEDS: HomeCuratedFeeds = {
  trendingMovies: [],
  popularSeries: [],
  latestReleases: [],
  fourKUhd: [],
  actionThrillers: [],
  sciFiPicks: [],
  bollywoodHindi: [],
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
  onPreview: (target: HeroTarget) => void;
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
  onPreview,
  eyebrowTag,
}) {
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
        keyExtractor={(item) => `${label}-${item.id.provider}-${item.id.value}`}
        showsHorizontalScrollIndicator={false}
        removeClippedSubviews={!isWide}
        initialNumToRender={isWide ? 7 : 5}
        maxToRenderPerBatch={isWide ? 7 : 5}
        windowSize={5}
        contentContainerStyle={{
          paddingHorizontal: horizontalPadding,
          gap: cardSpacing,
          paddingVertical: 4,
        }}
        renderItem={({ item }) => (
          <MovieCard
            item={item}
            width={cardWidth}
            height={cardHeight}
            onFocus={() => onPreview(catalogToHero(item, eyebrowTag))}
          />
        )}
      />
    </View>
  );
});

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isWide, isTV, horizontalPadding, cardSpacing, cardWidth, cardHeight } =
    useResponsiveLayout();
  const reducedMotion = useReducedMotion();

  const watchHistory = useAppStore((s) => s.watchHistory);
  const favorites = useAppStore((s) => s.favorites);
  const downloads = useAppStore((s) => s.downloads);
  const preferredQuality = useAppStore((s) => s.preferredQuality);
  const preferredLanguage = useAppStore((s) => s.preferredLanguage);
  const isFavorite = useAppStore((s) => s.isFavorite);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);

  const [feeds, setFeeds] = useState<HomeCuratedFeeds>(EMPTY_FEEDS);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [focusedHero, setFocusedHero] = useState<HeroTarget | null>(null);
  const [isHeroLaunching, setIsHeroLaunching] = useState(false);
  const [failedBackdropUri, setFailedBackdropUri] = useState<string | undefined>(undefined);
  const [failedPosterUri, setFailedPosterUri] = useState<string | undefined>(undefined);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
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

  const loadFeeds = useCallback(async (forceRefresh = false) => {
    const reqId = ++requestIdRef.current;
    try {
      const next = await fetchHomeCuratedFeeds(forceRefresh);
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
    let active = true;
    const reqId = ++requestIdRef.current;

    fetchHomeCuratedFeeds(false)
      .then((next) => {
        if (!active || !mountedRef.current || reqId !== requestIdRef.current) return;
        setFeeds(next);
        setLoadFailed(!hasAnyFeedItems(next));
        setIsLoading(false);
      })
      .catch(() => {
        if (!active || !mountedRef.current || reqId !== requestIdRef.current) return;
        setLoadFailed(true);
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const activeContinueWatching = useMemo(
    () => watchHistory.filter((item) => !item.completed).slice(0, 12),
    [watchHistory]
  );

  const watchlistCatalog = useMemo(
    () => favorites.slice(0, 16).map(favoriteToCatalog),
    [favorites]
  );

  const defaultHero = useMemo<HeroTarget | null>(() => {
    if (activeContinueWatching.length > 0) {
      return historyToHero(activeContinueWatching[0]);
    }
    if (feeds.trendingMovies.length > 0) {
      return catalogToHero(feeds.trendingMovies[0], 'Trending cinema');
    }
    if (feeds.popularSeries.length > 0) {
      return catalogToHero(feeds.popularSeries[0], 'Popular series');
    }
    if (feeds.latestReleases.length > 0) {
      return catalogToHero(feeds.latestReleases[0], 'Latest premiere');
    }
    if (watchlistCatalog.length > 0) {
      return catalogToHero(watchlistCatalog[0], 'Your watchlist');
    }
    return null;
  }, [activeContinueWatching, feeds, watchlistCatalog]);

  const hero = focusedHero ?? defaultHero;

  const scheduleHeroPreview = useCallback(
    (target: HeroTarget) => {
      if (previewTimerRef.current) {
        clearTimeout(previewTimerRef.current);
      }
      if (reducedMotion) {
        setFocusedHero(target);
        return;
      }
      previewTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setFocusedHero(target);
        }
      }, 130);
    },
    [reducedMotion]
  );

  const heroOfflineDownload = useMemo(() => {
    if (!hero) return undefined;
    return findMatchingOfflineDownload(downloads, {
      mediaId: hero.mediaId,
      title: hero.title,
      mediaType: hero.mediaType,
      season: hero.historyItem?.season,
      episode: hero.historyItem?.episode,
      releaseName: hero.historyItem?.releaseName,
    });
  }, [downloads, hero]);

  const heroSaved = hero ? isFavorite(hero.mediaId) : false;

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
        ...(hero.historyItem
          ? { resumeSeconds: hero.historyItem.positionSeconds.toString() }
          : {}),
      },
    });
  }, [hero, router]);

  const handleHeroPrimaryPress = useCallback(async () => {
    if (!hero || isHeroLaunching) return;
    if (!hero.historyItem) {
      openHeroDetails();
      return;
    }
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

  const goDiscover = useCallback(() => {
    router.push('/(tabs)/discover');
  }, [router]);

  const goVault = useCallback(() => {
    router.push('/(tabs)/favorites');
  }, [router]);

  const useTrueBackdrop = Boolean(
    hero?.backdropUrl && failedBackdropUri !== hero.backdropUrl
  );
  const heroBackdrop = useTrueBackdrop
    ? hero?.backdropUrl
    : hero?.posterUrl && failedPosterUri !== hero.posterUrl
      ? hero.posterUrl
      : undefined;
  const heroPoster =
    hero?.posterUrl && failedPosterUri !== hero.posterUrl
      ? hero.posterUrl
      : hero?.backdropUrl && failedBackdropUri !== hero.backdropUrl
        ? hero.backdropUrl
        : undefined;
  const heroProgress = useMemo(() => {
    const h = hero?.historyItem;
    if (!h || !h.durationSeconds || h.durationSeconds <= 0) return 0;
    return Math.max(0.04, Math.min(1, h.positionSeconds / h.durationSeconds));
  }, [hero?.historyItem]);

  const cwCardWidth = isWide ? 248 : 212;
  const heroPosterWidth = isWide ? 164 : 98;
  const heroPosterHeight = Math.round(heroPosterWidth * 1.48);

  return (
    <View style={[styles.screen, { paddingTop: isWide ? 4 : insets.top }]}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: isWide ? 48 : 34 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          !Platform.isTV ? (
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={THEME.colors.primary}
              colors={[THEME.colors.primary]}
            />
          ) : undefined
        }>
      {/* Hero Showcase */}
      {isLoading && !hero ? (
        <View
          style={[
            styles.heroSkeleton,
            {
              marginHorizontal: horizontalPadding,
              minHeight: isWide ? 316 : 244,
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
      ) : hero ? (
        <View
          style={[
            styles.heroCard,
            {
              marginHorizontal: horizontalPadding,
              minHeight: isWide ? 320 : undefined,
            },
          ]}>
          {/* Ambient Artwork Backdrop (sharp when true 16:9 art, soft ambient blur on portrait fallback) */}
          {heroBackdrop ? (
            <Image
              key={`bg-${heroBackdrop}`}
              source={{ uri: heroBackdrop }}
              style={[StyleSheet.absoluteFill, styles.heroBackdropImage]}
              resizeMode="cover"
              blurRadius={useTrueBackdrop ? 0 : 18}
              onError={() => {
                if (heroBackdrop === hero?.backdropUrl) {
                  setFailedBackdropUri(hero.backdropUrl);
                } else if (heroBackdrop === hero?.posterUrl) {
                  setFailedPosterUri(hero.posterUrl);
                }
              }}
            />
          ) : null}

          {/* Directional Screening Room Scrims */}
          <Svg
            pointerEvents="none"
            width="100%"
            height="100%"
            style={StyleSheet.absoluteFill}
            preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="heroHorizontalScrim" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={THEME.colors.background} stopOpacity="0.96" />
                <Stop offset="0.58" stopColor={THEME.colors.background} stopOpacity="0.82" />
                <Stop offset="1" stopColor={THEME.colors.background} stopOpacity="0.46" />
              </LinearGradient>
              <LinearGradient id="heroVerticalScrim" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={THEME.colors.background} stopOpacity="0.28" />
                <Stop offset="1" stopColor={THEME.colors.background} stopOpacity="0.95" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#heroHorizontalScrim)" />
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#heroVerticalScrim)" />
          </Svg>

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
                <ProviderBadge provider={hero.provider} size="small" />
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
                  icon={hero.historyItem ? 'play' : 'film-outline'}
                  variant="primary"
                  size={isWide ? 'lg' : 'sm'}
                  disabled={isHeroLaunching}
                  hasTVPreferredFocus={isTV || isWide}
                  onPress={() => void handleHeroPrimaryPress()}
                />
                <GlowingCapsule
                  label="Details"
                  icon="information-circle-outline"
                  size={isWide ? 'lg' : 'sm'}
                  onPress={openHeroDetails}
                />
                <GlowingCapsule
                  label={isWide ? (heroSaved ? 'Saved' : 'Watchlist') : undefined}
                  accessibilityLabel={heroSaved ? 'Remove from watchlist' : 'Add to watchlist'}
                  icon={heroSaved ? 'bookmark' : 'bookmark-outline'}
                  active={heroSaved}
                  size={isWide ? 'lg' : 'sm'}
                  onPress={handleHeroToggleSave}
                />
                {isTV ? (
                  <GlowingCapsule
                    accessibilityLabel="Refresh feed"
                    icon="refresh"
                    size="lg"
                    disabled={isRefreshing}
                    onPress={handleRefresh}
                  />
                ) : null}
              </View>
            </View>

            {/* Framed Sharp Film Poster */}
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
                  key={`poster-${heroPoster}`}
                  source={{ uri: heroPoster }}
                  style={styles.heroPosterImage}
                  resizeMode="cover"
                  onError={() => {
                    if (heroPoster === hero?.posterUrl) {
                      setFailedPosterUri(hero.posterUrl);
                    } else if (heroPoster === hero?.backdropUrl) {
                      setFailedBackdropUri(hero.backdropUrl);
                    }
                  }}
                />
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Error Recovery Banner */}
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
            hasTVPreferredFocus={!hero}
            onPress={handleRefresh}
          />
        </View>
      ) : null}

      {/* Continue Watching Visual Still Shelf */}
      {activeContinueWatching.length > 0 ? (
        <View style={styles.section}>
          <RuledEyebrow
            label="Continue watching"
            actionLabel="Vault"
            onActionPress={goVault}
            style={{ paddingHorizontal: horizontalPadding }}
          />
          <FlatList
            horizontal
            data={activeContinueWatching}
            keyExtractor={(item) =>
              `cw-${item.provider}-${item.mediaId}-${item.season || 0}-${item.episode || 0}`
            }
            showsHorizontalScrollIndicator={false}
            removeClippedSubviews={!isWide}
            contentContainerStyle={{
              paddingHorizontal: horizontalPadding,
              gap: cardSpacing,
              paddingVertical: 4,
            }}
            renderItem={({ item }) => (
              <ContinueWatchingCard
                item={item}
                width={cwCardWidth}
                onFocus={() => scheduleHeroPreview(historyToHero(item))}
              />
            )}
          />
        </View>
      ) : null}

      {/* Watchlist Poster Shelf */}
      <CatalogShelf
        label="Your watchlist"
        actionLabel="Open vault"
        onActionPress={goVault}
        items={watchlistCatalog}
        cardWidth={cardWidth}
        cardHeight={cardHeight}
        cardSpacing={cardSpacing}
        horizontalPadding={horizontalPadding}
        isWide={isWide}
        onPreview={scheduleHeroPreview}
        eyebrowTag="In your watchlist"
      />

      {/* Trending Movies (Cinemeta Playable) */}
      <CatalogShelf
        label="Trending cinema"
        actionLabel="Browse all"
        onActionPress={goDiscover}
        items={feeds.trendingMovies}
        cardWidth={cardWidth}
        cardHeight={cardHeight}
        cardSpacing={cardSpacing}
        horizontalPadding={horizontalPadding}
        isWide={isWide}
        onPreview={scheduleHeroPreview}
        eyebrowTag="Trending cinema"
      />

      {/* Popular Series (Cinemeta Playable) */}
      <CatalogShelf
        label="Binge-worthy series"
        actionLabel="All series"
        onActionPress={goDiscover}
        items={feeds.popularSeries}
        cardWidth={cardWidth}
        cardHeight={cardHeight}
        cardSpacing={cardSpacing}
        horizontalPadding={horizontalPadding}
        isWide={isWide}
        onPreview={scheduleHeroPreview}
        eyebrowTag="Popular series"
      />

      {/* Latest Added Releases */}
      <CatalogShelf
        label="Latest releases"
        actionLabel="Discover"
        onActionPress={goDiscover}
        items={feeds.latestReleases}
        cardWidth={cardWidth}
        cardHeight={cardHeight}
        cardSpacing={cardSpacing}
        horizontalPadding={horizontalPadding}
        isWide={isWide}
        onPreview={scheduleHeroPreview}
        eyebrowTag="Latest premiere"
      />

      {/* Action & Thriller Recommendations */}
      <CatalogShelf
        label="Action & thrillers"
        actionLabel="Explore"
        onActionPress={goDiscover}
        items={feeds.actionThrillers}
        cardWidth={cardWidth}
        cardHeight={cardHeight}
        cardSpacing={cardSpacing}
        horizontalPadding={horizontalPadding}
        isWide={isWide}
        onPreview={scheduleHeroPreview}
        eyebrowTag="Action & Thriller"
      />

      {/* Sci-Fi & Mind-Bending */}
      <CatalogShelf
        label="Sci-Fi & mind-bending"
        actionLabel="Sci-Fi"
        onActionPress={goDiscover}
        items={feeds.sciFiPicks}
        cardWidth={cardWidth}
        cardHeight={cardHeight}
        cardSpacing={cardSpacing}
        horizontalPadding={horizontalPadding}
        isWide={isWide}
        onPreview={scheduleHeroPreview}
        eyebrowTag="Sci-Fi spotlight"
      />

      {/* 4K Ultra HD */}
      <CatalogShelf
        label="4K Ultra HD"
        actionLabel="Explore 4K"
        onActionPress={goDiscover}
        items={feeds.fourKUhd}
        cardWidth={cardWidth}
        cardHeight={cardHeight}
        cardSpacing={cardSpacing}
        horizontalPadding={horizontalPadding}
        isWide={isWide}
        onPreview={scheduleHeroPreview}
        eyebrowTag="4K Ultra HD"
      />

      {/* Bollywood & Hindi */}
      <CatalogShelf
        label="Bollywood & Hindi"
        actionLabel="Hindi"
        onActionPress={goDiscover}
        items={feeds.bollywoodHindi}
        cardWidth={cardWidth}
        cardHeight={cardHeight}
        cardSpacing={cardSpacing}
        horizontalPadding={horizontalPadding}
        isWide={isWide}
        onPreview={scheduleHeroPreview}
        eyebrowTag="Bollywood & Hindi"
      />

      {/* Initial Loading Shelf Skeleton */}
      {isLoading && !hasAnyFeedItems(feeds) ? (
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
      ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  scrollContent: {
    paddingTop: 12,
    gap: 24,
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
    opacity: 0.72,
  },
  heroInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 18,
  },
  heroInnerWide: {
    paddingHorizontal: 28,
    paddingVertical: 26,
    gap: 28,
  },
  heroInnerPhone: {
    paddingHorizontal: 16,
    paddingVertical: 18,
    gap: 14,
  },
  heroContentCol: {
    flex: 1,
    gap: 10,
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
