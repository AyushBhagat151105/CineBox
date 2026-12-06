import React, { useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppStore } from '@/store';
import { CatalogItem } from '@/types';
import { THEME } from '@/constants/theme';
import { useResponsiveLayout } from '@/utils/responsive';
import {
  CircuitBackdrop,
  FrostHeading,
  GlowingCapsule,
  MovieCard,
  RuledEyebrow,
} from '@/components';

export default function FavoritesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isWide, numColumns, cardSpacing, horizontalPadding, cardWidth, cardHeight } =
    useResponsiveLayout(16);
  const favorites = useAppStore((s) => s.favorites);
  const [filter, setFilter] = useState<'all' | 'movie' | 'series'>('all');

  const catalogItems: CatalogItem[] = favorites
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
    }));

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        <View style={styles.titleRow}>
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
          keyExtractor={(item) => `${item.id.provider}_${item.id.value}`}
          numColumns={numColumns}
          ListHeaderComponent={
            <View style={styles.eyebrowWrap}>
              <RuledEyebrow label={`${catalogItems.length} saved titles`} />
            </View>
          }
          columnWrapperStyle={[styles.columnWrapper, { gap: cardSpacing }]}
          contentContainerStyle={[styles.gridContent, { paddingHorizontal: horizontalPadding }]}
          initialNumToRender={numColumns * 2}
          maxToRenderPerBatch={numColumns * 2}
          windowSize={5}
          removeClippedSubviews={!isWide}
          renderItem={({ item }) => (
            <MovieCard item={item} width={cardWidth} height={cardHeight} />
          )}
        />
      ) : (
        <View style={styles.centerContainer}>
          <CircuitBackdrop variant="lattice" />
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
