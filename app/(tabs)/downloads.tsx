import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAppStore } from '@/store';
import { downloaderService, formatBytes } from '@/services/downloader';
import { CatalogItem, DownloadItem } from '@/types';
import { THEME } from '@/constants/theme';
import { cleanDisplayTitle } from '@/utils';
import { getFloatingDockClearance, useResponsiveLayout } from '@/utils/responsive';
import {
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  MovieCard,
  RuledEyebrow,
  ScaleProgressBar,
} from '@/components';

type FilterTab = 'all' | 'completed' | 'active' | 'saved';

interface DownloadRowCardProps {
  item: DownloadItem;
  onPlay: (item: DownloadItem) => void;
  onDelete: (item: DownloadItem) => void;
}

const DownloadRowCard = React.memo(function DownloadRowCard({
  item,
  onPlay,
  onDelete,
}: DownloadRowCardProps) {
  const isCompleted = item.status === 'completed';
  const isDownloading = item.status === 'downloading';
  const isPaused = item.status === 'paused';
  const isFailed = item.status === 'failed';
  const isQueued = item.status === 'queued';

  const liveProgress = useAppStore(
    useCallback(
      (s) => (isDownloading ? s.downloadProgress[item.id] : undefined),
      [isDownloading, item.id]
    )
  );

  const progressPercent = liveProgress?.progressPercent ?? item.progressPercent ?? 0;
  const downloadSpeed = liveProgress?.downloadSpeed ?? item.downloadSpeed;
  const estimatedTimeLeft = liveProgress?.estimatedTimeLeft ?? item.estimatedTimeLeft;
  const totalBytes = liveProgress?.totalBytes ?? item.totalBytes;
  const bytesWritten = liveProgress?.bytesWritten ?? item.bytesWritten;

  const posterSource = item.localPosterUri
    ? { uri: item.localPosterUri }
    : item.posterUrl
      ? { uri: item.posterUrl }
      : null;

  const displaySize = item.sizeFormatted || formatBytes(totalBytes || bytesWritten || 0);
  const barProgress = isCompleted
    ? 1
    : isQueued
      ? 0.08
      : Math.max(0.02, Math.min(1, progressPercent / 100));

  const barColor = isCompleted
    ? THEME.colors.success
    : isFailed
      ? THEME.colors.error
      : isPaused
        ? THEME.colors.warning
        : THEME.colors.primary;

  const statusBadge = isCompleted
    ? { label: 'Ready offline', color: THEME.colors.success, bg: THEME.colors.successMuted }
    : isDownloading
      ? {
          label: `${progressPercent}% · ↓`,
          color: THEME.colors.primary,
          bg: THEME.colors.surfaceElevated,
        }
      : isPaused
        ? { label: 'Paused', color: THEME.colors.warning, bg: THEME.colors.warningMuted }
        : isFailed
          ? { label: 'Failed', color: THEME.colors.error, bg: THEME.colors.errorMuted }
          : { label: 'Queued', color: THEME.colors.textSecondary, bg: THEME.colors.surfaceElevated };

  return (
    <LuminousGlassCard tone="tile" style={styles.downloadCard}>
      <View style={styles.cardTopRow}>
        <View style={styles.posterContainer}>
          {posterSource ? (
            <Image
              source={posterSource}
              style={styles.cardPoster}
              resizeMode="cover"
              resizeMethod="resize"
              fadeDuration={Platform.OS === 'android' ? 0 : undefined}
            />
          ) : (
            <View style={[styles.cardPoster, styles.posterFallback]}>
              <Ionicons name="film-outline" size={22} color={THEME.colors.textMuted} />
            </View>
          )}
        </View>

        <View style={styles.cardInfo}>
          <View style={styles.titleStatusRow}>
            <Text numberOfLines={1} style={styles.cardTitle}>
              {cleanDisplayTitle(item.title)}
            </Text>
            <View style={[styles.statusPill, { backgroundColor: statusBadge.bg }]}>
              <Text style={[styles.statusPillText, { color: statusBadge.color }]}>
                {statusBadge.label}
              </Text>
            </View>
          </View>

          <Text numberOfLines={1} style={styles.metaText}>
            {[
              item.season !== undefined && item.episode !== undefined
                ? `S${item.season} E${item.episode}`
                : undefined,
              item.quality?.toUpperCase(),
              displaySize,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>

          <ScaleProgressBar
            progress={barProgress}
            height={3}
            fillColor={barColor}
            trackColor={THEME.colors.borderSubtle}
          />

          <View style={styles.statsActionsRow}>
            <Text numberOfLines={2} style={styles.speedText}>
              {isCompleted
                ? 'Verified local file'
                : isDownloading
                  ? `${downloadSpeed || 'Active'}${
                      estimatedTimeLeft ? `\n${estimatedTimeLeft}` : ''
                    }`
                  : isFailed
                    ? item.error || 'Mirror expired'
                    : isPaused
                      ? 'Paused'
                      : 'Waiting turn in queue'}
            </Text>

            <View style={styles.cardActions}>
              {isCompleted ? (
                <GlowingCapsule
                  size="sm"
                  variant="primary"
                  icon="play"
                  label="Play"
                  onPress={() => onPlay(item)}
                />
              ) : !isQueued ? (
                <GlowingCapsule
                  size="sm"
                  variant={isFailed ? 'active' : 'default'}
                  icon={isDownloading ? 'pause' : isFailed ? 'refresh' : 'play'}
                  label={isDownloading ? 'Pause' : isFailed ? 'Retry' : 'Resume'}
                  onPress={() =>
                    isDownloading
                      ? downloaderService.pauseDownload(item.id)
                      : downloaderService.resumeDownload(item.id)
                  }
                />
              ) : null}

              <GlowingCapsule
                size="sm"
                variant="ghost"
                icon="trash-outline"
                onPress={() => onDelete(item)}
                accessibilityLabel={`Delete ${item.title}`}
              />
            </View>
          </View>
        </View>
      </View>
    </LuminousGlassCard>
  );
});

function UsedStorageValue() {
  const totalDownloadedBytes = useAppStore(s =>
    s.downloads.reduce((total, item) => {
      const bytes = s.downloadProgress[item.id]?.bytesWritten ?? item.bytesWritten;
      return total + (bytes || (item.status === 'completed' ? item.totalBytes : 0));
    }, 0)
  );
  return <Text numberOfLines={1} style={styles.kpiValue}>{formatBytes(totalDownloadedBytes)}</Text>;
}

interface ActiveQueueValueProps {
  activeCount: number;
  activeDownloadId?: string;
  fallbackSpeed?: string;
}

const ActiveQueueValue = React.memo(function ActiveQueueValue({
  activeCount,
  activeDownloadId,
  fallbackSpeed,
}: ActiveQueueValueProps) {
  const liveSpeed = useAppStore(
    useCallback(
      (s) => (activeDownloadId ? s.downloadProgress[activeDownloadId]?.downloadSpeed : undefined),
      [activeDownloadId]
    )
  );
  const speed = liveSpeed ?? fallbackSpeed;
  return <Text numberOfLines={1} style={styles.kpiValue}>{activeCount}</Text>;
});

export default function DownloadsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { isTV, isWide, numColumns, cardSpacing, horizontalPadding, cardWidth, cardHeight } =
    useResponsiveLayout(16);

  const downloads = useAppStore((s) => s.downloads);
  const favorites = useAppStore((s) => s.favorites);

  const initialTab: FilterTab =
    params.tab === 'saved' || params.tab === 'completed' || params.tab === 'active'
      ? params.tab
      : 'all';
  const [activeTab, setActiveTab] = useState<FilterTab>(initialTab);
  const [freeSpaceBytes, setFreeSpaceBytes] = useState<number>(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (
      params.tab === 'all' ||
      params.tab === 'completed' ||
      params.tab === 'active' ||
      params.tab === 'saved'
    ) {
      setActiveTab(params.tab);
      router.setParams({ tab: '' });
    }
  }, [params.tab, router]);

  const refreshStorage = useCallback(async () => {
    const space = await downloaderService.getFreeDiskSpace();
    setFreeSpaceBytes(space);
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshStorage();
    } finally {
      setRefreshing(false);
    }
  }, [refreshStorage]);

  const hasActiveDownloads = useMemo(
    () => downloads.some((d) => d.status === 'downloading'),
    [downloads]
  );

  useEffect(() => {
    let mounted = true;
    downloaderService.getFreeDiskSpace().then((space) => {
      if (mounted) setFreeSpaceBytes(space);
    });
    if (!hasActiveDownloads) {
      return () => {
        mounted = false;
      };
    }
    const interval = setInterval(() => {
      downloaderService.getFreeDiskSpace().then((space) => {
        if (mounted) setFreeSpaceBytes(space);
      });
    }, 10000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [hasActiveDownloads]);

  const filteredDownloads = useMemo(() => {
    if (activeTab === 'completed') return downloads.filter((d) => d.status === 'completed');
    if (activeTab === 'active') return downloads.filter((d) => d.status !== 'completed');
    return downloads;
  }, [downloads, activeTab]);

  const queueCount = useMemo(
    () => downloads.filter((d) => d.status === 'downloading' || d.status === 'queued').length,
    [downloads]
  );
  const activeCount = useMemo(
    () => downloads.filter((d) => d.status !== 'completed').length,
    [downloads]
  );
  const completedCount = useMemo(
    () => downloads.filter((d) => d.status === 'completed').length,
    [downloads]
  );

  const activeDownloadItem = useMemo(
    () => downloads.find((d) => d.status === 'downloading'),
    [downloads]
  );

  const activeOrQueuedDownloads = useMemo(
    () => downloads.filter((d) => d.status === 'downloading' || d.status === 'queued'),
    [downloads]
  );
  const pausedDownloads = useMemo(
    () => downloads.filter((d) => d.status === 'paused'),
    [downloads]
  );
  const failedDownloads = useMemo(
    () => downloads.filter((d) => d.status === 'failed'),
    [downloads]
  );

  const savedCatalogItems: CatalogItem[] = useMemo(
    () =>
      favorites.map((f) => ({
        id: { provider: f.provider, value: f.mediaId },
        title: f.title,
        mediaType: f.mediaType,
        year: f.year,
        posterUrl: f.posterUrl,
        availableProviders: [f.provider],
      })),
    [favorites]
  );

  const handlePlay = useCallback(async (item: DownloadItem) => {
    await downloaderService.playOffline(item);
  }, []);

  const handleDelete = useCallback(
    (item: DownloadItem) => {
      Alert.alert(
        'Delete from Library',
        `Remove "${cleanDisplayTitle(item.title)}" from local storage? (${formatBytes(
          useAppStore.getState().downloadProgress[item.id]?.bytesWritten ?? item.bytesWritten ?? 0
        )})`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              if (item.status === 'completed') {
                await downloaderService.deleteDownloadedFile(item.id);
              } else {
                await downloaderService.cancelDownload(item.id);
              }
              await refreshStorage();
            },
          },
        ]
      );
    },
    [refreshStorage]
  );

  const handlePauseAll = useCallback(async () => {
    if (activeOrQueuedDownloads.length === 0) return;
    const store = useAppStore.getState();
    const queued = activeOrQueuedDownloads.filter((d) => d.status === 'queued');
    const active = activeOrQueuedDownloads.filter((d) => d.status === 'downloading');
    // Pause queued items before active items so pauseDownload's processQueue() doesn't start the next item
    for (const item of queued) {
      store.updateDownload(item.id, {
        status: 'paused',
        downloadSpeed: undefined,
        estimatedTimeLeft: undefined,
      });
    }
    for (const item of active) {
      await downloaderService.pauseDownload(item.id);
    }
    await store.persistDownloads();
  }, [activeOrQueuedDownloads]);

  const handleResumeAll = useCallback(async () => {
    if (pausedDownloads.length === 0) return;
    const store = useAppStore.getState();
    for (const item of pausedDownloads.slice(1)) {
      store.updateDownload(item.id, { status: 'queued', error: undefined });
    }
    await downloaderService.resumeDownload(pausedDownloads[0].id);
    await store.persistDownloads();
  }, [pausedDownloads]);

  const handleRetryFailed = useCallback(async () => {
    if (failedDownloads.length === 0) return;
    const store = useAppStore.getState();
    for (const item of failedDownloads.slice(1)) {
      store.updateDownload(item.id, { status: 'queued', error: undefined });
    }
    await downloaderService.resumeDownload(failedDownloads[0].id);
    await store.persistDownloads();
  }, [failedDownloads]);

  const handleClearCompleted = useCallback(() => {
    if (completedCount === 0) return;
    Alert.alert(
      'Clear Offline Files',
      'Delete all completed offline videos from device storage?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete all',
          style: 'destructive',
          onPress: async () => {
            for (const item of downloads) {
              if (item.status === 'completed') {
                await downloaderService.deleteDownloadedFile(item.id);
              }
            }
            await refreshStorage();
          },
        },
      ]
    );
  }, [completedCount, downloads, refreshStorage]);

  const downloadKeyExtractor = useCallback((item: DownloadItem) => item.id, []);
  const savedKeyExtractor = useCallback(
    (item: CatalogItem) => `${item.id.provider}_${item.id.value}`,
    []
  );

  const renderDownloadItem = useCallback(
    ({ item }: { item: DownloadItem }) => (
      <DownloadRowCard item={item} onPlay={handlePlay} onDelete={handleDelete} />
    ),
    [handlePlay, handleDelete]
  );

  const renderSavedItem = useCallback(
    ({ item }: { item: CatalogItem }) => (
      <MovieCard item={item} width={cardWidth} height={cardHeight} />
    ),
    [cardWidth, cardHeight]
  );

  return (
    <View style={[styles.container, { paddingTop: isTV ? 8 : insets.top }]}>
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        <View>
          <FrostHeading serif size={26} lineHeight={30}>
            Library
          </FrostHeading>
          <Text style={styles.subtitle}>Saved titles, offline files & active queue</Text>
        </View>

        {completedCount > 0 && activeTab !== 'saved' ? (
          <GlowingCapsule
            size="sm"
            variant="danger"
            icon="trash-outline"
            label="Clear offline"
            onPress={handleClearCompleted}
          />
        ) : null}
      </View>

      <View style={{ paddingHorizontal: horizontalPadding }}>
        <LuminousGlassCard tone="surface" radius={THEME.borderRadius.sm} style={styles.summaryStrip}>
          <View style={styles.summaryCell}>
            <Text numberOfLines={1} style={styles.kpiLabel}>Used</Text>
            <UsedStorageValue />
          </View>
          <View style={styles.summarySep} />
          <View style={styles.summaryCell}>
            <Text numberOfLines={1} style={styles.kpiLabel}>Free</Text>
            <Text numberOfLines={1} style={styles.kpiValue}>{formatBytes(freeSpaceBytes)}</Text>
          </View>
          <View style={styles.summarySep} />
          <View style={styles.summaryCell}>
            <Text numberOfLines={1} style={styles.kpiLabel}>Queue</Text>
            <ActiveQueueValue
              activeCount={queueCount}
              activeDownloadId={activeDownloadItem?.id}
              fallbackSpeed={activeDownloadItem?.downloadSpeed}
            />
          </View>
          <View style={styles.summarySep} />
          <View style={styles.summaryCell}>
            <Text numberOfLines={1} style={styles.kpiLabel}>Offline</Text>
            <Text numberOfLines={1} style={styles.kpiValue}>{completedCount}</Text>
          </View>
        </LuminousGlassCard>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroller}
        contentContainerStyle={[styles.tabsRow, { paddingHorizontal: horizontalPadding }]}>
        {(
          [
            { id: 'all', label: `All (${downloads.length})` },
            { id: 'completed', label: `Offline (${completedCount})` },
            { id: 'active', label: `Active (${activeCount})` },
            { id: 'saved', label: `Saved (${favorites.length})` },
          ] as { id: FilterTab; label: string }[]
        ).map((tab) => (
          <GlowingCapsule
            key={tab.id}
            size="sm"
            label={tab.label}
            active={activeTab === tab.id}
            accessibilityRole="tab"
            onPress={() => setActiveTab(tab.id)}
          />
        ))}
      </ScrollView>

      {activeTab !== 'saved' &&
      (activeOrQueuedDownloads.length > 0 ||
        pausedDownloads.length > 0 ||
        failedDownloads.length > 0) ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.bulkScroller}
          contentContainerStyle={[styles.bulkRow, { paddingHorizontal: horizontalPadding }]}>
          {activeOrQueuedDownloads.length > 0 ? (
            <GlowingCapsule
              size="sm"
              icon="pause"
              label={`Pause all (${activeOrQueuedDownloads.length})`}
              onPress={() => void handlePauseAll()}
            />
          ) : null}
          {pausedDownloads.length > 0 ? (
            <GlowingCapsule
              size="sm"
              variant="primary"
              icon="play"
              label={`Resume all (${pausedDownloads.length})`}
              onPress={() => void handleResumeAll()}
            />
          ) : null}
          {failedDownloads.length > 0 ? (
            <GlowingCapsule
              size="sm"
              variant="active"
              icon="refresh"
              label={`Retry failed (${failedDownloads.length})`}
              onPress={() => void handleRetryFailed()}
            />
          ) : null}
        </ScrollView>
      ) : null}

      {activeTab === 'saved' ? (
        savedCatalogItems.length > 0 ? (
          <FlatList
            key={`library-saved-${numColumns}`}
            data={savedCatalogItems}
            keyExtractor={savedKeyExtractor}
            numColumns={numColumns}
            initialNumToRender={numColumns * 2}
            maxToRenderPerBatch={numColumns * 2}
            windowSize={isWide ? 3 : 5}
            removeClippedSubviews={!isWide}
            refreshControl={
              !Platform.isTV ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => void handleRefresh()}
                  tintColor={THEME.colors.primary}
                  colors={[THEME.colors.primary]}
                />
              ) : undefined
            }
            ListHeaderComponent={
              <View style={styles.eyebrowPad}>
                <RuledEyebrow label="Saved to watchlist" />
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
            renderItem={renderSavedItem}
          />
        ) : (
          <View style={styles.emptyContainer}>
            <Ionicons name="bookmark-outline" size={42} color={THEME.colors.textMuted} />
            <Text style={styles.emptyTitle}>Nothing saved yet</Text>
            <Text style={styles.emptySubtitle}>
              Save a movie or series from its details page to find it here.
            </Text>
            <GlowingCapsule
              variant="primary"
              icon="compass-outline"
              label="Browse Discover"
              onPress={() => router.push('/(tabs)/discover')}
            />
          </View>
        )
      ) : filteredDownloads.length > 0 ? (
        <FlatList
          data={filteredDownloads}
          keyExtractor={downloadKeyExtractor}
          renderItem={renderDownloadItem}
          initialNumToRender={isWide ? 6 : 8}
          maxToRenderPerBatch={6}
          windowSize={isWide ? 4 : 5}
          removeClippedSubviews={!isWide}
          refreshControl={
            !Platform.isTV ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
                tintColor={THEME.colors.primary}
                colors={[THEME.colors.primary]}
              />
            ) : undefined
          }
          ListHeaderComponent={
            <View style={styles.eyebrowPad}>
              <RuledEyebrow
                label={
                  activeTab === 'completed'
                    ? 'Verified offline files'
                    : activeTab === 'active'
                      ? 'Active & queued transfers'
                      : 'Downloads'
                }
              />
            </View>
          }
          contentContainerStyle={[
            styles.listContent,
            {
              paddingHorizontal: horizontalPadding,
              paddingBottom: getFloatingDockClearance(insets.bottom, isTV),
            },
          ]}
          showsVerticalScrollIndicator={false}
        />
      ) : (
        <View style={styles.emptyContainer}>
          <Ionicons name="cloud-download-outline" size={44} color={THEME.colors.textMuted} />
          <Text style={styles.emptyTitle}>
            {activeTab === 'completed'
              ? 'No offline files yet'
              : activeTab === 'active'
                ? 'Queue is idle'
                : 'No downloads yet'}
          </Text>
          <Text style={styles.emptySubtitle}>
            Save movies or seasons from any Details screen to watch offline without buffering.
          </Text>
          <GlowingCapsule
            variant="primary"
            icon="compass-outline"
            label="Explore Discover"
            onPress={() => router.push('/(tabs)/discover')}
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  subtitle: {
    color: THEME.colors.textMuted,
    fontSize: 13,
    marginTop: 2,
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  summaryCell: {
    flex: 1,
    gap: 2,
  },
  summarySep: {
    width: 1,
    height: 28,
    backgroundColor: THEME.colors.borderSubtle,
    marginHorizontal: 10,
  },
  kpiLabel: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
    fontWeight: '500',
  },
  kpiValue: {
    color: THEME.colors.text,
    fontSize: Platform.isTV ? 16 : 14.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  tabsScroller: {
    flexGrow: 0,
    marginTop: 12,
    marginBottom: 4,
  },
  tabsRow: {
    gap: 8,
    paddingVertical: 2,
  },
  bulkScroller: {
    flexGrow: 0,
    marginTop: 6,
    marginBottom: 2,
  },
  bulkRow: {
    gap: 8,
    paddingVertical: 2,
  },
  eyebrowPad: {
    marginBottom: 10,
  },
  listContent: {
    paddingTop: 10,
    gap: 10,
  },
  downloadCard: {
    padding: 12,
  },
  cardTopRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  posterContainer: {
    width: 62,
    height: 90,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  cardPoster: {
    width: '100%',
    height: '100%',
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: {
    flex: 1,
    gap: 7,
  },
  titleStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    color: THEME.colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  metaText: {
    color: THEME.colors.textMuted,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  statsActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  speedText: {
    flex: 1,
    color: THEME.colors.textSecondary,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  gridContent: {
    paddingTop: 12,
    paddingBottom: 28,
  },
  columnWrapper: {
    justifyContent: 'flex-start',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 10,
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
});
