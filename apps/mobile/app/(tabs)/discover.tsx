import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { Easing, FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { aggregator } from '@cinebox/core/providers';
import { CatalogItem } from '@/types';
import { GlowingCapsule, MovieCard, RuledEyebrow } from '@/components';
import { THEME } from '@/constants/theme';
import { getFloatingDockClearance, useResponsiveLayout } from '@/utils/responsive';

export type HomeCategory =
  | 'all'
  | 'movies'
  | 'series'
  | '4k'
  | 'bollywood'
  | 'gujarati'
  | 'anime'
  | 'trending';
export type GenreFilter =
  | 'all'
  | 'action'
  | 'scifi'
  | 'thriller'
  | 'comedy'
  | 'drama'
  | 'horror'
  | 'anime';

const DISPLAY_FONT = Platform.OS === 'ios' ? 'Georgia' : 'serif';

const CATEGORIES: { id: HomeCategory; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'all', label: 'All', icon: 'sparkles-outline' },
  { id: 'movies', label: 'Movies', icon: 'film-outline' },
  { id: 'series', label: 'Series', icon: 'tv-outline' },
  { id: '4k', label: '4K', icon: 'diamond-outline' },
  { id: 'bollywood', label: 'Hindi / Dubs', icon: 'globe-outline' },
  { id: 'gujarati', label: 'Gujarati', icon: 'language-outline' },
  { id: 'anime', label: 'Anime', icon: 'planet-outline' },
  { id: 'trending', label: 'Trending', icon: 'flame-outline' },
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

const VALID_CATEGORIES = new Set<HomeCategory>([
  'all',
  'movies',
  'series',
  '4k',
  'bollywood',
  'gujarati',
  'anime',
  'trending',
]);

const VALID_GENRES = new Set<GenreFilter>([
  'all',
  'action',
  'scifi',
  'thriller',
  'comedy',
  'drama',
  'horror',
  'anime',
]);

export default function DiscoverScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string; genre?: string }>();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const {
    isTV,
    isWide,
    numColumns,
    cardSpacing,
    horizontalPadding,
    cardWidth,
    cardHeight,
  } = useResponsiveLayout(16);

  const flatListRef = useRef<FlatList>(null);
  const requestIdRef = useRef(0);
  const pageRef = useRef(1);
  const catalogItemsRef = useRef<CatalogItem[]>([]);

  const initialCategory: HomeCategory =
    params.category && VALID_CATEGORIES.has(params.category as HomeCategory)
      ? (params.category as HomeCategory)
      : 'all';
  const initialGenre: GenreFilter =
    params.genre && VALID_GENRES.has(params.genre as GenreFilter)
      ? (params.genre as GenreFilter)
      : 'all';

  const [selectedCategory, setSelectedCategory] = useState<HomeCategory>(initialCategory);
  const [selectedGenre, setSelectedGenre] = useState<GenreFilter>(initialGenre);
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [curated4k, setCurated4k] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const loadCategoryFeed = useCallback(
    async (category: HomeCategory, genre: GenreFilter, pageNum = 1, isRefresh = false) => {
      const reqId = ++requestIdRef.current;
      pageRef.current = pageNum;

      if (pageNum === 1) {
        setLoading(true);
        setLoadFailed(false);
        setHasMore(true);
      } else {
        setLoadingMore(true);
      }

      try {
        const targetGenre = genre === 'all' ? undefined : genre;
        const effectiveCategory =
          targetGenre === 'anime' && category === 'all' ? 'anime' : category;
        const newItems = await aggregator.browseCategory(effectiveCategory, pageNum, targetGenre);
        if (reqId !== requestIdRef.current) return;

        if (pageNum === 1) {
          catalogItemsRef.current = newItems;
          setCatalogItems(newItems);
          setHasMore(newItems.length > 0);
          flatListRef.current?.scrollToOffset({ offset: 0, animated: false });

          if (category === 'all' && genre === 'all') {
            const gridKeys = new Set(
              newItems.map((item) => aggregator.normalizeTitleKey(item.title, item.year))
            );
            const fourkProvider = aggregator.getProvider('fourkhdhub');
            if (fourkProvider) {
              fourkProvider
                .search('4k', 1)
                .then((res) => {
                  if (reqId !== requestIdRef.current) return;
                  const unique4k = res.filter(
                    (item) => !gridKeys.has(aggregator.normalizeTitleKey(item.title, item.year))
                  );
                  setCurated4k(unique4k.slice(0, 8));
                })
                .catch(() => {});
            }
          }
        } else {
          const prev = catalogItemsRef.current;
          const merged = aggregator.deduplicateCatalog([...prev, ...newItems]);
          const addedCount = merged.length - prev.length;
          if (addedCount > 0) {
            catalogItemsRef.current = merged;
            setCatalogItems(merged);
          }
          setHasMore(addedCount > 0 && newItems.length > 0);
        }
      } catch (err) {
        console.warn(`[DiscoverScreen] Failed loading feed for ${category}/${genre}:`, err);
        if (reqId === requestIdRef.current && pageNum === 1) {
          if (!isRefresh || catalogItemsRef.current.length === 0) {
            catalogItemsRef.current = [];
            setCatalogItems([]);
            setLoadFailed(true);
          }
        }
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
    const nextCat =
      params.category && VALID_CATEGORIES.has(params.category as HomeCategory)
        ? (params.category as HomeCategory)
        : null;
    const nextGenre =
      params.genre && VALID_GENRES.has(params.genre as GenreFilter)
        ? (params.genre as GenreFilter)
        : null;
    if (!nextCat && !nextGenre) return;
    if (nextCat) setSelectedCategory(nextCat);
    setSelectedGenre(nextGenre || 'all');
    router.setParams({ category: '', genre: '' });
  }, [params.category, params.genre, router]);

  useEffect(() => {
    void loadCategoryFeed(selectedCategory, selectedGenre, 1);
  }, [selectedCategory, selectedGenre, loadCategoryFeed]);

  const selectCategory = useCallback(
    (cat: HomeCategory) => {
      if (cat === selectedCategory) return;
      setLoadFailed(false);
      setHasMore(true);
      setLoading(true);
      setSelectedCategory(cat);
    },
    [selectedCategory]
  );

  const selectGenre = useCallback(
    (genre: GenreFilter) => {
      if (genre === selectedGenre) return;
      setLoadFailed(false);
      setHasMore(true);
      setLoading(true);
      setSelectedGenre(genre);
    },
    [selectedGenre]
  );

  const handleEndReached = useCallback(() => {
    if (loading || loadingMore || refreshing || !hasMore || catalogItemsRef.current.length === 0) {
      return;
    }
    const nextPage = pageRef.current + 1;
    void loadCategoryFeed(selectedCategory, selectedGenre, nextPage);
  }, [loading, loadingMore, refreshing, hasMore, selectedCategory, selectedGenre, loadCategoryFeed]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadCategoryFeed(selectedCategory, selectedGenre, 1, true);
  }, [selectedCategory, selectedGenre, loadCategoryFeed]);

  const keyExtractor = useCallback(
    (item: CatalogItem) => `${item.id.provider}_${item.id.value}`,
    []
  );

  const renderGridItem = useCallback(
    ({ item, index }: { item: CatalogItem; index: number }) => {
      const card = <MovieCard item={item} width={cardWidth} height={cardHeight} />;
      if (isWide || reducedMotion || index >= THEME.motion.staggerCap) return card;
      return (
        <Animated.View
          entering={FadeInDown.delay(index * THEME.motion.staggerDelayMs)
            .duration(220)
            .easing(Easing.out(Easing.cubic))}>
          {card}
        </Animated.View>
      );
    },
    [cardWidth, cardHeight, isWide, reducedMotion]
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
            size="sm"
            icon={cat.icon}
            label={cat.label}
            active={selectedCategory === cat.id}
            accessibilityRole="tab"
            onPress={() => selectCategory(cat.id)}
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
            accessibilityRole="tab"
            onPress={() => selectGenre(g.id)}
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
        {isDefaultAll && curated4k.length > 0 ? (
          <View style={styles.section}>
            <RuledEyebrow
              label="In 4K"
              actionLabel="All 4K"
              onActionPress={() => selectCategory('4k')}
              style={{ paddingHorizontal: horizontalPadding }}
            />
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[
                styles.horizontalList,
                { paddingHorizontal: horizontalPadding, gap: cardSpacing },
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
              removeClippedSubviews={false}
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
    curated4k,
    catalogItems.length,
    selectedCategory,
    selectedGenre,
    activeCategoryLabel,
    activeGenreLabel,
    horizontalPadding,
    cardSpacing,
    isWide,
    keyExtractor,
    selectCategory,
  ]);

  const renderFooter = useMemo(() => {
    if (loadingMore) {
      return (
        <View style={styles.footerLoader}>
          <ActivityIndicator size="small" color={THEME.colors.primary} />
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
    <View style={[styles.container, { paddingTop: isTV ? 8 : insets.top }]}>
      <View style={[styles.pageHeader, { paddingHorizontal: horizontalPadding }]}>
        <Text style={styles.pageTitle}>Discover</Text>
        <Text style={styles.pageSubtitle}>Browse catalog by category and genre</Text>
      </View>
      {filterBarHeader}

      {loading && catalogItems.length === 0 ? (
        <View style={styles.mainLoader}>
          <ActivityIndicator size="large" color={THEME.colors.primary} />
          <Text style={styles.loaderText}>
            {selectedGenre !== 'all'
              ? `Loading ${activeGenreLabel} titles...`
              : selectedCategory === 'gujarati'
                ? 'Syncing Gujarati releases...'
                : 'Syncing catalog sources...'}
          </Text>
        </View>
      ) : catalogItems.length === 0 ? (
        <View style={styles.mainLoader}>
          <Ionicons
            name={loadFailed ? 'cloud-offline-outline' : 'film-outline'}
            size={40}
            color={THEME.colors.textMuted}
          />
          <Text style={styles.emptyTitle}>
            {loadFailed ? 'Catalog unavailable' : 'No matching titles'}
          </Text>
          <Text style={styles.loaderText}>
            {loadFailed
              ? 'Could not reach catalog providers.'
              : 'No matches for this filter combination.'}
          </Text>
          <GlowingCapsule
            size="md"
            variant="primary"
            label={loadFailed ? 'Retry' : 'Reset filters'}
            hasTVPreferredFocus={isWide}
            onPress={() => {
              if (loadFailed) {
                void loadCategoryFeed(selectedCategory, selectedGenre, 1);
              } else {
                setLoadFailed(false);
                setHasMore(true);
                setLoading(true);
                setSelectedCategory('all');
                setSelectedGenre('all');
              }
            }}
          />
        </View>
      ) : (
        <View style={styles.listStage}>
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
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: getFloatingDockClearance(insets.bottom, isTV) },
            ]}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={renderListHeader}
            ListFooterComponent={renderFooter}
            onEndReached={handleEndReached}
            onEndReachedThreshold={0.5}
            initialNumToRender={isWide ? 6 : 9}
            maxToRenderPerBatch={isWide ? 6 : 9}
            windowSize={isWide ? 3 : 5}
            removeClippedSubviews={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={THEME.colors.primary}
                colors={[THEME.colors.primary]}
              />
            }
          />
          {loading && !refreshing ? (
            <View pointerEvents="none" style={styles.filterOverlay}>
              <View style={styles.filterOverlayPill}>
                <ActivityIndicator size="small" color={THEME.colors.primary} />
                <Text style={styles.filterOverlayText}>
                  {selectedGenre !== 'all'
                    ? `Updating ${activeGenreLabel}...`
                    : `Updating ${activeCategoryLabel}...`}
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  pageHeader: {
    paddingTop: 10,
    paddingBottom: 2,
    gap: 2,
  },
  pageTitle: {
    color: THEME.colors.text,
    fontSize: 26,
    fontFamily: DISPLAY_FONT,
  },
  pageSubtitle: {
    color: THEME.colors.textMuted,
    fontSize: 13,
  },
  filtersWrap: {
    paddingTop: 10,
    paddingBottom: 8,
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
    marginTop: 8,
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
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  columnWrapper: {
    justifyContent: 'flex-start',
  },
  listStage: {
    flex: 1,
    position: 'relative',
  },
  filterOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(23, 26, 32, 0.45)',
    alignItems: 'center',
    paddingTop: 28,
  },
  filterOverlayPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  filterOverlayText: {
    color: THEME.colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  listContent: {
    paddingBottom: 28,
  },
  mainLoader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    color: THEME.colors.text,
    fontSize: 18,
    fontWeight: '600',
  },
  loaderText: {
    color: THEME.colors.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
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
