import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter, useIsFocused } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { aggregator } from '@/providers';
import {
  MediaDetails,
  ProviderId,
  Release,
} from '@/types';
import { ProviderBadge, QualityBadge, ReleaseBadgeRow, TrailerPlayer, TrailerPlayerRef, DownloadConfirmModal, SeasonDownloadModal } from '@/components';
import { useAppStore } from '@/store';
import { cleanDisplayTitle, findMatchingOfflineDownload, parseDurationSeconds } from '@/utils';
import { vlcService, downloaderService } from '@/services';

export default function DetailsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isFocused = useIsFocused();
  const { width: screenWidth } = useWindowDimensions();

  // Extract primitive route params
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

  // Selective Zustand hooks to avoid unnecessary re-renders
  const isFav = useAppStore((s) => s.favorites.some((f) => f.mediaId === mediaId));
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const getProgress = useAppStore((s) => s.getProgress);
  const downloads = useAppStore((s) => s.downloads);

  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [releases, setReleases] = useState<Release[]>([]);
  const [loadingReleases, setLoadingReleases] = useState(true);
  const [resolvingRelease, setResolvingRelease] = useState<string | null>(null);
  const [pendingDownloadRelease, setPendingDownloadRelease] = useState<Release | null>(null);
  const [downloadModalVisible, setDownloadModalVisible] = useState(false);
  const [seasonDownloadModalVisible, setSeasonDownloadModalVisible] = useState(false);
  const [seasonToDownload, setSeasonToDownload] = useState<number>(1);
  const [freeSpaceBytes, setFreeSpaceBytes] = useState<number>(10 * 1024 * 1024 * 1024);
  const [isStartingDownload, setIsStartingDownload] = useState(false);
  const trailerRef = useRef<TrailerPlayerRef>(null);

  // Quality & Series Organization States
  const [selectedQuality, setSelectedQuality] = useState<string>('all');
  const [selectedSeason, setSelectedSeason] = useState<number | 'packs' | 'all'>('all');
  const [selectedEpisode, setSelectedEpisode] = useState<number | 'all'>('all');

  // TV Remote Focus States
  const [focusedBack, setFocusedBack] = useState(false);
  const [focusedHeaderFav, setFocusedHeaderFav] = useState(false);
  const [focusedQuickPlay, setFocusedQuickPlay] = useState(false);
  const [focusedFav, setFocusedFav] = useState(false);
  const [focusedBulkDownload, setFocusedBulkDownload] = useState(false);
  const [focusedQuality, setFocusedQuality] = useState<string | null>(null);
  const [focusedSeason, setFocusedSeason] = useState<number | 'packs' | 'all' | null>(null);
  const [focusedEpisode, setFocusedEpisode] = useState<number | 'all' | null>(null);
  const [focusedRel, setFocusedRel] = useState<string | null>(null);

  // Load media and releases once per unique (provider, mediaId)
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
        if (active) {
          setLoadingReleases(false);
        }
      }
    }

    load();

    return () => {
      active = false;
    };
  }, [provider, mediaId]);

  const isSeries =
    paramMediaType === 'series' ||
    details?.mediaType === 'series' ||
    releases.some((r) => r.season !== undefined || r.episode !== undefined);

  // Available seasons list
  const availableSeasons = useMemo(() => {
    const set = new Set<number>();
    let hasPacks = false;
    for (const r of releases) {
      if (r.season !== undefined) set.add(r.season);
      if (r.episode === undefined && /pack|complete/i.test(r.filename)) hasPacks = true;
    }
    return {
      seasons: Array.from(set).sort((a, b) => a - b),
      hasPacks,
    };
  }, [releases]);

  // Available episodes for selected season
  const availableEpisodes = useMemo(() => {
    if (selectedSeason === 'all' || selectedSeason === 'packs') return [];
    const eps = new Set<number>();
    for (const r of releases) {
      if (r.season === selectedSeason && r.episode !== undefined) {
        eps.add(r.episode);
      }
    }
    return Array.from(eps).sort((a, b) => a - b);
  }, [releases, selectedSeason]);

  // Check if current media title / ID indicates an IMAX edition
  const isMediaImax = useMemo(() => {
    const combined = `${details?.title || ''} ${paramTitle || ''} ${mediaId || ''}`.toUpperCase();
    return combined.includes('IMAX');
  }, [details?.title, paramTitle, mediaId]);

  // Filtered releases based on Season, Episode and Quality
  const filteredReleases = useMemo(() => {
    return releases.filter((r) => {
      // 1. Season filter
      if (isSeries && availableSeasons.seasons.length > 0) {
        if (selectedSeason === 'packs') {
          if (r.episode !== undefined) return false;
        } else if (selectedSeason !== 'all') {
          if (r.season !== undefined && r.season !== selectedSeason) return false;
        }
      }

      // 2. Episode filter - STRICT: if episode is selected, MUST match and exclude packs
      if (selectedEpisode !== 'all' && selectedSeason !== 'packs') {
        if (r.episode !== selectedEpisode) return false;
      }

      // 3. Quality & Edition filter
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
  }, [releases, isSeries, availableSeasons, selectedSeason, selectedEpisode, selectedQuality, isMediaImax]);

  // Active watch progress for dynamic Resume / Watched status
  const currentActiveProgress = useMemo(() => {
    const s = typeof selectedSeason === 'number' ? selectedSeason : undefined;
    const ep = typeof selectedEpisode === 'number' ? selectedEpisode : undefined;
    if (s !== undefined && ep !== undefined) {
      return getProgress(mediaId, s, ep);
    }
    return getProgress(mediaId);
  }, [getProgress, mediaId, selectedSeason, selectedEpisode]);

  const hasWatchProgress =
    currentActiveProgress &&
    currentActiveProgress.positionSeconds > 10 &&
    !currentActiveProgress.completed;
  const isWatched = Boolean(currentActiveProgress?.completed);

  // Check if current media (or selected season/episode) is available offline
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

  // Format seconds to "1h 45m" or "14m"
  const formatProgressTime = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  };

  // Quality counts for badges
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

    return { total: releases.length, countImax, countRemux, count4k, count1080, count720, count480 };
  }, [releases, isMediaImax]);

  // Options lists for horizontal TV FlatLists
  const qualityOptions = useMemo(() => {
    const opts = [{ id: 'all', label: `All (${qualityCounts.total})` }];
    // IMAX filter is always visible on 4KHDHub (and whenever IMAX prints are detected)
    if (qualityCounts.countImax > 0 || provider === 'fourkhdhub') {
      opts.push({ id: 'imax', label: `IMAX (${qualityCounts.countImax})` });
    }
    if (qualityCounts.countRemux > 0) opts.push({ id: 'remux', label: `REMUX (${qualityCounts.countRemux})` });
    if (qualityCounts.count4k > 0) opts.push({ id: '4k', label: `4K UHD (${qualityCounts.count4k})` });
    if (qualityCounts.count1080 > 0) opts.push({ id: '1080p', label: `1080p FHD (${qualityCounts.count1080})` });
    if (qualityCounts.count720 > 0) opts.push({ id: '720p', label: `720p HD (${qualityCounts.count720})` });
    if (qualityCounts.count480 > 0) opts.push({ id: '480p', label: `480p (${qualityCounts.count480})` });
    return opts;
  }, [qualityCounts, provider]);

  const seasonOptions = useMemo(() => {
    const opts: Array<{ id: number | 'packs' | 'all'; label: string }> = availableSeasons.seasons.map((s) => ({
      id: s,
      label: `Season ${s}`,
    }));
    if (availableSeasons.hasPacks) {
      opts.push({ id: 'packs', label: 'Complete Packs' });
    }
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

  const handlePlayRelease = async (release: Release) => {
    console.log(`[Details] ▶️ User clicked Play for release: "${release.filename}"`);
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

      // 0. Priority: If this exact release/episode is already downloaded offline, play it directly!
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
        console.log(`[Details] ⚡ Offline copy found for release "${release.releaseName}". Launching offline playback...`);
        const launched = await downloaderService.playOffline(matchingDownload, resumeSec);
        if (launched) {
          setResolvingRelease(null);
          return;
        }
      }

      // Find candidate mirrors for seamless auto-failover
      const candidates = [
        release,
        ...releases.filter(
          (r) =>
            r !== release &&
            r.season === release.season &&
            r.episode === release.episode
        ),
      ];
      console.log(`[Details] 📋 Prepared ${candidates.length} candidate(s) for playback failover`);

      const source = await aggregator.resolveWithFallback(candidates);
      const chosenRelease = candidates.find((r) => r.filename === source.title) || release;

      console.log(`[Details] 🎯 Stream resolved successfully: ${source.url.slice(0, 80)}... (resume: ${resumeSec}s)`);

      const preferredPlayer = useAppStore.getState().preferredPlayer;
      console.log(`[Details] 🚀 Handing off to player service (preferredPlayer: ${preferredPlayer})`);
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
        forceChooser: preferredPlayer === 'chooser',
      });
    } catch (err: any) {
      console.error(`[Details] ❌ Playback failed:`, err?.message);
      Alert.alert('Playback Failed', err.message || 'Could not resolve stream source');
    } finally {
      setResolvingRelease(null);
    }
  };

  const handleQuickPlay = async () => {
    const pool = filteredReleases.length > 0 ? filteredReleases : releases;
    if (pool.length === 0 && !isContentOffline) return;
    console.log(`[Details] ⚡ Quick Play initiated across pool of ${pool.length} release(s)`);
    setResolvingRelease('quick_play');
    try {
      const resumeSec = paramResumeSeconds
        ? parseInt(paramResumeSeconds, 10)
        : currentActiveProgress?.positionSeconds || 0;
      const durationSec =
        parseDurationSeconds(details?.duration) || currentActiveProgress?.durationSeconds || 0;

      // 0. Priority: Check if content is already downloaded and available offline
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
        console.log(`[Details] ⚡ Offline copy found for "${offlineItem.title}". Launching offline playback at ${resumeSec}s...`);
        const launched = await downloaderService.playOffline(offlineItem, resumeSec);
        if (launched) {
          setResolvingRelease(null);
          return;
        }
      }

      const source = await aggregator.resolveWithFallback(pool);
      const chosenRelease = pool.find((r) => r.filename === source.title) || pool[0];

      console.log(`[Details] 🎯 Quick Play stream resolved: ${source.url.slice(0, 80)}... (resume: ${resumeSec}s)`);

      const preferredPlayer = useAppStore.getState().preferredPlayer;
      console.log(`[Details] 🚀 Quick Play handing off to player service (preferredPlayer: ${preferredPlayer})`);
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
        candidates: pool,
        allReleases: releases,
        headers: source.headers,
        forceChooser: preferredPlayer === 'chooser',
      });
    } catch (err: any) {
      console.error(`[Details] ❌ Quick Play failed:`, err?.message);
      Alert.alert('Auto-Play Failed', err.message || 'All mirrors exhausted');
    } finally {
      setResolvingRelease(null);
    }
  };

  const getExistingDownloadForRelease = (rel: Release) => {
    return downloads.find((d) => {
      if (d.mediaId !== mediaId) return false;
      if (rel.season !== undefined && rel.episode !== undefined) {
        return d.season === rel.season && d.episode === rel.episode;
      }
      return d.releaseName === (rel.releaseName || rel.filename);
    });
  };

  const handleInitiateDownload = async (rel: Release) => {
    try {
      const space = await downloaderService.getFreeDiskSpace();
      setFreeSpaceBytes(space);
      setPendingDownloadRelease(rel);
      setDownloadModalVisible(true);
    } catch (err: any) {
      console.warn('[Details] Failed querying free storage:', err?.message);
      setPendingDownloadRelease(rel);
      setDownloadModalVisible(true);
    }
  };

  const handleConfirmDownload = async () => {
    if (!pendingDownloadRelease) return;
    setIsStartingDownload(true);
    try {
      const rel = pendingDownloadRelease;
      const candidates = [
        rel,
        ...releases.filter(
          (r) =>
            r !== rel &&
            r.season === rel.season &&
            r.episode === rel.episode
        ),
      ];
      console.log(`[Details] 🔍 Resolving stream mirror for download...`);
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
        'Download Started',
        `"${cleanDisplayTitle(paramTitle || details?.title || rel.filename)}" has been queued. You can track progress in Downloads.`,
        [
          { text: 'Go to Downloads', onPress: () => router.push('/(tabs)/downloads') },
          { text: 'Continue Browsing', style: 'cancel' },
        ]
      );
    } catch (err: any) {
      console.error('[Details] ❌ Download initiation failed:', err);
      Alert.alert('Download Error', err?.message || 'Could not resolve media link for offline download.');
    } finally {
      setIsStartingDownload(false);
    }
  };

  const poster = details?.posterUrl || paramPosterUrl;
  const backdrop = details?.backdropUrl || poster;
  const displayTitle = cleanDisplayTitle(details?.title || paramTitle);

  return (
    <View style={styles.container}>
      {/* Top Floating Back and Favorite Buttons */}
      <View style={[styles.floatingBar, { top: insets.top + 8 }]}>
        <Pressable
          focusable={true}
          onFocus={() => setFocusedBack(true)}
          onBlur={() => setFocusedBack(false)}
          style={[styles.floatingButton, focusedBack && styles.floatingButtonFocused]}
          onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color="#ffffff" />
        </Pressable>

        <Pressable
          focusable={true}
          onFocus={() => setFocusedHeaderFav(true)}
          onBlur={() => setFocusedHeaderFav(false)}
          style={[styles.floatingButton, focusedHeaderFav && styles.floatingButtonFocused]}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          onPress={() => {
            console.log(`[Details] 🔖 Bookmark tapped for mediaId: "${mediaId}" (current isFav: ${isFav})`);
            toggleFavorite({
              mediaId,
              provider,
              title: paramTitle || details?.title || '',
              mediaType: isSeries ? 'series' : 'movie',
              posterUrl: poster,
              year: paramYear,
            });
          }}>
          <Ionicons
            name={isFav ? 'bookmark' : 'bookmark-outline'}
            size={20}
            color={isFav ? '#e50914' : '#ffffff'}
          />
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Backdrop Banner with Official Autoplay Trailer (Full Brightness, 16:9 Cinematic) */}
        <TrailerPlayer
          ref={trailerRef}
          title={cleanDisplayTitle(details?.title || paramTitle)}
          year={paramYear || details?.year}
          posterUrl={poster}
          backdropUrl={backdrop}
          height={Math.round(screenWidth * 0.5625)}
          width={screenWidth}
          borderRadius={0}
          isActive={isFocused}
          autoPlayDelay={400}
          showSoundToggle={true}
        />

        {/* Content Body */}
        <View style={styles.contentBody}>
          {/* Metadata Top Row */}
          <View style={styles.headerMetaRow}>
            <ProviderBadge provider={provider} size="medium" />
            {details?.imdbRating && (
              <View style={styles.ratingTag}>
                <Ionicons name="star" size={12} color="#fbbf24" />
                <Text style={styles.ratingText}>
                  {Number(details.imdbRating).toFixed(1)}
                </Text>
              </View>
            )}
            {paramYear ? <Text style={styles.metaYearText}>{paramYear}</Text> : null}
            {details?.duration ? (
              <Text style={styles.metaYearText}>{details.duration}</Text>
            ) : null}
            <View style={styles.mediaTypePill}>
              <Text style={styles.mediaTypeText}>
                {isSeries ? 'SERIES' : 'MOVIE'}
              </Text>
            </View>
            {isContentOffline && (
              <View style={styles.offlineDetailBadge}>
                <Ionicons name="arrow-down-circle" size={13} color="#22c55e" />
                <Text style={styles.offlineDetailText}>OFFLINE READY</Text>
              </View>
            )}
          </View>

          {/* Cinematic Title */}
          <Text style={styles.title}>{displayTitle}</Text>

          {/* Action Row: Quick Play & Watch Trailer */}
          <View style={styles.actionRowContainer}>
            <Pressable
              focusable={true}
              hasTVPreferredFocus={true}
              onFocus={() => setFocusedQuickPlay(true)}
              onBlur={() => setFocusedQuickPlay(false)}
              style={[
                styles.quickPlayBtn,
                isWatched && styles.watchedPlayBtn,
                releases.length === 0 && !isContentOffline && styles.disabledBtn,
                focusedQuickPlay && styles.quickPlayBtnFocused,
              ]}
              onPress={handleQuickPlay}
              disabled={(releases.length === 0 && !isContentOffline) || resolvingRelease !== null}>
              {resolvingRelease === 'quick_play' ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <View style={styles.quickPlayContent}>
                  <Ionicons
                    name={isWatched ? 'checkmark-circle' : hasWatchProgress ? 'play-forward' : 'play'}
                    size={20}
                    color="#ffffff"
                  />
                  <Text style={styles.quickPlayText}>
                    {isWatched
                      ? 'Watched · Watch Again'
                      : hasWatchProgress
                      ? `Resume ${isContentOffline ? '(Offline)' : ''} (${formatProgressTime(currentActiveProgress!.positionSeconds)})`
                      : isContentOffline
                      ? 'Play Offline'
                      : filteredReleases.length > 0
                      ? `Play ${filteredReleases[0].quality}`
                      : releases.length > 0
                      ? `Play in ${releases[0].quality}`
                      : 'Finding Streams...'}
                  </Text>
                </View>
              )}
              {/* Progress bar line if resuming */}
              {hasWatchProgress && currentActiveProgress && currentActiveProgress.durationSeconds > 0 && (
                <View style={styles.buttonProgressBarBg}>
                  <View
                    style={[
                      styles.buttonProgressBarFill,
                      {
                        width: `${Math.min(
                          100,
                          Math.max(
                            5,
                            (currentActiveProgress.positionSeconds / currentActiveProgress.durationSeconds) * 100
                          )
                        )}%`,
                      },
                    ]}
                  />
                </View>
              )}
            </Pressable>

            <Pressable
              focusable={true}
              onFocus={() => setFocusedFav(true)}
              onBlur={() => setFocusedFav(false)}
              style={[styles.trailerActionBtn, focusedFav && styles.trailerActionBtnFocused]}
              onPress={() => trailerRef.current?.openFullscreen()}>
              <Ionicons name="film-outline" size={18} color="#ffffff" />
              <Text style={styles.trailerActionText}>Trailer</Text>
            </Pressable>
          </View>

          {/* Overview */}
          {details?.description ? (
            <View style={styles.synopsisContainer}>
              <Text style={styles.sectionHeader}>OVERVIEW</Text>
              <Text style={styles.synopsisText}>{details.description}</Text>
            </View>
          ) : null}

          {/* Series Organization & Filters */}
          <View style={styles.releasesContainer}>
            <View style={styles.releasesHeaderRow}>
              <Text style={styles.sectionHeader}>
                RELEASES ({filteredReleases.length}/{releases.length})
              </Text>
              <Text style={styles.releasesSub}>Auto-Failover enabled</Text>
            </View>

            {/* Quality Filter Pills */}
            <View style={styles.qualityPillsRow}>
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={qualityOptions}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.horizontalPillsScroll}
                renderItem={({ item }) => {
                  const isActive = selectedQuality === item.id;
                  const isFocused = focusedQuality === item.id;
                  return (
                    <Pressable
                      focusable={true}
                      onFocus={() => setFocusedQuality(item.id)}
                      onBlur={() => setFocusedQuality((p) => (p === item.id ? null : p))}
                      style={[
                        styles.qualityPill,
                        isActive && styles.qualityPillActive,
                        isFocused && styles.qualityPillFocused,
                      ]}
                      onPress={() => setSelectedQuality(item.id)}>
                      <Text
                        style={[
                          styles.qualityPillText,
                          (isActive || isFocused) && styles.qualityPillTextActive,
                        ]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                }}
              />
            </View>

            {/* Season Tabs (for TV Series) */}
            {isSeries && seasonOptions.length > 0 && (
              <View style={styles.seasonsSection}>
                <View style={styles.seasonsHeaderRow}>
                  <Text style={styles.subSectionTitle}>SEASONS</Text>
                  <Pressable
                    focusable={true}
                    onFocus={() => setFocusedBulkDownload(true)}
                    onBlur={() => setFocusedBulkDownload(false)}
                    style={({ pressed }) => [
                      styles.bulkDownloadBtn,
                      pressed && styles.bulkDownloadBtnPressed,
                      focusedBulkDownload && styles.bulkDownloadBtnFocused,
                    ]}
                    onPress={() => {
                      const sNum =
                        typeof selectedSeason === 'number'
                          ? selectedSeason
                          : availableSeasons.seasons[0] || 1;
                      setSeasonToDownload(sNum);
                      setSeasonDownloadModalVisible(true);
                    }}>
                    <Ionicons
                      name="cloud-download-outline"
                      size={13}
                      color="#ffffff"
                      style={{ marginRight: 5 }}
                    />
                    <Text style={styles.bulkDownloadBtnText}>
                      Download Season {typeof selectedSeason === 'number' ? selectedSeason : availableSeasons.seasons[0] || 1}
                    </Text>
                  </Pressable>
                </View>
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={seasonOptions}
                  keyExtractor={(item) => `s_${item.id}`}
                  contentContainerStyle={styles.horizontalPillsScroll}
                  renderItem={({ item }) => {
                    const isActive = selectedSeason === item.id;
                    const isFocused = focusedSeason === item.id;
                    return (
                      <Pressable
                        focusable={true}
                        onFocus={() => setFocusedSeason(item.id)}
                        onBlur={() => setFocusedSeason((prev) => (prev === item.id ? null : prev))}
                        style={[
                          styles.seasonTab,
                          isActive && styles.seasonTabActive,
                          isFocused && styles.seasonTabFocused,
                        ]}
                        onPress={() => {
                          setSelectedSeason(item.id);
                          setSelectedEpisode('all');
                        }}>
                        <Text
                          style={[
                            styles.seasonTabText,
                            (isActive || isFocused) && styles.seasonTabTextActive,
                          ]}>
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  }}
                />
              </View>
            )}

            {/* Episode Grid (for TV Series when a specific season is selected) */}
            {isSeries && episodeOptions.length > 1 && (
              <View style={styles.episodesSection}>
                <Text style={styles.subSectionTitle}>EPISODES</Text>
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={episodeOptions}
                  keyExtractor={(item) => `ep_${item.id}`}
                  contentContainerStyle={styles.horizontalPillsScroll}
                  renderItem={({ item }) => {
                    const isActive = selectedEpisode === item.id;
                    const isFocused = focusedEpisode === item.id;
                    return (
                      <Pressable
                        focusable={true}
                        onFocus={() => setFocusedEpisode(item.id)}
                        onBlur={() => setFocusedEpisode((prev) => (prev === item.id ? null : prev))}
                        style={[
                          styles.episodeChip,
                          isActive && styles.episodeChipActive,
                          item.epDone && styles.episodeChipWatched,
                          isFocused && styles.episodeChipFocused,
                        ]}
                        onPress={() => setSelectedEpisode(item.id)}>
                        {item.epDone ? (
                          <Ionicons
                            name="checkmark-circle"
                            size={12}
                            color={isFocused ? '#ffffff' : '#10b981'}
                            style={{ marginRight: 3 }}
                          />
                        ) : null}
                        <Text
                          style={[
                            styles.episodeChipText,
                            (isActive || isFocused) && styles.episodeChipTextActive,
                            item.epDone && !isActive && !isFocused && styles.episodeChipTextWatched,
                          ]}>
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  }}
                />
              </View>
            )}

            {/* Releases List */}
            {loadingReleases ? (
              <View style={styles.releasesLoading}>
                <ActivityIndicator size="small" color="#e50914" />
                <Text style={styles.releasesLoadingText}>Parsing HubCloud & stream mirrors...</Text>
              </View>
            ) : filteredReleases.length > 0 ? (
              filteredReleases.map((rel, index) => {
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
                    style={[
                      styles.releaseCard,
                      isRelFocused && styles.releaseCardFocused,
                    ]}
                    onPress={() => handlePlayRelease(rel)}
                    disabled={resolvingRelease !== null}>
                    <View style={styles.releaseTop}>
                      <View style={styles.releaseBadges}>
                        <QualityBadge quality={rel.quality} isDualAudio={isDual} />
                        <ProviderBadge provider={rel.provider} size="small" />
                        {rel.season !== undefined && rel.episode !== undefined && (
                          <View style={styles.episodeTag}>
                            <Text style={styles.episodeTagText}>
                              S{rel.season} E{rel.episode}
                            </Text>
                          </View>
                        )}
                      </View>
                      {rel.size && <Text style={styles.releaseSize}>{rel.size}</Text>}
                    </View>

                    {/* Technical Print Feature Chips (IMAX, REMUX, HDR, Audio) */}
                    <View style={styles.releaseFeatureRow}>
                      <ReleaseBadgeRow
                        releaseName={rel.releaseName || rel.filename}
                        maxTags={5}
                        excludeResolutions={true}
                      />
                    </View>

                    <Text numberOfLines={2} style={[styles.releaseFilename, isRelFocused && styles.releaseFilenameFocused]}>
                      {rel.filename}
                    </Text>

                    <View style={styles.releaseBottom}>
                      <Text style={styles.mirrorCount}>
                        {rel.mirrors.length} Mirror{rel.mirrors.length > 1 ? 's' : ''} (HubCloud / Direct)
                      </Text>

                      <View style={styles.releaseActionsRow}>
                        {/* Download / Offline Action Button */}
                        {existingDownload ? (
                          existingDownload.status === 'completed' ? (
                            <Pressable
                              focusable={true}
                              hitSlop={6}
                              style={styles.offlineReadyChip}
                              onPress={(e) => {
                                e.stopPropagation();
                                const epProg =
                                  rel.season !== undefined && rel.episode !== undefined
                                    ? getProgress(mediaId, rel.season, rel.episode)
                                    : currentActiveProgress;
                                downloaderService.playOffline(existingDownload, epProg?.positionSeconds || 0);
                              }}>
                              <Ionicons name="checkmark-circle" size={13} color="#10b981" />
                              <Text style={styles.offlineReadyText}>OFFLINE</Text>
                            </Pressable>
                          ) : existingDownload.status === 'downloading' ? (
                            <Pressable
                              focusable={true}
                              hitSlop={6}
                              style={styles.downloadingChip}
                              onPress={(e) => {
                                e.stopPropagation();
                                router.push('/(tabs)/downloads');
                              }}>
                              <ActivityIndicator size="small" color="#3b82f6" style={{ transform: [{ scale: 0.7 }] }} />
                              <Text style={styles.downloadingChipText}>{existingDownload.progressPercent}%</Text>
                            </Pressable>
                          ) : (
                            <Pressable
                              focusable={true}
                              hitSlop={6}
                              style={styles.downloadBtn}
                              onPress={(e) => {
                                e.stopPropagation();
                                handleInitiateDownload(rel);
                              }}>
                              <Ionicons name="download-outline" size={13} color="#8a8a9e" />
                              <Text style={styles.downloadBtnText}>RETRY</Text>
                            </Pressable>
                          )
                        ) : (
                          <Pressable
                            focusable={true}
                            hitSlop={6}
                            style={styles.downloadBtn}
                            onPress={(e) => {
                              e.stopPropagation();
                              handleInitiateDownload(rel);
                            }}>
                            <Ionicons name="download-outline" size={13} color="#8a8a9e" />
                            <Text style={styles.downloadBtnText}>SAVE</Text>
                          </Pressable>
                        )}

                        {/* Direct Stream Action */}
                        {isResolving ? (
                          <ActivityIndicator size="small" color="#e50914" />
                        ) : (
                          <View style={[styles.playLink, isRelFocused && styles.playLinkFocused]}>
                            <Text style={[styles.playLinkText, isRelFocused && styles.playLinkTextFocused]}>STREAM</Text>
                            <Ionicons name="play" size={11} color={isRelFocused ? '#ffffff' : '#e50914'} />
                          </View>
                        )}
                      </View>
                    </View>
                  </Pressable>
                );
              })
            ) : (
              <View style={styles.noReleases}>
                <Text style={styles.noReleasesText}>
                  No releases found for selected season/episode/quality filter.
                </Text>
                <TouchableOpacity
                  style={styles.resetFilterBtn}
                  onPress={() => {
                    setSelectedQuality('all');
                    setSelectedSeason('all');
                    setSelectedEpisode('all');
                  }}>
                  <Text style={styles.resetFilterText}>Reset Filters</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {/* User Download Confirmation & Permission Modal */}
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

      {/* Bulk Season Queue Download Modal */}
      {isSeries && (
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
              'Season Queued for Download',
              `Queued ${count} episodes of Season ${sNum}.\n\nEpisodes will download sequentially step-by-step in the background with live notification progress.`
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0f',
  },
  floatingBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  floatingButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  floatingButtonFocused: {
    borderColor: '#ffffff',
    borderWidth: 2.5,
    backgroundColor: '#e50914',
    transform: [{ scale: 1.15 }],
    elevation: 8,
    shadowColor: '#ffffff',
    shadowOpacity: 0.8,
    shadowRadius: 10,
  },
  scrollContent: {
    paddingBottom: 60,
  },
  backdropContainer: {
    width: '100%',
    height: 250,
    position: 'relative',
    backgroundColor: '#101018',
  },
  backdropImage: {
    width: '100%',
    height: '100%',
  },
  fallbackBackdrop: {
    width: '100%',
    height: '100%',
    backgroundColor: '#161622',
  },
  backdropOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(10, 10, 15, 0.65)',
  },
  contentBody: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  headerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  ratingTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(251, 191, 36, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    gap: 4,
  },
  ratingText: {
    color: '#fbbf24',
    fontSize: 11,
    fontWeight: '700',
  },
  metaYearText: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '600',
  },
  mediaTypePill: {
    backgroundColor: 'rgba(229, 9, 20, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(229, 9, 20, 0.3)',
  },
  mediaTypeText: {
    color: '#e50914',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  offlineDetailBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(34, 197, 94, 0.15)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.4)',
  },
  offlineDetailText: {
    color: '#4ade80',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  title: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '800',
    lineHeight: 28,
    marginBottom: 14,
  },
  actionRowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 20,
  },
  quickPlayBtn: {
    flex: 1,
    backgroundColor: '#e50914',
    paddingVertical: 14,
    borderRadius: 8,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  quickPlayBtnFocused: {
    borderColor: '#ffffff',
    borderWidth: 3,
    transform: [{ scale: 1.04 }],
    elevation: 8,
    shadowColor: '#ffffff',
    shadowOpacity: 0.8,
    shadowRadius: 10,
  },
  trailerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1b1b28',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  trailerActionBtnFocused: {
    borderColor: '#e50914',
    borderWidth: 2.5,
    backgroundColor: '#281b1f',
    transform: [{ scale: 1.05 }],
    elevation: 6,
  },
  trailerActionText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  quickPlayContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  watchedPlayBtn: {
    backgroundColor: '#1b3b2b',
    borderColor: '#10b981',
    borderWidth: 1,
  },
  buttonProgressBarBg: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  buttonProgressBarFill: {
    height: '100%',
    backgroundColor: '#ffffff',
  },
  disabledBtn: {
    backgroundColor: '#2e2e38',
  },
  quickPlayText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  synopsisContainer: {
    marginBottom: 20,
  },
  sectionHeader: {
    color: '#6e6e84',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 8,
  },
  subSectionTitle: {
    color: '#8e8e9e',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  synopsisText: {
    color: '#cccccc',
    fontSize: 13,
    lineHeight: 20,
  },
  dubsContainer: {
    marginBottom: 20,
  },
  dubsScroll: {
    flexDirection: 'row',
  },
  dubChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#161622',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    marginRight: 8,
    gap: 6,
    borderWidth: 1,
    borderColor: '#242436',
  },
  dubText: {
    color: '#10b981',
    fontSize: 12,
    fontWeight: '600',
  },
  releasesContainer: {
    marginBottom: 20,
  },
  releasesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  releasesSub: {
    color: '#10b981',
    fontSize: 11,
    fontWeight: '600',
  },
  horizontalPillsScroll: {
    paddingVertical: 4,
    paddingRight: 16,
  },
  qualityPillsRow: {
    marginBottom: 14,
    overflow: 'visible',
  },
  qualityPill: {
    backgroundColor: '#14141e',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    marginRight: 8,
    borderWidth: 2,
    borderColor: '#222232',
  },
  qualityPillActive: {
    backgroundColor: '#e50914',
    borderColor: '#e50914',
  },
  qualityPillFocused: {
    borderColor: '#ffffff',
    borderWidth: 2,
    backgroundColor: '#e50914',
    transform: [{ scale: 1.08 }],
    elevation: 8,
    shadowColor: '#ffffff',
    shadowOpacity: 0.8,
    shadowRadius: 8,
  },
  qualityPillText: {
    color: '#8e8e9e',
    fontSize: 12,
    fontWeight: '600',
  },
  qualityPillTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  seasonsSection: {
    marginBottom: 14,
    overflow: 'visible',
  },
  seasonsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  bulkDownloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(229, 9, 20, 0.15)',
    borderWidth: 1,
    borderColor: '#e50914',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  bulkDownloadBtnPressed: {
    backgroundColor: 'rgba(229, 9, 20, 0.35)',
  },
  bulkDownloadBtnFocused: {
    borderColor: '#ffffff',
    borderWidth: 2,
    backgroundColor: '#e50914',
    transform: [{ scale: 1.05 }],
  },
  bulkDownloadBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  seasonTab: {
    backgroundColor: '#161622',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    marginRight: 10,
    borderWidth: 2,
    borderColor: '#242436',
  },
  seasonTabActive: {
    backgroundColor: '#252538',
    borderColor: '#e50914',
  },
  seasonTabFocused: {
    borderColor: '#ffffff',
    borderWidth: 2.5,
    backgroundColor: '#e50914',
    transform: [{ scale: 1.12 }],
    elevation: 10,
    shadowColor: '#ffffff',
    shadowOpacity: 0.9,
    shadowRadius: 10,
  },
  seasonTabText: {
    color: '#a0a0b2',
    fontSize: 12,
    fontWeight: '600',
  },
  seasonTabTextActive: {
    color: '#ffffff',
    fontWeight: '800',
  },
  episodesSection: {
    marginBottom: 14,
    overflow: 'visible',
  },
  episodeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#14141c',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    marginRight: 8,
    borderWidth: 2,
    borderColor: '#20202e',
  },
  episodeChipActive: {
    backgroundColor: '#e50914',
    borderColor: '#e50914',
  },
  episodeChipWatched: {
    borderColor: '#10b981',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
  },
  episodeChipFocused: {
    borderColor: '#ffffff',
    borderWidth: 2.5,
    backgroundColor: '#e50914',
    transform: [{ scale: 1.14 }],
    elevation: 10,
    shadowColor: '#ffffff',
    shadowOpacity: 0.9,
    shadowRadius: 10,
  },
  episodeChipText: {
    color: '#7e7e90',
    fontSize: 11,
    fontWeight: '600',
  },
  episodeChipTextActive: {
    color: '#ffffff',
    fontWeight: '800',
  },
  episodeChipTextWatched: {
    color: '#10b981',
  },
  episodeTag: {
    backgroundColor: '#3b82f6',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  episodeTagText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
  },
  releasesLoading: {
    paddingVertical: 30,
    alignItems: 'center',
    gap: 8,
  },
  releasesLoadingText: {
    color: '#777788',
    fontSize: 12,
  },
  releaseCard: {
    backgroundColor: '#14141e',
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
    borderWidth: 2,
    borderColor: '#202030',
  },
  releaseCardFocused: {
    borderColor: '#ffffff',
    borderWidth: 2.5,
    backgroundColor: '#1c1c28',
    transform: [{ scale: 1.02 }],
    shadowColor: '#e50914',
    shadowOpacity: 0.9,
    shadowRadius: 12,
    elevation: 8,
  },
  releaseTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  releaseFeatureRow: {
    marginBottom: 8,
  },
  releaseBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  releaseSize: {
    color: '#8e8e9e',
    fontSize: 11,
    fontWeight: '600',
  },
  releaseFilename: {
    color: '#e4e4ed',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  releaseFilenameFocused: {
    color: '#ffffff',
    fontWeight: '800',
  },
  releaseBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  mirrorCount: {
    color: '#777788',
    fontSize: 11,
  },
  releaseActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 6,
    backgroundColor: '#1c1c2b',
    borderWidth: 1,
    borderColor: '#2d2d42',
  },
  downloadBtnText: {
    color: '#a0a0b2',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  offlineReadyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: 6,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: '#10b981',
  },
  offlineReadyText: {
    color: '#10b981',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  downloadingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: 6,
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderWidth: 1,
    borderColor: '#3b82f6',
  },
  downloadingChipText: {
    color: '#93c5fd',
    fontSize: 10.5,
    fontWeight: '700',
  },
  playLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  playLinkFocused: {
    backgroundColor: '#e50914',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  playLinkText: {
    color: '#e50914',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  playLinkTextFocused: {
    color: '#ffffff',
    fontWeight: '800',
  },
  noReleases: {
    paddingVertical: 24,
    alignItems: 'center',
    gap: 10,
  },
  noReleasesText: {
    color: '#666677',
    fontSize: 13,
    textAlign: 'center',
  },
  resetFilterBtn: {
    backgroundColor: '#1e1e2c',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 6,
  },
  resetFilterText: {
    color: '#e50914',
    fontSize: 12,
    fontWeight: '700',
  },
});
