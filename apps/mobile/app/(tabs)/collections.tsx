import { useRestoreActionFocus, FocusPressable, focusOutline } from '@/components/ui/FocusPressable';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ScaleProgressBar } from '@/components';
import { THEME } from '@/constants/theme';
import {
  computeCollectionProgress,
  getBundledCollections,
  loadCollectionsDataset,
  searchWikidataSeries,
} from '@/services/collections';
import { useAppStore } from '@/store';
import { CollectionCategory, CollectionRegion, CollectionsDataset, LiveSeriesSearchResult, MovieCollection } from '@/types';
import { getFloatingDockClearance, useResponsiveLayout } from '@/utils/responsive';

const DISPLAY_FONT = Platform.OS === 'ios' ? 'Georgia' : 'serif';

type FilterId = 'all' | CollectionRegion | CollectionCategory;

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'hollywood', label: 'Hollywood' },
  { id: 'indian', label: 'Indian' },
  { id: 'superhero', label: 'Superhero' },
  { id: 'action', label: 'Action' },
  { id: 'scifi', label: 'Sci-Fi' },
  { id: 'fantasy', label: 'Fantasy' },
  { id: 'horror', label: 'Horror' },
  { id: 'animation', label: 'Anime' },
];

export default function CollectionsScreen() {
  const router = useRouter();
  const rememberFocus = useRestoreActionFocus();
  const insets = useSafeAreaInsets();
  const { width, isTV, isWide } = useResponsiveLayout();
  const watchHistory = useAppStore((s) => s.watchHistory);

  const [dataset, setDataset] = useState<CollectionsDataset>(() => getBundledCollections());
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<FilterId>('all');
  const [searchFocused, setSearchFocused] = useState(false);
  const [query, setQuery] = useState('');
  const [liveResults, setLiveResults] = useState<LiveSeriesSearchResult[]>([]);
  const [searchingLive, setSearchingLive] = useState(false);
  const [liveSearchedFor, setLiveSearchedFor] = useState('');
  const [failedBackdrops, setFailedBackdrops] = useState<Record<string, true>>({});

  useEffect(() => {
    let active = true;
    loadCollectionsDataset(false).then((next) => {
      if (active) setDataset(next);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const next = await loadCollectionsDataset(true);
      setDataset(next);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleSearchLive = useCallback(async () => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    setSearchingLive(true);
    setLiveSearchedFor(trimmed);
    try {
      const hits = await searchWikidataSeries(trimmed);
      setLiveResults(hits);
    } finally {
      setSearchingLive(false);
    }
  }, [query]);

  const filteredCollections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return dataset.collections.filter((col) => {
      if (filter === 'hollywood' || filter === 'indian') {
        if (col.region !== filter) return false;
      } else if (filter !== 'all') {
        if (col.category !== filter) return false;
      }
      if (!q) return true;
      return (
        col.title.toLowerCase().includes(q) ||
        col.shortTitle.toLowerCase().includes(q) ||
        col.description.toLowerCase().includes(q)
      );
    });
  }, [dataset.collections, filter, query]);

  const openCollection = useCallback(
    (col: MovieCollection) => {
      router.push({
        pathname: '/collection' as any,
        params: { slug: col.slug, title: col.title, description: col.description },
      });
    },
    [router]
  );

  const openLiveSeries = useCallback(
    (item: LiveSeriesSearchResult) => {
      router.push({
        pathname: '/collection' as any,
        params: { slug: `wd:${item.qid}`, title: item.label, description: item.description },
      });
    },
    [router]
  );

  const horizontalPadding = isTV ? 32 : isWide ? 24 : 16;
  const numColumns = width >= 900 ? 3 : isWide ? 2 : 1;
  const gap = 14;
  const cardWidth = Math.floor(
    (width - horizontalPadding * 2 - gap * (numColumns - 1)) / numColumns
  );

  const lastUpdatedLabel = useMemo(() => {
    const date = new Date(dataset.updatedAt);
    if (Number.isNaN(date.getTime())) return 'Auto-updated weekly';
    return `Updated ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  }, [dataset.updatedAt]);

  const renderCard = useCallback(
    ({ item }: { item: MovieCollection }) => {
      const progress = computeCollectionProgress(item, watchHistory);
      const explored = progress.watchedCount + progress.startedSeriesIds.size;
      const pct = progress.totalCount > 0 ? explored / progress.totalCount : 0;
      const useBackdrop = Boolean(item.backdropUrl && !failedBackdrops[item.slug]);
      const artUrl = useBackdrop ? item.backdropUrl : item.posterUrl;
      const gradId = `col-scrim-${item.slug}`;

      const movieCount = item.items.filter((x) => x.mediaType !== 'series').length;
      const seriesCount = item.items.length - movieCount;
      const countLabel =
        seriesCount > 0 ? `${movieCount} films · ${seriesCount} series` : `${movieCount} films`;

      return (
        <FocusPressable
          onFocus={rememberFocus}
          accessibilityRole="button"
          accessibilityLabel={`${item.title}, ${countLabel}`}
          onPress={() => openCollection(item)}
          style={({ pressed }) => [
            styles.card,
            { width: cardWidth },
            pressed && { opacity: 0.86, transform: [{ scale: 0.99 }] },
          ]}>
          <View style={styles.artWrap}>
            {artUrl ? (
              <Image
                source={{ uri: artUrl }}
                style={styles.artImage}
                resizeMode="cover"
                onError={() => {
                  if (useBackdrop && item.posterUrl) {
                    setFailedBackdrops((prev) =>
                      prev[item.slug] ? prev : { ...prev, [item.slug]: true }
                    );
                  }
                }}
              />
            ) : (
              <View style={styles.artFallback}>
                <Ionicons name="albums-outline" size={30} color={THEME.colors.textMuted} />
              </View>
            )}
            <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Defs>
                <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor="#0f1218" stopOpacity="0.1" />
                  <Stop offset="55%" stopColor="#0f1218" stopOpacity="0.58" />
                  <Stop offset="100%" stopColor="#0f1218" stopOpacity="0.96" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradId})`} />
            </Svg>

            <View style={styles.badgeTopRow}>
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{countLabel}</Text>
              </View>
              {item.chronologicalOrder?.length ? (
                <View style={styles.timelinePill}>
                  <Ionicons name="git-branch-outline" size={11} color={THEME.colors.primary} />
                  <Text style={styles.timelinePillText}>Timeline</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.cardBottom}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {item.title}
              </Text>
              <Text style={styles.cardDesc} numberOfLines={1}>
                {explored > 0
                  ? `${explored} / ${progress.totalCount} ${seriesCount ? 'explored' : 'watched'}${
                      progress.nextUp ? ` · Next: ${progress.nextUp.title}` : ''
                    }`
                  : item.description}
              </Text>
              <ScaleProgressBar
                progress={pct}
                fillColor={THEME.colors.primary}
                trackColor="rgba(255,255,255,0.16)"
                style={styles.progressBar}
              />
            </View>
          </View>
        </FocusPressable>
      );
    },
    [rememberFocus, cardWidth, failedBackdrops, openCollection, watchHistory]
  );

  const listHeader = (
    <View style={styles.headerWrap}>
      <View style={[styles.titleRow, { paddingHorizontal: horizontalPadding }]}>
        <View style={styles.titleCopy}>
          <Text style={styles.pageTitle}>Sagas</Text>
          <Text style={styles.pageSubtitle}>
            {dataset.collections.length} universes · {lastUpdatedLabel}
          </Text>
        </View>
        <FocusPressable
          onFocus={rememberFocus}
          accessibilityRole="button"
          accessibilityLabel="Refresh universes"
          onPress={handleRefresh}
          style={({ pressed }) => [styles.refreshBtn, pressed && { opacity: 0.75 }]}>
          {refreshing ? (
            <ActivityIndicator size="small" color={THEME.colors.primary} />
          ) : (
            <Ionicons name="refresh-outline" size={19} color={THEME.colors.text} />
          )}
        </FocusPressable>
      </View>

      <View style={[styles.searchRow, { marginHorizontal: horizontalPadding }]}>
        <Ionicons name="search-outline" size={18} color={THEME.colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={(text) => {
            setQuery(text);
            if (!text.trim()) {
              setLiveResults([]);
              setLiveSearchedFor('');
            }
          }}
          onSubmitEditing={handleSearchLive}
          returnKeyType="search"
          placeholder="Filter universes or search Wikidata..."
          placeholderTextColor={THEME.colors.textMuted}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          style={[styles.searchInput, searchFocused && focusOutline]}
        />
        {query.length > 0 ? (
          <FocusPressable
            onFocus={rememberFocus}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={8}
            onPress={() => {
              setQuery('');
              setLiveResults([]);
              setLiveSearchedFor('');
            }}>
            <Ionicons name="close-circle" size={18} color={THEME.colors.textMuted} />
          </FocusPressable>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.filterRow, { paddingHorizontal: horizontalPadding }]}>
        {FILTERS.map((f) => {
          const active = filter === f.id;
          return (
            <FocusPressable
              onFocus={rememberFocus}
              key={f.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(f.id)}
              style={({ pressed }) => [
                styles.filterChip,
                active && styles.filterChipActive,
                pressed && { opacity: 0.8 },
              ]}>
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {f.label}
              </Text>
            </FocusPressable>
          );
        })}
      </ScrollView>

      {query.trim().length >= 2 ? (
        <View style={[styles.liveBox, { marginHorizontal: horizontalPadding }]}>
          <FocusPressable
            onFocus={rememberFocus}
            accessibilityRole="button"
            onPress={handleSearchLive}
            style={({ pressed }) => [styles.liveSearchBtn, pressed && { opacity: 0.8 }]}>
            {searchingLive ? (
              <ActivityIndicator size="small" color={THEME.colors.primary} />
            ) : (
              <Ionicons name="globe-outline" size={16} color={THEME.colors.primary} />
            )}
            <Text style={styles.liveSearchText}>
              Find &ldquo;{query.trim()}&rdquo; franchise live on Wikidata
            </Text>
          </FocusPressable>

          {liveResults.length > 0 ? (
            <View style={styles.liveList}>
              {liveResults.map((res) => (
                <FocusPressable
                  onFocus={rememberFocus}
                  key={res.qid}
                  accessibilityRole="button"
                  onPress={() => openLiveSeries(res)}
                  style={({ pressed }) => [styles.liveRow, pressed && { opacity: 0.75 }]}>
                  <View style={styles.liveRowCopy}>
                    <Text style={styles.liveRowTitle} numberOfLines={1}>
                      {res.label}
                    </Text>
                    {res.description ? (
                      <Text style={styles.liveRowDesc} numberOfLines={1}>
                        {res.description}
                      </Text>
                    ) : null}
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={THEME.colors.textMuted} />
                </FocusPressable>
              ))}
            </View>
          ) : liveSearchedFor === query.trim() && !searchingLive ? (
            <Text style={styles.liveEmpty}>No matching film series found on Wikidata.</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: isTV ? 4 : insets.top }]}>
      <FlatList
        key={`cols-${numColumns}`}
        data={filteredCollections}
        keyExtractor={(item) => item.slug}
        numColumns={numColumns}
        renderItem={renderCard}
        ListHeaderComponent={listHeader}
        columnWrapperStyle={
          numColumns > 1 ? { gap, paddingHorizontal: horizontalPadding } : undefined
        }
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: getFloatingDockClearance(insets.bottom, isTV) },
        ]}
        ItemSeparatorComponent={() => <View style={{ height: gap }} />}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons name="albums-outline" size={32} color={THEME.colors.textMuted} />
            <Text style={styles.emptyText}>
              No curated universe matches. Tap the Wikidata search above to load it live.
            </Text>
          </View>
        }
        refreshControl={
          !Platform.isTV ? (
            <RefreshControl
              refreshing={refreshing}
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
  listContent: {
    paddingTop: 8,
  },
  headerWrap: {
    gap: 12,
    paddingBottom: 16,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleCopy: {
    flex: 1,
  },
  pageTitle: {
    color: THEME.colors.text,
    fontSize: 30,
    fontFamily: DISPLAY_FONT,
    fontWeight: '700',
  },
  pageSubtitle: {
    color: THEME.colors.textMuted,
    fontSize: 13,
    marginTop: 2,
  },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  searchInput: {
    flex: 1,
    color: THEME.colors.text,
    fontSize: 14,
    paddingVertical: 10,
  },
  filterRow: {
    gap: 8,
  },
  filterChip: {
    height: 36,
    paddingHorizontal: 15,
    borderRadius: THEME.borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
  },
  filterChipActive: {
    backgroundColor: THEME.colors.primary,
    borderColor: THEME.colors.primary,
  },
  filterChipText: {
    color: 'rgba(237, 233, 223, 0.88)',
    fontSize: 13,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: '#14161a',
    fontWeight: '700',
  },
  liveBox: {
    backgroundColor: THEME.colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(229, 193, 106, 0.28)',
    padding: 12,
    gap: 10,
  },
  liveSearchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
  },
  liveSearchText: {
    color: THEME.colors.primary,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  liveList: {
    gap: 6,
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  liveRowCopy: {
    flex: 1,
  },
  liveRowTitle: {
    color: THEME.colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  liveRowDesc: {
    color: THEME.colors.textMuted,
    fontSize: 12,
    marginTop: 1,
  },
  liveEmpty: {
    color: THEME.colors.textMuted,
    fontSize: 12,
  },
  card: {
    alignSelf: 'center',
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  artWrap: {
    height: 158,
    position: 'relative',
    justifyContent: 'space-between',
    padding: 14,
  },
  artImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  artFallback: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.surfaceElevated,
  },
  badgeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(15, 18, 24, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  countPillText: {
    color: THEME.colors.text,
    fontSize: 11,
    fontWeight: '700',
  },
  timelinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(15, 18, 24, 0.8)',
    borderWidth: 1,
    borderColor: 'rgba(229, 193, 106, 0.4)',
  },
  timelinePillText: {
    color: THEME.colors.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  cardBottom: {
    gap: 5,
  },
  cardTitle: {
    color: THEME.colors.text,
    fontSize: 19,
    fontWeight: '700',
  },
  cardDesc: {
    color: 'rgba(237, 233, 223, 0.82)',
    fontSize: 12.5,
  },
  progressBar: {
    marginTop: 4,
    height: 3,
  },
  emptyWrap: {
    alignItems: 'center',
    padding: 36,
    gap: 10,
  },
  emptyText: {
    color: THEME.colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
  },
});
