import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { useIsFocused, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { aggregator } from '@/providers';
import { CatalogItem, WatchHistoryItem } from '@/types';
import {
  CircuitBackdrop,
  ContinueWatchingCard,
  FrostHeading,
  GlowingCapsule,
  HeroSpotlightCarousel,
  MovieCard,
  RuledEyebrow,
} from '@/components';
import { THEME } from '@/constants/theme';
import { useAppStore } from '@/store';
import { cleanMovieTitle, normalizeShowTitle } from '@/utils';
import { useResponsiveLayout } from '@/utils/responsive';

export type HomeCategory = 'all' | 'movies' | 'series' | '4k' | 'bollywood' | 'trending';
export type GenreFilter =
  | 'all'
  | 'action'
  | 'scifi'
  | 'thriller'
  | 'comedy'
  | 'drama'
  | 'horror'
  | 'anime';

const CATEGORIES: { id: HomeCategory; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'all', label: 'All', icon: 'sparkles-outline' },
  { id: 'movies', label: 'Movies', icon: 'film-outline' },
  { id: 'series', label: 'Series', icon: 'tv-outline' },
  { id: '4k', label: '4K Prints', icon: 'diamond-outline' },
  { id: 'bollywood', label: 'Hindi / Dubs', icon: 'globe-outline' },
  { id: 'trending', label: 'Hot Drops', icon: 'flame-outline' },
];

const GENRES: { id: GenreFilter; label: string }[] = [
  { id: 'all', label: 'All genres' },
  { id: 'action', label: 'Action' },
  { id: 'scifi', label: 'Sci-Fi' },
  { id: 'thriller', label: 'Thriller' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'drama', label: 'Drama' },
  { id: 'horror', label: 'Horror' },
  { id: 'anime', label: 'Anime' },
];

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isScreenFocused = useIsFocused();
  const {
    isWide,
    contentWidth,
    numColumns,
    cardSpacing,
    horizontalPadding,
    cardWidth,
    cardHeight,
  } = useResponsiveLayout(16);

  const watchHistory = useAppStore((s) => s.watchHistory);
  const favorites = useAppStore((s) => s.favorites);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const flatListRef = useRef<FlatList>(null);
  const requestIdRef = useRef(0);

  const [selectedCategory, setSelectedCategory] = useState<HomeCategory>('all');
  const [selectedGenre, setSelectedGenre] = useState<GenreFilter>('all');
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [heroItems, setHeroItems] = useState<CatalogItem[]>([]);
  const [curated4k, setCurated4k] = useState<CatalogItem[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const isSaved = useCallback(
    (mediaId: string) => favorites.some((f) => f.mediaId === mediaId),
    [favorites]
  );

  const continueWatchingList = useMemo(() => {
    const seenShows = new Set<string>();
    const result: WatchHistoryItem[] = [];

    for (const item of watchHistory) {
      const isCompleted =
        item.completed ||
        (item.durationSeconds > 0 && item.positionSeconds / item.durationSeconds >= 0.9);
      if (isCompleted) continue;

      const isSeries =
        item.season !== undefined ||
        item.episode !== undefined ||
        /season|series/i.test(item.title);
      const normalizedTitle = normalizeShowTitle(item.title);
      const showKey = isSeries ? `series_${normalizedTitle}` : `${item.provider}_${item.mediaId}`;

      if (seenShows.has(showKey)) continue;
      seenShows.add(showKey);
      result.push(item);
    }
    return result;
  }, [watchHistory]);

  const loadCategoryFeed = useCallback(
    async (category: HomeCategory, genre: GenreFilter, pageNum = 1) => {
      const reqId = ++requestIdRef.current;

      if (pageNum === 1) {
        setLoading(true);
        setCatalogItems([]);
      } else {
        setLoadingMore(true);
      }

      try {
        const targetGenre = genre === 'all' ? undefined : genre;
        const newItems = await aggregator.browseCategory(category, pageNum, targetGenre);
        if (reqId !== requestIdRef.current) return;

        if (pageNum === 1) {
          setCatalogItems(newItems);
          setHasMore(newItems.length >= 6);

          if (category === 'all' && genre === 'all') {
            setHeroItems(newItems.slice(0, 6));
            const fourkProvider = aggregator.getProvider('fourkhdhub');
            if (fourkProvider) {
              fourkProvider
                .search('4k', 1)
                .then((res) => {
                  if (reqId === requestIdRef.current) setCurated4k(res.slice(0, 8));
                })
                .catch(() => {});
            }
          }
        } else {
          setCatalogItems((prev) => {
            const existingIds = new Set(prev.map((i) => `${i.id.provider}_${i.id.value}`));
            const filteredNew = newItems.filter(
              (i) => !existingIds.has(`${i.id.provider}_${i.id.value}`)
            );
            return [...prev, ...filteredNew];
          });
          setHasMore(newItems.length > 0);
        }
      } catch (err) {
        console.warn(`[HomeScreen] Failed loading feed for ${category}/${genre}:`, err);
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    setPage(1);
    setHasMore(true);
    loadCategoryFeed(selectedCategory, selectedGenre, 1);
  }, [selectedCategory, selectedGenre, loadCategoryFeed]);

  const handleEndReached = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    const nextPage = page + 1;
    setPage(nextPage);
    loadCategoryFeed(selectedCategory, selectedGenre, nextPage);
  }, [loading, loadingMore, hasMore, page, selectedCategory, selectedGenre, loadCategoryFeed]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setPage(1);
    loadCategoryFeed(selectedCategory, selectedGenre, 1);
  }, [selectedCategory, selectedGenre, loadCategoryFeed]);

  const keyExtractor = useCallback(
    (item: CatalogItem) => `${item.id.provider}_${item.id.value}`,
    []
  );
  const continueWatchingKeyExtractor = useCallback(
    (item: WatchHistoryItem, index: number) =>
      `${item.provider}_${item.mediaId}_${item.season || 0}_${item.episode || 0}_${index}`,
    []
  );

  const renderGridItem = useCallback(
    ({ item, index }: { item: CatalogItem; index: number }) => {
      const card = <MovieCard item={item} width={cardWidth} height={cardHeight} />;
      if (index >= THEME.motion.staggerCap) return card;
      return (
        <Animated.View
          entering={FadeInDown.delay(index * THEME.motion.staggerDelayMs)
            .duration(220)
            .easing(Easing.out(Easing.cubic))}>
          {card}
        </Animated.View>
      );
    },
    [cardWidth, cardHeight]
  );

  const openItemDetails = useCallback(
    (item: CatalogItem) => {
      router.push({
        pathname: '/details',
        params: {
          provider: item.id.provider,
          id: item.id.value,
          title: cleanMovieTitle(item.title),
          year: item.year || '',
          posterUrl: item.posterUrl || '',
          mediaType: item.mediaType,
        },
      });
    },
    [router]
  );

  const handleToggleHeroSave = useCallback(
    (item: CatalogItem) => {
      toggleFavorite({
        mediaId: item.id.value,
        provider: item.id.provider,
        title: cleanMovieTitle(item.title),
        posterUrl: item.posterUrl,
        year: item.year,
        mediaType: item.mediaType,
      });
    },
    [toggleFavorite]
  );

  const isDefaultAll = selectedCategory === 'all' && selectedGenre === 'all';
  const activeGenreLabel = GENRES.find((g) => g.id === selectedGenre)?.label;
  const activeCategoryLabel = CATEGORIES.find((c) => c.id === selectedCategory)?.label;

  const filterBarHeader = (
    <View style={styles.filtersWrap}>
      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.pillsScroll, { paddingHorizontal: horizontalPadding }]}
        data={CATEGORIES}
        keyExtractor={(cat) => cat.id}
        renderItem={({ item: cat }) => (
          <GlowingCapsule
            size="md"
            icon={cat.icon}
            label={cat.label}
            active={selectedCategory === cat.id}
            onPress={() => setSelectedCategory(cat.id)}
          />
        )}
      />

      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.pillsScroll, { paddingHorizontal: horizontalPadding }]}
        data={GENRES}
        keyExtractor={(g) => g.id}
        renderItem={({ item: g }) => (
          <GlowingCapsule
            size="sm"
            label={g.label}
            active={selectedGenre === g.id}
            variant={selectedGenre === g.id ? 'active' : 'ghost'}
            onPress={() => setSelectedGenre(g.id)}
          />
        )}
      />
    </View>
  );

  const renderListHeader = useMemo(() => {
    const eyebrowTitle =
      selectedGenre !== 'all'
        ? `${activeGenreLabel} · ${selectedCategory === 'all' ? 'All catalog' : activeCategoryLabel}`
        : selectedCategory === 'trending'
          ? 'Latest & hot drops'
          : selectedCategory === 'all'
            ? 'Explore latest releases'
            : `${activeCategoryLabel || 'Catalog'} releases`;

    return (
      <View style={styles.listHeader}>
        {isDefaultAll && heroItems.length > 0 ? (
          <HeroSpotlightCarousel
            items={heroItems}
            contentWidth={contentWidth}
            horizontalPadding={horizontalPadding}
            isWide={isWide}
            isScreenFocused={isScreenFocused}
            isSaved={isSaved}
            onOpenDetails={openItemDetails}
            onToggleSave={handleToggleHeroSave}
          />
        ) : null}

        {isDefaultAll && continueWatchingList.length > 0 ? (
          <View style={styles.section}>
            <RuledEyebrow
              label="Continue watching"
              style={{ paddingHorizontal: horizontalPadding }}
            />
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[
                styles.horizontalList,
                { paddingHorizontal: horizontalPadding },
              ]}
              data={continueWatchingList}
              renderItem={({ item }) => <ContinueWatchingCard item={item} />}
              keyExtractor={continueWatchingKeyExtractor}
              initialNumToRender={3}
              maxToRenderPerBatch={3}
              windowSize={3}
              removeClippedSubviews
            />
          </View>
        ) : null}

        {isDefaultAll && curated4k.length > 0 ? (
          <View style={styles.section}>
            <RuledEyebrow
              label="4K Ultra HD master prints"
              actionLabel="All 4K"
              onActionPress={() => setSelectedCategory('4k')}
              style={{ paddingHorizontal: horizontalPadding }}
            />
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[
                styles.horizontalList,
                { paddingHorizontal: horizontalPadding },
              ]}
              data={curated4k}
              renderItem={({ item }) => (
                <MovieCard
                  item={item}
                  width={isWide ? 148 : 112}
                  height={isWide ? 220 : 166}
                />
              )}
              keyExtractor={keyExtractor}
              initialNumToRender={4}
              maxToRenderPerBatch={4}
              windowSize={3}
              removeClippedSubviews
            />
          </View>
        ) : null}

        <View style={[styles.gridEyebrowWrap, { paddingHorizontal: horizontalPadding }]}>
          <RuledEyebrow label={eyebrowTitle} />
          <Text style={styles.gridCount}>{catalogItems.length} titles</Text>
        </View>
      </View>
    );
  }, [
    isDefaultAll,
    heroItems,
    continueWatchingList,
    curated4k,
    catalogItems.length,
    selectedCategory,
    selectedGenre,
    activeCategoryLabel,
    activeGenreLabel,
    contentWidth,
    horizontalPadding,
    isWide,
    isScreenFocused,
    isSaved,
    openItemDetails,
    handleToggleHeroSave,
    continueWatchingKeyExtractor,
    keyExtractor,
  ]);

  const renderFooter = useMemo(() => {
    if (loadingMore) {
      return (
        <View style={styles.footerLoader}>
          <ActivityIndicator size="small" color={THEME.colors.headingBlue} />
          <Text style={styles.footerText}>Loading more releases...</Text>
        </View>
      );
    }
    if (!hasMore && catalogItems.length > 0) {
      return (
        <View style={styles.footerLoader}>
          <RuledEyebrow label="End of catalog" centered style={{ width: '72%' }} />
        </View>
      );
    }
    return undefined;
  }, [loadingMore, hasMore, catalogItems.length]);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.topUtilityBar, { paddingHorizontal: horizontalPadding }]}>
        <View style={styles.brandGroup}>
          <View style={styles.brandChip}>
            <Ionicons name="film-outline" size={15} color={THEME.colors.headingLight} />
          </View>
          <FrostHeading gradientWordmark width={104} size={20} lineHeight={24}>
            CineBox
          </FrostHeading>
        </View>

        <View style={styles.utilityActions}>
          <GlowingCapsule
            icon="search-outline"
            size="md"
            onPress={() => router.push('/(tabs)/search')}
            accessibilityLabel="Search catalog"
          />
          <GlowingCapsule
            icon="settings-outline"
            size="md"
            onPress={() => router.push('/(tabs)/settings')}
            accessibilityLabel="Settings"
          />
        </View>
      </View>

      {filterBarHeader}

      {loading ? (
        <View style={styles.mainLoader}>
          <CircuitBackdrop variant="lattice" />
          <ActivityIndicator size="large" color={THEME.colors.headingBlue} />
          <Text style={styles.loaderText}>
            {selectedGenre !== 'all'
              ? `Loading ${activeGenreLabel} titles...`
              : 'Syncing 4KHDHub & HDHub4u...'}
          </Text>
        </View>
      ) : catalogItems.length === 0 ? (
        <View style={styles.mainLoader}>
          <CircuitBackdrop variant="lattice" />
          <Ionicons name="film-outline" size={40} color={THEME.colors.textMuted} />
          <Text style={styles.loaderText}>No matches for this filter combination.</Text>
          <GlowingCapsule
            size="sm"
            label="Reset filters"
            onPress={() => {
              setSelectedCategory('all');
              setSelectedGenre('all');
            }}
          />
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          key={`grid_${numColumns}`}
          data={catalogItems}
          keyExtractor={keyExtractor}
          renderItem={renderGridItem}
          numColumns={numColumns}
          columnWrapperStyle={[
            styles.columnWrapper,
            { paddingHorizontal: horizontalPadding, gap: cardSpacing },
          ]}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderListHeader}
          ListFooterComponent={renderFooter}
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.5}
          initialNumToRender={9}
          maxToRenderPerBatch={9}
          windowSize={5}
          removeClippedSubviews
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={THEME.colors.headingBlue}
              colors={[THEME.colors.headingBlue]}
            />
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  topUtilityBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderSubtle,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandChip: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  utilityActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filtersWrap: {
    paddingTop: 10,
    paddingBottom: 6,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderSubtle,
  },
  pillsScroll: {
    gap: 8,
  },
  listHeader: {
    gap: 12,
  },
  section: {
    gap: 10,
    marginTop: 6,
  },
  horizontalList: {
    paddingTop: 2,
  },
  gridEyebrowWrap: {
    marginTop: 10,
    marginBottom: 6,
    gap: 4,
  },
  gridCount: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  columnWrapper: {
    justifyContent: 'flex-start',
  },
  listContent: {
    paddingBottom: 28,
  },
  mainLoader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loaderText: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
  },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 22,
  },
  footerText: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
  },
});
