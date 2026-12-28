import { useRestoreActionFocus, FocusPressable } from '@/components/ui/FocusPressable';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { GlowingCapsule, ScaleProgressBar } from '@/components';
import { THEME } from '@/constants/theme';
import { aggregator } from '@cinebox/core/providers';
import {
  computeCollectionProgress,
  fetchLiveWikidataCollection,
  getCachedCollectionBySlug,
  getOrderedCollectionItems,
  resolveCollectionPlayability,
  selectSagaMatches,
} from '@/services/collections';
import { useAppStore } from '@/store';
import { CollectionFilm, CollectionOrderMode, CollectionPlayableMatch, MovieCollection } from '@/types';
import { useResponsiveLayout } from '@/utils/responsive';

const DISPLAY_FONT = Platform.OS === 'ios' ? 'Georgia' : 'serif';

export default function CollectionDetailScreen() {
  const router = useRouter();
  const rememberFocus = useRestoreActionFocus();
  const insets = useSafeAreaInsets();
  const { isWide, isTV } = useResponsiveLayout();
  const params = useLocalSearchParams<{ slug?: string; title?: string; description?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const watchHistory = useAppStore((s) => s.watchHistory);

  const cachedInitial = useMemo(() => (slug ? getCachedCollectionBySlug(slug) : null), [slug]);
  const [liveCollection, setLiveCollection] = useState<MovieCollection | null>(null);
  const [liveDoneSlug, setLiveDoneSlug] = useState<string>('');
  const collection = cachedInitial ?? (liveCollection?.slug === slug ? liveCollection : null);
  const loading = Boolean(slug.startsWith('wd:') && !collection && liveDoneSlug !== slug);
  const [orderMode, setOrderMode] = useState<CollectionOrderMode>('release');
  const [typeFilter, setTypeFilter] = useState<'all' | 'movie' | 'series'>('all');
  const [playableMap, setPlayableMap] = useState<Record<string, CollectionPlayableMatch[]>>({});
  const lookup = useRef<ReturnType<typeof resolveCollectionPlayability> | null>(null);
  const [checkedSlug, setCheckedSlug] = useState<string>('');
  const checkingPlayable = Boolean(collection && checkedSlug !== collection.slug);
  const [resolvingImdbId, setResolvingImdbId] = useState<string | null>(null);
  const [failedHeroUris, setFailedHeroUris] = useState<Record<string, true>>({});

  useEffect(() => {
    if (!slug.startsWith('wd:') || cachedInitial) return;
    let active = true;
    const qid = slug.slice(3);
    fetchLiveWikidataCollection(
      qid,
      typeof params.title === 'string' ? params.title : qid,
      typeof params.description === 'string' ? params.description : ''
    )
      .then((res) => {
        if (active && res) setLiveCollection(res);
      })
      .finally(() => {
        if (active) setLiveDoneSlug(slug);
      });
    return () => {
      active = false;
    };
  }, [slug, cachedInitial, params.title, params.description]);

  useEffect(() => {
    if (!collection?.items.length) return;
    let active = true;
    const colSlug = collection.slug;
    lookup.current = resolveCollectionPlayability(collection.items);
    lookup.current
      .then((res) => {
        if (active) setPlayableMap(res);
      })
      .finally(() => {
        if (active) setCheckedSlug(colSlug);
      });
    return () => {
      active = false;
      lookup.current = null;
    };
  }, [collection]);

  const hasSeries = useMemo(
    () => Boolean(collection?.items.some((item) => item.mediaType === 'series')),
    [collection]
  );

  const orderedItems = useMemo(() => {
    if (!collection) return [];
    const base = getOrderedCollectionItems(collection, typeFilter === 'series' ? 'release' : orderMode);
    if (typeFilter === 'all') return base;
    return base.filter((item) => (item.mediaType || 'movie') === typeFilter);
  }, [collection, orderMode, typeFilter]);

  const progress = useMemo(
    () =>
      collection
        ? computeCollectionProgress({ ...collection, items: orderedItems }, watchHistory)
        : { watchedCount: 0, totalCount: 0, watchedImdbIds: new Set<string>(), startedSeriesIds: new Set<string>(), nextUp: null },
    [collection, orderedItems, watchHistory]
  );

  const hasTimelineOrder = typeFilter !== 'series' && Boolean(collection?.chronologicalOrder?.length);
  const horizontalPadding = isTV ? 32 : isWide ? 24 : 16;

  const openFilm = useCallback(
    async (film: CollectionFilm, selected?: CollectionPlayableMatch) => {
      if (resolvingImdbId) return;
      setResolvingImdbId(film.imdbId);
      try {
        let hit: CollectionPlayableMatch | undefined = selected ?? playableMap[film.imdbId]?.[0];
        if (!hit && checkingPlayable) {
          const pending = lookup.current;
          hit = (await pending)?.[film.imdbId]?.[0];
          if (pending !== lookup.current) return;
        }
        if (!hit) {
          const current = lookup.current;
          const matches = selectSagaMatches(film, await aggregator.searchAll(film.title));
          if (current !== lookup.current) return;
          if (matches.length) setPlayableMap(prev => ({ ...prev, [film.imdbId]: matches }));
          hit = matches[0];
        }
        if (hit) {
          router.push({
            pathname: '/details',
            params: {
              provider: hit.id.provider,
              id: hit.id.value,
              title: film.title,
              year: film.year || hit.year,
              posterUrl: hit.posterUrl || film.posterUrl,
              mediaType: hit.mediaType,
              ...(hit.providerIds ? { providerIds: JSON.stringify(hit.providerIds) } : {}),
            },
          });
          return;
        }
        Alert.alert(
          'Not available yet',
          `Could not find a playable stream for "${film.title}"${
            film.year ? ` (${film.year})` : ''
          } right now.`,
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Search manually', onPress: () => router.push('/(tabs)/search') },
          ]
        );
      } catch {
        Alert.alert('Search failed', 'Check your connection and try again.');
      } finally {
        setResolvingImdbId(null);
      }
    },
    [checkingPlayable, playableMap, resolvingImdbId, router]
  );

  const renderItem = useCallback(
    ({ item, index }: { item: CollectionFilm; index: number }) => {
      const rank = String(index + 1).padStart(2, '0');
      const isWatched = progress.watchedImdbIds.has(item.imdbId);
      const isStarted = progress.startedSeriesIds.has(item.imdbId);
      const isNextUp = progress.nextUp?.imdbId === item.imdbId;
      const matches = playableMap[item.imdbId] ?? [];
      const first = matches[0];
      const isResolving = resolvingImdbId === item.imdbId;
      const ratingNum = item.rating ? parseFloat(item.rating) : NaN;
      const meta = [
        item.year,
        item.runtime,
        Number.isFinite(ratingNum) && ratingNum > 0 ? `★ ${ratingNum.toFixed(1)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      return (
        <View style={[styles.row, { marginHorizontal: horizontalPadding }, isNextUp && styles.rowNextUp]}>
          <FocusPressable
            onFocus={rememberFocus}
            accessibilityRole="button"
            accessibilityLabel={`${index + 1}. ${item.title}${first?.season ? `, Season ${first.season}` : ''}`}
            onPress={() => openFilm(item)}
            style={({ pressed }) => [styles.rowMain, pressed && { opacity: 0.8 }]}>
            <Text style={[styles.rank, (isNextUp || isWatched) && styles.rankAccent]}>{rank}</Text>

            <View style={styles.thumbWrap}>
              {first?.posterUrl || item.posterUrl ? (
                <Image
                  source={{ uri: first?.posterUrl || item.posterUrl }}
                  style={styles.thumb}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.thumbFallback}>
                  <Ionicons name="film-outline" size={18} color={THEME.colors.textMuted} />
                </View>
              )}
            </View>

            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle} numberOfLines={2}>
                {item.title}
              </Text>
              {meta ? <Text style={styles.rowMeta}>{meta}</Text> : null}
              <View style={styles.statusRow}>
                {item.mediaType === 'series' ? (
                  <View style={styles.statusPillSeries}>
                    <Text style={styles.statusTextSeries}>Series</Text>
                  </View>
                ) : null}
                {isStarted ? (
                  <Text style={styles.statusTextSeries}>Started</Text>
                ) : isWatched ? (
                  <View style={styles.statusPillWatched}>
                    <Ionicons name="checkmark-circle" size={12} color="#6ee7b7" />
                    <Text style={styles.statusTextWatched}>Watched</Text>
                  </View>
                ) : isNextUp ? (
                  <View style={styles.statusPillNext}>
                    <Text style={styles.statusTextNext}>Up next</Text>
                  </View>
                ) : null}
                {first ? (
                  <Text style={styles.readyText}>
                    {matches.length > 1 ? `${matches.length} seasons` : first.season ? `Season ${first.season}` : 'In catalog'}
                  </Text>
                ) : !checkingPlayable ? (
                  <Text style={styles.lookupText}>Tap to search</Text>
                ) : null}
              </View>
            </View>

            {isResolving ? (
              <ActivityIndicator size="small" color={THEME.colors.primary} />
            ) : (
              <Ionicons name="chevron-forward" size={18} color={THEME.colors.textMuted} />
            )}
          </FocusPressable>
          {matches.length > 1 ? (
            <View style={styles.seasonRow}>
              {matches.map(match => (
                <FocusPressable
                  onFocus={rememberFocus}
                  key={match.season}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.title}, Season ${match.season}`}
                  onPress={() => openFilm(item, match)}
                  style={({ pressed }) => [styles.orderPill, styles.seasonButton, pressed && { opacity: 0.7 }]}>
                  <Text style={styles.orderPillText}>S{match.season}</Text>
                </FocusPressable>
              ))}
            </View>
          ) : null}
        </View>
      );
    },
    [rememberFocus, checkingPlayable, horizontalPadding, openFilm, playableMap, progress, resolvingImdbId]
  );

  if (loading) {
    return (
      <View style={[styles.centerScreen, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={THEME.colors.primary} />
        <Text style={styles.loadingText}>Loading franchise from Wikidata...</Text>
      </View>
    );
  }

  if (!collection) {
    return (
      <View style={[styles.centerScreen, { paddingTop: insets.top }]}>
        <Ionicons name="albums-outline" size={34} color={THEME.colors.textMuted} />
        <Text style={styles.loadingText}>Could not load this universe.</Text>
        <GlowingCapsule label="Go Back" icon="arrow-back" onPress={() => router.back()} />
      </View>
    );
  }

  const explored = progress.watchedCount + progress.startedSeriesIds.size;
  const progressLabel = typeFilter === 'series' ? 'started' : hasSeries && typeFilter === 'all' ? 'explored' : 'watched';
  const pct = progress.totalCount > 0 ? explored / progress.totalCount : 0;
  const heroArt =
    [
      collection.backdropUrl,
      collection.items.find((item) => item.backdropUrl)?.backdropUrl,
      collection.posterUrl,
    ].find((uri): uri is string => typeof uri === 'string' && uri.length > 0 && !failedHeroUris[uri]) || '';

  const header = (
    <View style={styles.heroBlock}>
      <View style={[styles.heroBanner, { height: Math.max(240, insets.top + 210) }]}>
        {heroArt ? (
          <Image
            source={{ uri: heroArt }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            onError={() =>
              setFailedHeroUris((prev) => (prev[heroArt] ? prev : { ...prev, [heroArt]: true }))
            }
          />
        ) : null}
        <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="colHeroScrim" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor="#12151b" stopOpacity="0.62" />
              <Stop offset="55%" stopColor="#12151b" stopOpacity="0.72" />
              <Stop offset="100%" stopColor={THEME.colors.background} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#colHeroScrim)" />
        </Svg>

        <View style={[styles.topBar, { paddingTop: insets.top + 8, paddingHorizontal: horizontalPadding }]}>
          <FocusPressable
            onFocus={rememberFocus}
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.72 }]}>
            <Ionicons name="arrow-back" size={20} color={THEME.colors.text} />
          </FocusPressable>
        </View>

        <View style={[styles.heroCopy, { paddingHorizontal: horizontalPadding }]}>
          <Text style={styles.heroTitle}>{collection.title}</Text>
          {collection.description ? (
            <Text style={styles.heroDesc} numberOfLines={2}>
              {collection.description}
            </Text>
          ) : null}
          <View style={styles.progressWrap}>
            <ScaleProgressBar
              progress={pct}
              fillColor={THEME.colors.primary}
              trackColor="rgba(255,255,255,0.16)"
              style={styles.heroBar}
            />
            <Text style={styles.progressText}>
              {explored} / {progress.totalCount} {progressLabel}
              {checkingPlayable ? ' · Checking catalog...' : ''}
            </Text>
          </View>
        </View>
      </View>

      <View style={[styles.controlsWrap, { paddingHorizontal: horizontalPadding }]}>
        {progress.nextUp ? (
          <GlowingCapsule
            label={`Next: ${progress.nextUp.title}`}
            icon="play"
            variant="primary"
            onPress={() => openFilm(progress.nextUp!)}
          />
        ) : null}

        {hasTimelineOrder ? (
          <View style={styles.orderRow}>
            {(['release', 'chronological'] as const).map((mode) => {
              const active = orderMode === mode;
              return (
                <FocusPressable
                  onFocus={rememberFocus}
                  key={mode}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setOrderMode(mode)}
                  style={[styles.orderPill, active && styles.orderPillActive]}>
                  <Text style={[styles.orderPillText, active && styles.orderPillTextActive]}>
                    {mode === 'release' ? 'Release order' : 'Timeline order'}
                  </Text>
                </FocusPressable>
              );
            })}
          </View>
        ) : null}
        {hasSeries ? (
          <View style={styles.orderRow}>
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'movie', label: 'Movies' },
                { id: 'series', label: 'Series' },
              ] as const
            ).map((chip) => {
              const active = typeFilter === chip.id;
              return (
                <FocusPressable
                  onFocus={rememberFocus}
                  key={chip.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => setTypeFilter(chip.id)}
                  style={[styles.orderPill, active && styles.orderPillActive]}>
                  <Text style={[styles.orderPillText, active && styles.orderPillTextActive]}>
                    {chip.label}
                  </Text>
                </FocusPressable>
              );
            })}
          </View>
        ) : null}
        {hasSeries && typeFilter === 'all' && orderMode === 'chronological' ? (
          <Text style={styles.progressText}>Timeline order covers movies. Series follow in release order.</Text>
        ) : null}
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        data={orderedItems}
        keyExtractor={(item) => item.imdbId}
        renderItem={renderItem}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 20 }}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  centerScreen: {
    flex: 1,
    backgroundColor: THEME.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    padding: 24,
  },
  loadingText: {
    color: THEME.colors.textMuted,
    fontSize: 14,
    textAlign: 'center',
  },
  heroBlock: {
    gap: 14,
    paddingBottom: 14,
  },
  heroBanner: {
    position: 'relative',
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(17, 20, 26, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  heroCopy: {
    gap: 8,
    paddingBottom: 10,
  },
  heroTitle: {
    color: THEME.colors.text,
    fontSize: 28,
    fontFamily: DISPLAY_FONT,
    fontWeight: '700',
  },
  heroDesc: {
    color: 'rgba(237, 233, 223, 0.84)',
    fontSize: 13.5,
    lineHeight: 19,
  },
  progressWrap: {
    gap: 6,
    marginTop: 4,
  },
  heroBar: {
    height: 4,
  },
  progressText: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
    fontWeight: '600',
  },
  controlsWrap: {
    gap: 12,
  },
  orderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  orderPill: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: THEME.borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  orderPillActive: {
    backgroundColor: THEME.colors.primary,
    borderColor: THEME.colors.primary,
  },
  orderPillText: {
    color: 'rgba(237, 233, 223, 0.88)',
    fontSize: 13,
    fontWeight: '600',
  },
  orderPillTextActive: {
    color: '#14161a',
    fontWeight: '700',
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
  },
  seasonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingLeft: 116,
    paddingBottom: 12,
    paddingRight: 12,
  },
  seasonButton: {
    height: 44,
    minWidth: 46,
    paddingHorizontal: 12,
  },
  row: {
    borderRadius: 16,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  rowNextUp: {
    borderColor: 'rgba(229, 193, 106, 0.45)',
    backgroundColor: 'rgba(229, 193, 106, 0.06)',
  },
  rank: {
    width: 28,
    color: THEME.colors.textMuted,
    fontSize: 16,
    fontFamily: DISPLAY_FONT,
    fontWeight: '700',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  rankAccent: {
    color: THEME.colors.primary,
  },
  thumbWrap: {
    width: 52,
    height: 78,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: THEME.colors.surfaceElevated,
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  thumbFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: {
    flex: 1,
    gap: 4,
  },
  rowTitle: {
    color: THEME.colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  rowMeta: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
  },
  statusRow: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  statusPillSeries: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(147, 197, 253, 0.16)',
  },
  statusTextSeries: {
    color: '#93c5fd',
    fontSize: 11,
    fontWeight: '700',
  },
  statusPillWatched: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(110, 231, 183, 0.14)',
  },
  statusTextWatched: {
    color: '#6ee7b7',
    fontSize: 11,
    fontWeight: '700',
  },
  statusPillNext: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(229, 193, 106, 0.16)',
  },
  statusTextNext: {
    color: THEME.colors.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  readyText: {
    color: 'rgba(237, 233, 223, 0.65)',
    fontSize: 11.5,
  },
  lookupText: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
  },
});
