import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { aggregator } from '@/providers';
import { CatalogItem, MediaType, ProviderId } from '@/types';
import {
  CircuitBackdrop,
  GlowingCapsule,
  LuminousGlassCard,
  MovieCard,
  RuledEyebrow,
} from '@/components';
import { THEME } from '@/constants/theme';
import { useAppStore } from '@/store';
import { useResponsiveLayout } from '@/utils/responsive';

type FilterProvider = 'all' | ProviderId;

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const { numColumns, cardSpacing, horizontalPadding, cardWidth, cardHeight } =
    useResponsiveLayout(16);

  const [query, setQuery] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<FilterProvider>('all');
  const [selectedType, setSelectedType] = useState<'all' | MediaType>('all');
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const requestId = useRef(0);
  useEffect(() => () => {
    requestId.current++;
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
  }, []);

  const searchHistory = useAppStore((s) => s.searchHistory);
  const addSearchQuery = useAppStore((s) => s.addSearchQuery);
  const removeSearchQuery = useAppStore((s) => s.removeSearchQuery);
  const clearSearchHistory = useAppStore((s) => s.clearSearchHistory);

  const performSearch = useCallback(
    async (searchQuery: string) => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      const id = ++requestId.current;
      const trimmed = searchQuery.trim();
      if (!trimmed) {
        setResults([]);
        setLoading(false);
        return;
      }

      addSearchQuery(trimmed);
      setLoading(true);
      try {
        const data = await aggregator.searchAll(trimmed);
        if (id === requestId.current) setResults(data);
      } catch (err) {
        console.warn('Search failed:', err);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [addSearchQuery]
  );

  const handleQueryChange = (text: string) => {
    requestId.current++;
    setQuery(text);
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
    }
    if (!text.trim()) {
      setResults([]);
      setLoading(false);
      return;
    }
    debounceTimer.current = setTimeout(() => {
      performSearch(text);
    }, 420);
  };

  const filteredResults = results.filter((item) => {
    const providerMatches =
      selectedProvider === 'all' ||
      item.id.provider === selectedProvider ||
      item.availableProviders?.includes(selectedProvider as ProviderId);
    const typeMatches = selectedType === 'all' || item.mediaType === selectedType;
    return providerMatches && typeMatches;
  });

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        <LuminousGlassCard
          tone="glass"
          radius={THEME.borderRadius.full}
          glintBorder={inputFocused}
          style={styles.searchCard}>
          <View style={styles.searchBarRow}>
            <Ionicons
              name="search-outline"
              size={17}
              color={inputFocused ? THEME.colors.buttonGlow : THEME.colors.textMuted}
            />
            <TextInput
              value={query}
              onChangeText={handleQueryChange}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              placeholder="Search titles, directors, dubs..."
              placeholderTextColor={THEME.colors.textMuted}
              style={styles.input}
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => performSearch(query)}
            />
            {query.length > 0 ? (
              <Pressable onPress={() => handleQueryChange('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={THEME.colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>
        </LuminousGlassCard>

        {/* Wired Media Type + Provider Capsules */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}>
          {(
            [
              { id: 'all', label: 'All types' },
              { id: 'movie', label: 'Movies' },
              { id: 'series', label: 'Series' },
            ] as const
          ).map((t) => (
            <GlowingCapsule
              key={t.id}
              size="sm"
              label={t.label}
              active={selectedType === t.id}
              onPress={() => setSelectedType(t.id)}
            />
          ))}

          <View style={styles.chipSeparator} />

          {(
            [
              { id: 'all', label: 'All sources' },
              { id: 'fourkhdhub', label: '4KHDHub' },
              { id: 'hdhub4u', label: 'HDHub4u' },
            ] as const
          ).map((p) => (
            <GlowingCapsule
              key={p.id}
              size="sm"
              label={p.label}
              active={selectedProvider === p.id}
              variant={selectedProvider === p.id ? 'active' : 'ghost'}
              onPress={() => setSelectedProvider(p.id)}
            />
          ))}
        </ScrollView>
      </View>

      {loading ? (
        <View style={styles.centerContainer}>
          <CircuitBackdrop variant="lattice" />
          <ActivityIndicator size="large" color={THEME.colors.headingBlue} />
          <Text style={styles.centerText}>Querying HDHub4u & 4KHDHub...</Text>
        </View>
      ) : filteredResults.length > 0 ? (
        <FlatList
          key={`search-grid-${numColumns}`}
          data={filteredResults}
          keyExtractor={(item, index) => `${item.id.provider}_${item.id.value}_${index}`}
          numColumns={numColumns}
          ListHeaderComponent={
            <View style={styles.resultHeader}>
              <RuledEyebrow label={`${filteredResults.length} matching titles`} />
            </View>
          }
          columnWrapperStyle={[styles.columnWrapper, { gap: cardSpacing }]}
          contentContainerStyle={[styles.gridContent, { paddingHorizontal: horizontalPadding }]}
          initialNumToRender={numColumns * 2}
          maxToRenderPerBatch={numColumns * 2}
          windowSize={5}
          removeClippedSubviews
          renderItem={({ item }) => (
            <MovieCard item={item} width={cardWidth} height={cardHeight} />
          )}
        />
      ) : query.trim().length > 0 ? (
        <View style={styles.centerContainer}>
          <CircuitBackdrop variant="lattice" />
          <Ionicons name="film-outline" size={44} color={THEME.colors.textMuted} />
          <Text style={styles.emptyTitle}>No matching titles</Text>
          <Text style={styles.emptySubtitle}>
            Try another keyword, switch All types, or clear the provider filter
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.historyContainer}
          contentContainerStyle={[styles.historyContent, { paddingHorizontal: horizontalPadding }]}>
          {searchHistory.length > 0 ? (
            <View style={styles.historySection}>
              <RuledEyebrow
                label="Recent searches"
                actionLabel="Clear all"
                onActionPress={clearSearchHistory}
              />
              <View style={styles.chipsWrapper}>
                {searchHistory.map((item) => (
                  <View key={item.id} style={styles.recentPillWrap}>
                    <GlowingCapsule
                      size="sm"
                      icon="time-outline"
                      label={item.query}
                      trailingIcon="close"
                      onPress={() => {
                        setQuery(item.query);
                        performSearch(item.query);
                      }}
                    />
                    <Pressable
                      accessibilityLabel={`Remove ${item.query}`}
                      onPress={() => removeSearchQuery(item.id)}
                      style={styles.removeOverlay}
                      hitSlop={6}
                    />
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          <View style={styles.historySection}>
            <RuledEyebrow label="Popular queries" />
            <View style={styles.chipsWrapper}>
              {[
                'Reacher',
                'Mirzapur',
                'Game of Thrones',
                'Dexter',
                '4K Hindi',
                'Dual Audio',
                'Sci-Fi Thriller',
              ].map((tag) => (
                <GlowingCapsule
                  key={tag}
                  size="sm"
                  label={tag}
                  onPress={() => {
                    setQuery(tag);
                    performSearch(tag);
                  }}
                />
              ))}
            </View>
          </View>
        </ScrollView>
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
    paddingTop: 12,
    paddingBottom: 10,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderSubtle,
  },
  searchCard: {
    height: 46,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  input: {
    flex: 1,
    color: THEME.colors.headingLight,
    fontSize: 14.5,
    paddingVertical: 6,
  },
  filterScroll: {
    alignItems: 'center',
    gap: 8,
  },
  chipSeparator: {
    width: 1,
    height: 16,
    backgroundColor: THEME.colors.border,
    marginHorizontal: 2,
  },
  resultHeader: {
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
  centerText: {
    color: THEME.colors.textSecondary,
    fontSize: 13.5,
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
  historyContainer: {
    flex: 1,
  },
  historyContent: {
    paddingTop: 18,
    paddingBottom: 28,
    gap: 22,
  },
  historySection: {
    gap: 12,
  },
  chipsWrapper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  recentPillWrap: {
    position: 'relative',
  },
  removeOverlay: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 28,
  },
});
