import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { aggregator } from '@/providers';
import { MediaDetails, ProviderId, Release } from '@/types';
import {
  DownloadConfirmModal,
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  ProviderBadge,
  QualityBadge,
  ReleaseBadgeRow,
  RuledEyebrow,
  ScaleProgressBar,
  SeasonDownloadModal,
  TrailerPlayer,
  TrailerPlayerRef,
} from '@/components';
import { THEME } from '@/constants/theme';
import { useAppStore } from '@/store';
import {
  cleanDisplayTitle,
  findMatchingOfflineDownload,
  parseDurationSeconds,
  sortReleasesByPreference,
} from '@/utils';
import { useResponsiveLayout } from '@/utils/responsive';
import { downloaderService, vlcService } from '@/services';

export default function DetailsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isFocused = useIsFocused();
  const { width: screenWidth, isWide, horizontalPadding } = useResponsiveLayout(16);

  const {
    provider,
    id: mediaId,
    title: paramTitle = '',
    year: paramYear,
    posterUrl: paramPosterUrl,
    mediaType: paramMediaType,
    resumeSeconds: paramResumeSeconds,
  } = useLocalSearchParams<{
    provider: ProviderId;
    id: string;
    title?: string;
    year?: string;
    posterUrl?: string;
    mediaType?: 'movie' | 'series';
    resumeSeconds?: string;
  }>();

  const isFav = useAppStore((s) => s.favorites.some((f) => f.mediaId === mediaId));
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const getProgress = useAppStore((s) => s.getProgress);
  const downloads = useAppStore((s) => s.downloads);
  const preferredQuality = useAppStore((s) => s.preferredQuality);
  const preferredLanguage = useAppStore((s) => s.preferredLanguage);

  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [releases, setReleases] = useState<Release[]>([]);
  const [loadingReleases, setLoadingReleases] = useState(true);
  const [resolvingRelease, setResolvingRelease] = useState<string | null>(null);
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);

  const [pendingDownloadRelease, setPendingDownloadRelease] = useState<Release | null>(null);
  const [downloadModalVisible, setDownloadModalVisible] = useState(false);
  const [seasonDownloadModalVisible, setSeasonDownloadModalVisible] = useState(false);
  const [seasonToDownload, setSeasonToDownload] = useState<number>(1);
  const [freeSpaceBytes, setFreeSpaceBytes] = useState<number>(10 * 1024 * 1024 * 1024);
  const [isStartingDownload, setIsStartingDownload] = useState(false);
  const trailerRef = useRef<TrailerPlayerRef>(null);
  const resolvingLockRef = useRef(false);

  const [selectedQuality, setSelectedQuality] = useState<string>('all');
  const [selectedSeason, setSelectedSeason] = useState<number | 'packs' | 'all'>('all');
  const [selectedEpisode, setSelectedEpisode] = useState<number | 'all'>('all');
  const [focusedRel, setFocusedRel] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!provider || !mediaId) return;
      try {
        setLoadingReleases(true);
        const prov = aggregator.getProvider(provider);
        if (prov) {
          try {
            const d = await prov.details(mediaId);
            if (active) setDetails(d);
          } catch {
            if (active) {
              setDetails({
                id: { provider, value: mediaId },
                title: paramTitle || 'Unknown Title',
                mediaType: paramMediaType || 'movie',
                year: paramYear,
                posterUrl: paramPosterUrl,
                genres: [],
                dubs: [],
                seasons: [],
              });
            }
          }
        }

        const rels = await aggregator.getAllReleases([{ provider, id: mediaId }]);
        if (active) {
          setReleases(rels);
          const seasonsFound = Array.from(
            new Set(rels.filter((r) => r.season !== undefined).map((r) => r.season!))
          ).sort((a, b) => a - b);
          if (seasonsFound.length > 0) {
            setSelectedSeason(seasonsFound[0]);
          }
        }
      } catch (err) {
        console.warn('Failed loading releases:', err);
      } finally {
        if (active) setLoadingReleases(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [provider, mediaId, paramMediaType, paramPosterUrl, paramTitle, paramYear]);

  const isSeries =
    paramMediaType === 'series' ||
    details?.mediaType === 'series' ||
    releases.some((r) => r.season !== undefined || r.episode !== undefined);

  const availableSeasons = useMemo(() => {
    const set = new Set<number>();
    let hasPacks = false;
    for (const r of releases) {
      if (r.season !== undefined) set.add(r.season);
      if (r.episode === undefined && /pack|complete/i.test(r.filename)) hasPacks = true;
    }
    return { seasons: Array.from(set).sort((a, b) => a - b), hasPacks };
  }, [releases]);

  const availableEpisodes = useMemo(() => {
    if (selectedSeason === 'all' || selectedSeason === 'packs') return [];
    const eps = new Set<number>();
    for (const r of releases) {
      if (r.season === selectedSeason && r.episode !== undefined) eps.add(r.episode);
    }
    return Array.from(eps).sort((a, b) => a - b);
  }, [releases, selectedSeason]);

  const isMediaImax = useMemo(() => {
    const combined = `${details?.title || ''} ${paramTitle || ''} ${mediaId || ''}`.toUpperCase();
    return combined.includes('IMAX');
  }, [details?.title, paramTitle, mediaId]);

  const filteredReleases = useMemo(() => {
    return releases.filter((r) => {
      if (isSeries && availableSeasons.seasons.length > 0) {
        if (selectedSeason === 'packs') {
          if (r.episode !== undefined) return false;
        } else if (selectedSeason !== 'all') {
          if (r.season !== undefined && r.season !== selectedSeason) return false;
        }
      }

      if (selectedEpisode !== 'all' && selectedSeason !== 'packs') {
        if (r.episode !== selectedEpisode) return false;
      }

      if (selectedQuality !== 'all') {
        const q = (r.quality || '').toLowerCase();
        const f = `${r.filename || ''} ${r.releaseName || ''} ${r.quality || ''}`.toUpperCase();
        const isImaxRelease = f.includes('IMAX') || isMediaImax;
        if (selectedQuality === 'imax' && !isImaxRelease) return false;
        if (selectedQuality === 'remux' && !f.includes('REMUX')) return false;
        if (selectedQuality === '4k' && !q.includes('4k') && !q.includes('2160')) return false;
        if (selectedQuality === '1080p' && !q.includes('1080')) return false;
        if (selectedQuality === '720p' && !q.includes('720')) return false;
        if (selectedQuality === '480p' && !q.includes('480')) return false;
      }
      return true;
    });
  }, [
    releases,
    isSeries,
    availableSeasons,
    selectedSeason,
    selectedEpisode,
    selectedQuality,
    isMediaImax,
  ]);

  const currentActiveProgress = useMemo(() => {
    const s = typeof selectedSeason === 'number' ? selectedSeason : undefined;
    const ep = typeof selectedEpisode === 'number' ? selectedEpisode : undefined;
    if (s !== undefined && ep !== undefined) return getProgress(mediaId, s, ep);
    return getProgress(mediaId);
  }, [getProgress, mediaId, selectedSeason, selectedEpisode]);

  const hasWatchProgress =
    currentActiveProgress &&
    currentActiveProgress.positionSeconds > 10 &&
    !currentActiveProgress.completed;
  const isWatched = Boolean(currentActiveProgress?.completed);

  const isContentOffline = useMemo(() => {
    const seasonFilter = typeof selectedSeason === 'number' ? selectedSeason : undefined;
    const episodeFilter = typeof selectedEpisode === 'number' ? selectedEpisode : undefined;
    return !!findMatchingOfflineDownload(downloads, {
      mediaId,
      title: paramTitle || details?.title,
      mediaType: isSeries ? 'series' : 'movie',
      season: seasonFilter,
      episode: episodeFilter,
    });
  }, [downloads, mediaId, selectedSeason, selectedEpisode, paramTitle, details?.title, isSeries]);

  const formatProgressTime = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  };

  const qualityCounts = useMemo(() => {
    let countImax = 0;
    let countRemux = 0;
    let count4k = 0;
    let count1080 = 0;
    let count720 = 0;
    let count480 = 0;

    for (const r of releases) {
      const q = (r.quality || '').toLowerCase();
      const f = `${r.filename || ''} ${r.releaseName || ''} ${r.quality || ''}`.toUpperCase();
      if (f.includes('IMAX') || isMediaImax) countImax++;
      if (f.includes('REMUX')) countRemux++;
      if (q.includes('4k') || q.includes('2160')) count4k++;
      else if (q.includes('1080')) count1080++;
      else if (q.includes('720')) count720++;
      else if (q.includes('480')) count480++;
    }
    return {
      total: releases.length,
      countImax,
      countRemux,
      count4k,
      count1080,
      count720,
      count480,
    };
  }, [releases, isMediaImax]);

  const qualityOptions = useMemo(() => {
    const opts = [{ id: 'all', label: `All (${qualityCounts.total})` }];
    if (qualityCounts.countImax > 0 || provider === 'fourkhdhub') {
      opts.push({ id: 'imax', label: `IMAX (${qualityCounts.countImax})` });
    }
    if (qualityCounts.countRemux > 0) opts.push({ id: 'remux', label: `REMUX (${qualityCounts.countRemux})` });
    if (qualityCounts.count4k > 0) opts.push({ id: '4k', label: `4K (${qualityCounts.count4k})` });
    if (qualityCounts.count1080 > 0) opts.push({ id: '1080p', label: `1080p (${qualityCounts.count1080})` });
    if (qualityCounts.count720 > 0) opts.push({ id: '720p', label: `720p (${qualityCounts.count720})` });
    if (qualityCounts.count480 > 0) opts.push({ id: '480p', label: `480p (${qualityCounts.count480})` });
    return opts;
  }, [qualityCounts, provider]);

  const seasonOptions = useMemo(() => {
    const opts: Array<{ id: number | 'packs' | 'all'; label: string }> = availableSeasons.seasons.map(
      (s) => ({ id: s, label: `Season ${s}` })
    );
    if (availableSeasons.hasPacks) opts.push({ id: 'packs', label: 'Complete Packs' });
    opts.push({ id: 'all', label: 'All Seasons' });
    return opts;
  }, [availableSeasons]);

  const episodeOptions = useMemo(() => {
    const opts: Array<{ id: number | 'all'; label: string; epDone?: boolean }> = [
      { id: 'all', label: 'All' },
    ];
    for (const ep of availableEpisodes) {
      const s = typeof selectedSeason === 'number' ? selectedSeason : undefined;
      const epProg = getProgress(mediaId, s, ep);
      opts.push({
        id: ep,
        label: `EP ${ep < 10 ? `0${ep}` : ep}`,
        epDone: epProg?.completed,
      });
    }
    return opts;
  }, [availableEpisodes, selectedSeason, getProgress, mediaId]);

  const preferredPool = useMemo(() => {
    const pool = filteredReleases.length > 0 ? filteredReleases : releases;
    return sortReleasesByPreference(pool, preferredQuality, preferredLanguage);
  }, [filteredReleases, releases, preferredQuality, preferredLanguage]);

  const handlePlayRelease = async (release: Release) => {
    if (resolvingLockRef.current) return;
    resolvingLockRef.current = true;
    setResolvingRelease(release.filename);
    try {
      const epProgress =
        release.season !== undefined && release.episode !== undefined
          ? getProgress(mediaId, release.season, release.episode)
          : currentActiveProgress;
      const resumeSec = paramResumeSeconds
        ? parseInt(paramResumeSeconds, 10)
        : epProgress?.positionSeconds || 0;
      const durationSec = parseDurationSeconds(details?.duration) || epProgress?.durationSeconds || 0;

      const matchingDownload = findMatchingOfflineDownload(downloads, {
        mediaId,
        title: paramTitle || details?.title,
        mediaType: isSeries ? 'series' : 'movie',
        season: release.season,
        episode: release.episode,
        releaseName: release.releaseName || release.filename,
        strictRelease: release.season === undefined && release.episode === undefined,
      });

      if (matchingDownload) {
        const launched = await downloaderService.playOffline(matchingDownload, resumeSec);
        if (launched) return;
      }

      const candidates = [
        release,
        ...sortReleasesByPreference(
          releases.filter(
            (r) => r !== release && r.season === release.season && r.episode === release.episode
          ),
          preferredQuality,
          preferredLanguage
        ),
      ];

      const source = await aggregator.resolveWithFallback(candidates);
      const chosenRelease = candidates.find((r) => r.filename === source.title) || release;
      const preferredPlayer = useAppStore.getState().preferredPlayer;

      await vlcService.launch({
        streamUrl: source.url,
        title: cleanDisplayTitle(paramTitle || details?.title || chosenRelease.filename),
        mediaId,
        provider,
        posterUrl: paramPosterUrl || details?.posterUrl || '',
        backdropUrl: details?.backdropUrl || paramPosterUrl || details?.posterUrl || '',
        releaseName: chosenRelease.releaseName || chosenRelease.filename,
        season: chosenRelease.season,
        episode: chosenRelease.episode,
        resumeSeconds: resumeSec,
        durationSeconds: durationSec,
        isSeekable: source.isSeekable,
        candidates,
        allReleases: releases,
        headers: source.headers,
        forceChooser: preferredPlayer === 'chooser' || preferredPlayer === 'ask',
      });
    } catch (err: any) {
      Alert.alert('Playback Failed', err.message || 'Could not resolve stream source');
    } finally {
      resolvingLockRef.current = false;
      setResolvingRelease(null);
    }
  };

  const handleQuickPlay = async () => {
    if (resolvingLockRef.current) return;
    if (preferredPool.length === 0 && !isContentOffline) return;
    resolvingLockRef.current = true;
    setResolvingRelease('quick_play');
    try {
      const resumeSec = paramResumeSeconds
        ? parseInt(paramResumeSeconds, 10)
        : currentActiveProgress?.positionSeconds || 0;
      const durationSec =
        parseDurationSeconds(details?.duration) || currentActiveProgress?.durationSeconds || 0;

      const seasonFilter = typeof selectedSeason === 'number' ? selectedSeason : undefined;
      const episodeFilter = typeof selectedEpisode === 'number' ? selectedEpisode : undefined;
      const offlineItem = findMatchingOfflineDownload(downloads, {
        mediaId,
        title: paramTitle || details?.title,
        mediaType: isSeries ? 'series' : 'movie',
        season: seasonFilter,
        episode: episodeFilter,
      });

      if (offlineItem) {
        const launched = await downloaderService.playOffline(offlineItem, resumeSec);
        if (launched) return;
      }

      const source = await aggregator.resolveWithFallback(preferredPool);
      const chosenRelease =
        preferredPool.find((r) => r.filename === source.title) || preferredPool[0];
      const preferredPlayer = useAppStore.getState().preferredPlayer;

      await vlcService.launch({
        streamUrl: source.url,
        title: cleanDisplayTitle(paramTitle || details?.title || 'Video Player'),
        mediaId,
        provider,
        posterUrl: paramPosterUrl || details?.posterUrl || '',
        backdropUrl: details?.backdropUrl || paramPosterUrl || details?.posterUrl || '',
        releaseName: chosenRelease.releaseName || chosenRelease.filename,
        season: chosenRelease.season,
        episode: chosenRelease.episode,
        resumeSeconds: resumeSec,
        durationSeconds: durationSec,
        isSeekable: source.isSeekable,
        candidates: preferredPool,
        allReleases: releases,
        headers: source.headers,
        forceChooser: preferredPlayer === 'chooser' || preferredPlayer === 'ask',
      });
    } catch (err: any) {
      Alert.alert('Auto-Play Failed', err.message || 'All mirrors exhausted');
    } finally {
      resolvingLockRef.current = false;
      setResolvingRelease(null);
    }
  };

  const getExistingDownloadForRelease = (rel: Release) =>
    downloads.find((d) => {
      if (d.mediaId !== mediaId) return false;
      if (rel.season !== undefined && rel.episode !== undefined) {
        return d.season === rel.season && d.episode === rel.episode;
      }
      return d.releaseName === (rel.releaseName || rel.filename);
    });

  const handleInitiateDownload = async (rel: Release) => {
    try {
      const space = await downloaderService.getFreeDiskSpace();
      setFreeSpaceBytes(space);
    } catch {
      // Fallback already defaulted
    }
    setPendingDownloadRelease(rel);
    setDownloadModalVisible(true);
  };

  const handleConfirmDownload = async () => {
    if (!pendingDownloadRelease) return;
    setIsStartingDownload(true);
    try {
      const rel = pendingDownloadRelease;
      const candidates = [
        rel,
        ...releases.filter(
          (r) => r !== rel && r.season === rel.season && r.episode === rel.episode
        ),
      ];
      const source = await aggregator.resolveWithFallback(candidates);
      await downloaderService.startDownload({
        mediaId,
        title: cleanDisplayTitle(paramTitle || details?.title || rel.filename),
        provider,
        release: rel,
        downloadUrl: source.url,
        posterUrl: paramPosterUrl || details?.posterUrl,
        headers: source.headers,
        quality: rel.quality,
        season: rel.season,
        episode: rel.episode,
        sizeBytes: rel.sizeBytes,
      });

      setDownloadModalVisible(false);
      setPendingDownloadRelease(null);
      Alert.alert(
        'Saved to Vault',
        `"${cleanDisplayTitle(paramTitle || details?.title || rel.filename)}" queued for offline playback.`,
        [
          { text: 'Open Vault', onPress: () => router.push('/(tabs)/downloads') },
          { text: 'Keep browsing', style: 'cancel' },
        ]
      );
    } catch (err: any) {
      Alert.alert('Download Error', err?.message || 'Could not resolve media link.');
    } finally {
      setIsStartingDownload(false);
    }
  };

  const poster = details?.posterUrl || paramPosterUrl;
  const backdrop = details?.backdropUrl || poster;
  const displayTitle = cleanDisplayTitle(details?.title || paramTitle);
  const bannerHeight = isWide ? 280 : 206;
  const resumeFraction =
    hasWatchProgress && currentActiveProgress && currentActiveProgress.durationSeconds > 0
      ? Math.min(1, Math.max(0.04, currentActiveProgress.positionSeconds / currentActiveProgress.durationSeconds))
      : 0;

  const dubsText =
    details?.dubs && details.dubs.length > 0
      ? details.dubs.map((d) => d.language || d.label).filter(Boolean).slice(0, 4).join(' · ')
      : null;

  return (
    <View style={styles.container}>
      {/* Floating Glowing Capsule Header Bar */}
      <View style={[styles.floatingBar, { top: insets.top + 8, paddingHorizontal: horizontalPadding }]}>
        <GlowingCapsule
          size="md"
          icon="arrow-back"
          onPress={() => router.back()}
          accessibilityLabel="Back"
          style={styles.floatingCapsuleBg}
        />
        <GlowingCapsule
          size="md"
          variant={isFav ? 'active' : 'default'}
          icon={isFav ? 'bookmark' : 'bookmark-outline'}
          label={isFav ? 'Saved' : 'Save'}
          onPress={() =>
            toggleFavorite({
              mediaId,
              provider,
              title: paramTitle || details?.title || '',
              mediaType: isSeries ? 'series' : 'movie',
              posterUrl: poster,
              year: paramYear,
            })
          }
          style={styles.floatingCapsuleBg}
        />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Compact Backdrop + Autoplay Trailer */}
        <View style={{ position: 'relative' }}>
          <TrailerPlayer
            ref={trailerRef}
            title={cleanDisplayTitle(details?.title || paramTitle)}
            year={paramYear || details?.year}
            posterUrl={poster}
            backdropUrl={backdrop}
            height={bannerHeight}
            width={screenWidth}
            borderRadius={0}
            isActive={isFocused}
            autoPlayDelay={500}
            showSoundToggle={true}
          />
          <View pointerEvents="none" style={styles.bannerFadeBottom}>
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="detailsFade" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor="#05060f" stopOpacity="0" />
                  <Stop offset="100%" stopColor="#05060f" stopOpacity="1" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#detailsFade)" />
            </Svg>
          </View>
        </View>

        <View style={[styles.contentBody, { paddingHorizontal: horizontalPadding }]}>
          {/* Single clean metadata line */}
          <View style={styles.metaHeaderRow}>
            <ProviderBadge provider={provider} size="small" />
            {details?.imdbRating ? (
              <Text style={styles.metaTextHighlight}>★ {Number(details.imdbRating).toFixed(1)}</Text>
            ) : null}
            {paramYear || details?.year ? (
              <Text style={styles.metaText}>{paramYear || details?.year}</Text>
            ) : null}
            {details?.duration ? <Text style={styles.metaText}>{details.duration}</Text> : null}
            <Text style={styles.metaText}>{isSeries ? 'Series' : 'Movie'}</Text>
            {isContentOffline ? (
              <View style={styles.offlineBadge}>
                <Text style={styles.offlineText}>Offline</Text>
              </View>
            ) : null}
          </View>

          <FrostHeading size={24} lineHeight={30} numberOfLines={2}>
            {displayTitle}
          </FrostHeading>

          {/* Previously missing Director / Stars / Dubs metadata row */}
          {details?.director || details?.stars || dubsText ? (
            <LuminousGlassCard tone="tile" style={styles.creditsBox}>
              {details?.director ? (
                <Text numberOfLines={1} style={styles.creditLine}>
                  <Text style={styles.creditKey}>Director  </Text>
                  {details.director}
                </Text>
              ) : null}
              {details?.stars ? (
                <Text numberOfLines={1} style={styles.creditLine}>
                  <Text style={styles.creditKey}>Stars  </Text>
                  {details.stars}
                </Text>
              ) : null}
              {dubsText ? (
                <Text numberOfLines={1} style={styles.creditLine}>
                  <Text style={styles.creditKey}>Dubs  </Text>
                  {dubsText}
                </Text>
              ) : null}
            </LuminousGlassCard>
          ) : null}

          {/* Primary Play / Trailer / Save CTAs (Visible above fold on 390px phones) */}
          <View style={styles.primaryCtaRow}>
            <View style={{ flex: 1.5, gap: 6 }}>
              <GlowingCapsule
                variant="primary"
                size="lg"
                icon={
                  resolvingRelease === 'quick_play'
                    ? undefined
                    : isWatched
                      ? 'checkmark-circle'
                      : hasWatchProgress
                        ? 'play-forward'
                        : 'play'
                }
                label={
                  resolvingRelease === 'quick_play'
                    ? 'Resolving...'
                    : isWatched
                      ? 'Watch again'
                      : hasWatchProgress
                        ? `Resume (${formatProgressTime(currentActiveProgress!.positionSeconds)})`
                        : isContentOffline
                          ? 'Play offline'
                          : preferredPool.length > 0
                            ? `Play ${preferredPool[0].quality}`
                            : 'Finding streams...'
                }
                disabled={(releases.length === 0 && !isContentOffline) || resolvingRelease !== null}
                onPress={handleQuickPlay}
              />
              {resumeFraction > 0 ? (
                <ScaleProgressBar
                  progress={resumeFraction}
                  height={3}
                  fillColor={THEME.colors.buttonGlow}
                  animated={false}
                />
              ) : null}
            </View>

            {preferredPool.length > 0 && !isSeries ? (
              <GlowingCapsule
                variant="default"
                size="lg"
                icon="download-outline"
                label="Save"
                onPress={() => handleInitiateDownload(preferredPool[0])}
                style={{ flex: 0.9 }}
              />
            ) : null}

            <GlowingCapsule
              variant="ghost"
              size="lg"
              icon="film-outline"
              label="Trailer"
              onPress={() => trailerRef.current?.openFullscreen()}
            />
          </View>

          {/* Compact expandable Overview */}
          {details?.description ? (
            <Pressable onPress={() => setSynopsisExpanded((p) => !p)} style={styles.overviewWrap}>
              <Text numberOfLines={synopsisExpanded ? undefined : 2} style={styles.synopsisText}>
                {details.description}
              </Text>
              <Text style={styles.moreLink}>{synopsisExpanded ? 'Less' : 'More overview ›'}</Text>
            </Pressable>
          ) : null}

          {/* Releases & Mirrors Section */}
          <View style={styles.releasesSection}>
            <RuledEyebrow
              label={`Sources & mirrors (${filteredReleases.length}/${releases.length})`}
            />

            {/* Quality Filter Pills */}
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={qualityOptions}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.pillsRow}
              renderItem={({ item }) => (
                <GlowingCapsule
                  size="sm"
                  label={item.label}
                  active={selectedQuality === item.id}
                  onPress={() => setSelectedQuality(item.id)}
                />
              )}
            />

            {/* Season Picker & Batch Queue */}
            {isSeries && seasonOptions.length > 0 ? (
              <View style={styles.seriesBlock}>
                <View style={styles.seriesTop}>
                  <Text style={styles.subLabel}>Season</Text>
                  <GlowingCapsule
                    size="sm"
                    variant="active"
                    icon="cloud-download-outline"
                    label={`Download Season ${
                      typeof selectedSeason === 'number'
                        ? selectedSeason
                        : availableSeasons.seasons[0] || 1
                    }`}
                    onPress={() => {
                      const sNum =
                        typeof selectedSeason === 'number'
                          ? selectedSeason
                          : availableSeasons.seasons[0] || 1;
                      setSeasonToDownload(sNum);
                      setSeasonDownloadModalVisible(true);
                    }}
                  />
                </View>

                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={seasonOptions}
                  keyExtractor={(item) => `s_${item.id}`}
                  contentContainerStyle={styles.pillsRow}
                  renderItem={({ item }) => (
                    <GlowingCapsule
                      size="sm"
                      label={item.label}
                      active={selectedSeason === item.id}
                      onPress={() => {
                        setSelectedSeason(item.id);
                        setSelectedEpisode('all');
                      }}
                    />
                  )}
                />
              </View>
            ) : null}

            {/* Episode Pills */}
            {isSeries && episodeOptions.length > 1 ? (
              <View style={styles.seriesBlock}>
                <Text style={styles.subLabel}>Episode</Text>
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={episodeOptions}
                  keyExtractor={(item) => `ep_${item.id}`}
                  contentContainerStyle={styles.pillsRow}
                  renderItem={({ item }) => (
                    <GlowingCapsule
                      size="sm"
                      icon={item.epDone ? 'checkmark-circle' : undefined}
                      label={item.label}
                      active={selectedEpisode === item.id}
                      onPress={() => setSelectedEpisode(item.id)}
                    />
                  )}
                />
              </View>
            ) : null}

            {/* Mirror Release Cards */}
            {loadingReleases ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator size="small" color={THEME.colors.headingBlue} />
                <Text style={styles.loadingText}>Resolving direct streams...</Text>
              </View>
            ) : filteredReleases.length > 0 ? (
              <View style={styles.releasesList}>
                {filteredReleases.map((rel, index) => {
                  const isResolving = resolvingRelease === rel.filename;
                  const isDual = /dual|hindi/i.test(rel.filename);
                  const existingDownload = getExistingDownloadForRelease(rel);
                  const relKey = `${rel.provider}_${index}`;
                  const isRelFocused = focusedRel === relKey;

                  return (
                    <Pressable
                      key={relKey}
                      focusable={true}
                      onFocus={() => setFocusedRel(relKey)}
                      onBlur={() => setFocusedRel((p) => (p === relKey ? null : p))}
                      onPress={() => handlePlayRelease(rel)}
                      disabled={resolvingRelease !== null}>
                      <LuminousGlassCard
                        tone="glass"
                        glintBorder={isRelFocused}
                        cornerDots={index === 0}
                        style={styles.releaseCard}>
                        <View style={styles.releaseTop}>
                          <View style={styles.releaseBadges}>
                            <QualityBadge quality={rel.quality} isDualAudio={isDual} />
                            <ProviderBadge provider={rel.provider} size="small" />
                            {rel.season !== undefined && rel.episode !== undefined ? (
                              <Text style={styles.epBadgeText}>
                                S{rel.season}·E{rel.episode}
                              </Text>
                            ) : null}
                          </View>
                          {rel.size ? <Text style={styles.releaseSize}>{rel.size}</Text> : null}
                        </View>

                        <ReleaseBadgeRow
                          releaseName={rel.releaseName || rel.filename}
                          maxTags={4}
                          excludeResolutions
                        />

                        <Text numberOfLines={2} style={styles.releaseFilename}>
                          {rel.filename}
                        </Text>

                        <View style={styles.releaseBottom}>
                          <Text style={styles.mirrorCount}>
                            {rel.mirrors.length} mirror{rel.mirrors.length > 1 ? 's' : ''}
                          </Text>

                          <View style={styles.releaseActionsRow}>
                            {existingDownload ? (
                              existingDownload.status === 'completed' ? (
                                <GlowingCapsule
                                  size="sm"
                                  icon="checkmark-circle"
                                  label="Offline"
                                  onPress={() => {
                                    const epProg =
                                      rel.season !== undefined && rel.episode !== undefined
                                        ? getProgress(mediaId, rel.season, rel.episode)
                                        : currentActiveProgress;
                                    downloaderService.playOffline(
                                      existingDownload,
                                      epProg?.positionSeconds || 0
                                    );
                                  }}
                                />
                              ) : existingDownload.status === 'downloading' ? (
                                <GlowingCapsule
                                  size="sm"
                                  label={`${existingDownload.progressPercent}%`}
                                  onPress={() => router.push('/(tabs)/downloads')}
                                />
                              ) : (
                                <GlowingCapsule
                                  size="sm"
                                  icon="refresh"
                                  label="Retry"
                                  onPress={() => handleInitiateDownload(rel)}
                                />
                              )
                            ) : (
                              <GlowingCapsule
                                size="sm"
                                icon="download-outline"
                                label="Save"
                                onPress={() => handleInitiateDownload(rel)}
                              />
                            )}

                            <GlowingCapsule
                              size="sm"
                              variant="primary"
                              icon={isResolving ? undefined : 'play'}
                              label={isResolving ? 'Loading...' : 'Play'}
                              disabled={resolvingRelease !== null}
                              onPress={() => handlePlayRelease(rel)}
                            />
                          </View>
                        </View>
                      </LuminousGlassCard>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={styles.noReleases}>
                <Text style={styles.noReleasesText}>
                  No prints match this quality/season filter.
                </Text>
                <GlowingCapsule
                  size="sm"
                  label="Reset filters"
                  onPress={() => {
                    setSelectedQuality('all');
                    setSelectedSeason('all');
                    setSelectedEpisode('all');
                  }}
                />
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      <DownloadConfirmModal
        visible={downloadModalVisible}
        onClose={() => {
          if (!isStartingDownload) {
            setDownloadModalVisible(false);
            setPendingDownloadRelease(null);
          }
        }}
        onConfirm={handleConfirmDownload}
        title={cleanDisplayTitle(paramTitle || details?.title || pendingDownloadRelease?.filename || '')}
        releaseName={pendingDownloadRelease?.releaseName || pendingDownloadRelease?.filename || ''}
        quality={pendingDownloadRelease?.quality || '1080p'}
        sizeFormatted={pendingDownloadRelease?.size}
        sizeBytes={pendingDownloadRelease?.sizeBytes}
        season={pendingDownloadRelease?.season}
        episode={pendingDownloadRelease?.episode}
        posterUrl={paramPosterUrl || details?.posterUrl}
        freeSpaceBytes={freeSpaceBytes}
        isStarting={isStartingDownload}
      />

      {isSeries ? (
        <SeasonDownloadModal
          visible={seasonDownloadModalVisible}
          onClose={() => setSeasonDownloadModalVisible(false)}
          title={cleanDisplayTitle(paramTitle || details?.title || '')}
          provider={provider}
          mediaId={mediaId}
          posterUrl={paramPosterUrl || details?.posterUrl}
          availableSeasons={availableSeasons.seasons}
          initialSeason={seasonToDownload}
          releases={releases}
          onSeasonQueued={(sNum, count) => {
            Alert.alert(
              'Season Queued',
              `Queued ${count} episodes of Season ${sNum} into Vault.`
            );
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  floatingBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  floatingCapsuleBg: {
    backgroundColor: 'rgba(5, 6, 15, 0.78)',
  },
  scrollContent: {
    paddingBottom: 38,
  },
  bannerFadeBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 70,
  },
  contentBody: {
    marginTop: -12,
    gap: 12,
  },
  metaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaTextHighlight: {
    color: THEME.colors.headingLight,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  metaText: {
    color: THEME.colors.textSecondary,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  offlineBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.successMuted,
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.25)',
  },
  offlineText: {
    color: THEME.colors.success,
    fontSize: 10.5,
    fontWeight: '600',
  },
  creditsBox: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 3,
  },
  creditLine: {
    color: THEME.colors.textQuote,
    fontSize: 12,
  },
  creditKey: {
    color: THEME.colors.textMuted,
    fontWeight: '500',
  },
  primaryCtaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  overviewWrap: {
    gap: 3,
  },
  synopsisText: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  moreLink: {
    color: THEME.colors.headingBlue,
    fontSize: 12,
    fontWeight: '500',
  },
  releasesSection: {
    gap: 12,
    marginTop: 4,
  },
  pillsRow: {
    gap: 8,
  },
  seriesBlock: {
    gap: 8,
  },
  seriesTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  subLabel: {
    color: THEME.colors.textMuted,
    fontSize: 12,
    fontWeight: '500',
  },
  loadingWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 28,
  },
  loadingText: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
  },
  releasesList: {
    gap: 10,
  },
  releaseCard: {
    padding: 13,
    gap: 8,
  },
  releaseTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  releaseBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  epBadgeText: {
    color: THEME.colors.headingBlue,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  releaseSize: {
    color: THEME.colors.headingLight,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  releaseFilename: {
    color: THEME.colors.textQuote,
    fontSize: 12.5,
    lineHeight: 17,
  },
  releaseBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  mirrorCount: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
  },
  releaseActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  noReleases: {
    alignItems: 'center',
    paddingVertical: 28,
    gap: 10,
  },
  noReleasesText: {
    color: THEME.colors.textMuted,
    fontSize: 13,
  },
});
