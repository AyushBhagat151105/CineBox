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
  Alert,
  FlatList,
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import {
  CineBoxMark,
  ContinueWatchingCard,
  GlowingCapsule,
  MovieCard,
  PickForMeEntry,
  PickForMeModal,
  RuledEyebrow,
  ScaleProgressBar,
  formatRemainingLabel,
  resumeHistoryItem,
} from '@/components';
import { THEME } from '@/constants/theme';
import { aggregator } from '@cinebox/core/providers';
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
  selectContinueWatchingItems,
  sortReleasesByPreference,
} from '@/utils';
import { getFloatingDockClearance, useResponsiveLayout } from '@/utils/responsive';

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
  animeTrending: [],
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
  isLoading: boolean;
  isRefreshing: boolean;
  width: number;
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
      isLoading,
      isRefreshing,
      width,
      isWide,
      isTV,
      horizontalPadding,
      onRefresh,
      onScrollToTop,
    },
    ref
  ) {
    const router = useRouter();
    const navigation = useNavigation();
    const preferredQuality = useAppStore((s) => s.preferredQuality);
    const preferredLanguage = useAppStore((s) => s.preferredLanguage);
    const toggleFavorite = useAppStore((s) => s.toggleFavorite);
    const favorites = useAppStore((s) => s.favorites);
    const downloads = useAppStore((s) => s.downloads);

    const [slideIndex, setSlideIndex] = useState(0);
    const [manualInteractionTick, setManualInteractionTick] = useState(0);
    const [focusedHero, setFocusedHero] = useState<HeroTarget | null>(null);
    const [isHeroLaunching, setIsHeroLaunching] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const [isHeroFocused, setIsHeroFocused] = useState(false);
    const [focusedSlideNav, setFocusedSlideNav] = useState<'prev' | 'next' | null>(null);
    const [failedUris, setFailedUris] = useState<Record<string, true>>({});

    const mountedRef = useRef(true);
    const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const heroScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
    const slideIndexRef = useRef(0);

    const safeIndex =
      spotlightTargets.length > 0 ? Math.min(slideIndex, spotlightTargets.length - 1) : 0;
    slideIndexRef.current = safeIndex;
    const hero = focusedHero ?? spotlightTargets[safeIndex] ?? null;

    const cardWidth = Math.max(260, width - horizontalPadding * 2);
    const heroHeight = isTV
      ? 380
      : isWide
        ? 340
        : Math.min(Math.max(Math.round(cardWidth * 1.16), 372), 432);

    const handleHeroActionFocus = useCallback(() => {
      setIsHeroFocused(true);
      onScrollToTop();
    }, [onScrollToTop]);

    const handleHeroActionBlur = useCallback(() => {
      setIsHeroFocused(false);
    }, []);

    const savedIdSet = useMemo(
      () => new Set(favorites.map((f) => `${f.provider || ''}:${f.mediaId}`)),
      [favorites]
    );

    const markFailedUri = useCallback((uri?: string) => {
      if (!uri) return;
      setFailedUris((prev) => (prev[uri] ? prev : { ...prev, [uri]: true }));
    }, []);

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
      if (isTV || focusedHero !== null || spotlightTargets.length <= 1) return;
      heroScrollRef.current?.scrollTo({ x: slideIndexRef.current * width, animated: false });
    }, [width, isTV, focusedHero, spotlightTargets.length]);

    useEffect(() => {
      if (
        focusedHero !== null ||
        spotlightTargets.length <= 1 ||
        isHeroLaunching ||
        isDragging
      ) {
        return;
      }

      const timer = setInterval(() => {
        if (!navigation.isFocused()) return;
        const next = (slideIndexRef.current + 1) % spotlightTargets.length;
        setSlideIndex(next);
        if (!isTV && heroScrollRef.current) {
          heroScrollRef.current.scrollTo({ x: next * width, animated: true });
        }
      }, HERO_AUTO_ADVANCE_MS);

      return () => clearInterval(timer);
    }, [
      navigation,
      focusedHero,
      spotlightTargets.length,
      isHeroLaunching,
      isDragging,
      isTV,
      width,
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

    const selectSlide = useCallback(
      (idx: number, shouldScroll = true) => {
        if (spotlightTargets.length === 0) return;
        const wrapped = ((idx % spotlightTargets.length) + spotlightTargets.length) % spotlightTargets.length;
        setFocusedHero(null);
        setSlideIndex(wrapped);
        setManualInteractionTick((t) => t + 1);
        if (shouldScroll && !isTV && heroScrollRef.current) {
          heroScrollRef.current.scrollTo({ x: wrapped * width, animated: true });
        }
      },
      [spotlightTargets.length, isTV, width]
    );

    const matchingOfflineFor = useCallback(
      (target: HeroTarget) =>
        downloads.length > 0
          ? findMatchingOfflineDownload(downloads, {
              mediaId: target.mediaId,
              title: target.title,
              mediaType: target.mediaType,
              season: target.historyItem?.season,
              episode: target.historyItem?.episode,
              releaseName: target.historyItem?.releaseName,
            })
          : undefined,
      [downloads]
    );

    const openHeroDetails = useCallback(
      (target: HeroTarget) => {
        router.push({
          pathname: '/details',
          params: {
            provider: target.provider,
            id: target.mediaId,
            title: target.title,
            year: target.year || '',
            posterUrl: target.posterUrl || '',
            mediaType: target.mediaType,
            ...(target.providerIds ? { providerIds: JSON.stringify(target.providerIds) } : {}),
            ...(target.historyItem
              ? { resumeSeconds: target.historyItem.positionSeconds.toString() }
              : {}),
          },
        });
      },
      [router]
    );

    const handleHeroPrimaryPress = useCallback(
      async (target: HeroTarget) => {
        if (isHeroLaunching) return;
        const offline = matchingOfflineFor(target);
        if (target.historyItem) {
          setIsHeroLaunching(true);
          await resumeHistoryItem(target.historyItem, {
            offlineDownload: offline,
            preferredQuality,
            preferredLanguage,
            onFallbackDetails: () => openHeroDetails(target),
          });
          if (mountedRef.current) {
            setIsHeroLaunching(false);
          }
          return;
        }

        if (target.mediaType === 'series') {
          openHeroDetails(target);
          return;
        }

        setIsHeroLaunching(true);
        try {
          if (offline) {
            const launchedOffline = await downloaderService.playOffline(offline, 0);
            if (launchedOffline) return;
          }

          const targets: { provider: ProviderId; id: string }[] = [
            { provider: target.provider, id: target.mediaId },
          ];
          if (target.providerIds) {
            for (const [prov, val] of Object.entries(target.providerIds)) {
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
              title: target.title,
              mediaId: target.mediaId,
              provider: target.provider,
              posterUrl: target.posterUrl || '',
              backdropUrl: target.backdropUrl || target.posterUrl || '',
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
          Alert.alert(
            'Could not start stream',
            'Opening details so you can choose another quality or mirror.'
          );
        } finally {
          if (mountedRef.current) {
            setIsHeroLaunching(false);
          }
        }
        openHeroDetails(target);
      },
      [isHeroLaunching, matchingOfflineFor, preferredQuality, preferredLanguage, openHeroDetails]
    );

    const handleHeroToggleSave = useCallback(
      (target: HeroTarget) => {
        toggleFavorite({
          mediaId: target.mediaId,
          provider: target.provider,
          title: target.title,
          posterUrl: target.posterUrl,
          year: target.year,
          mediaType: target.mediaType,
        });
      },
      [toggleFavorite]
    );

    const renderHeroSlide = (target: HeroTarget, slideKey: string, autoFocus: boolean) => {
      const offline = matchingOfflineFor(target);
      const isSaved =
        savedIdSet.has(`${target.provider}:${target.mediaId}`) ||
        savedIdSet.has(`:${target.mediaId}`);
      const safePoster = target.posterUrl && !failedUris[target.posterUrl] ? target.posterUrl : undefined;
      const safeBackdrop =
        target.backdropUrl && !failedUris[target.backdropUrl] ? target.backdropUrl : undefined;
      const hasTrueWideBackdrop = Boolean(safeBackdrop);
      const rawArtUri = isWide ? (safeBackdrop ?? safePoster) : (safePoster ?? safeBackdrop);
      const heroArtUri = optimizeImageUrl(rawArtUri, 'w780');
      const asidePosterUri =
        isWide && !hasTrueWideBackdrop && safePoster ? optimizeImageUrl(safePoster, 'w342') : undefined;

      const history = target.historyItem;
      const progress =
        history && history.durationSeconds > 0
          ? Math.max(0.04, Math.min(1, history.positionSeconds / history.durationSeconds))
          : 0;

      const scrimId = `heroScrim_${slideKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const wideSideScrimId = `heroWideLeft_${slideKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

      const episodeSuffix =
        history?.season !== undefined && history?.episode !== undefined
          ? ` · S${history.season} E${history.episode < 10 ? `0${history.episode}` : history.episode}`
          : '';
      const eyebrowLabel = `${target.eyebrow}${episodeSuffix}`;
      const metaSummary = [
        target.year,
        target.mediaType === 'series' ? 'Series' : 'Film',
        history ? formatRemainingLabel(history) : null,
      ]
        .filter(Boolean)
        .join(' · ');
      const primaryLabel = isHeroLaunching ? 'Preparing...' : history ? 'Resume' : 'Watch Now';

      return (
        <View
          style={[
            styles.heroCard,
            isTV && isHeroFocused && styles.heroCardFocused,
            {
              width: cardWidth,
              height: heroHeight,
              borderRadius: isWide ? 24 : 28,
            },
          ]}>
          {heroArtUri ? (
            <Image
              source={{ uri: heroArtUri }}
              style={[
                StyleSheet.absoluteFill,
                isWide && !hasTrueWideBackdrop ? styles.heroWideAmbientImage : null,
              ]}
              resizeMode="cover"
              resizeMethod="resize"
              fadeDuration={ANDROID_FADE_DURATION}
              onError={() => markFailedUri(rawArtUri)}
            />
          ) : null}

          <View pointerEvents="none" style={styles.heroScrimWrap}>
            <Svg width="100%" height="100%">
              <Defs>
                {isWide ? (
                  <LinearGradient id={scrimId} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor="#11141a" stopOpacity="0.1" />
                    <Stop offset="48%" stopColor="#11141a" stopOpacity="0.44" />
                    <Stop offset="100%" stopColor="#11141a" stopOpacity="0.96" />
                  </LinearGradient>
                ) : (
                  <LinearGradient id={scrimId} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor="#11141a" stopOpacity="0.3" />
                    <Stop offset="16%" stopColor="#11141a" stopOpacity="0" />
                    <Stop offset="46%" stopColor="#11141a" stopOpacity="0" />
                    <Stop offset="66%" stopColor="#11141a" stopOpacity="0.46" />
                    <Stop offset="85%" stopColor="#11141a" stopOpacity="0.88" />
                    <Stop offset="100%" stopColor="#11141a" stopOpacity="0.98" />
                  </LinearGradient>
                )}
                {isWide ? (
                  <LinearGradient id={wideSideScrimId} x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0%" stopColor="#11141a" stopOpacity="0.86" />
                    <Stop offset="48%" stopColor="#11141a" stopOpacity="0.42" />
                    <Stop offset="78%" stopColor="#11141a" stopOpacity="0" />
                  </LinearGradient>
                ) : null}
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${scrimId})`} />
              {isWide ? (
                <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${wideSideScrimId})`} />
              ) : null}
            </Svg>
          </View>

          <Pressable
            focusable={false}
            accessibilityRole="button"
            accessibilityLabel={`Open details for ${target.title}`}
            onPress={() => openHeroDetails(target)}
            style={StyleSheet.absoluteFill}
          />

          <View pointerEvents="none" style={styles.heroTopRow}>
            <View style={styles.eyebrowPill}>
              <View style={styles.eyebrowDot} />
              <Text numberOfLines={1} style={styles.eyebrowText}>
                {eyebrowLabel}
              </Text>
            </View>
            {offline ? (
              <View style={styles.offlineChip}>
                <Ionicons name="checkmark-circle" size={12} color={THEME.colors.success} />
                <Text style={styles.offlineChipText}>Offline</Text>
              </View>
            ) : null}
          </View>

          {isWide ? (
            <View pointerEvents="box-none" style={styles.heroWideStage}>
              <View
                pointerEvents="box-none"
                style={[styles.heroWideCopy, asidePosterUri ? { maxWidth: cardWidth * 0.62 } : null]}>
                <View pointerEvents="none" style={styles.heroWideTextBlock}>
                  <Text style={styles.heroTitleWide} numberOfLines={2}>
                    {target.title}
                  </Text>
                  <View style={styles.metaLineLeft}>
                    {target.rating ? (
                      <View style={styles.heroStarInline}>
                        <Ionicons name="star" size={12} color={THEME.colors.primary} />
                        <Text style={styles.heroStarText}>{Number(target.rating).toFixed(1)}</Text>
                      </View>
                    ) : null}
                    {target.rating && metaSummary ? <Text style={styles.heroMetaDot}>·</Text> : null}
                    {metaSummary ? <Text style={styles.heroMetaText}>{metaSummary}</Text> : null}
                  </View>
                  {target.description ? (
                    <Text style={styles.heroSummary} numberOfLines={2}>
                      {target.description}
                    </Text>
                  ) : null}
                  {history ? (
                    <View style={styles.heroProgressWrap}>
                      <ScaleProgressBar
                        progress={progress}
                        height={3.5}
                        fillColor={THEME.colors.primary}
                        trackColor="rgba(237, 233, 223, 0.22)"
                        animated={false}
                      />
                    </View>
                  ) : null}
                </View>

                <View style={styles.heroActionsWide}>
                  <GlowingCapsule
                    label={primaryLabel}
                    icon={history || target.mediaType === 'movie' ? 'play' : 'film-outline'}
                    variant="primary"
                    size="lg"
                    disabled={isHeroLaunching}
                    hasTVPreferredFocus={autoFocus && (isTV || isWide)}
                    onFocus={handleHeroActionFocus}
                    onBlur={handleHeroActionBlur}
                    onPress={() => void handleHeroPrimaryPress(target)}
                  />
                  <GlowingCapsule
                    label="Details"
                    accessibilityLabel="Details"
                    icon="information-circle-outline"
                    size="lg"
                    onFocus={handleHeroActionFocus}
                    onBlur={handleHeroActionBlur}
                    onPress={() => openHeroDetails(target)}
                  />
                  <GlowingCapsule
                    label={isSaved ? 'Saved' : 'Watchlist'}
                    accessibilityLabel={isSaved ? 'Remove from watchlist' : 'Add to watchlist'}
                    icon={isSaved ? 'bookmark' : 'bookmark-outline'}
                    active={isSaved}
                    size="lg"
                    onFocus={handleHeroActionFocus}
                    onBlur={handleHeroActionBlur}
                    onPress={() => handleHeroToggleSave(target)}
                  />
                  {isTV ? (
                    <GlowingCapsule
                      accessibilityLabel="Refresh feed"
                      icon="refresh"
                      size="lg"
                      disabled={isRefreshing}
                      onFocus={handleHeroActionFocus}
                      onBlur={handleHeroActionBlur}
                      onPress={onRefresh}
                    />
                  ) : null}
                </View>
              </View>

              {asidePosterUri ? (
                <View pointerEvents="none" style={styles.heroWideAsidePosterWrap}>
                  <Image
                    source={{ uri: asidePosterUri }}
                    style={styles.heroWideAsidePoster}
                    resizeMode="cover"
                  />
                </View>
              ) : null}
            </View>
          ) : (
            <View pointerEvents="box-none" style={styles.heroPhoneBottom}>
              <View pointerEvents="none" style={styles.heroPhoneTextBlock}>
                <Text style={styles.heroPhoneTitle} numberOfLines={2}>
                  {target.title}
                </Text>
                {target.rating || metaSummary ? (
                  <View style={styles.heroPhoneMetaRow}>
                    {target.rating ? (
                      <View style={styles.heroStarInline}>
                        <Ionicons name="star" size={12} color={THEME.colors.primary} />
                        <Text style={styles.heroStarText}>{Number(target.rating).toFixed(1)}</Text>
                      </View>
                    ) : null}
                    {target.rating && metaSummary ? <Text style={styles.heroMetaDot}>·</Text> : null}
                    {metaSummary ? <Text style={styles.heroMetaText}>{metaSummary}</Text> : null}
                  </View>
                ) : null}
                {history ? (
                  <View style={styles.heroPhoneProgressWrap}>
                    <ScaleProgressBar
                      progress={progress}
                      height={3.5}
                      fillColor={THEME.colors.primary}
                      trackColor="rgba(237, 233, 223, 0.24)"
                      animated={false}
                    />
                  </View>
                ) : null}
              </View>

              <View style={styles.heroPhoneActions}>
                <Pressable
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel={isSaved ? 'Remove from watchlist' : 'Add to watchlist'}
                  onPress={() => handleHeroToggleSave(target)}
                  style={({ pressed }) => [
                    styles.heroCircleBtn,
                    isSaved && styles.heroCircleBtnSaved,
                    pressed && styles.heroCtaPressed,
                  ]}>
                  <Ionicons
                    name={isSaved ? 'bookmark' : 'bookmark-outline'}
                    size={18}
                    color={isSaved ? THEME.colors.primary : THEME.colors.text}
                  />
                </Pressable>

                <Pressable
                  disabled={isHeroLaunching}
                  accessibilityRole="button"
                  accessibilityLabel={primaryLabel}
                  onPress={() => void handleHeroPrimaryPress(target)}
                  style={({ pressed }) => [
                    styles.heroPrimaryCta,
                    isHeroLaunching && styles.heroPrimaryCtaDisabled,
                    pressed && styles.heroCtaPressed,
                  ]}>
                  <Ionicons
                    name={history || target.mediaType === 'movie' ? 'play' : 'film-outline'}
                    size={16}
                    color="#14161a"
                  />
                  <Text style={styles.heroPrimaryCtaText}>{primaryLabel}</Text>
                </Pressable>

                <Pressable
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel={`Details for ${target.title}`}
                  onPress={() => openHeroDetails(target)}
                  style={({ pressed }) => [
                    styles.heroCircleBtn,
                    pressed && styles.heroCtaPressed,
                  ]}>
                  <Ionicons name="information-circle-outline" size={20} color={THEME.colors.text} />
                </Pressable>
              </View>
            </View>
          )}
        </View>
      );
    };

    if (isLoading && !hero) {
      return (
        <View
          style={[
            styles.heroSkeleton,
            {
              marginHorizontal: horizontalPadding,
              height: heroHeight,
              borderRadius: isWide ? 24 : 28,
            },
          ]}>
          <View style={styles.heroSkeletonInfo}>
            <View style={[styles.skeletonBar, { width: 120, height: 14 }]} />
            <View style={[styles.skeletonBar, { width: '74%', height: 32 }]} />
            <View style={[styles.skeletonBar, { width: '48%', height: 18 }]} />
            <View style={styles.skeletonCtas}>
              <View style={[styles.skeletonBar, { width: 132, height: 44, borderRadius: 22 }]} />
              <View style={[styles.skeletonBar, { width: 44, height: 44, borderRadius: 22 }]} />
            </View>
          </View>
        </View>
      );
    }

    if (!hero) return null;

    const useHorizontalPager = !isTV && !focusedHero && spotlightTargets.length > 1;

    return (
      <View style={styles.heroWrap}>
        {useHorizontalPager ? (
          <ScrollView
            ref={heroScrollRef}
            horizontal
            pagingEnabled
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            onScrollBeginDrag={() => {
              setIsDragging(true);
              setManualInteractionTick((t) => t + 1);
            }}
            onMomentumScrollEnd={(e) => {
              setIsDragging(false);
              const nextIdx = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width));
              selectSlide(nextIdx, false);
            }}>
            {spotlightTargets.map((slide, idx) => (
              <View key={slide.key} style={{ width, paddingHorizontal: horizontalPadding }}>
                {renderHeroSlide(slide, `${slide.key}_${idx}`, false)}
              </View>
            ))}
          </ScrollView>
        ) : (
          <View style={{ paddingHorizontal: horizontalPadding }}>
            {renderHeroSlide(hero, hero.key, true)}
          </View>
        )}

        {spotlightTargets.length > 1 && !focusedHero ? (
          <View style={styles.heroCarouselControls}>
            {isTV ? (
              <Pressable
                focusable
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Previous spotlight"
                onFocus={() => setFocusedSlideNav('prev')}
                onBlur={() => setFocusedSlideNav((prev) => (prev === 'prev' ? null : prev))}
                onPress={() => selectSlide(safeIndex - 1)}
                style={[
                  styles.slideNavBtn,
                  focusedSlideNav === 'prev' && styles.slideNavBtnFocused,
                ]}>
                <Ionicons
                  name="chevron-back"
                  size={14}
                  color={focusedSlideNav === 'prev' ? THEME.colors.primary : THEME.colors.textSecondary}
                />
              </Pressable>
            ) : null}

            <View style={styles.slideDotsRow}>
              {spotlightTargets.map((slide, idx) => {
                const active = idx === safeIndex;
                return (
                  <Pressable
                    key={slide.key}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Spotlight ${idx + 1}: ${slide.eyebrow}`}
                    onPress={() => selectSlide(idx)}
                    style={[styles.slideDot, active && styles.slideDotActive]}
                  />
                );
              })}
            </View>

            {isTV ? (
              <Pressable
                focusable
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Next spotlight"
                onFocus={() => setFocusedSlideNav('next')}
                onBlur={() => setFocusedSlideNav((prev) => (prev === 'next' ? null : prev))}
                onPress={() => selectSlide(safeIndex + 1)}
                style={[
                  styles.slideNavBtn,
                  focusedSlideNav === 'next' && styles.slideNavBtnFocused,
                ]}>
                <Ionicons
                  name="chevron-forward"
                  size={14}
                  color={focusedSlideNav === 'next' ? THEME.colors.primary : THEME.colors.textSecondary}
                />
              </Pressable>
            ) : null}
          </View>
        ) : null}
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
  const insets = useSafeAreaInsets();
  const { width, isWide, isTV, horizontalPadding, cardSpacing, cardWidth, cardHeight } =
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
      const next = await fetchHomeCuratedFeeds(
        forceRefresh,
        (revalidated) => {
          if (!mountedRef.current || reqId !== requestIdRef.current) return;
          setFeeds(revalidated);
          setLoadFailed(!hasAnyFeedItems(revalidated));
        },
        (partial) => {
          if (!mountedRef.current || reqId !== requestIdRef.current) return;
          setFeeds((current) => (hasAnyFeedItems(current) ? current : partial));
        }
      );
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
    () => selectContinueWatchingItems(watchHistory, 12),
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

  const goSearch = useCallback(() => {
    router.push('/(tabs)/search');
  }, [router]);

  const goDiscoverCategory = useCallback(
    (category: 'all' | 'series' | '4k' | 'bollywood' | 'gujarati' | 'anime' | 'trending', genre?: string) => {
      router.push({
        pathname: '/(tabs)/discover',
        params: genre ? { category, genre } : { category },
      });
    },
    [router]
  );

  const goDiscover = useCallback(() => {
    router.push('/(tabs)/discover');
  }, [router]);

  const goDiscoverTrending = useCallback(() => goDiscoverCategory('trending'), [goDiscoverCategory]);
  const goDiscoverSeries = useCallback(() => goDiscoverCategory('series'), [goDiscoverCategory]);
  const goDiscover4k = useCallback(() => goDiscoverCategory('4k'), [goDiscoverCategory]);
  const goDiscoverAction = useCallback(() => goDiscoverCategory('all', 'action'), [goDiscoverCategory]);
  const goDiscoverScifi = useCallback(() => goDiscoverCategory('all', 'scifi'), [goDiscoverCategory]);
  const goDiscoverBollywood = useCallback(() => goDiscoverCategory('bollywood'), [goDiscoverCategory]);
  const goDiscoverGujarati = useCallback(() => goDiscoverCategory('gujarati'), [goDiscoverCategory]);
  const goDiscoverAnime = useCallback(() => goDiscoverCategory('anime'), [goDiscoverCategory]);

  const goVault = useCallback(() => {
    router.push({ pathname: '/(tabs)/downloads', params: { tab: 'saved' } });
  }, [router]);

  const goSettings = useCallback(() => {
    router.push('/(tabs)/settings');
  }, [router]);

  const [pickedEntry, setPickedEntry] = useState<PickForMeEntry | null>(null);
  const recentPickKeysRef = useRef<string[]>([]);

  const pickPool = useMemo<PickForMeEntry[]>(() => {
    const sources: { label: string; items: CatalogItem[] }[] = [
      { label: 'Top Rated on IMDb', items: feeds.topRatedImdb },
      { label: 'Trending cinema', items: feeds.trendingMovies },
      { label: 'Binge-worthy series', items: feeds.popularSeries },
      { label: 'Latest releases', items: feeds.latestReleases },
      { label: 'Action & thrillers', items: feeds.actionThrillers },
      { label: 'Sci-Fi spotlight', items: feeds.sciFiPicks },
      { label: '4K Ultra HD', items: feeds.fourKUhd },
      { label: 'Bollywood & Hindi', items: feeds.bollywoodHindi },
      { label: 'Gujarati Cinema', items: feeds.gujaratiMovies },
      { label: 'Anime', items: feeds.animeTrending },
      { label: 'Your watchlist', items: watchlistCatalog },
    ];
    const seen = new Set<string>();
    const out: PickForMeEntry[] = [];
    for (const source of sources) {
      for (const item of source.items) {
        if (!item.id?.value) continue;
        const key = `${item.id.provider}:${item.id.value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, item, shelfLabel: source.label });
      }
    }
    return out;
  }, [feeds, watchlistCatalog]);

  const handlePickForMe = useCallback(() => {
    if (pickPool.length === 0) return;
    const recent = recentPickKeysRef.current;
    const fresh = pickPool.filter((entry) => !recent.includes(entry.key));
    const candidates = fresh.length > 0 ? fresh : pickPool;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    const maxRecent = Math.min(6, Math.max(0, pickPool.length - 1));
    recentPickKeysRef.current = maxRecent > 0 ? [chosen.key, ...recent].slice(0, maxRecent) : [];
    setPickedEntry(chosen);
  }, [pickPool]);

  const handleOpenPickedDetails = useCallback(
    (item: CatalogItem) => {
      setPickedEntry(null);
      router.push({
        pathname: '/details',
        params: {
          provider: item.id.provider,
          id: item.id.value,
          title: item.title,
          year: item.year || '',
          posterUrl: item.posterUrl || '',
          mediaType: item.mediaType,
          ...(item.providerIds ? { providerIds: JSON.stringify(item.providerIds) } : {}),
        },
      });
    },
    [router]
  );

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
        actionLabel: 'Trending',
        onActionPress: goDiscoverTrending,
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
        onActionPress: goDiscoverSeries,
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
        onActionPress: goDiscoverTrending,
        items: feeds.trendingMovies,
        eyebrowTag: 'Trending cinema',
      });
    }
    if (feeds.actionThrillers.length > 0) {
      sections.push({
        id: 'action',
        type: 'shelf',
        label: 'Action & thrillers',
        actionLabel: 'Action',
        onActionPress: goDiscoverAction,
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
        onActionPress: goDiscoverScifi,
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
        onActionPress: goDiscover4k,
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
        onActionPress: goDiscoverBollywood,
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
    if (feeds.animeTrending.length > 0) {
      sections.push({
        id: 'anime',
        type: 'shelf',
        label: 'Anime',
        actionLabel: 'All Anime',
        onActionPress: goDiscoverAnime,
        items: feeds.animeTrending,
        eyebrowTag: 'Anime',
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
    goDiscoverTrending,
    goDiscoverSeries,
    goDiscoverAction,
    goDiscoverScifi,
    goDiscover4k,
    goDiscoverBollywood,
    goDiscoverGujarati,
    goDiscoverAnime,
  ]);

  const listHeader = useMemo(
    () => (
      <View style={styles.headerBlock}>
        {!isTV ? (
          <View pointerEvents="none" style={styles.ambientGlowWrap}>
            <Svg width="100%" height="100%">
              <Defs>
                <RadialGradient id="homeAmbientGlow" cx="50%" cy="24%" rx="68%" ry="60%">
                  <Stop offset="0%" stopColor="#6c4920" stopOpacity="0.34" />
                  <Stop offset="55%" stopColor="#2c241d" stopOpacity="0.16" />
                  <Stop offset="100%" stopColor="#171a20" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#homeAmbientGlow)" />
            </Svg>
          </View>
        ) : null}

        {!isTV ? (
          <View style={styles.topUtilityWrap}>
            <View style={[styles.topBrandRow, { paddingHorizontal: horizontalPadding }]}>
              <View style={styles.brandHeaderLine}>
                <View style={styles.brandLogoBadge}>
                  <CineBoxMark size={19} />
                </View>
                <Text style={styles.brandTitle}>CineBox</Text>
              </View>

              <View style={styles.topActionsRow}>
                <Pressable
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel="Search movies, series, and Gujarati releases"
                  onPress={goSearch}
                  style={({ pressed }) => [styles.topCircleBtn, pressed && { opacity: 0.78 }]}>
                  <Ionicons name="search-outline" size={19} color={THEME.colors.text} />
                </Pressable>
                <Pressable
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel="Open settings"
                  onPress={goSettings}
                  style={({ pressed }) => [styles.topCircleBtn, pressed && { opacity: 0.78 }]}>
                  <Ionicons name="settings-outline" size={19} color={THEME.colors.text} />
                </Pressable>
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[
                styles.quickChipsRow,
                { paddingHorizontal: horizontalPadding },
              ]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="All"
                onPress={() => {}}
                style={({ pressed }) => [
                  styles.quickChip,
                  styles.quickChipActive,
                  pressed && { opacity: 0.8 },
                ]}>
                <Text style={[styles.quickChipText, styles.quickChipTextActive]}>All</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Music"
                onPress={() => router.push('/music')}
                style={({ pressed }) => [styles.quickChip, pressed && { opacity: 0.8 }]}>
                <Ionicons name="musical-notes" size={14} color={THEME.colors.primary} />
                <Text style={styles.quickChipText}>Music</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Pick for me"
                disabled={pickPool.length === 0}
                onPress={handlePickForMe}
                style={({ pressed }) => [
                  styles.quickChip,
                  styles.pickChip,
                  pickPool.length === 0 && styles.pickChipDisabled,
                  pressed && { opacity: 0.8 },
                ]}>
                <Ionicons name="shuffle" size={14} color={THEME.colors.primary} />
                <Text style={styles.pickChipText}>Pick for me</Text>
              </Pressable>
              {(
                [
                  { id: 'trending', label: 'Trending' },
                  { id: 'series', label: 'Series' },
                  { id: '4k', label: '4K UHD' },
                  { id: 'gujarati', label: 'Gujarati' },
                ] as const
              ).map((chip) => (
                <Pressable
                  key={chip.id}
                  accessibilityRole="button"
                  accessibilityLabel={chip.label}
                  onPress={() => goDiscoverCategory(chip.id)}
                  style={({ pressed }) => [styles.quickChip, pressed && { opacity: 0.8 }]}>
                  <Text style={styles.quickChipText}>{chip.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <HeroShowcase
          ref={heroRef}
          spotlightTargets={spotlightTargets}
          isLoading={isLoading}
          isRefreshing={isRefreshing}
          width={width}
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
      router,
      spotlightTargets,
      isLoading,
      isRefreshing,
      width,
      isWide,
      isTV,
      horizontalPadding,
      handleRefresh,
      scrollToHero,
      loadFailed,
      goSearch,
      goSettings,
      goDiscoverCategory,
      handlePickForMe,
      pickPool.length,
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
    () => [
      styles.scrollContent,
      { paddingBottom: getFloatingDockClearance(insets.bottom, isTV) },
    ],
    [insets.bottom, isTV]
  );

  return (
    <View style={[styles.screen, { paddingTop: isTV ? 4 : insets.top }]}>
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
      <PickForMeModal
        visible={pickedEntry !== null}
        entry={pickedEntry}
        canShuffle={pickPool.length > 1}
        onClose={() => setPickedEntry(null)}
        onShuffle={handlePickForMe}
        onOpenDetails={handleOpenPickedDetails}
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
    paddingTop: 6,
    gap: 20,
  },
  headerBlock: {
    position: 'relative',
    gap: 14,
  },
  ambientGlowWrap: {
    position: 'absolute',
    top: -40,
    left: 0,
    right: 0,
    height: 380,
  },
  topUtilityWrap: {
    gap: 12,
    paddingTop: 4,
  },
  topBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  brandHeaderLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandLogoBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1b1f27',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  brandTitle: {
    color: THEME.colors.text,
    fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  quickChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  quickChip: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
  },
  quickChipActive: {
    backgroundColor: THEME.colors.primary,
    borderColor: THEME.colors.primary,
  },
  quickChipText: {
    color: 'rgba(237, 233, 223, 0.88)',
    fontSize: 13,
    fontWeight: '600',
  },
  quickChipTextActive: {
    color: '#14161a',
    fontWeight: '700',
  },
  pickChip: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: 'rgba(229, 193, 106, 0.12)',
    borderColor: 'rgba(229, 193, 106, 0.42)',
  },
  pickChipDisabled: {
    opacity: 0.45,
  },
  pickChipText: {
    color: THEME.colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  heroWrap: {
    gap: 12,
  },
  heroCard: {
    overflow: 'hidden',
    backgroundColor: '#13161c',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    position: 'relative',
    justifyContent: 'space-between',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.48,
    shadowRadius: 24,
    elevation: 14,
  },
  heroCardFocused: {
    borderColor: THEME.colors.primary,
    borderWidth: 2,
  },
  heroWideAmbientImage: {
    opacity: 0.24,
  },
  heroScrimWrap: {
    ...StyleSheet.absoluteFill,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 8,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '75%',
    backgroundColor: 'rgba(17, 20, 26, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: THEME.borderRadius.full,
  },
  eyebrowDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: THEME.colors.primary,
  },
  eyebrowText: {
    color: THEME.colors.text,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  offlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(17, 20, 26, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.42)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: THEME.borderRadius.full,
  },
  offlineChipText: {
    color: THEME.colors.success,
    fontSize: 11,
    fontWeight: '700',
  },
  heroPhoneBottom: {
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingBottom: 20,
    gap: 14,
  },
  heroPhoneTextBlock: {
    alignItems: 'center',
    gap: 6,
  },
  heroPhoneTitle: {
    fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
    fontSize: 27,
    lineHeight: 32,
    fontWeight: '700',
    color: '#f8f5ed',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.72)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  heroPhoneMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  heroPhoneProgressWrap: {
    width: 152,
    marginTop: 4,
  },
  heroPhoneActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  heroPrimaryCta: {
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 26,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: THEME.colors.primary,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.34,
    shadowRadius: 12,
    elevation: 6,
  },
  heroPrimaryCtaDisabled: {
    opacity: 0.6,
  },
  heroPrimaryCtaText: {
    color: '#14161a',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  heroCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  heroCircleBtnSaved: {
    backgroundColor: 'rgba(246, 199, 82, 0.18)',
    borderColor: 'rgba(246, 199, 82, 0.45)',
  },
  heroCtaPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.96 }],
  },
  heroWideStage: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 26,
    paddingBottom: 24,
    gap: 24,
  },
  heroWideCopy: {
    flex: 1,
    gap: 14,
  },
  heroWideTextBlock: {
    gap: 8,
  },
  heroTitleWide: {
    fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif',
    fontSize: 36,
    lineHeight: 42,
    fontWeight: '700',
    color: THEME.colors.text,
  },
  metaLineLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
  },
  heroStarInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  heroStarText: {
    color: THEME.colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  heroMetaText: {
    color: 'rgba(237, 233, 223, 0.86)',
    fontSize: 13,
    fontWeight: '600',
  },
  heroMetaDot: {
    color: 'rgba(237, 233, 223, 0.48)',
    fontSize: 13,
    fontWeight: '700',
  },
  heroSummary: {
    color: THEME.colors.textSecondary,
    fontSize: 13.5,
    lineHeight: 19,
    maxWidth: 600,
  },
  heroProgressWrap: {
    maxWidth: 320,
    marginTop: 2,
  },
  heroActionsWide: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  heroWideAsidePosterWrap: {
    width: 176,
    aspectRatio: 2 / 3,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    backgroundColor: THEME.colors.surface,
  },
  heroWideAsidePoster: {
    width: '100%',
    height: '100%',
  },
  heroCarouselControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  slideNavBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(237, 233, 223, 0.08)',
  },
  slideNavBtnFocused: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderColor: THEME.colors.primary,
    borderWidth: 2,
    transform: [{ scale: 1.1 }],
  },
  slideDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  slideDot: {
    width: 6,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(237, 233, 223, 0.28)',
  },
  slideDotActive: {
    width: 22,
    backgroundColor: THEME.colors.primary,
  },
  heroSkeleton: {
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
    padding: 20,
    justifyContent: 'flex-end',
  },
  heroSkeletonInfo: {
    gap: 10,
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
