import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppStore } from '@/store';
import { CatalogItem } from '@/types';
import { THEME } from '@/constants/theme';
import { getFloatingDockClearance, useResponsiveLayout } from '@/utils/responsive';
import {
  FrostHeading,
  GlowingCapsule,
  MovieCard,
  RuledEyebrow,
} from '@/components';

export default function FavoritesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isTV, isWide, numColumns, cardSpacing, horizontalPadding, cardWidth, cardHeight } =
    useResponsiveLayout(16);
  const favorites = useAppStore((s) => s.favorites);
  const [filter, setFilter] = useState<'all' | 'movie' | 'series'>('all');

  const catalogItems: CatalogItem[] = useMemo(
    () =>
      favorites
        .filter((f) => filter === 'all' || f.mediaType === filter)
        .map((f) => ({
          id: {
            provider: f.provider,
            value: f.mediaId,
          },
          title: f.title,
          mediaType: f.mediaType,
          year: f.year,
          posterUrl: f.posterUrl,
          availableProviders: [f.provider],
        })),
    [favorites, filter]
  );

  const keyExtractor = useCallback(
    (item: CatalogItem) => `${item.id.provider}_${item.id.value}`,
    []
  );

  const renderItem = useCallback(
    ({ item }: { item: CatalogItem }) => (
      <MovieCard item={item} width={cardWidth} height={cardHeight} />
    ),
    [cardWidth, cardHeight]
  );

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/downloads');
    }
  }, [router]);

  return (
    <View style={[styles.container, { paddingTop: isTV ? 8 : insets.top }]}>
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        <View style={styles.titleRow}>
          <GlowingCapsule
            size="sm"
            icon="arrow-back"
            label={isWide ? 'Back' : undefined}
            onPress={handleBack}
            accessibilityLabel="Go back"
          />
          <FrostHeading size={22} lineHeight={26}>
            Saved Watchlist
          </FrostHeading>
          <View style={styles.countPill}>
            <Text style={styles.countText}>{favorites.length}</Text>
          </View>
        </View>

        <View style={styles.tabsRow}>
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'movie', label: 'Movies' },
              { id: 'series', label: 'Series' },
            ] as const
          ).map((tab) => (
            <GlowingCapsule
              key={tab.id}
              size="sm"
              label={tab.label}
              active={filter === tab.id}
              onPress={() => setFilter(tab.id)}
            />
          ))}
        </View>
      </View>

      {catalogItems.length > 0 ? (
        <FlatList
          key={`watchlist-grid-${numColumns}`}
          data={catalogItems}
          keyExtractor={keyExtractor}
          numColumns={numColumns}
          ListHeaderComponent={
            <View style={styles.eyebrowWrap}>
              <RuledEyebrow label={`${catalogItems.length} saved titles`} />
            </View>
          }
          columnWrapperStyle={[styles.columnWrapper, { gap: cardSpacing }]}
          contentContainerStyle={[
            styles.gridContent,
            {
              paddingHorizontal: horizontalPadding,
              paddingBottom: getFloatingDockClearance(insets.bottom, isTV),
            },
          ]}
          initialNumToRender={numColumns * 2}
          maxToRenderPerBatch={numColumns * 2}
          windowSize={5}
          removeClippedSubviews={!isWide}
          renderItem={renderItem}
        />
      ) : (
        <View style={styles.centerContainer}>
          <Ionicons name="bookmark-outline" size={44} color={THEME.colors.textMuted} />
          <Text style={styles.emptyTitle}>Watchlist is empty</Text>
          <Text style={styles.emptySubtitle}>
            Tap Bookmark on any title in Discover or Search to pin it here
          </Text>
          <GlowingCapsule
            variant="primary"
            icon="film-outline"
            label="Browse Discover"
            onPress={() => router.push('/(tabs)/discover')}
            style={{ marginTop: 6 }}
          />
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
  header: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderSubtle,
    gap: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  countPill: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
  },
  countText: {
    color: THEME.colors.buttonGlow,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  eyebrowWrap: {
    marginBottom: 12,
  },
  gridContent: {
    paddingTop: 14,
    paddingBottom: 28,
  },
  columnWrapper: {
    justifyContent: 'flex-start',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 10,
  },
  emptyTitle: {
    color: THEME.colors.headingLight,
    fontSize: 17,
    fontWeight: '600',
    marginTop: 6,
  },
  emptySubtitle: {
    color: THEME.colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
});
