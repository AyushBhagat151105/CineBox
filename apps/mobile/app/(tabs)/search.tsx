import React, { ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { aggregator } from '@cinebox/core/providers';
import { CatalogItem, MediaType } from '@/types';
import { GlowingCapsule, MovieCard, RuledEyebrow } from '@/components';
import { THEME } from '@/constants/theme';
import { useAppStore } from '@/store';
import { getFloatingDockClearance, useResponsiveLayout } from '@/utils/responsive';

type IntentFilter = 'all' | '4k' | 'gujarati' | 'hindi';
const DISPLAY_FONT = Platform.OS === 'ios' ? 'Georgia' : 'serif';

function matchesIntentFilter(item: CatalogItem, filter: IntentFilter): boolean {
  if (filter === 'all') return true;
  const text = `${item.title} ${item.description || ''}`;
  if (filter === '4k') {
    return (
      /\b(?:4k|2160p|uhd)\b/i.test(text) ||
      item.id.provider === 'fourkhdhub' ||
      Boolean(item.availableProviders?.includes('fourkhdhub'))
    );
  }
  if (filter === 'gujarati') {
    return (
      /\bgujarati\b/i.test(text) ||
      item.id.provider === 'dudefilms' ||
      Boolean(item.availableProviders?.includes('dudefilms'))
    );
  }
  return (
    /\b(?:hindi|bollywood)\b/i.test(text) ||
    item.id.provider === 'hdhub4u' ||
    Boolean(item.availableProviders?.includes('hdhub4u'))
  );
}

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const { isTV, isWide, numColumns, cardSpacing, horizontalPadding, cardWidth, cardHeight } =
    useResponsiveLayout(16);

  const [query, setQuery] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [clearFocused, setClearFocused] = useState(false);
  const [focusedHistoryId, setFocusedHistoryId] = useState<string | null>(null);
  const [focusedRemoveId, setFocusedRemoveId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isDebouncing, setIsDebouncing] = useState(false);
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [selectedIntent, setSelectedIntent] = useState<IntentFilter>('all');
  const [selectedType, setSelectedType] = useState<'all' | MediaType>('all');
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const requestId = useRef(0);
  useEffect(
    () => () => {
      requestId.current++;
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    },
    []
  );

  const searchHistory = useAppStore((s) => s.searchHistory);
  const addSearchQuery = useAppStore((s) => s.addSearchQuery);
  const removeSearchQuery = useAppStore((s) => s.removeSearchQuery);
  const clearSearchHistory = useAppStore((s) => s.clearSearchHistory);

  const performSearch = useCallback(
    async (searchQuery: string, recordHistory = false) => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      setIsDebouncing(false);
      const id = ++requestId.current;
      const trimmed = searchQuery.trim();
      if (!trimmed) {
        setResults([]);
        setFailed(false);
        setLoading(false);
        return;
      }

      if (recordHistory) {
        addSearchQuery(trimmed);
      }
      setFailed(false);
      setLoading(true);
      try {
        const data = await aggregator.searchAll(trimmed);
        if (id === requestId.current) setResults(data);
      } catch {
        if (id === requestId.current) {
          setResults([]);
          setFailed(true);
        }
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [addSearchQuery]
  );

  const handleQueryChange = (text: string) => {
    requestId.current++;
    setQuery(text);
    setFailed(false);
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
    }
    const trimmed = text.trim();
    if (!trimmed) {
      setIsDebouncing(false);
      setResults([]);
      setLoading(false);
      return;
    }
    if (trimmed.length < 2) {
      setIsDebouncing(false);
      setLoading(false);
      return;
    }
    setIsDebouncing(true);
    debounceTimer.current = setTimeout(() => {
      void performSearch(trimmed, false);
    }, 450);
  };

  const filteredResults = useMemo(
    () =>
      results.filter((item) => {
        const intentMatches = matchesIntentFilter(item, selectedIntent);
        const typeMatches = selectedType === 'all' || item.mediaType === selectedType;
        return intentMatches && typeMatches;
      }),
    [results, selectedIntent, selectedType]
  );

  const keyExtractor = useCallback(
    (item: CatalogItem) => `${item.id.provider}_${item.id.value}`,
    []
  );

  const handleOpenResult = useCallback(() => {
    const trimmed = query.trim();
    if (trimmed.length >= 2) {
      addSearchQuery(trimmed);
    }
  }, [query, addSearchQuery]);

  const renderSearchItem = useCallback(
    ({ item }: { item: CatalogItem }) => (
      <MovieCard
        item={item}
        width={cardWidth}
        height={cardHeight}
        onOpen={handleOpenResult}
      />
    ),
    [cardWidth, cardHeight, handleOpenResult]
  );

  return (
    <View style={[styles.container, { paddingTop: isTV ? 8 : insets.top }]}>
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        {!isWide && <Text style={styles.pageTitle}>Search</Text>}
        <View style={[styles.searchBox, inputFocused && styles.searchBoxFocused]}>
          <Ionicons
            name="search-outline"
            size={18}
            color={inputFocused ? THEME.colors.primary : THEME.colors.textMuted}
          />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={handleQueryChange}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            accessibilityLabel="Search movies and series"
            placeholder="Search titles, directors, dubs..."
            placeholderTextColor={THEME.colors.textMuted}
            style={styles.input}
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => performSearch(query, true)}
          />
          {loading || isDebouncing ? (
            <ActivityIndicator
              size="small"
              color={loading ? THEME.colors.primary : THEME.colors.textMuted}
              style={styles.inlineSpinner}
            />
          ) : null}
          {query.length > 0 ? (
            <Pressable
              focusable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onFocus={() => setClearFocused(true)}
              onBlur={() => setClearFocused(false)}
              onPress={() => {
                handleQueryChange('');
                inputRef.current?.focus();
              }}
              style={[styles.clearBtn, clearFocused && styles.clearBtnFocused]}>
              <Ionicons
                name="close"
                size={18}
                color={clearFocused ? THEME.colors.primary : THEME.colors.textSecondary}
              />
            </Pressable>
          ) : null}
        </View>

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
              accessibilityRole="tab"
              onPress={() => setSelectedType(t.id)}
            />
          ))}

          <View style={styles.chipSeparator} />

          {(
            [
              { id: 'all', label: 'All catalog' },
              { id: '4k', label: '4K UHD' },
              { id: 'gujarati', label: 'Gujarati' },
              { id: 'hindi', label: 'Hindi / Dubs' },
            ] as const
          ).map((f) => (
            <GlowingCapsule
              key={f.id}
              size="sm"
              label={f.label}
              active={selectedIntent === f.id}
              variant={selectedIntent === f.id ? 'active' : 'ghost'}
              accessibilityRole="tab"
              onPress={() => setSelectedIntent(f.id)}
            />
          ))}
        </ScrollView>
      </View>

      {(loading || isDebouncing) && filteredResults.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator
            size={loading ? 'large' : 'small'}
            color={loading ? THEME.colors.primary : THEME.colors.textMuted}
          />
          <Text style={styles.centerText}>
            {loading ? 'Searching catalog...' : 'Waiting to search...'}
          </Text>
        </View>
      ) : filteredResults.length > 0 ? (
        <FlatList
          key={`search-grid-${numColumns}`}
          data={filteredResults}
          keyExtractor={keyExtractor}
          numColumns={numColumns}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListHeaderComponent={
            <View style={styles.resultHeader}>
              <RuledEyebrow label={`${filteredResults.length} matching titles`} />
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
          maxToRenderPerBatch={numColumns}
          windowSize={isWide ? 3 : 5}
          removeClippedSubviews={false}
          renderItem={renderSearchItem}
        />
      ) : query.trim().length > 0 ? (
        <View style={styles.centerContainer}>
          <Ionicons
            name={failed ? 'cloud-offline-outline' : 'film-outline'}
            size={44}
            color={THEME.colors.textMuted}
          />
          <Text style={styles.emptyTitle}>
            {failed ? 'Search unavailable' : 'No matching titles'}
          </Text>
          <Text style={styles.emptySubtitle}>
            {failed
              ? 'The providers could not be reached.'
              : query.trim().length < 2
                ? 'Keep typing to search...'
                : 'Try another title or clear a filter.'}
          </Text>
          {failed ? (
            <GlowingCapsule
              variant="primary"
              label="Retry search"
              hasTVPreferredFocus={isWide}
              onPress={() => performSearch(query, false)}
            />
          ) : null}
        </View>
      ) : (
        <ScrollView
          style={styles.historyContainer}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.historyContent,
            {
              paddingHorizontal: horizontalPadding,
              paddingBottom: getFloatingDockClearance(insets.bottom, isTV),
            },
          ]}>
          {searchHistory.length > 0 ? (
            <View style={styles.historySection}>
              <RuledEyebrow
                label="Recent searches"
                actionLabel="Clear all"
                onActionPress={clearSearchHistory}
              />
              <View style={styles.chipsWrapper}>
                {searchHistory.slice(0, 10).map((item) => (
                  <View
                    key={item.id}
                    style={[
                      styles.recentGroup,
                      (focusedHistoryId === item.id || focusedRemoveId === item.id) &&
                        styles.recentGroupFocused,
                    ]}>
                    <Pressable
                      focusable
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`Search ${item.query}`}
                      onFocus={() => setFocusedHistoryId(item.id)}
                      onBlur={() =>
                        setFocusedHistoryId((prev) => (prev === item.id ? null : prev))
                      }
                      onPress={() => {
                        setQuery(item.query);
                        performSearch(item.query, true);
                      }}
                      style={({ pressed }) => [
                        styles.recentLabelBtn,
                        pressed && { opacity: 0.85 },
                      ]}>
                      <Ionicons
                        name="time-outline"
                        size={14}
                        color={
                          focusedHistoryId === item.id
                            ? THEME.colors.primary
                            : THEME.colors.textMuted
                        }
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.recentLabelText,
                          focusedHistoryId === item.id && styles.recentLabelTextFocused,
                        ]}>
                        {item.query}
                      </Text>
                    </Pressable>
                    <View style={styles.recentDivider} />
                    <Pressable
                      focusable
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${item.query}`}
                      onFocus={() => setFocusedRemoveId(item.id)}
                      onBlur={() =>
                        setFocusedRemoveId((prev) => (prev === item.id ? null : prev))
                      }
                      onPress={() => removeSearchQuery(item.id)}
                      style={({ pressed }) => [
                        styles.removeChipBtn,
                        focusedRemoveId === item.id && styles.removeChipBtnFocused,
                        pressed && { opacity: 0.75 },
                      ]}>
                      <Ionicons
                        name="close"
                        size={15}
                        color={
                          focusedRemoveId === item.id
                            ? THEME.colors.primary
                            : THEME.colors.textMuted
                        }
                      />
                    </Pressable>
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
                    performSearch(tag, true);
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
    paddingTop: 10,
    paddingBottom: 10,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderSubtle,
  },
  pageTitle: {
    color: THEME.colors.text,
    fontSize: 26,
    fontFamily: DISPLAY_FONT,
  },
  searchBox: {
    minHeight: 48,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 4,
    gap: 10,
  },
  searchBoxFocused: {
    borderColor: THEME.colors.primary,
    borderWidth: 1.5,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  input: {
    flex: 1,
    color: THEME.colors.text,
    fontSize: 16,
    paddingVertical: 10,
  },
  inlineSpinner: {
    marginRight: 4,
  },
  clearBtn: {
    width: 44,
    height: 44,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnFocused: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surface,
  },
  filterScroll: {
    alignItems: 'center',
    gap: 8,
  },
  chipSeparator: {
    width: 1,
    height: 18,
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
    gap: 12,
  },
  centerText: {
    color: THEME.colors.textSecondary,
    fontSize: 14,
  },
  emptyTitle: {
    color: THEME.colors.text,
    fontSize: 18,
    fontWeight: '600',
    marginTop: 4,
  },
  emptySubtitle: {
    color: THEME.colors.textMuted,
    fontSize: 13.5,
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
    gap: 10,
  },
  recentGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface,
    borderWidth: 2,
    borderColor: THEME.colors.borderSubtle,
    borderRadius: THEME.borderRadius.full,
    overflow: 'hidden',
    maxWidth: '100%',
  },
  recentGroupFocused: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  recentLabelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 13,
    paddingRight: 10,
    minHeight: 42,
    maxWidth: 220,
  },
  recentLabelText: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  recentLabelTextFocused: {
    color: THEME.colors.text,
  },
  recentDivider: {
    width: 1,
    height: 18,
    backgroundColor: THEME.colors.borderSubtle,
  },
  removeChipBtn: {
    width: 38,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeChipBtnFocused: {
    backgroundColor: 'rgba(246, 199, 82, 0.14)',
  },
});
