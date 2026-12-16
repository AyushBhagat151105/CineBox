import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { aggregator } from '@/providers';
import { DownloadItem, MediaDetails, ProviderId, Release } from '@/types';
import {
  DownloadConfirmModal,
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  QualityBadge,
  ReleaseBadgeRow,
  RuledEyebrow,
  ScaleProgressBar,
  SeasonDownloadModal,
  SheetModalShell,
  TrailerPlayer,
  TrailerPlayerRef,
} from '@/components';
import { THEME } from '@/constants/theme';
import { useAppStore } from '@/store';
import {
  cleanDisplayTitle,
  findMatchingOfflineDownload,
  parseDurationSeconds,
  parseReleaseTags,
  pickInitialSeason,
  selectQuickPlayCandidates,
  sortReleasesByPreference,
} from '@/utils';
import { useResponsiveLayout } from '@/utils/responsive';
import { downloaderService, vlcService } from '@/services';

function isReleaseImax(r: Release, titleIndicatesImax: boolean): boolean {
  const q = (r.quality || '').toLowerCase();
  const isHighRes =
    r.resolution >= 1080 || q.includes('4k') || q.includes('2160') || q.includes('1080');
  if (!isHighRes) return false;
  const f = `${r.filename || ''} ${r.releaseName || ''} ${r.quality || ''}`.toUpperCase();
  return f.includes('IMAX') || titleIndicatesImax;
}

function formatProgressTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function parseProviderTargets(
  primaryProvider: ProviderId,
  primaryId: string,
  rawProviderIds?: string
): { provider: ProviderId; id: string }[] {
  const targets: { provider: ProviderId; id: string }[] = [
    { provider: primaryProvider, id: primaryId },
  ];
  if (!rawProviderIds) return targets;
  try {
    const parsed = JSON.parse(rawProviderIds) as Partial<Record<ProviderId, string>>;
    for (const [prov, val] of Object.entries(parsed)) {
      if (
        (prov === 'hdhub4u' || prov === 'fourkhdhub' || prov === 'dudefilms') &&
        typeof val === 'string' &&
        val.length > 0 &&
        !targets.some((t) => t.provider === prov && t.id === val)
      ) {
        targets.push({ provider: prov, id: val });
      }
    }
  } catch {}
  return targets;
}

const LiveEpisodeDownloadPct = React.memo(function LiveEpisodeDownloadPct({
  downloadId,
  isQueued,
  fallbackPercent,
}: {
  downloadId: string;
  isQueued: boolean;
  fallbackPercent: number;
}) {
  const livePercent = useAppStore(
    useCallback(
      (s) => (isQueued ? undefined : s.downloadProgress[downloadId]?.progressPercent),
      [downloadId, isQueued]
    )
  );
  return (
    <Text style={styles.epProgressText}>
      {isQueued ? 'Q' : `${livePercent ?? fallbackPercent}%`}
    </Text>
  );
});

const LiveDownloadProgressCapsule = React.memo(function LiveDownloadProgressCapsule({
  downloadId,
  fallbackPercent,
  onPress,
}: {
  downloadId: string;
  fallbackPercent: number;
  onPress: () => void;
}) {
  const livePercent = useAppStore(
    useCallback((s) => s.downloadProgress[downloadId]?.progressPercent, [downloadId])
  );
  return (
    <GlowingCapsule
      size="sm"
      label={`${livePercent ?? fallbackPercent}%`}
      onPress={onPress}
    />
  );
});

interface EpisodeRowProps {
  ep: number;
  seasonNum?: number;
  qualitiesText: string;
  sourceCount: number;
  isWatched: boolean;
  resumeSeconds: number;
  offlineItem?: DownloadItem;
  activeDownload?: DownloadItem;
  disabled: boolean;
  onPlay: (ep: number) => void;
  onOpenOptions: (ep: number) => void;
  onDownload: (ep: number) => void;
  onPlayOffline: (item: DownloadItem, resumeSec: number) => void;
  onOpenLibrary: () => void;
}

const EpisodeRow = React.memo(function EpisodeRow({
  ep,
  seasonNum,
  qualitiesText,
  sourceCount,
  isWatched,
  resumeSeconds,
  offlineItem,
  activeDownload,
  disabled,
  onPlay,
  onOpenOptions,
  onDownload,
  onPlayOffline,
  onOpenLibrary,
}: EpisodeRowProps) {
  const [focusedBtn, setFocusedBtn] = useState<'play' | 'dl' | 'opts' | null>(null);
  const isEpResuming = !isWatched && resumeSeconds > 10;
  const isDownloading =
    activeDownload?.status === 'downloading' || activeDownload?.status === 'queued';

  return (
    <View
      style={[
        styles.episodeRowWrap,
        isEpResuming && styles.episodeRowActive,
        focusedBtn !== null && styles.episodeRowWrapFocused,
      ]}>
      <Pressable
        focusable
        accessibilityRole="button"
        accessibilityLabel={`Play Season ${seasonNum ?? 1} Episode ${ep}`}
        onFocus={() => setFocusedBtn('play')}
        onBlur={() => setFocusedBtn((prev) => (prev === 'play' ? null : prev))}
        onPress={() => onPlay(ep)}
        disabled={disabled}
        style={[styles.episodeMainBtn, focusedBtn === 'play' && styles.episodeMainBtnFocused]}>
        <View style={styles.epBadgeBox}>
          <Text style={[styles.epNumberText, focusedBtn === 'play' && styles.epNumberFocused]}>
            E{ep < 10 ? `0${ep}` : ep}
          </Text>
        </View>
        <View style={styles.epInfo}>
          <Text style={styles.epTitle} numberOfLines={1}>
            Episode {ep}
            {isWatched ? ' · Watched' : ''}
            {isEpResuming ? ` · Resume ${formatProgressTime(resumeSeconds)}` : ''}
          </Text>
          <Text style={styles.epMeta} numberOfLines={1}>
            {[
              qualitiesText,
              `${sourceCount} source${sourceCount === 1 ? '' : 's'}`,
              offlineItem ? 'Offline' : undefined,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        <Ionicons
          name="play-circle-outline"
          size={22}
          color={focusedBtn === 'play' ? THEME.colors.primary : THEME.colors.textSecondary}
        />
      </Pressable>

      <View style={styles.epActions}>
        {offlineItem ? (
          <Pressable
            focusable
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Play Episode ${ep} offline`}
            onFocus={() => setFocusedBtn('dl')}
            onBlur={() => setFocusedBtn((prev) => (prev === 'dl' ? null : prev))}
            onPress={() => onPlayOffline(offlineItem, isWatched ? 0 : resumeSeconds)}
            style={[styles.epIconBtn, focusedBtn === 'dl' && styles.epIconBtnFocused]}>
            <Ionicons name="checkmark-circle" size={18} color={THEME.colors.success} />
          </Pressable>
        ) : isDownloading ? (
          <Pressable
            focusable
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`View Episode ${ep} download progress`}
            onFocus={() => setFocusedBtn('dl')}
            onBlur={() => setFocusedBtn((prev) => (prev === 'dl' ? null : prev))}
            onPress={onOpenLibrary}
            style={[styles.epIconBtn, focusedBtn === 'dl' && styles.epIconBtnFocused]}>
            <LiveEpisodeDownloadPct
              downloadId={activeDownload.id}
              isQueued={activeDownload.status === 'queued'}
              fallbackPercent={activeDownload.progressPercent || 0}
            />
          </Pressable>
        ) : (
          <Pressable
            focusable
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Download Episode ${ep}`}
            onFocus={() => setFocusedBtn('dl')}
            onBlur={() => setFocusedBtn((prev) => (prev === 'dl' ? null : prev))}
            onPress={() => onDownload(ep)}
            disabled={sourceCount === 0}
            style={[styles.epIconBtn, focusedBtn === 'dl' && styles.epIconBtnFocused]}>
            <Ionicons
              name="download-outline"
              size={18}
              color={focusedBtn === 'dl' ? THEME.colors.primary : THEME.colors.textSecondary}
            />
          </Pressable>
        )}

        <Pressable
          focusable
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Episode ${ep} sources and options`}
          onFocus={() => setFocusedBtn('opts')}
          onBlur={() => setFocusedBtn((prev) => (prev === 'opts' ? null : prev))}
          onPress={() => onOpenOptions(ep)}
          style={[styles.epIconBtn, focusedBtn === 'opts' && styles.epIconBtnFocused]}>
          <Ionicons
            name="options-outline"
            size={18}
            color={focusedBtn === 'opts' ? THEME.colors.primary : THEME.colors.textSecondary}
          />
        </Pressable>
      </View>
    </View>
  );
});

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
    providerIds: paramProviderIds,
  } = useLocalSearchParams<{
    provider: ProviderId;
    id: string;
    title?: string;
    year?: string;
    posterUrl?: string;
    mediaType?: 'movie' | 'series';
    resumeSeconds?: string;
    providerIds?: string;
  }>();

  const isFav = useAppStore((s) => s.favorites.some((f) => f.mediaId === mediaId));
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const watchHistory = useAppStore((s) => s.watchHistory);
  const getProgress = useAppStore((s) => s.getProgress);
  const downloads = useAppStore((s) => s.downloads);
  const preferredQuality = useAppStore((s) => s.preferredQuality);
  const preferredLanguage = useAppStore((s) => s.preferredLanguage);

  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [releases, setReleases] = useState<Release[]>([]);
  const [loadingReleases, setLoadingReleases] = useState(true);
  const [resolvingRelease, setResolvingRelease] = useState<string | null>(null);
  const [resolveStatusText, setResolveStatusText] = useState<string | null>(null);
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [synopsisFocused, setSynopsisFocused] = useState(false);
  const [optionsModalVisible, setOptionsModalVisible] = useState(false);

  const [pendingDownloadRelease, setPendingDownloadRelease] = useState<Release | null>(null);
  const [downloadModalVisible, setDownloadModalVisible] = useState(false);
  const [seasonDownloadModalVisible, setSeasonDownloadModalVisible] = useState(false);
  const [seasonToDownload, setSeasonToDownload] = useState<number>(1);
  const [freeSpaceBytes, setFreeSpaceBytes] = useState<number>(10 * 1024 * 1024 * 1024);
  const [isStartingDownload, setIsStartingDownload] = useState(false);
  const trailerRef = useRef<TrailerPlayerRef>(null);
  const resolvingLockRef = useRef(false);
  const resolveAbortRef = useRef<AbortController | null>(null);

  const [selectedQuality, setSelectedQuality] = useState<string>('all');
  const [selectedSeason, setSelectedSeason] = useState<number | 'packs' | 'all'>('all');
  const [selectedEpisode, setSelectedEpisode] = useState<number | 'all'>('all');
  const [artFailed, setArtFailed] = useState(false);

  const paramsFallbackRef = useRef({
    paramTitle,
    paramYear,
    paramPosterUrl,
    paramMediaType,
    paramProviderIds,
  });
  paramsFallbackRef.current = {
    paramTitle,
    paramYear,
    paramPosterUrl,
    paramMediaType,
    paramProviderIds,
  };

  useEffect(() => {
    let active = true;
    resolveAbortRef.current?.abort();
    resolveAbortRef.current = null;
    resolvingLockRef.current = false;
    setResolvingRelease(null);
    setResolveStatusText(null);
    setDetails(null);
    setReleases([]);
    setSelectedSeason('all');
    setSelectedQuality('all');
    setSelectedEpisode('all');
    setArtFailed(false);
    setSynopsisExpanded(false);
    setOptionsModalVisible(false);

    async function load() {
      if (!provider || !mediaId) {
        if (active) setLoadingReleases(false);
        return;
      }
      setLoadingReleases(true);
      try {
        const prov = aggregator.getProvider(provider);
        const fallbackMeta = paramsFallbackRef.current;
        const releaseTargets = parseProviderTargets(
          provider,
          mediaId,
          fallbackMeta.paramProviderIds
        );

        const detailsTask = prov
          ? prov.details(mediaId).then(
              (d) => {
                if (active) setDetails(d);
              },
              () => {
                if (active) {
                  setDetails({
                    id: { provider, value: mediaId },
                    title: fallbackMeta.paramTitle || 'Unknown Title',
                    mediaType: fallbackMeta.paramMediaType || 'movie',
                    year: fallbackMeta.paramYear,
                    posterUrl: fallbackMeta.paramPosterUrl,
                    genres: [],
                    dubs: [],
                    seasons: [],
                  });
                }
              }
            )
          : Promise.resolve();

        const releasesTask = aggregator.getAllReleases(releaseTargets).then((rels) => {
          if (!active) return;
          setReleases(rels);
          const seasonsFound = Array.from(
            new Set(rels.filter((r) => r.season !== undefined).map((r) => r.season!))
          ).sort((a, b) => a - b);
          const activeProg = useAppStore.getState().getProgress(mediaId);
          const initialSeason = pickInitialSeason(seasonsFound, activeProg);
          if (initialSeason !== undefined) {
            setSelectedSeason(initialSeason);
          }
        });

        await Promise.allSettled([detailsTask, releasesTask]);
      } catch (err) {
        console.warn('Failed loading releases:', err);
      } finally {
        if (active) setLoadingReleases(false);
      }
    }
    load();
    return () => {
      active = false;
      resolveAbortRef.current?.abort();
    };
  }, [provider, mediaId]);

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
        if (selectedQuality === 'imax' && !isReleaseImax(r, isMediaImax)) return false;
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
  }, [watchHistory, getProgress, mediaId, selectedSeason, selectedEpisode]);

  const nextEpisodeTarget = useMemo(() => {
    if (!isSeries || !currentActiveProgress?.completed) return null;
    const lastEp = currentActiveProgress.episode;
    if (lastEp === undefined) return null;
    const lastSeason = currentActiveProgress.season;

    const nextSameSeasonNum = lastEp + 1;
    const sameSeasonReleases = releases.filter(
      (r) =>
        r.episode === nextSameSeasonNum &&
        (lastSeason === undefined
          ? r.season === undefined
          : r.season === lastSeason || r.season === undefined)
    );
    if (sameSeasonReleases.length > 0) {
      return {
        season: lastSeason,
        episode: nextSameSeasonNum,
        releases: sortReleasesByPreference(sameSeasonReleases, preferredQuality, preferredLanguage),
      };
    }

    if (lastSeason !== undefined) {
      const nextSeason = availableSeasons.seasons.find((s) => s > lastSeason);
      if (nextSeason !== undefined) {
        const nextSeasonE1 = releases.filter((r) => r.season === nextSeason && r.episode === 1);
        if (nextSeasonE1.length > 0) {
          return {
            season: nextSeason,
            episode: 1,
            releases: sortReleasesByPreference(nextSeasonE1, preferredQuality, preferredLanguage),
          };
        }
      }
    }

    return null;
  }, [
    isSeries,
    currentActiveProgress,
    releases,
    availableSeasons.seasons,
    preferredQuality,
    preferredLanguage,
  ]);

  const hasWatchProgress =
    currentActiveProgress &&
    currentActiveProgress.positionSeconds > 10 &&
    !currentActiveProgress.completed;
  const isWatched = Boolean(currentActiveProgress?.completed) && !nextEpisodeTarget;

  const isContentOffline = useMemo(() => {
    const seasonFilter = nextEpisodeTarget
      ? nextEpisodeTarget.season
      : hasWatchProgress && currentActiveProgress?.season !== undefined
        ? currentActiveProgress.season
        : typeof selectedSeason === 'number'
          ? selectedSeason
          : undefined;
    const episodeFilter = nextEpisodeTarget
      ? nextEpisodeTarget.episode
      : hasWatchProgress && currentActiveProgress?.episode !== undefined
        ? currentActiveProgress.episode
        : typeof selectedEpisode === 'number'
          ? selectedEpisode
          : undefined;
    return !!findMatchingOfflineDownload(downloads, {
      mediaId,
      title: paramTitle || details?.title,
      mediaType: isSeries ? 'series' : 'movie',
      season: seasonFilter,
      episode: episodeFilter,
    });
  }, [
    downloads,
    mediaId,
    nextEpisodeTarget,
    hasWatchProgress,
    currentActiveProgress,
    selectedSeason,
    selectedEpisode,
    paramTitle,
    details?.title,
    isSeries,
  ]);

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
      if (isReleaseImax(r, isMediaImax)) countImax++;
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
    if (qualityCounts.countImax > 0) {
      opts.push({ id: 'imax', label: `IMAX (${qualityCounts.countImax})` });
    }
    if (qualityCounts.countRemux > 0) opts.push({ id: 'remux', label: `REMUX (${qualityCounts.countRemux})` });
    if (qualityCounts.count4k > 0) opts.push({ id: '4k', label: `4K (${qualityCounts.count4k})` });
    if (qualityCounts.count1080 > 0) opts.push({ id: '1080p', label: `1080p (${qualityCounts.count1080})` });
    if (qualityCounts.count720 > 0) opts.push({ id: '720p', label: `720p (${qualityCounts.count720})` });
    if (qualityCounts.count480 > 0) opts.push({ id: '480p', label: `480p (${qualityCounts.count480})` });
    return opts;
  }, [qualityCounts]);

  const seasonOptions = useMemo(() => {
    const opts: { id: number | 'packs' | 'all'; label: string }[] = availableSeasons.seasons.map(
      (s) => ({ id: s, label: `Season ${s}` })
    );
    if (availableSeasons.hasPacks) opts.push({ id: 'packs', label: 'Complete Packs' });
    opts.push({ id: 'all', label: 'All Seasons' });
    return opts;
  }, [availableSeasons]);

  const preferredPool = useMemo(() => {
    const pool = filteredReleases.length > 0 ? filteredReleases : releases;
    return sortReleasesByPreference(pool, preferredQuality, preferredLanguage);
  }, [filteredReleases, releases, preferredQuality, preferredLanguage]);

  const quickPlayPool = useMemo(() => {
    const raw = selectQuickPlayCandidates(releases, filteredReleases, currentActiveProgress);
    return sortReleasesByPreference(raw, preferredQuality, preferredLanguage);
  }, [releases, filteredReleases, currentActiveProgress, preferredQuality, preferredLanguage]);

  const sortedFilteredReleases = useMemo(
    () => sortReleasesByPreference(filteredReleases, preferredQuality, preferredLanguage),
    [filteredReleases, preferredQuality, preferredLanguage]
  );

  const handleCancelResolve = useCallback(() => {
    resolveAbortRef.current?.abort();
    resolveAbortRef.current = null;
    resolvingLockRef.current = false;
    setResolvingRelease(null);
    setResolveStatusText(null);
  }, []);

  const handlePlayRelease = useCallback(
    async (release: Release) => {
      if (resolvingLockRef.current) return;
      const controller = new AbortController();
      resolveAbortRef.current = controller;
      resolvingLockRef.current = true;
      setResolvingRelease(release.filename);
      setResolveStatusText(`Resolving ${release.quality || 'stream'}...`);
      try {
        const epProgress =
          release.season !== undefined && release.episode !== undefined
            ? getProgress(mediaId, release.season, release.episode)
            : currentActiveProgress;
        const resumeSec =
          paramResumeSeconds && release.episode === currentActiveProgress?.episode
            ? parseInt(paramResumeSeconds, 10)
            : epProgress?.completed
              ? 0
              : epProgress?.positionSeconds || 0;
        const durationSec =
          parseDurationSeconds(details?.duration) || epProgress?.durationSeconds || 0;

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

        const source = await aggregator.resolveWithFallback(candidates, {
          signal: controller.signal,
          onStatus: ({ index, total, release: cand }) => {
            if (!controller.signal.aborted) {
              setResolveStatusText(
                `Checking mirror ${index}/${total} (${cand.quality || 'stream'})...`
              );
            }
          },
        });
        if (controller.signal.aborted) return;

        const chosenRelease = candidates.find((r) => r.filename === source.title) || release;
        const preferredPlayer = useAppStore.getState().preferredPlayer;

        setOptionsModalVisible(false);
        setSelectedEpisode('all');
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
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        Alert.alert('Playback Failed', err.message || 'Could not resolve stream source');
      } finally {
        if (resolveAbortRef.current === controller) {
          resolveAbortRef.current = null;
          resolvingLockRef.current = false;
          setResolvingRelease(null);
          setResolveStatusText(null);
        }
      }
    },
    [
      getProgress,
      mediaId,
      currentActiveProgress,
      paramResumeSeconds,
      details?.duration,
      details?.title,
      details?.posterUrl,
      details?.backdropUrl,
      downloads,
      paramTitle,
      isSeries,
      releases,
      preferredQuality,
      preferredLanguage,
      provider,
      paramPosterUrl,
    ]
  );

  const getSortedReleasesForEpisode = useCallback(
    (epNum: number) => {
      const seasonNum = typeof selectedSeason === 'number' ? selectedSeason : undefined;
      const epReleases = releases.filter(
        (r) =>
          r.episode === epNum &&
          (seasonNum === undefined || r.season === undefined || r.season === seasonNum)
      );
      return sortReleasesByPreference(epReleases, preferredQuality, preferredLanguage);
    },
    [releases, selectedSeason, preferredQuality, preferredLanguage]
  );

  const handlePlayEpisode = useCallback(
    async (epNum: number) => {
      const sorted = getSortedReleasesForEpisode(epNum);
      if (sorted.length > 0) {
        await handlePlayRelease(sorted[0]);
      }
    },
    [getSortedReleasesForEpisode, handlePlayRelease]
  );

  const handleQuickPlay = async () => {
    if (resolvingLockRef.current) return;
    const targetPool = nextEpisodeTarget ? nextEpisodeTarget.releases : quickPlayPool;
    if (targetPool.length === 0 && !isContentOffline) return;

    const controller = new AbortController();
    resolveAbortRef.current = controller;
    resolvingLockRef.current = true;
    setResolvingRelease('quick_play');
    setResolveStatusText(
      nextEpisodeTarget
        ? `Resolving S${nextEpisodeTarget.season ?? 1} E${nextEpisodeTarget.episode}...`
        : 'Resolving best mirror...'
    );
    try {
      const targetProgress = nextEpisodeTarget
        ? getProgress(mediaId, nextEpisodeTarget.season, nextEpisodeTarget.episode)
        : currentActiveProgress;
      const resumeSec = nextEpisodeTarget
        ? targetProgress && !targetProgress.completed
          ? targetProgress.positionSeconds
          : 0
        : paramResumeSeconds
          ? parseInt(paramResumeSeconds, 10)
          : isWatched
            ? 0
            : currentActiveProgress?.positionSeconds || 0;
      const durationSec =
        parseDurationSeconds(details?.duration) || targetProgress?.durationSeconds || 0;

      const seasonFilter = nextEpisodeTarget
        ? nextEpisodeTarget.season
        : hasWatchProgress && currentActiveProgress?.season !== undefined
          ? currentActiveProgress.season
          : typeof selectedSeason === 'number'
            ? selectedSeason
            : undefined;
      const episodeFilter = nextEpisodeTarget
        ? nextEpisodeTarget.episode
        : hasWatchProgress && currentActiveProgress?.episode !== undefined
          ? currentActiveProgress.episode
          : typeof selectedEpisode === 'number'
            ? selectedEpisode
            : undefined;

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

      const source = await aggregator.resolveWithFallback(targetPool, {
        signal: controller.signal,
        onStatus: ({ index, total, release: cand }) => {
          if (!controller.signal.aborted) {
            setResolveStatusText(
              `Checking mirror ${index}/${total} (${cand.quality || 'stream'})...`
            );
          }
        },
      });
      if (controller.signal.aborted) return;

      const chosenRelease =
        targetPool.find((r) => r.filename === source.title) || targetPool[0];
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
        candidates: targetPool,
        allReleases: releases,
        headers: source.headers,
        forceChooser: preferredPlayer === 'chooser' || preferredPlayer === 'ask',
      });
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      Alert.alert('Auto-Play Failed', err.message || 'All mirrors exhausted');
    } finally {
      if (resolveAbortRef.current === controller) {
        resolveAbortRef.current = null;
        resolvingLockRef.current = false;
        setResolvingRelease(null);
        setResolveStatusText(null);
      }
    }
  };

  const getExistingDownloadForRelease = useCallback(
    (rel: Release) =>
      downloads.find((d) => {
        if (d.mediaId !== mediaId) return false;
        if (rel.season !== undefined && rel.episode !== undefined) {
          return d.season === rel.season && d.episode === rel.episode;
        }
        return d.releaseName === (rel.releaseName || rel.filename);
      }),
    [downloads, mediaId]
  );

  const handleInitiateDownload = useCallback(async (rel: Release) => {
    try {
      const space = await downloaderService.getFreeDiskSpace();
      setFreeSpaceBytes(space);
    } catch {
      // Fallback already defaulted
    }
    setOptionsModalVisible(false);
    setPendingDownloadRelease(rel);
    setDownloadModalVisible(true);
  }, []);

  const handleDownloadEpisode = useCallback(
    (epNum: number) => {
      const sorted = getSortedReleasesForEpisode(epNum);
      if (sorted.length > 0) {
        void handleInitiateDownload(sorted[0]);
      }
    },
    [getSortedReleasesForEpisode, handleInitiateDownload]
  );

  const handleOpenEpisodeOptions = useCallback((epNum: number) => {
    setSelectedQuality('all');
    setSelectedEpisode(epNum);
    setOptionsModalVisible(true);
  }, []);

  const handlePlayOfflineItem = useCallback((item: DownloadItem, resumeSec: number) => {
    void downloaderService.playOffline(item, resumeSec);
  }, []);

  const handleOpenLibrary = useCallback(() => {
    router.push('/(tabs)/downloads');
  }, [router]);

  const handleConfirmDownload = async () => {
    if (!pendingDownloadRelease) return;
    const controller = new AbortController();
    resolveAbortRef.current = controller;
    setIsStartingDownload(true);
    try {
      const rel = pendingDownloadRelease;
      const candidates = [
        rel,
        ...releases.filter(
          (r) => r !== rel && r.season === rel.season && r.episode === rel.episode
        ),
      ];
      const source = await aggregator.resolveWithFallback(candidates, {
        signal: controller.signal,
        onStatus: ({ index, total, release: cand }) => {
          if (!controller.signal.aborted) {
            setResolveStatusText(
              `Preparing mirror ${index}/${total} (${cand.quality || 'stream'})...`
            );
          }
        },
      });
      if (controller.signal.aborted) return;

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
        'Saved to Library',
        `"${cleanDisplayTitle(paramTitle || details?.title || rel.filename)}" queued for offline playback.`,
        [
          { text: 'Open Library', onPress: () => router.push('/(tabs)/downloads') },
          { text: 'Keep browsing', style: 'cancel' },
        ]
      );
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      Alert.alert('Download Error', err?.message || 'Could not resolve media link.');
    } finally {
      if (resolveAbortRef.current === controller) {
        resolveAbortRef.current = null;
      }
      setIsStartingDownload(false);
    }
  };

  const poster = details?.posterUrl || paramPosterUrl;
  const backdrop = details?.backdropUrl || poster;
  const displayTitle = cleanDisplayTitle(details?.title || paramTitle);
  const bannerHeight = 206;
  const resumeFraction =
    hasWatchProgress && currentActiveProgress && currentActiveProgress.durationSeconds > 0
      ? Math.min(1, Math.max(0.04, currentActiveProgress.positionSeconds / currentActiveProgress.durationSeconds))
      : 0;

  const dubsText =
    details?.dubs && details.dubs.length > 0
      ? details.dubs.map((d) => d.language || d.label).filter(Boolean).slice(0, 4).join(' · ')
      : null;

  const primaryLabel =
    resolvingRelease === 'quick_play'
      ? 'Resolving...'
      : nextEpisodeTarget
        ? nextEpisodeTarget.season !== undefined
          ? `Next S${nextEpisodeTarget.season} E${nextEpisodeTarget.episode}`
          : `Next Ep ${nextEpisodeTarget.episode}`
        : isWatched
          ? 'Watch again'
          : hasWatchProgress
            ? currentActiveProgress?.episode !== undefined
              ? `Resume S${currentActiveProgress.season ?? 1} E${currentActiveProgress.episode}`
              : `Resume (${formatProgressTime(currentActiveProgress!.positionSeconds)})`
            : isContentOffline
              ? 'Play offline'
              : quickPlayPool.length > 0
                ? `Play ${quickPlayPool[0].quality}`
                : loadingReleases
                  ? 'Finding streams...'
                  : 'No streams';

  const currentSelection = nextEpisodeTarget?.releases[0] || quickPlayPool[0] || preferredPool[0];

  const resolvingBanner =
    resolvingRelease !== null ? (
      <View style={styles.resolvingBanner}>
        <ActivityIndicator size="small" color={THEME.colors.primary} />
        <Text numberOfLines={1} style={styles.resolvingBannerText}>
          {resolveStatusText || 'Resolving playable mirror...'}
        </Text>
        <GlowingCapsule
          size="sm"
          variant="danger"
          icon="close"
          label="Cancel"
          onPress={handleCancelResolve}
        />
      </View>
    ) : null;

  const actionButtons = (
    <View style={styles.actionsWrap}>
      <View style={styles.primaryCtaRow}>
        <View style={styles.primaryBtnWrap}>
          <GlowingCapsule
            variant="primary"
            size="lg"
            hasTVPreferredFocus={isWide}
            icon={
              resolvingRelease === 'quick_play'
                ? undefined
                : nextEpisodeTarget
                  ? 'play-skip-forward'
                  : isWatched
                    ? 'refresh'
                    : hasWatchProgress
                      ? 'play-forward'
                      : 'play'
            }
            label={primaryLabel}
            disabled={(releases.length === 0 && !isContentOffline) || resolvingRelease !== null}
            onPress={handleQuickPlay}
          />
          {resumeFraction > 0 && !nextEpisodeTarget ? (
            <ScaleProgressBar
              progress={resumeFraction}
              height={3}
              fillColor={THEME.colors.primary}
              animated={false}
            />
          ) : null}
        </View>

        <GlowingCapsule
          variant="default"
          size="lg"
          icon="options-outline"
          label="Playback options"
          badge={filteredReleases.length > 0 ? filteredReleases.length : undefined}
          disabled={releases.length === 0}
          onPress={() => {
            setSelectedEpisode('all');
            setOptionsModalVisible(true);
          }}
        />

        {preferredPool.length > 0 && !isSeries ? (
          <GlowingCapsule
            variant="ghost"
            size="lg"
            icon="download-outline"
            label="Save offline"
            onPress={() => handleInitiateDownload(preferredPool[0])}
          />
        ) : null}

        {!Platform.isTV ? (
          <GlowingCapsule
            variant="ghost"
            size="lg"
            icon="film-outline"
            label="Trailer"
            onPress={() => trailerRef.current?.openFullscreen()}
          />
        ) : null}
      </View>
      {resolvingBanner}
    </View>
  );

  const showEpisodeSection = isSeries && seasonOptions.length > 0;
  const virtualizedEpisodes =
    showEpisodeSection && !loadingReleases ? availableEpisodes : [];

  const renderEpisodeRow = useCallback(
    ({ item: ep }: { item: number }) => {
      const seasonNum = typeof selectedSeason === 'number' ? selectedSeason : undefined;
      const epProg = getProgress(mediaId, seasonNum, ep);
      const epReleases = releases.filter(
        (r) =>
          r.episode === ep &&
          (seasonNum === undefined || r.season === undefined || r.season === seasonNum)
      );
      const qualitiesText = Array.from(new Set(epReleases.map((r) => r.quality)))
        .slice(0, 3)
        .join(' · ');
      const offlineItem = findMatchingOfflineDownload(downloads, {
        mediaId,
        title: paramTitle || details?.title,
        mediaType: 'series',
        season: seasonNum,
        episode: ep,
      });
      const activeDownload = downloads.find(
        (d) =>
          d.mediaId === mediaId &&
          d.episode === ep &&
          (seasonNum === undefined || d.season === seasonNum) &&
          (d.status === 'downloading' || d.status === 'queued')
      );

      return (
        <View style={[styles.episodeItemPad, { paddingHorizontal: horizontalPadding }]}>
          <EpisodeRow
            ep={ep}
            seasonNum={seasonNum}
            qualitiesText={qualitiesText}
            sourceCount={epReleases.length}
            isWatched={Boolean(epProg?.completed)}
            resumeSeconds={epProg?.positionSeconds || 0}
            offlineItem={offlineItem}
            activeDownload={activeDownload}
            disabled={resolvingRelease !== null}
            onPlay={handlePlayEpisode}
            onOpenOptions={handleOpenEpisodeOptions}
            onDownload={handleDownloadEpisode}
            onPlayOffline={handlePlayOfflineItem}
            onOpenLibrary={handleOpenLibrary}
          />
        </View>
      );
    },
    [
      selectedSeason,
      getProgress,
      watchHistory,
      mediaId,
      releases,
      downloads,
      paramTitle,
      details?.title,
      horizontalPadding,
      resolvingRelease,
      handlePlayEpisode,
      handleOpenEpisodeOptions,
      handleDownloadEpisode,
      handlePlayOfflineItem,
      handleOpenLibrary,
    ]
  );

  const episodeKeyExtractor = useCallback(
    (ep: number) => `ep_${typeof selectedSeason === 'number' ? selectedSeason : 'all'}_${ep}`,
    [selectedSeason]
  );

  const listHeader = useMemo(
    () => (
      <View>
        {!isWide ? (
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
                    <Stop offset="0%" stopColor={THEME.colors.background} stopOpacity="0" />
                    <Stop offset="100%" stopColor={THEME.colors.background} stopOpacity="1" />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill="url(#detailsFade)" />
              </Svg>
            </View>
          </View>
        ) : null}

        <View
          style={[
            styles.contentBody,
            !isWide && styles.contentBodyPhone,
            { paddingHorizontal: horizontalPadding },
          ]}>
          <View style={isWide ? styles.wideHeroRow : undefined}>
            {isWide ? (
              <View style={styles.widePosterStage}>
                {poster && !artFailed ? (
                  <>
                    <Image
                      source={{ uri: poster }}
                      resizeMode="cover"
                      resizeMethod="resize"
                      fadeDuration={Platform.OS === 'android' ? 0 : undefined}
                      style={[StyleSheet.absoluteFill, { opacity: 0.14 }]}
                      accessible={false}
                      onError={() => setArtFailed(true)}
                    />
                    <View style={styles.ambientScrim} />
                    <Image
                      source={{ uri: poster }}
                      resizeMode="contain"
                      resizeMethod="resize"
                      fadeDuration={Platform.OS === 'android' ? 0 : undefined}
                      style={styles.widePosterImg}
                      accessible={false}
                      onError={() => setArtFailed(true)}
                    />
                  </>
                ) : (
                  <Ionicons name="film-outline" size={48} color={THEME.colors.textMuted} />
                )}
              </View>
            ) : null}

            <View style={isWide ? styles.wideHeroCopy : styles.phoneHeroCopy}>
              <View style={styles.metaHeaderRow}>
                {details?.imdbRating ? (
                  <Text style={styles.metaTextHighlight}>
                    ★ {Number(details.imdbRating).toFixed(1)}
                  </Text>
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

              <FrostHeading
                serif
                size={isWide ? 34 : 26}
                lineHeight={isWide ? 40 : 32}
                numberOfLines={2}>
                {displayTitle}
              </FrostHeading>

              {details?.description ? (
                <Pressable
                  focusable
                  accessibilityRole="button"
                  accessibilityLabel={synopsisExpanded ? 'Collapse overview' : 'Expand overview'}
                  onFocus={() => setSynopsisFocused(true)}
                  onBlur={() => setSynopsisFocused(false)}
                  onPress={() => setSynopsisExpanded((p) => !p)}
                  style={[styles.overviewWrap, synopsisFocused && styles.overviewFocused]}>
                  <Text numberOfLines={synopsisExpanded ? undefined : 3} style={styles.synopsisText}>
                    {details.description}
                  </Text>
                  <Text style={styles.moreLink}>{synopsisExpanded ? 'Less' : 'More overview ›'}</Text>
                </Pressable>
              ) : null}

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
                      <Text style={styles.creditKey}>Audio  </Text>
                      {dubsText}
                    </Text>
                  ) : null}
                </LuminousGlassCard>
              ) : null}

              {actionButtons}
            </View>
          </View>

          {currentSelection ? (
            <LuminousGlassCard tone="tile" style={styles.currentSelectionBar}>
              <View style={styles.currentSelectionText}>
                <Text style={styles.currentSelectionEyebrow}>Current playback source</Text>
                <Text numberOfLines={1} style={styles.currentSelectionTitle}>
                  {(() => {
                    const parsed = parseReleaseTags(
                      currentSelection.releaseName || currentSelection.filename,
                      { audioLanguage: currentSelection.audioLanguage, size: currentSelection.size }
                    );
                    return [
                      currentSelection.quality,
                      parsed.edition,
                      parsed.language || preferredLanguage,
                      currentSelection.size,
                    ]
                      .filter(Boolean)
                      .join(' · ');
                  })()}
                </Text>
              </View>
              <GlowingCapsule
                size="sm"
                variant="ghost"
                label="Change"
                onPress={() => {
                  setSelectedEpisode('all');
                  setOptionsModalVisible(true);
                }}
              />
            </LuminousGlassCard>
          ) : null}

          {showEpisodeSection ? (
            <View style={styles.releasesSection}>
              <View style={styles.seriesTop}>
                <RuledEyebrow label="Seasons & Episodes" style={{ flex: 1 }} />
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

              {loadingReleases ? (
                <View style={styles.loadingWrap}>
                  <ActivityIndicator size="small" color={THEME.colors.primary} />
                  <Text style={styles.loadingText}>Loading episodes...</Text>
                </View>
              ) : null}
            </View>
          ) : loadingReleases ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator size="small" color={THEME.colors.primary} />
              <Text style={styles.loadingText}>Resolving streams & mirrors...</Text>
            </View>
          ) : null}
        </View>
      </View>
    ),
    [
      isWide,
      details,
      paramTitle,
      paramYear,
      poster,
      backdrop,
      screenWidth,
      isFocused,
      horizontalPadding,
      artFailed,
      provider,
      isSeries,
      isContentOffline,
      displayTitle,
      synopsisExpanded,
      synopsisFocused,
      dubsText,
      actionButtons,
      currentSelection,
      preferredLanguage,
      showEpisodeSection,
      selectedSeason,
      availableSeasons.seasons,
      seasonOptions,
      loadingReleases,
    ]
  );

  const listEmpty = useMemo(() => {
    if (!showEpisodeSection || loadingReleases || availableEpisodes.length > 0) return undefined;
    return (
      <View style={[styles.noReleases, { paddingHorizontal: horizontalPadding }]}>
        <Text style={styles.noReleasesText}>
          Select Playback options to browse complete packs and releases.
        </Text>
        <GlowingCapsule
          size="sm"
          label="Open Playback options"
          onPress={() => {
            setSelectedEpisode('all');
            setOptionsModalVisible(true);
          }}
        />
      </View>
    );
  }, [showEpisodeSection, loadingReleases, availableEpisodes.length, horizontalPadding]);

  const releaseKeyExtractor = useCallback(
    (rel: Release, index: number) =>
      `${rel.provider}_${rel.season ?? 'm'}_${rel.episode ?? 'm'}_${rel.filename}_${index}`,
    []
  );

  const renderReleaseCard = useCallback(
    ({ item: rel }: { item: Release }) => {
      const isResolving = resolvingRelease === rel.filename;
      const isDual = /dual|hindi/i.test(rel.filename);
      const existingDownload = getExistingDownloadForRelease(rel);
      const isCurrentPick =
        currentSelection &&
        (currentSelection.filename === rel.filename ||
          (currentSelection.releaseName &&
            currentSelection.releaseName === rel.releaseName));

      return (
        <LuminousGlassCard
          tone="tile"
          glintBorder={Boolean(isCurrentPick)}
          style={styles.releaseCard}>
          <View style={styles.releaseTop}>
            <View style={styles.releaseBadges}>
              {isCurrentPick ? (
                <View style={styles.preferredTag}>
                  <Text style={styles.preferredTagText}>Recommended</Text>
                </View>
              ) : null}
              <QualityBadge quality={rel.quality} isDualAudio={isDual} />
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
            audioLanguage={rel.audioLanguage}
            size={rel.size}
            maxTags={5}
            excludeResolutions
            excludeSize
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
                      setOptionsModalVisible(false);
                      setSelectedEpisode('all');
                      downloaderService.playOffline(
                        existingDownload,
                        epProg?.completed ? 0 : epProg?.positionSeconds || 0
                      );
                    }}
                  />
                ) : existingDownload.status === 'downloading' ? (
                  <LiveDownloadProgressCapsule
                    downloadId={existingDownload.id}
                    fallbackPercent={existingDownload.progressPercent || 0}
                    onPress={() => {
                      setOptionsModalVisible(false);
                      setSelectedEpisode('all');
                      router.push('/(tabs)/downloads');
                    }}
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
      );
    },
    [
      resolvingRelease,
      getExistingDownloadForRelease,
      currentSelection,
      getProgress,
      mediaId,
      currentActiveProgress,
      router,
      handleInitiateDownload,
      handlePlayRelease,
    ]
  );

  return (
    <View style={styles.container}>
      {!isWide ? (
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
      ) : (
        <View
          style={[
            styles.wideTopBar,
            { paddingTop: Math.max(insets.top, 12), paddingHorizontal: horizontalPadding },
          ]}>
          <GlowingCapsule
            size="md"
            icon="arrow-back"
            label="Back"
            onPress={() => router.back()}
            accessibilityLabel="Back"
          />
          <GlowingCapsule
            size="md"
            variant={isFav ? 'active' : 'default'}
            icon={isFav ? 'bookmark' : 'bookmark-outline'}
            label={isFav ? 'In Watchlist' : 'Add to Watchlist'}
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
          />
        </View>
      )}

      <FlatList
        data={virtualizedEpisodes}
        keyExtractor={episodeKeyExtractor}
        renderItem={renderEpisodeRow}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={!isWide}
      />

      <SheetModalShell
        visible={optionsModalVisible}
        onClose={() => {
          setOptionsModalVisible(false);
          setSelectedEpisode('all');
        }}
        maxWidth={680}>
        <View style={styles.sheetHeader}>
          <View style={{ flex: 1 }}>
            <FrostHeading serif size={20} lineHeight={24}>
              Playback options
            </FrostHeading>
            <Text style={styles.sheetSub}>
              {filteredReleases.length} of {releases.length} releases · Preferred {preferredQuality},{' '}
              {preferredLanguage}
            </Text>
          </View>
          {selectedEpisode !== 'all' ? (
            <GlowingCapsule
              size="sm"
              variant="active"
              icon="close"
              label={`Ep ${selectedEpisode}`}
              onPress={() => setSelectedEpisode('all')}
              accessibilityLabel={`Clear Episode ${selectedEpisode} filter`}
            />
          ) : null}
          <GlowingCapsule
            size="sm"
            icon="close"
            hasTVPreferredFocus={isWide}
            onPress={() => {
              setOptionsModalVisible(false);
              setSelectedEpisode('all');
            }}
            accessibilityLabel="Close playback options"
          />
        </View>

        {resolvingBanner}

        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={qualityOptions}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.pillsRow}
          style={{ flexGrow: 0, marginBottom: 10 }}
          renderItem={({ item }) => (
            <GlowingCapsule
              size="sm"
              label={item.label}
              active={selectedQuality === item.id}
              onPress={() => setSelectedQuality(item.id)}
            />
          )}
        />

        <FlatList
          data={sortedFilteredReleases}
          keyExtractor={releaseKeyExtractor}
          renderItem={renderReleaseCard}
          style={styles.optionsScroll}
          contentContainerStyle={styles.releasesList}
          showsVerticalScrollIndicator
          nestedScrollEnabled
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={5}
          ListEmptyComponent={
            <View style={styles.noReleases}>
              <Text style={styles.noReleasesText}>
                No releases match this quality/season filter.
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
          }
        />
      </SheetModalShell>

      <DownloadConfirmModal
        visible={downloadModalVisible}
        onClose={() => {
          if (isStartingDownload) {
            handleCancelResolve();
            setIsStartingDownload(false);
          }
          setDownloadModalVisible(false);
          setPendingDownloadRelease(null);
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
        statusText={resolveStatusText}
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
              `Queued ${count} episodes of Season ${sNum} into Library.`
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
    backgroundColor: THEME.colors.scrimSoft,
  },
  wideTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderSubtle,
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
    paddingTop: 14,
    gap: 14,
  },
  contentBodyPhone: {
    marginTop: -12,
    paddingTop: 0,
  },
  wideHeroRow: {
    flexDirection: 'row-reverse',
    gap: 24,
    alignItems: 'stretch',
  },
  wideHeroCopy: {
    flex: 1.35,
    gap: 10,
    justifyContent: 'center',
  },
  phoneHeroCopy: {
    gap: 10,
  },
  widePosterStage: {
    flex: 0.9,
    minHeight: 270,
    maxHeight: 330,
    backgroundColor: THEME.colors.tile,
    borderRadius: THEME.borderRadius.sm,
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  ambientScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(23, 26, 32, 0.48)',
  },
  widePosterImg: {
    height: '88%',
    aspectRatio: 2 / 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  metaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaTextHighlight: {
    color: THEME.colors.primary,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  metaText: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  offlineBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.xs,
    backgroundColor: THEME.colors.successMuted,
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.3)',
  },
  offlineText: {
    color: THEME.colors.success,
    fontSize: 11,
    fontWeight: '600',
  },
  creditsBox: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  creditLine: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
  },
  creditKey: {
    color: THEME.colors.textMuted,
    fontWeight: '600',
  },
  actionsWrap: {
    gap: 10,
    marginTop: 4,
  },
  primaryCtaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: 10,
  },
  resolvingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  resolvingBannerText: {
    flex: 1,
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  primaryBtnWrap: {
    gap: 6,
  },
  overviewWrap: {
    gap: 4,
    padding: 6,
    marginHorizontal: -6,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  overviewFocused: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surface,
  },
  synopsisText: {
    color: THEME.colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  moreLink: {
    color: THEME.colors.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  currentSelectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    gap: 12,
  },
  currentSelectionText: {
    flex: 1,
    gap: 2,
  },
  currentSelectionEyebrow: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
    fontWeight: '600',
  },
  currentSelectionTitle: {
    color: THEME.colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  releasesSection: {
    gap: 12,
    marginTop: 4,
  },
  pillsRow: {
    gap: 8,
  },
  seriesTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  episodeItemPad: {
    marginBottom: 8,
  },
  episodeRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 58,
    backgroundColor: THEME.colors.tile,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: THEME.colors.borderSubtle,
    overflow: 'hidden',
  },
  episodeRowWrapFocused: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderColor: THEME.colors.primary,
  },
  episodeMainBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  episodeMainBtnFocused: {
    backgroundColor: THEME.colors.surfaceElevated,
  },
  episodeRowActive: {
    borderLeftWidth: 4,
    borderLeftColor: THEME.colors.primary,
  },
  epActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 8,
  },
  epIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(23, 26, 32, 0.5)',
  },
  epIconBtnFocused: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surface,
  },
  epProgressText: {
    color: THEME.colors.primary,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  epBadgeBox: {
    minWidth: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 4,
    backgroundColor: THEME.colors.surface,
  },
  epNumberText: {
    color: THEME.colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  epNumberFocused: {
    color: THEME.colors.primary,
  },
  epInfo: {
    flex: 1,
    gap: 2,
  },
  epTitle: {
    color: THEME.colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  epMeta: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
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
    fontSize: 13.5,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  sheetSub: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
    marginTop: 2,
  },
  optionsScroll: {
    maxHeight: 420,
    flexShrink: 1,
  },
  releasesList: {
    gap: 10,
    paddingBottom: 8,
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
  preferredTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: THEME.colors.primary,
  },
  preferredTagText: {
    color: THEME.colors.background,
    fontSize: 10.5,
    fontWeight: '700',
  },
  epBadgeText: {
    color: THEME.colors.primary,
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  releaseSize: {
    color: THEME.colors.text,
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  releaseFilename: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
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
    fontSize: 12,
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
    fontSize: 13.5,
    textAlign: 'center',
  },
});
