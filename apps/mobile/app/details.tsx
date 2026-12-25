import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AniDiskPlayer } from '@/components/player/AniDiskPlayer';
import { aniDiskServers, type AniDiskServer } from '@cinebox/core/providers/deadtoons/anidisk';
import * as Linking from 'expo-linking';
import { deadToonsWatchUrl } from '@cinebox/core/providers/deadtoons/client';
import { makeLink, sourceKey } from '@cinebox/core/utils/sharing';
import { aggregator } from '@cinebox/core/providers';
import { DownloadItem, MediaDetails, ProviderId, Release } from '@/types';
import {
  DownloadConfirmModal,
  FrostHeading,
  GlowingCapsule,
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
  buildHeroImageCandidates,
  cleanDisplayTitle,
  findMatchingOfflineDownload,
  isDualAudioRelease,
  isSeriesTitle,
  parseDurationSeconds,
  parseReleaseTags,
  pickInitialSeason,
  selectQuickPlayCandidates,
  sortReleasesByPreference,
} from '@/utils';
import { useResponsiveLayout } from '@/utils/responsive';
import {
  CAST_IMAGE_HEADERS,
  CreditPerson,
  downloaderService,
  fetchTitleCredits,
  vlcService,
} from '@/services';

function getReleaseUiKey(rel: Release): string {
  const mirror0 = rel.mirrors[0]?.resolverUrl || '';
  return `${rel.provider}|${rel.season ?? 'm'}|${rel.episode ?? 'm'}|${rel.filename}|${rel.size ?? ''}|${mirror0}`;
}

function isReleaseImax(r: Release): boolean {
  const q = (r.quality || '').toLowerCase();
  const isHighRes =
    r.resolution >= 1080 || q.includes('4k') || q.includes('2160') || q.includes('1080');
  if (!isHighRes) return false;
  const f = `${r.filename || ''} ${r.releaseName || ''} ${r.quality || ''}`.toUpperCase();
  return /\bIMAX\b/.test(f);
}

function formatProgressTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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
        (prov === 'hdhub4u' || prov === 'fourkhdhub' || prov === 'dudefilms' || prov === 'zorotv') &&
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
  onFocus,
  onBlur,
}: {
  downloadId: string;
  fallbackPercent: number;
  onPress: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  const livePercent = useAppStore(
    useCallback((s) => s.downloadProgress[downloadId]?.progressPercent, [downloadId])
  );
  return (
    <GlowingCapsule
      size="sm"
      label={`${livePercent ?? fallbackPercent}%`}
      onPress={onPress}
      onFocus={onFocus}
      onBlur={onBlur}
    />
  );
});

interface EpisodeItemEntry {
  episode: number;
  season?: number;
  fillerType?: 'canon' | 'mixed' | 'filler' | 'anime_canon';
}

interface EpisodeRowProps {
  ep: number;
  seasonNum?: number;
  showSeasonTag?: boolean;
  fillerType?: EpisodeItemEntry['fillerType'];
  hideDownload?: boolean;
  qualitiesText: string;
  sourceCount: number;
  isWatched: boolean;
  resumeSeconds: number;
  offlineItem?: DownloadItem;
  activeDownload?: DownloadItem;
  disabled: boolean;
  onPlay: (ep: number, season?: number) => void;
  onOpenOptions: (ep: number, season?: number) => void;
  onDownload: (ep: number, season?: number) => void;
  onPlayOffline: (item: DownloadItem, resumeSec: number) => void;
  onOpenLibrary: () => void;
}

const EpisodeRow = React.memo(function EpisodeRow({
  ep,
  seasonNum,
  showSeasonTag = false,
  fillerType,
  hideDownload = false,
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
  const epLabel = `E${ep < 10 ? `0${ep}` : ep}`;

  return (
    <View
      style={[
        styles.episodeCard,
        isEpResuming && styles.episodeCardResuming,
        focusedBtn !== null && styles.episodeCardFocused,
      ]}>
      <Pressable
        focusable
        accessibilityRole="button"
        accessibilityLabel={`Play Season ${seasonNum ?? 1} Episode ${ep}`}
        onFocus={() => setFocusedBtn('play')}
        onBlur={() => setFocusedBtn((prev) => (prev === 'play' ? null : prev))}
        onPress={() => onPlay(ep, seasonNum)}
        disabled={disabled}
        style={({ pressed }) => [
          styles.episodeMainBtn,
          focusedBtn === 'play' && styles.episodeMainBtnFocused,
          pressed && { opacity: 0.85 },
        ]}>
        <View
          style={[
            styles.epBadgeBox,
            isEpResuming && styles.epBadgeBoxResuming,
            isWatched && styles.epBadgeBoxWatched,
          ]}>
          <Text
            style={[
              styles.epNumberText,
              isEpResuming && styles.epNumberResuming,
              isWatched && styles.epNumberWatched,
              focusedBtn === 'play' && styles.epNumberFocused,
            ]}>
            {epLabel}
          </Text>
        </View>

        <View style={styles.epInfo}>
          <View style={styles.epTitleRow}>
            <Text style={styles.epTitle} numberOfLines={1}>
              {showSeasonTag && seasonNum !== undefined ? `S${seasonNum} · ` : ''}Episode {ep}
            </Text>
            {isWatched ? (
              <Text style={styles.epStatusWatched}>Watched</Text>
            ) : isEpResuming ? (
              <Text style={styles.epStatusResume}>Resume {formatProgressTime(resumeSeconds)}</Text>
            ) : fillerType === 'filler' ? (
              <Text style={styles.epFillerBadge}>Filler</Text>
            ) : fillerType === 'mixed' ? (
              <Text style={styles.epMixedBadge}>Mixed</Text>
            ) : null}
          </View>
          <Text style={styles.epMeta} numberOfLines={1}>
            {[
              qualitiesText,
              `${sourceCount} stream${sourceCount === 1 ? '' : 's'}`,
              offlineItem ? 'Offline ready' : undefined,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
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
            style={[styles.epCircleBtn, styles.epCircleBtnOffline, focusedBtn === 'dl' && styles.epCircleBtnFocused]}>
            <Ionicons name="checkmark" size={16} color={THEME.colors.success} />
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
            style={[styles.epCircleBtn, focusedBtn === 'dl' && styles.epCircleBtnFocused]}>
            <LiveEpisodeDownloadPct
              downloadId={activeDownload.id}
              isQueued={activeDownload.status === 'queued'}
              fallbackPercent={activeDownload.progressPercent || 0}
            />
          </Pressable>
        ) : !hideDownload ? (
          <Pressable
            focusable
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Download Episode ${ep}`}
            onFocus={() => setFocusedBtn('dl')}
            onBlur={() => setFocusedBtn((prev) => (prev === 'dl' ? null : prev))}
            onPress={() => onDownload(ep, seasonNum)}
            disabled={sourceCount === 0}
            style={({ pressed }) => [
              styles.epCircleBtn,
              focusedBtn === 'dl' && styles.epCircleBtnFocused,
              pressed && { opacity: 0.78 },
            ]}>
            <Ionicons
              name="download-outline"
              size={16}
              color={focusedBtn === 'dl' ? THEME.colors.primary : THEME.colors.textSecondary}
            />
          </Pressable>
        ) : null}

        <Pressable
          focusable
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Episode ${ep} sources and options`}
          onFocus={() => setFocusedBtn('opts')}
          onBlur={() => setFocusedBtn((prev) => (prev === 'opts' ? null : prev))}
          onPress={() => onOpenOptions(ep, seasonNum)}
          style={({ pressed }) => [
            styles.epCircleBtn,
            focusedBtn === 'opts' && styles.epCircleBtnFocused,
            pressed && { opacity: 0.78 },
          ]}>
          <Ionicons
            name="options-outline"
            size={16}
            color={focusedBtn === 'opts' ? THEME.colors.primary : THEME.colors.textSecondary}
          />
        </Pressable>

        <Pressable
          focusable={false}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Play Episode ${ep}`}
          onPress={() => onPlay(ep, seasonNum)}
          disabled={disabled}
          style={({ pressed }) => [
            styles.epPlayCircle,
            pressed && { opacity: 0.85, transform: [{ scale: 0.94 }] },
          ]}>
          <Ionicons name="play" size={14} color="#14161a" />
        </Pressable>
      </View>
    </View>
  );
});

function shareLink(message: string) {
  void Share.share({ message }).catch(() => Alert.alert('Could not share this link'));
}

interface ReleasePrintCardProps {
  onShare: () => void;
  shared: boolean;
  rel: Release;
  isCurrentPick: boolean;
  isResolving: boolean;
  disabled: boolean;
  existingDownload?: DownloadItem;
  onPlay: (rel: Release) => void;
  onDownload: (rel: Release) => void;
  onPlayOffline: (item: DownloadItem, rel: Release) => void;
  onOpenLibrary: () => void;
}

const ReleasePrintCard = React.memo(function ReleasePrintCard({
  onShare, shared,
  rel,
  isCurrentPick,
  isResolving,
  disabled,
  existingDownload,
  onPlay,
  onDownload,
  onPlayOffline,
  onOpenLibrary,
}: ReleasePrintCardProps) {
  const [focusedBtn, setFocusedBtn] = useState<'dl' | 'play' | null>(null);
  const specText = `${rel.releaseName || ''} ${rel.filename}`;
  const isDual = isDualAudioRelease(specText, rel.audioLanguage);
  const parsedRelTags = parseReleaseTags(rel.releaseName || rel.filename, {
    audioLanguage: rel.audioLanguage,
    size: rel.size,
  });
  const printHeadline = [
    parsedRelTags.edition,
    parsedRelTags.isDoVi ? 'Dolby Vision' : parsedRelTags.isHdr10Plus ? 'HDR10+' : parsedRelTags.isHdr ? 'HDR' : undefined,
    parsedRelTags.codec,
    parsedRelTags.audio,
  ]
    .filter(Boolean)
    .join(' · ');
  const rawNote = (rel.releaseName || '')
    .replace(/\b(?:Instant\s*Download|Direct\s*Download|Watch\s*Online)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Deduplicate exact repeated note tokens and avoid blank cards when providers only emit "Watch Online".
  const cardNote = rawNote
    ? rawNote
    : printHeadline
      ? printHeadline
      : `${rel.quality} · Web Stream`;

  return (
    <View
      style={[
        styles.releaseGlassCard,
        isCurrentPick && styles.releaseGlassCardPicked,
        focusedBtn !== null && styles.releaseGlassCardFocused,
      ]}>
      <View style={styles.releaseTop}>
        <View style={styles.releaseBadges}>
          {shared || isCurrentPick ? (
            <View style={styles.preferredTag}>
              <Text style={styles.preferredTagText}>{shared ? 'Shared source' : 'Recommended'}</Text>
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
        maxTags={6}
        excludeResolutions
        excludeSize
      />

      <Text numberOfLines={2} style={styles.releaseFilename}>
        {cardNote}
      </Text>

      <View style={styles.releaseBottom}>
        <Text style={styles.mirrorCount}>
          {rel.mirrors.length} mirror{rel.mirrors.length > 1 ? 's' : ''}
        </Text>

        <View style={styles.releaseActionsRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Share this source" hitSlop={8} onPress={onShare}>
            <Ionicons name="share-social-outline" size={21} color={THEME.colors.text} />
          </Pressable>
          {existingDownload ? (
            existingDownload.status === 'completed' ? (
              <Pressable
                focusable
                accessibilityRole="button"
                onFocus={() => setFocusedBtn('dl')}
                onBlur={() => setFocusedBtn((prev) => (prev === 'dl' ? null : prev))}
                onPress={() => onPlayOffline(existingDownload, rel)}
                style={({ pressed }) => [
                  styles.releaseIconAction,
                  styles.releaseOfflineBadge,
                  focusedBtn === 'dl' && styles.releaseBtnFocused,
                  pressed && { opacity: 0.85 },
                ]}>
                <Ionicons name="checkmark-circle" size={15} color={THEME.colors.success} />
                <Text style={styles.releaseOfflineText}>Offline</Text>
              </Pressable>
            ) : existingDownload.status === 'downloading' ? (
              <LiveDownloadProgressCapsule
                downloadId={existingDownload.id}
                fallbackPercent={existingDownload.progressPercent || 0}
                onFocus={() => setFocusedBtn('dl')}
                onBlur={() => setFocusedBtn((prev) => (prev === 'dl' ? null : prev))}
                onPress={onOpenLibrary}
              />
            ) : (
              <Pressable
                focusable
                accessibilityRole="button"
                onFocus={() => setFocusedBtn('dl')}
                onBlur={() => setFocusedBtn((prev) => (prev === 'dl' ? null : prev))}
                onPress={() => onDownload(rel)}
                style={({ pressed }) => [
                  styles.releaseIconAction,
                  focusedBtn === 'dl' && styles.releaseBtnFocused,
                  pressed && { opacity: 0.85 },
                ]}>
                <Ionicons name="refresh" size={15} color={THEME.colors.text} />
                <Text style={styles.releaseIconText}>Retry</Text>
              </Pressable>
            )
          ) : rel.streamType === 'hls' ? (
            <View style={styles.streamOnlyPill}>
              <Text style={styles.streamOnlyText}>Stream only</Text>
            </View>
          ) : (
            <Pressable
              focusable
              accessibilityRole="button"
              accessibilityLabel={`Save ${rel.filename}`}
              onFocus={() => setFocusedBtn('dl')}
              onBlur={() => setFocusedBtn((prev) => (prev === 'dl' ? null : prev))}
              onPress={() => onDownload(rel)}
              style={({ pressed }) => [
                styles.releaseCircleBtn,
                focusedBtn === 'dl' && styles.releaseBtnFocused,
                pressed && { opacity: 0.85 },
              ]}>
              <Ionicons
                name="download-outline"
                size={16}
                color={focusedBtn === 'dl' ? THEME.colors.primary : THEME.colors.text}
              />
            </Pressable>
          )}

          <Pressable
            focusable
            accessibilityRole="button"
            accessibilityLabel={`Play ${rel.filename}`}
            disabled={disabled}
            onFocus={() => setFocusedBtn('play')}
            onBlur={() => setFocusedBtn((prev) => (prev === 'play' ? null : prev))}
            onPress={() => onPlay(rel)}
            style={({ pressed }) => [
              styles.releasePlayPill,
              focusedBtn === 'play' && styles.releasePlayPillFocused,
              disabled && { opacity: 0.55 },
              pressed && { opacity: 0.85 },
            ]}>
            <Ionicons name={isResolving ? 'hourglass-outline' : 'play'} size={13} color="#14161a" />
            <Text style={styles.releasePlayPillText}>
              {isResolving ? 'Loading' : 'Play'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
});

function DeadToonsOption({ mediaId, episode, season, shared }: { mediaId: string; episode: number; season: number; shared?: string }) {
  const [servers, setServers] = useState<AniDiskServer[]>();
  const [playing, setPlaying] = useState<AniDiskServer>();
  const [url, setUrl] = useState<string | null>();
  useEffect(() => {
    let active = true;
    deadToonsWatchUrl(mediaId, episode).then(link => {
      if (!active) return;
      setUrl(link ?? null);
      if (link) aniDiskServers(link).then(rows => {
        if (active) setServers(rows);
      }).catch(() => { if (active) setServers([]); });
    }).catch(() => { if (active) setUrl(null); });
    return () => { active = false; };
  }, [mediaId, episode]);
  if (url === undefined) return <Text style={styles.sheetSub}>Checking DeadToons…</Text>;
  if (!url) return null;
  return (
    <>
      <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={styles.pillsRow}>
        {!servers && <Text style={styles.sheetSub}>Checking AniDisk servers…</Text>}
        {servers?.map(server => (
          <View key={server.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <GlowingCapsule size="sm" disabled={!server.url} active={shared === server.name.toLowerCase()}
              label={`${shared === server.name.toLowerCase() ? 'Shared' : 'AniDisk'} · ${server.name}${server.url ? '' : ' · Unavailable'}`}
              onPress={() => setPlaying(server)} />
            {server.url && <Pressable accessibilityRole="button" accessibilityLabel={`Share ${server.name}`} hitSlop={6}
              onPress={() => shareLink(makeLink({ provider: 'zorotv', value: mediaId }, undefined,
                { season, episode, source: server.name.toLowerCase() }))}>
              <Ionicons name="share-social-outline" size={20} color={THEME.colors.text} />
            </Pressable>}
          </View>
        ))}
        <GlowingCapsule size="sm" icon="open-outline" label="DeadToons · Open in browser"
          onPress={() => void Linking.openURL(url).catch(() => Alert.alert('Could not open browser'))} />
      </ScrollView>
      {playing?.url && (
        <AniDiskPlayer url={playing.url} name={playing.name} episode={episode} onClose={() => setPlaying(undefined)} />
      )}
    </>
  );
}

export default function DetailsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isFocused = useIsFocused();
  const { width: screenWidth, isWide, isTV, horizontalPadding } = useResponsiveLayout(16);

  const {
    provider,
    id: mediaId,
    title: paramTitle = '',
    year: paramYear,
    posterUrl: paramPosterUrl,
    mediaType: paramMediaType,
    resumeSeconds: paramResumeSeconds,
    sharedSource, sharedSeason, sharedEpisode,
    providerIds: paramProviderIds,
  } = useLocalSearchParams<{
    provider: ProviderId;
    id: string;
    title?: string;
    year?: string;
    posterUrl?: string;
    mediaType?: 'movie' | 'series';
    resumeSeconds?: string;
    sharedSource?: string; sharedSeason?: string; sharedEpisode?: string;
    providerIds?: string;
  }>();

  const isFav = useAppStore((s) =>
    s.favorites.some((f) => f.mediaId === mediaId && (!f.provider || f.provider === provider))
  );
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const watchHistory = useAppStore((s) => s.watchHistory);
  const getProgress = useAppStore((s) => s.getProgress);
  const downloads = useAppStore((s) => s.downloads);
  const preferredQuality = useAppStore((s) => s.preferredQuality);
  const preferredLanguage = useAppStore((s) => s.preferredLanguage);

  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [releases, setReleases] = useState<Release[]>([]);
  const [releaseFailure, setReleaseFailure] = useState(false);
  const [releaseAttempt, setReleaseAttempt] = useState(0);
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
  const [selectedAudio, setSelectedAudio] = useState<'all' | 'sub' | 'dub' | 'hindi'>('all');
  const [hideFiller, setHideFiller] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number | 'packs' | 'all'>('all');
  const [selectedEpisode, setSelectedEpisode] = useState<number | 'all'>('all');
  const [failedPosterUris, setFailedPosterUris] = useState<Record<string, true>>({});
  const heroGradientUid = useId().replace(/[^a-zA-Z0-9_-]/g, '_');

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
    setFailedPosterUris({});
    setSynopsisExpanded(false);
    setOptionsModalVisible(false);

    async function load() {
      if (!provider || !mediaId) {
        if (active) setLoadingReleases(false);
        return;
      }
      setReleaseFailure(false);
      setLoadingReleases(true);
      try {
        const prov = aggregator.getProvider(provider);
        const fallbackMeta = paramsFallbackRef.current;
        const releaseTargets = parseProviderTargets(
          provider,
          mediaId,
          fallbackMeta.paramProviderIds
        );

        const publishDetails = (next: MediaDetails) => {
          if (active) setDetails(next);
        };
        const providerDetails = prov?.details(mediaId, publishDetails);
        const detailsTask = providerDetails
          ? providerDetails.then(
              publishDetails,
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

        const releasesTask =
          provider === 'zorotv'
            ? Promise.resolve().then(async () => {
                await detailsTask;
                if (!active) return;
                setLoadingReleases(false);
              })
            : aggregator
                .getAllReleases(releaseTargets)
                .then((rels) => {
                  if (!active) return;
                  setReleases(rels);
                  const seasonsFound = Array.from(
                    new Set(rels.filter((r) => r.season !== undefined).map((r) => r.season!))
                  ).sort((a, b) => a - b);
                  const activeProg = useAppStore.getState().getProgress(mediaId, undefined, undefined, provider);
                  const initialSeason = pickInitialSeason(seasonsFound, activeProg);
                  if (initialSeason !== undefined) {
                    setSelectedSeason(initialSeason);
                  }
                })
                .catch(() => {
                  if (active) setReleaseFailure(true);
                })
                .finally(() => {
                  if (active) setLoadingReleases(false);
                });

        await Promise.allSettled([detailsTask, releasesTask]);
        if (active && sharedSource) {
          const season = Number(sharedSeason) || 0;
          const episode = Number(sharedEpisode) || 0;
          setSelectedSeason(season || 'all');
          setSelectedEpisode(episode || 'all');
          setOptionsModalVisible(true);
          if (provider === 'zorotv') {
            setLoadingReleases(true);
            const rows = await aggregator.getAllReleases(releaseTargets, season, episode);
            if (active) {
              setReleases(rows);
              setLoadingReleases(false);
            }
          }
        }
      } catch (err) {
        console.warn('Failed loading releases:', err);
        if (active) setLoadingReleases(false);
      }
    }
    load();
    return () => {
      active = false;
      resolveAbortRef.current?.abort();
    };
  }, [provider, mediaId, releaseAttempt, sharedSource, sharedSeason, sharedEpisode]);

  const hasEpisodeReleases = useMemo(
    () => releases.some((r) => r.season !== undefined || r.episode !== undefined),
    [releases]
  );

  // Guard against stale params classifying DS4K / S4K movies as Series before/after details resolve.
  const isSeries = useMemo(() => {
    if (hasEpisodeReleases) return true;
    if (details) return details.mediaType === 'series';
    if (isSeriesTitle(paramTitle)) return true;
    if (/\b(?:ds4k|s4k)\b/i.test(paramTitle || mediaId || '')) return false;
    return paramMediaType === 'series';
  }, [hasEpisodeReleases, details, paramTitle, mediaId, paramMediaType]);

  const isAnime = provider === 'zorotv';

  useEffect(() => {
    if (!isAnime || !details?.seasons?.length) return;
    if (selectedSeason !== 'all') return;
    const nums = details.seasons.map((s) => s.number).sort((a, b) => a - b);
    const activeProg = useAppStore.getState().getProgress(mediaId, undefined, undefined, provider);
    const initial = pickInitialSeason(nums, activeProg) ?? nums[0];
    if (initial !== undefined) setSelectedSeason(initial);
  }, [isAnime, details?.seasons, mediaId, provider, selectedSeason]);

  const availableSeasons = useMemo(() => {
    if (isAnime && details?.seasons?.length) {
      return {
        seasons: details.seasons.map((s) => s.number).sort((a, b) => a - b),
        hasPacks: false,
      };
    }
    const set = new Set<number>();
    let hasPacks = false;
    for (const r of releases) {
      if (r.season !== undefined) set.add(r.season);
      if (r.episode === undefined && /\b(?:pack|complete)\b/i.test(r.filename)) hasPacks = true;
    }
    return { seasons: Array.from(set).sort((a, b) => a - b), hasPacks };
  }, [isAnime, details?.seasons, releases]);

  const activeSeasonHasFiller = useMemo(() => {
    if (!isAnime || !details?.seasons?.length) return false;
    const target =
      typeof selectedSeason === 'number'
        ? details.seasons.find((s) => s.number === selectedSeason)
        : details.seasons[0];
    return Boolean(target?.episodes.some((ep) => ep.fillerType === 'filler'));
  }, [isAnime, details?.seasons, selectedSeason]);

  const availableEpisodeItems = useMemo<EpisodeItemEntry[]>(() => {
    if (isAnime && details?.seasons?.length) {
      const targetSeasons =
        typeof selectedSeason === 'number'
          ? details.seasons.filter((s) => s.number === selectedSeason)
          : details.seasons;
      const list: EpisodeItemEntry[] = [];
      for (const s of targetSeasons) {
        for (const ep of s.episodes) {
          if (hideFiller && ep.fillerType === 'filler') continue;
          list.push({ season: s.number, episode: ep.number, fillerType: ep.fillerType });
        }
      }
      return list;
    }
    if (!isSeries || selectedSeason === 'packs') return [];
    const seen = new Set<string>();
    const list: EpisodeItemEntry[] = [];
    for (const r of releases) {
      if (r.episode === undefined) continue;
      if (typeof selectedSeason === 'number' && r.season !== undefined && r.season !== selectedSeason) {
        continue;
      }
      const sKey = r.season ?? 'none';
      const key = `${sKey}_${r.episode}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ season: r.season, episode: r.episode });
    }
    return list.sort((a, b) => {
      const sa = a.season ?? 0;
      const sb = b.season ?? 0;
      return sa !== sb ? sa - sb : a.episode - b.episode;
    });
  }, [isAnime, details?.seasons, hideFiller, isSeries, releases, selectedSeason]);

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

      if (selectedAudio !== 'all') {
        if (selectedAudio === 'hindi') {
          if (r.audioType !== 'hindi' && r.audioType !== 'dual') return false;
        } else if (r.audioType !== selectedAudio) {
          return false;
        }
      }

      if (selectedQuality !== 'all') {
        const q = (r.quality || '').toLowerCase();
        const f = `${r.filename || ''} ${r.releaseName || ''} ${r.quality || ''}`.toUpperCase();
        if (selectedQuality === 'imax' && !isReleaseImax(r)) return false;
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
    availableSeasons.seasons.length,
    selectedSeason,
    selectedEpisode,
    selectedAudio,
    selectedQuality,
  ]);

  const currentActiveProgress = useMemo(() => {
    const s = typeof selectedSeason === 'number' ? selectedSeason : undefined;
    const ep = typeof selectedEpisode === 'number' ? selectedEpisode : undefined;
    if (s !== undefined && ep !== undefined) return getProgress(mediaId, s, ep, provider);
    return getProgress(mediaId, undefined, undefined, provider);
  }, [watchHistory, getProgress, mediaId, provider, selectedSeason, selectedEpisode]);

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
      if (isReleaseImax(r)) countImax++;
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
  }, [releases]);

  const qualityOptions = useMemo(() => {
    const opts = [{ id: 'all', label: `All (${qualityCounts.total})` }];
    if (qualityCounts.countImax > 0) opts.push({ id: 'imax', label: `IMAX (${qualityCounts.countImax})` });
    if (qualityCounts.countRemux > 0) opts.push({ id: 'remux', label: `REMUX (${qualityCounts.countRemux})` });
    if (qualityCounts.count4k > 0) opts.push({ id: '4k', label: `4K (${qualityCounts.count4k})` });
    if (qualityCounts.count1080 > 0) opts.push({ id: '1080p', label: `1080p (${qualityCounts.count1080})` });
    if (qualityCounts.count720 > 0) opts.push({ id: '720p', label: `720p (${qualityCounts.count720})` });
    if (qualityCounts.count480 > 0) opts.push({ id: '480p', label: `480p (${qualityCounts.count480})` });
    return opts;
  }, [qualityCounts]);

  const animeEpisodeQueue = useMemo(() => {
    if (!isAnime || !details?.seasons?.length) return undefined;
    const queue: { season: number; episode: number }[] = [];
    for (const s of details.seasons) {
      for (const ep of s.episodes) {
        if (hideFiller && ep.fillerType === 'filler') continue;
        queue.push({ season: s.number, episode: ep.number });
      }
    }
    return queue.length > 0 ? queue : undefined;
  }, [isAnime, details?.seasons, hideFiller]);

  const audioOptions = useMemo(() => {
    const scope =
      selectedEpisode !== 'all' ? releases.filter((r) => r.episode === selectedEpisode) : releases;
    const hasSub = scope.some((r) => r.audioType === 'sub');
    const hasDub = scope.some((r) => r.audioType === 'dub');
    const hasHindi = scope.some((r) => r.audioType === 'hindi' || r.audioType === 'dual');
    if (!hasSub && !hasDub && !hasHindi) return [];
    const opts: { id: 'all' | 'sub' | 'dub' | 'hindi'; label: string }[] = [
      { id: 'all', label: 'All Audio' },
    ];
    if (hasSub) opts.push({ id: 'sub', label: 'Sub' });
    if (hasDub) opts.push({ id: 'dub', label: 'Eng Dub' });
    if (hasHindi) opts.push({ id: 'hindi', label: scope.some(r => r.audioLanguage === 'Hindi + Japanese') ? 'Hindi + Japanese' : 'Hindi' });
    return opts;
  }, [releases, selectedEpisode]);

  const seasonOptions = useMemo(() => {
    const metaByNum = new Map((details?.seasons ?? []).map((s) => [s.number, s]));
    const opts: { id: number | 'packs' | 'all'; label: string; posterUrl?: string }[] =
      availableSeasons.seasons.map((s) => {
        const meta = metaByNum.get(s);
        return {
          id: s,
          label: meta?.label || `Season ${s}`,
          posterUrl: meta?.posterUrl,
        };
      });
    if (availableSeasons.hasPacks) opts.push({ id: 'packs', label: 'Complete Packs' });
    if (!isAnime && (availableSeasons.seasons.length > 1 || (availableSeasons.seasons.length === 1 && availableSeasons.hasPacks))) {
      opts.push({ id: 'all', label: 'All Seasons' });
    }
    return opts;
  }, [availableSeasons, details?.seasons, isAnime]);

  const hasArcPosters = useMemo(
    () => Boolean(isAnime && seasonOptions.some((s) => s.posterUrl)),
    [isAnime, seasonOptions]
  );

  const preferredPool = useMemo(() => {
    const pool = filteredReleases.length > 0 ? filteredReleases : releases;
    return sortReleasesByPreference(pool, preferredQuality, preferredLanguage);
  }, [filteredReleases, releases, preferredQuality, preferredLanguage]);

  const quickPlayPool = useMemo(() => {
    const raw = selectQuickPlayCandidates(releases, filteredReleases, currentActiveProgress);
    return sortReleasesByPreference(raw, preferredQuality, preferredLanguage);
  }, [releases, filteredReleases, currentActiveProgress, preferredQuality, preferredLanguage]);

  const sortedFilteredReleases = useMemo(
    () => {
      const rows = sortReleasesByPreference(filteredReleases, preferredQuality, preferredLanguage);
      if (!sharedSource) return rows;
      return rows.sort((a, b) => Number(sourceKey(b) === sharedSource) - Number(sourceKey(a) === sharedSource));
    },
    [filteredReleases, preferredQuality, preferredLanguage, sharedSource]
  );

  const initialCredits = useMemo<CreditPerson[]>(() => {
    const out: CreditPerson[] = [];
    const seen = new Set<string>();
    const pushPerson = (rawName: string, role: CreditPerson['role']) => {
      const name = rawName.trim();
      if (name.length <= 1) return;
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ name, role });
    };
    if (details?.director) {
      for (const d of details.director.split(/[,&]/)) pushPerson(d, 'Director');
    }
    if (details?.stars) {
      for (const s of details.stars.split(',')) pushPerson(s, 'Cast');
    }
    return out;
  }, [details?.director, details?.stars]);

  const [resolvedCredits, setResolvedCredits] = useState<CreditPerson[] | null>(null);
  const [failedCastPhotos, setFailedCastPhotos] = useState<Record<string, true>>({});

  useEffect(() => {
    setResolvedCredits(null);
    setFailedCastPhotos({});
  }, [provider, mediaId]);

  useEffect(() => {
    if (!details) return;
    const initialDirectors = details.director
      ? details.director
          .split(/[,&]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const initialStars = details.stars
      ? details.stars
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const titleForLookup = cleanDisplayTitle(details.title || paramTitle);
    if (!titleForLookup && initialDirectors.length === 0 && initialStars.length === 0) return;

    const controller = new AbortController();
    void fetchTitleCredits(
      {
        imdbId: details.imdbId,
        title: titleForLookup,
        year: paramYear || details.year,
        mediaType: isSeries ? 'series' : 'movie',
        initialStars,
        initialDirectors,
      },
      controller.signal
    ).then((res) => {
      if (!controller.signal.aborted && res.people.length > 0) {
        setResolvedCredits(res.people);
      }
    });
    return () => controller.abort();
  }, [details, paramTitle, paramYear, isSeries]);

  const displayedCredits =
    resolvedCredits && resolvedCredits.length > 0 ? resolvedCredits : initialCredits;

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
      setResolvingRelease(getReleaseUiKey(release));
      setResolveStatusText(`Resolving ${release.quality || 'stream'}...`);
      try {
        const epProgress =
          release.season !== undefined && release.episode !== undefined
            ? getProgress(mediaId, release.season, release.episode, provider)
            : currentActiveProgress;
        const matchesResumedTarget =
          Boolean(paramResumeSeconds) &&
          !epProgress?.completed &&
          release.season === currentActiveProgress?.season &&
          release.episode === currentActiveProgress?.episode;
        const resumeSec = epProgress?.completed
          ? 0
          : matchesResumedTarget
            ? parseInt(paramResumeSeconds!, 10)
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

        const candidates = sharedSource && sourceKey(release) === sharedSource ? [release] : [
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
          subtitles: source.subtitles,
          intro: source.intro,
          outro: source.outro,
          malId: source.malId ?? details?.malId,
          audioType: chosenRelease.audioType,
          episodeQueue: animeEpisodeQueue,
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
      sharedSource,
      getProgress,
      mediaId,
      currentActiveProgress,
      paramResumeSeconds,
      details?.duration,
      details?.title,
      details?.posterUrl,
      details?.backdropUrl,
      details?.malId,
      animeEpisodeQueue,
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
    (epNum: number, seasonOverride?: number) => {
      const seasonNum =
        seasonOverride ?? (typeof selectedSeason === 'number' ? selectedSeason : undefined);
      const epReleases = releases.filter(
        (r) =>
          r.episode === epNum &&
          (seasonNum === undefined || r.season === undefined || r.season === seasonNum)
      );
      return sortReleasesByPreference(epReleases, preferredQuality, preferredLanguage);
    },
    [releases, selectedSeason, preferredQuality, preferredLanguage]
  );

  const fetchZoroEpisodeReleases = useCallback(
    async (epNum: number, seasonOverride?: number): Promise<Release[]> => {
      const sNum =
        seasonOverride ?? (typeof selectedSeason === 'number' ? selectedSeason : 1);
      setLoadingReleases(true);
      try {
        const fetched = await aggregator.getAllReleases(
          [{ provider: 'zorotv', id: mediaId }],
          sNum,
          epNum
        );
        setReleases((prev) => {
          const kept = prev.filter((r) => !(r.season === sNum && r.episode === epNum));
          return [...kept, ...fetched];
        });
        return fetched;
      } catch {
        Alert.alert('Sources unavailable', 'Could not load streams for this episode right now.');
        return [];
      } finally {
        setLoadingReleases(false);
      }
    },
    [mediaId, selectedSeason]
  );

  const handlePlayEpisode = useCallback(
    async (epNum: number, seasonOverride?: number) => {
      let sorted = getSortedReleasesForEpisode(epNum, seasonOverride);
      if (sorted.length === 0 && isAnime) {
        const fetched = await fetchZoroEpisodeReleases(epNum, seasonOverride);
        sorted = sortReleasesByPreference(fetched, preferredQuality, preferredLanguage);
      }
      if (sorted.length > 0) {
        await handlePlayRelease(sorted[0]);
      } else if (isAnime) {
        setSelectedEpisode(epNum);
        setOptionsModalVisible(true);
      }
    },
    [fetchZoroEpisodeReleases, getSortedReleasesForEpisode, handlePlayRelease, isAnime, preferredLanguage, preferredQuality]
  );

  const handleQuickPlay = useCallback(async () => {
    if (resolvingLockRef.current) return;
    let targetPool = nextEpisodeTarget ? nextEpisodeTarget.releases : quickPlayPool;
    if (targetPool.length === 0 && isAnime && !isContentOffline) {
      const epNum =
        typeof selectedEpisode === 'number'
          ? selectedEpisode
          : currentActiveProgress?.episode ?? availableEpisodeItems[0]?.episode ?? 1;
      const sNum =
        typeof selectedSeason === 'number'
          ? selectedSeason
          : currentActiveProgress?.season ?? 1;
      const fetched = await fetchZoroEpisodeReleases(epNum, sNum);
      targetPool = sortReleasesByPreference(fetched, preferredQuality, preferredLanguage);
      if (!targetPool.length && isSeries) {
        setSelectedEpisode(epNum);
        setOptionsModalVisible(true);
      }
    }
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
        const matchesQuickResumeParam =
          Boolean(paramResumeSeconds) &&
          !isWatched &&
          (selectedSeason === 'all' || selectedSeason === currentActiveProgress?.season) &&
          (selectedEpisode === 'all' || selectedEpisode === currentActiveProgress?.episode);
        const resumeSec = nextEpisodeTarget
          ? targetProgress && !targetProgress.completed
            ? targetProgress.positionSeconds
            : 0
          : isWatched
            ? 0
            : matchesQuickResumeParam
              ? parseInt(paramResumeSeconds!, 10)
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
        subtitles: source.subtitles,
        intro: source.intro,
        outro: source.outro,
        malId: source.malId ?? details?.malId,
        audioType: chosenRelease.audioType,
        episodeQueue: animeEpisodeQueue,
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
  }, [
    nextEpisodeTarget,
    quickPlayPool,
    isAnime,
    availableEpisodeItems,
    fetchZoroEpisodeReleases,
    preferredQuality,
    preferredLanguage,
    isContentOffline,
    getProgress,
    mediaId,
    currentActiveProgress,
    paramResumeSeconds,
    isWatched,
    details?.duration,
    details?.title,
    details?.posterUrl,
    details?.backdropUrl,
    details?.malId,
    animeEpisodeQueue,
    hasWatchProgress,
    selectedSeason,
    selectedEpisode,
    downloads,
    paramTitle,
    isSeries,
    provider,
    paramPosterUrl,
    releases,
  ]);

  const getExistingDownloadForRelease = useCallback(
    (rel: Release) =>
      downloads.find((d) => {
        if (d.mediaId !== mediaId) return false;
        if (d.provider && provider && d.provider !== provider) return false;
        if (rel.season !== undefined && rel.episode !== undefined) {
          return d.season === rel.season && d.episode === rel.episode;
        }
        return d.releaseName === (rel.releaseName || rel.filename);
      }),
    [downloads, mediaId, provider]
  );

  const handleInitiateDownload = useCallback(async (rel: Release) => {
    if (rel.streamType === 'hls') {
      Alert.alert(
        'Streaming only',
        'HLS anime streams cannot be saved offline yet. Pick a Hindi/MKV release when available.'
      );
      return;
    }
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
    (epNum: number, seasonOverride?: number) => {
      const sorted = getSortedReleasesForEpisode(epNum, seasonOverride);
      if (sorted.length > 0) {
        void handleInitiateDownload(sorted[0]);
      }
    },
    [getSortedReleasesForEpisode, handleInitiateDownload]
  );

  const handleOpenEpisodeOptions = useCallback((epNum: number, seasonOverride?: number) => {
    setSelectedQuality('all');
    setSelectedAudio('all');
    if (seasonOverride !== undefined) setSelectedSeason(seasonOverride);
    setSelectedEpisode(epNum);
    setOptionsModalVisible(true);
    if (isAnime && getSortedReleasesForEpisode(epNum, seasonOverride).length === 0) {
      void fetchZoroEpisodeReleases(epNum, seasonOverride);
    }
  }, [fetchZoroEpisodeReleases, getSortedReleasesForEpisode, isAnime]);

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

  const heroImageCandidates = useMemo(
    () =>
      buildHeroImageCandidates({
        backdropUrl: details?.backdropUrl,
        posterUrl: details?.posterUrl,
        fallbackPosterUrl: details?.fallbackPosterUrl,
        paramPosterUrl,
        imdbId: details?.imdbId,
      }),
    [
      details?.backdropUrl,
      details?.posterUrl,
      details?.fallbackPosterUrl,
      details?.imdbId,
      paramPosterUrl,
    ]
  );
  const widePosterCandidates = useMemo(
    () =>
      buildHeroImageCandidates({
        backdropUrl: details?.backdropUrl,
        posterUrl: details?.posterUrl,
        fallbackPosterUrl: details?.fallbackPosterUrl,
        paramPosterUrl,
        imdbId: details?.imdbId,
        preferPosterFirst: true,
      }),
    [
      details?.backdropUrl,
      details?.posterUrl,
      details?.fallbackPosterUrl,
      details?.imdbId,
      paramPosterUrl,
    ]
  );
  const activeWidePoster = widePosterCandidates.find((uri) => !failedPosterUris[uri]);
  const poster = activeWidePoster || details?.posterUrl || paramPosterUrl;
  const backdrop = heroImageCandidates[0] || poster;
  const displayTitle = cleanDisplayTitle(details?.title || paramTitle);
  const bannerHeight = details?.backdropUrl
    ? Math.min(340, Math.max(280, Math.round(screenWidth * 0.78)))
    : Math.min(410, Math.max(300, Math.round(screenWidth * 0.96)));
  const resumeFraction =
    hasWatchProgress && currentActiveProgress && currentActiveProgress.durationSeconds > 0
      ? Math.min(1, Math.max(0.04, currentActiveProgress.positionSeconds / currentActiveProgress.durationSeconds))
      : 0;

  const dubsText =
    details?.dubs && details.dubs.length > 0
      ? details.dubs.map((d) => d.language || d.label).filter(Boolean).slice(0, 4).join(' · ')
      : null;

  const playLabel =
    resolvingRelease === 'quick_play'
      ? 'Resolving...'
      : nextEpisodeTarget
        ? nextEpisodeTarget.season !== undefined
          ? `Next S${nextEpisodeTarget.season} E${nextEpisodeTarget.episode}`
          : `Next Ep ${nextEpisodeTarget.episode}`
        : isWatched
          ? 'Watch Again'
          : hasWatchProgress
            ? currentActiveProgress?.episode !== undefined
              ? `Resume S${currentActiveProgress.season ?? 1} E${currentActiveProgress.episode}`
              : `Resume (${formatProgressTime(currentActiveProgress!.positionSeconds)})`
            : isContentOffline
              ? 'Play Offline'
              : quickPlayPool.length > 0
                ? isSeries
                  ? 'Watch Series'
                  : 'Watch Now'
                : loadingReleases
                  ? 'Finding Streams...'
                  : isAnime
                    ? isSeries
                      ? 'Watch Ep 1'
                      : 'Watch Now'
                    : 'No Streams';

  const canRetry = releaseFailure && !loadingReleases && !isContentOffline;
  const primaryLabel = canRetry ? 'Retry Streams' : playLabel;
  const primaryDisabled = (!canRetry && !releases.length && !isContentOffline && !isAnime) || resolvingRelease !== null;
  const onPrimaryPress = canRetry ? () => setReleaseAttempt(attempt => attempt + 1) : handleQuickPlay;

  const currentSelection = nextEpisodeTarget?.releases[0] || quickPlayPool[0] || preferredPool[0];
  const currentSelectionTags = useMemo(() => {
    if (!currentSelection) return null;
    return parseReleaseTags(currentSelection.releaseName || currentSelection.filename, {
      audioLanguage: currentSelection.audioLanguage,
      size: currentSelection.size,
    });
  }, [currentSelection]);

  const resolvingBanner =
    resolvingRelease !== null ? (
      <View style={styles.resolvingBanner}>
        <ActivityIndicator size="small" color={THEME.colors.primary} />
        <Text numberOfLines={1} style={styles.resolvingBannerText}>
          {resolveStatusText || 'Resolving playable mirror...'}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel resolve"
          onPress={handleCancelResolve}
          style={styles.cancelResolvePill}>
          <Ionicons name="close" size={14} color={THEME.colors.error} />
          <Text style={styles.cancelResolveText}>Cancel</Text>
        </Pressable>
      </View>
    ) : null;

  const handlePlayOfflineRelease = useCallback(
    (item: DownloadItem, rel: Release) => {
      const epProg =
        rel.season !== undefined && rel.episode !== undefined
          ? getProgress(mediaId, rel.season, rel.episode)
          : currentActiveProgress;
      setOptionsModalVisible(false);
      setSelectedEpisode('all');
      downloaderService.playOffline(item, epProg?.completed ? 0 : epProg?.positionSeconds || 0);
    },
    [getProgress, mediaId, currentActiveProgress]
  );

  const handleOpenLibraryFromRelease = useCallback(() => {
    setOptionsModalVisible(false);
    setSelectedEpisode('all');
    router.push('/(tabs)/downloads');
  }, [router]);

  const renderReleaseItem = useCallback(
    (rel: Release, idx: number) => {
      const relKey = getReleaseUiKey(rel);
      const isResolving = resolvingRelease === relKey;
      const existingDownload = getExistingDownloadForRelease(rel);
      const isCurrentPick = Boolean(
        currentSelection &&
          (currentSelection === rel ||
            (currentSelection.provider === rel.provider &&
              currentSelection.filename === rel.filename &&
              currentSelection.size === rel.size &&
              currentSelection.mirrors[0]?.resolverUrl === rel.mirrors[0]?.resolverUrl))
      );

      return (
        <ReleasePrintCard
          key={`${rel.provider}_${rel.season ?? 'm'}_${rel.episode ?? 'm'}_${rel.filename}_${idx}`}
          rel={rel}
          shared={!!sharedSource && sourceKey(rel) === sharedSource}
          onShare={() => {
            const target = provider === 'zorotv' ? provider : rel.provider;
            const value = parseProviderTargets(provider, mediaId, paramProviderIds).find(t => t.provider === target)?.id;
            if (value) shareLink(makeLink({ provider: target, value }, rel));
            else Alert.alert('Source page unavailable');
          }}
          isCurrentPick={isCurrentPick}
          isResolving={isResolving}
          disabled={resolvingRelease !== null}
          existingDownload={existingDownload}
          onPlay={handlePlayRelease}
          onDownload={handleInitiateDownload}
          onPlayOffline={handlePlayOfflineRelease}
          onOpenLibrary={handleOpenLibraryFromRelease}
        />
      );
    },
    [
      provider, mediaId, paramProviderIds, sharedSource,
      resolvingRelease,
      getExistingDownloadForRelease,
      currentSelection,
      handlePlayRelease,
      handleInitiateDownload,
      handlePlayOfflineRelease,
      handleOpenLibraryFromRelease,
    ]
  );

  const actionButtons = isWide ? (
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
            disabled={primaryDisabled}
            onPress={onPrimaryPress}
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
  ) : (
    <View style={styles.actionsWrap}>
      <View style={styles.phoneCtaRow}>
        <Pressable
          disabled={primaryDisabled}
          accessibilityRole="button"
          accessibilityLabel={primaryLabel}
          onPress={onPrimaryPress}
          style={({ pressed }) => [
            styles.phonePrimaryPill,
            primaryDisabled && {
              opacity: 0.5,
            },
            pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
          ]}>
          <Ionicons
            name={
              resolvingRelease === 'quick_play'
                ? 'hourglass-outline'
                : nextEpisodeTarget
                  ? 'play-skip-forward'
                  : hasWatchProgress
                    ? 'play-forward'
                    : 'play'
            }
            size={17}
            color="#14161a"
          />
          <Text numberOfLines={1} style={styles.phonePrimaryPillText}>
            {primaryLabel}
          </Text>
        </Pressable>

        {!isTV ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Watch official trailer"
            onPress={() => trailerRef.current?.openFullscreen()}
            style={({ pressed }) => [
              styles.phoneSecondaryPill,
              pressed && { opacity: 0.8, transform: [{ scale: 0.97 }] },
            ]}>
            <Ionicons name="film-outline" size={17} color={THEME.colors.text} />
            <Text style={styles.phoneSecondaryPillText}>Trailer</Text>
          </Pressable>
        ) : null}

        {!isSeries && preferredPool.length > 0 ? (
          <Pressable
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Download movie offline"
            onPress={() => void handleInitiateDownload(preferredPool[0])}
            style={({ pressed }) => [
              styles.phoneCircleCta,
              pressed && { opacity: 0.78, transform: [{ scale: 0.95 }] },
            ]}>
            <Ionicons name="download-outline" size={20} color={THEME.colors.text} />
          </Pressable>
        ) : (
          <Pressable
            hitSlop={4}
            disabled={releases.length === 0}
            accessibilityRole="button"
            accessibilityLabel="Playback options"
            onPress={() => {
              setSelectedEpisode('all');
              setOptionsModalVisible(true);
            }}
            style={({ pressed }) => [
              styles.phoneCircleCta,
              releases.length === 0 && { opacity: 0.45 },
              pressed && { opacity: 0.78, transform: [{ scale: 0.95 }] },
            ]}>
            <Ionicons name="options-outline" size={20} color={THEME.colors.text} />
          </Pressable>
        )}
      </View>

      {resumeFraction > 0 && !nextEpisodeTarget ? (
        <View style={styles.phoneResumeProgressWrap}>
          <ScaleProgressBar
            progress={resumeFraction}
            height={3}
            fillColor={THEME.colors.primary}
            trackColor="rgba(237, 233, 223, 0.16)"
            animated={false}
          />
        </View>
      ) : null}

      {resolvingBanner}
    </View>
  );

  const showEpisodeSection =
    isSeries &&
    (availableSeasons.seasons.length > 0 ||
      availableEpisodeItems.length > 0 ||
      availableSeasons.hasPacks);
  const virtualizedEpisodes = showEpisodeSection && (!loadingReleases || isAnime) ? availableEpisodeItems : [];

  const renderEpisodeRow = useCallback(
    ({ item }: { item: EpisodeItemEntry }) => {
      const seasonNum =
        item.season ?? (typeof selectedSeason === 'number' ? selectedSeason : undefined);
      const epProg = getProgress(mediaId, seasonNum, item.episode);
      const epReleases = releases.filter(
        (r) =>
          r.episode === item.episode &&
          (seasonNum === undefined || r.season === undefined || r.season === seasonNum)
      );
      const qualitiesText = Array.from(
        new Set(
          epReleases.map((r) => r.quality.replace(/\s*(?:FHD|UHD|HD)\b/gi, '').trim())
        )
      )
        .slice(0, 3)
        .join(' · ');
      const offlineItem = findMatchingOfflineDownload(downloads, {
        mediaId,
        title: paramTitle || details?.title,
        mediaType: 'series',
        season: seasonNum,
        episode: item.episode,
      });
      const activeDownload = downloads.find(
        (d) =>
          d.mediaId === mediaId &&
          d.episode === item.episode &&
          (seasonNum === undefined || d.season === seasonNum) &&
          (d.status === 'downloading' || d.status === 'queued')
      );

      return (
        <View style={[styles.episodeItemPad, { paddingHorizontal: horizontalPadding }]}>
          <EpisodeRow
            ep={item.episode}
            seasonNum={seasonNum}
            showSeasonTag={selectedSeason === 'all' && availableSeasons.seasons.length > 1}
            fillerType={item.fillerType}
            hideDownload={isAnime}
            qualitiesText={isAnime && epReleases.length === 0 ? 'Tap to stream' : qualitiesText}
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
      availableSeasons.seasons.length,
      isAnime,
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
    (item: EpisodeItemEntry) => `ep_${item.season ?? 'all'}_${item.episode}`,
    []
  );

  const moviePreviewReleases = useMemo(
    () => (!isSeries ? sortedFilteredReleases.slice(0, 4) : []),
    [isSeries, sortedFilteredReleases]
  );

  const genreChips = useMemo(() => {
    const raw = details?.genres || [];
    return raw.filter((g) => g && g.length <= 18).slice(0, 3);
  }, [details?.genres]);

  const listHeader = useMemo(
    () => (
      <View>
        {!isWide ? (
          <View style={{ position: 'relative' }}>
            <TrailerPlayer
              ref={trailerRef}
              title={displayTitle}
              year={paramYear || details?.year}
              backdropUrl={heroImageCandidates[0]}
              posterUrl={heroImageCandidates[1]}
              fallbackUrls={heroImageCandidates.slice(2)}
              resetKey={mediaId}
              height={bannerHeight}
              width={screenWidth}
              borderRadius={0}
              isActive={isFocused}
              autoPlayInline={false}
              showSoundToggle={false}
              showFullscreenToggle={false}
            />
            <View pointerEvents="none" style={styles.bannerFadeTop}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id={`heroTop_${heroGradientUid}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={THEME.colors.background} stopOpacity="0.62" />
                    <Stop offset="100%" stopColor={THEME.colors.background} stopOpacity="0" />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill={`url(#heroTop_${heroGradientUid})`} />
              </Svg>
            </View>
            <View pointerEvents="none" style={styles.bannerFadeBottom}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id={`heroBot_${heroGradientUid}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={THEME.colors.background} stopOpacity="0" />
                    <Stop offset="65%" stopColor={THEME.colors.background} stopOpacity="0.65" />
                    <Stop offset="100%" stopColor={THEME.colors.background} stopOpacity="1" />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill={`url(#heroBot_${heroGradientUid})`} />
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
                {activeWidePoster ? (
                  <>
                    <Image
                      source={{ uri: activeWidePoster }}
                      resizeMode="cover"
                      resizeMethod="resize"
                      fadeDuration={Platform.OS === 'android' ? 0 : undefined}
                      style={[StyleSheet.absoluteFill, { opacity: 0.16 }]}
                      accessible={false}
                      onError={() =>
                        setFailedPosterUris((prev) =>
                          prev[activeWidePoster] ? prev : { ...prev, [activeWidePoster]: true }
                        )
                      }
                    />
                    <View style={styles.ambientScrim} />
                    <Image
                      source={{ uri: activeWidePoster }}
                      resizeMode="contain"
                      resizeMethod="resize"
                      fadeDuration={Platform.OS === 'android' ? 0 : undefined}
                      style={styles.widePosterImg}
                      accessible={false}
                      onError={() =>
                        setFailedPosterUris((prev) =>
                          prev[activeWidePoster] ? prev : { ...prev, [activeWidePoster]: true }
                        )
                      }
                    />
                  </>
                ) : (
                  <Ionicons name="film-outline" size={48} color={THEME.colors.textMuted} />
                )}
              </View>
            ) : null}

            <View style={isWide ? styles.wideHeroCopy : styles.phoneHeroCopy}>
              <View style={styles.metaPillsRow}>
                {details?.imdbRating ? (
                  <View style={styles.ratingGlassPill}>
                    <Ionicons name="star" size={12} color={THEME.colors.primary} />
                    <Text style={styles.ratingPillText}>
                      {Number(details.imdbRating).toFixed(1)}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.metaGlassPill}>
                  <Text style={styles.metaGlassText}>{isSeries ? 'Series' : 'Movie'}</Text>
                </View>

                {paramYear || details?.year ? (
                  <View style={styles.metaGlassPill}>
                    <Text style={styles.metaGlassText}>{paramYear || details?.year}</Text>
                  </View>
                ) : null}

                {details?.duration ? (
                  <View style={styles.metaGlassPill}>
                    <Text style={styles.metaGlassText}>{details.duration}</Text>
                  </View>
                ) : null}

                {genreChips.map((genre) => (
                  <View key={genre} style={styles.metaGlassPill}>
                    <Text style={styles.metaGlassText}>{genre}</Text>
                  </View>
                ))}

                {isContentOffline ? (
                  <View style={styles.offlineBadge}>
                    <Ionicons name="checkmark-circle" size={12} color={THEME.colors.success} />
                    <Text style={styles.offlineText}>Offline</Text>
                  </View>
                ) : null}
              </View>

              <FrostHeading
                serif
                size={isWide ? 36 : 28}
                lineHeight={isWide ? 42 : 34}
                numberOfLines={2}>
                {displayTitle}
              </FrostHeading>

              {actionButtons}
              {canRetry && <Text style={styles.loadingText}>Couldn’t load streams. Try again.</Text>}

              {currentSelection ? (
                <Pressable
                  focusable
                  accessibilityRole="button"
                  accessibilityLabel="Change playback source"
                  onPress={() => {
                    setSelectedEpisode('all');
                    setOptionsModalVisible(true);
                  }}
                  style={({ pressed }) => [
                    styles.sourceStrip,
                    pressed && { opacity: 0.85 },
                  ]}>
                  <View style={styles.sourceQualityTag}>
                    <Text style={styles.sourceQualityText}>{currentSelection.quality}</Text>
                  </View>
                  <Text numberOfLines={1} style={styles.sourceSummaryText}>
                    {[
                      currentSelectionTags?.edition,
                      currentSelectionTags?.codec,
                      currentSelectionTags?.audio,
                      currentSelectionTags?.language,
                      currentSelection.size,
                      `${releases.length} print${releases.length === 1 ? '' : 's'}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  <View style={styles.sourceChangeAction}>
                    <Text style={styles.sourceChangeText}>Switch</Text>
                    <Ionicons name="chevron-forward" size={14} color={THEME.colors.textSecondary} />
                  </View>
                </Pressable>
              ) : null}

              {details?.description ? (
                <View style={styles.sectionBlock}>
                  <RuledEyebrow label="Synopsis" />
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
                    <Text style={styles.moreLink}>{synopsisExpanded ? 'Less' : 'Read more ›'}</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>

          {displayedCredits.length > 0 || dubsText ? (
            <View style={styles.sectionBlock}>
              <RuledEyebrow label="Cast & Crew" />

              {displayedCredits.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginHorizontal: -horizontalPadding }}
                  contentContainerStyle={[
                    styles.castRow,
                    { paddingHorizontal: horizontalPadding },
                  ]}>
                  {displayedCredits.map((person) => {
                    const photoKey = `${person.role}_${person.name}`;
                    const photoUri = person.photoUrl;
                    const showPhoto = Boolean(photoUri && !failedCastPhotos[photoKey]);
                    return (
                      <View key={photoKey} style={styles.castChipCard}>
                        <View
                          style={[
                            styles.castAvatar,
                            person.role !== 'Cast' && styles.directorAvatarRing,
                          ]}>
                          {showPhoto ? (
                            <Image
                              source={{ uri: photoUri, headers: CAST_IMAGE_HEADERS }}
                              style={styles.castPhoto}
                              resizeMode="cover"
                              resizeMethod="resize"
                              onError={() =>
                                setFailedCastPhotos((prev) =>
                                  prev[photoKey] ? prev : { ...prev, [photoKey]: true }
                                )
                              }
                            />
                          ) : (
                            <Text style={styles.castInitials}>{getInitials(person.name)}</Text>
                          )}
                        </View>
                        <Text numberOfLines={2} style={styles.castName}>
                          {person.name}
                        </Text>
                        {person.role !== 'Cast' ? (
                          <Text numberOfLines={1} style={styles.castRoleBadge}>
                            {person.role}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </ScrollView>
              ) : null}

              {dubsText ? (
                <View style={styles.crewMetaStrip}>
                  <Text numberOfLines={1} style={styles.crewLine}>
                    <Text style={styles.crewKey}>Audio · </Text>
                    {dubsText}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {!isSeries && !loadingReleases && moviePreviewReleases.length > 0 ? (
            <View style={styles.sectionBlock}>
              <RuledEyebrow
                label="Available Prints & Streams"
                actionLabel={
                  sortedFilteredReleases.length > 4
                    ? `All ${sortedFilteredReleases.length}`
                    : 'Filter'
                }
                onActionPress={() => {
                  setSelectedEpisode('all');
                  setOptionsModalVisible(true);
                }}
              />
              <View style={styles.releasesList}>
                {moviePreviewReleases.map((rel, idx) => renderReleaseItem(rel, idx))}
              </View>
            </View>
          ) : null}

          {showEpisodeSection ? (
            <View style={styles.releasesSection}>
              {details?.sequel && (
                <GlowingCapsule
                  label={`Next series · ${details.sequel.title}`}
                  trailingIcon="chevron-forward"
                  onPress={() => router.push({ pathname: '/details', params: {
                    id: details.sequel!.id.value, provider: 'zorotv', title: details.sequel!.title, mediaType: 'series',
                  } })}
                />
              )}
              <View style={styles.seriesTop}>
                <RuledEyebrow label={hasArcPosters ? 'Arcs & Episodes' : 'Seasons & Episodes'} style={{ flex: 1 }} />
                {activeSeasonHasFiller ? (
                  <Pressable
                    focusable
                    accessibilityRole="button"
                    onPress={() => setHideFiller((prev) => !prev)}
                    style={({ pressed }) => [
                      styles.seasonDlPill,
                      hideFiller && styles.seasonPillActive,
                      pressed && { opacity: 0.8 },
                    ]}>
                    <Text style={[styles.seasonDlPillText, hideFiller && styles.seasonPillTextActive]}>
                      {hideFiller ? 'Showing Canon' : 'Hide filler'}
                    </Text>
                  </Pressable>
                ) : !isAnime && availableSeasons.seasons.length > 0 ? (
                  <Pressable
                    focusable
                    accessibilityRole="button"
                    accessibilityLabel={`Download Season ${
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
                    style={({ pressed }) => [
                      styles.seasonDlPill,
                      pressed && { opacity: 0.8 },
                    ]}>
                    <Ionicons
                      name="cloud-download-outline"
                      size={15}
                      color={THEME.colors.primary}
                    />
                    <Text style={styles.seasonDlPillText}>
                      Download S
                      {typeof selectedSeason === 'number'
                        ? selectedSeason
                        : availableSeasons.seasons[0] || 1}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {seasonOptions.length > 0 ? (
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={seasonOptions}
                  keyExtractor={(item) => `s_${item.id}`}
                  style={{ marginHorizontal: -horizontalPadding }}
                  contentContainerStyle={[
                    styles.pillsRow,
                    { paddingHorizontal: horizontalPadding },
                  ]}
                  renderItem={({ item }) => {
                    const active = selectedSeason === item.id;
                    if (hasArcPosters && item.posterUrl) {
                      return (
                        <Pressable
                          focusable
                          accessibilityRole="tab"
                          accessibilityState={{ selected: active }}
                          onPress={() => {
                            setSelectedSeason(item.id);
                            setSelectedEpisode('all');
                          }}
                          style={({ pressed }) => [
                            styles.arcCard,
                            active && styles.arcCardActive,
                            pressed && { opacity: 0.86 },
                          ]}>
                          <Image
                            source={{ uri: item.posterUrl }}
                            style={StyleSheet.absoluteFill}
                            resizeMode="cover"
                          />
                          <View style={styles.arcCardScrim}>
                            <Text numberOfLines={2} style={styles.arcCardTitle}>
                              {item.label}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    }
                    return (
                      <Pressable
                        focusable
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        onPress={() => {
                          setSelectedSeason(item.id);
                          setSelectedEpisode('all');
                        }}
                        style={({ pressed }) => [
                          styles.seasonPill,
                          active && styles.seasonPillActive,
                          pressed && { opacity: 0.8 },
                        ]}>
                        <Text
                          style={[
                            styles.seasonPillText,
                            active && styles.seasonPillTextActive,
                          ]}>
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  }}
                />
              ) : null}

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
      paramYear,
      heroImageCandidates,
      activeWidePoster,
      heroGradientUid,
      mediaId,
      bannerHeight,
      screenWidth,
      isFocused,
      horizontalPadding,
      isSeries,
      genreChips,
      isContentOffline,
      displayTitle,
      actionButtons,
      canRetry,
      currentSelection,
      currentSelectionTags,
      preferredLanguage,
      releases.length,
      synopsisExpanded,
      synopsisFocused,
      displayedCredits,
      failedCastPhotos,
      dubsText,
      loadingReleases,
      moviePreviewReleases,
      sortedFilteredReleases.length,
      renderReleaseItem,
      router,
      showEpisodeSection,
      availableSeasons.seasons,
      selectedSeason,
      seasonOptions,
      isAnime,
      hasArcPosters,
      activeSeasonHasFiller,
      hideFiller,
    ]
  );

  const listEmpty = useMemo(() => {
    if (!showEpisodeSection || loadingReleases || availableEpisodeItems.length > 0) {
      return undefined;
    }
    return (
      <View style={[styles.noReleases, { paddingHorizontal: horizontalPadding }]}>
        <Text style={styles.noReleasesText}>
          No episodes found for this filter. Open Playback options to view all streams.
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
  }, [showEpisodeSection, loadingReleases, availableEpisodeItems.length, horizontalPadding]);

  const releaseKeyExtractor = useCallback(
    (rel: Release, index: number) =>
      `${rel.provider}_${rel.season ?? 'm'}_${rel.episode ?? 'm'}_${rel.filename}_${index}`,
    []
  );

  const renderReleaseCard = useCallback(
    ({ item: rel, index }: { item: Release; index: number }) => renderReleaseItem(rel, index),
    [renderReleaseItem]
  );

  return (
    <View style={styles.container}>
      {!isWide ? (
        <View style={[styles.floatingBar, { top: insets.top + 8, paddingHorizontal: horizontalPadding }]}>
          <Pressable
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => router.back()}
            style={({ pressed }) => [
              styles.floatingCircleBtn,
              pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
            ]}>
            <Ionicons name="arrow-back" size={20} color={THEME.colors.text} />
          </Pressable>

          <View style={styles.floatingRightGroup}>
            <Pressable accessibilityRole="button" accessibilityLabel="Share page" style={styles.floatingCircleBtn}
              onPress={() => shareLink(makeLink({ provider, value: mediaId }))}>
              <Ionicons name="share-social-outline" size={19} color={THEME.colors.text} />
            </Pressable>
            <Pressable
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={isFav ? 'Remove from watchlist' : 'Add to watchlist'}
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
              style={({ pressed }) => [
                styles.floatingCircleBtn,
                isFav && styles.floatingCircleSaved,
                pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
              ]}>
              <Ionicons
                name={isFav ? 'bookmark' : 'bookmark-outline'}
                size={19}
                color={isFav ? THEME.colors.primary : THEME.colors.text}
              />
            </Pressable>

            <Pressable
              hitSlop={6}
              disabled={releases.length === 0}
              accessibilityRole="button"
              accessibilityLabel="All streams and formats"
              onPress={() => {
                setSelectedEpisode('all');
                setOptionsModalVisible(true);
              }}
              style={({ pressed }) => [
                styles.floatingCircleBtn,
                releases.length === 0 && { opacity: 0.45 },
                pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
              ]}>
              <Ionicons name="ellipsis-vertical" size={18} color={THEME.colors.text} />
            </Pressable>
          </View>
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
          <GlowingCapsule icon="share-social-outline" label="Share" onPress={() => shareLink(makeLink({ provider, value: mediaId }))} />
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
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 28, 40) },
        ]}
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

        {sharedSource && !loadingReleases && /^[a-f0-9]{24}$/.test(sharedSource) &&
          (Number(sharedEpisode) || 0) === (typeof selectedEpisode === 'number' ? selectedEpisode : 0) &&
          (Number(sharedSeason) || 0) === (typeof selectedSeason === 'number' ? selectedSeason : 0) &&
          !releases.some(r => sourceKey(r) === sharedSource) && (
            <Text style={styles.sheetSub}>Shared source unavailable. Other sources are listed below.</Text>
          )}
        {optionsModalVisible && isAnime && typeof selectedEpisode === 'number' ? (
          <DeadToonsOption key={mediaId + ':' + selectedEpisode} mediaId={mediaId} episode={selectedEpisode}
            season={typeof selectedSeason === 'number' ? selectedSeason : 1}
            shared={
              selectedEpisode === Number(sharedEpisode) &&
              (!Number(sharedSeason) || Number(sharedSeason) === (typeof selectedSeason === 'number' ? selectedSeason : 1))
                ? sharedSource
                : undefined
            } />
        ) : null}

        {audioOptions.length > 0 ? (
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={audioOptions}
            keyExtractor={(item) => `aud_${item.id}`}
            contentContainerStyle={styles.pillsRow}
            style={{ flexGrow: 0, marginBottom: 8 }}
            renderItem={({ item }) => (
              <GlowingCapsule
                size="sm"
                label={item.label}
                active={selectedAudio === item.id}
                onPress={() => setSelectedAudio(item.id)}
              />
            )}
          />
        ) : null}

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
              {loadingReleases && isAnime ? (
                <>
                  <ActivityIndicator size="small" color={THEME.colors.primary} />
                  <Text style={styles.noReleasesText}>
                    Loading Sub, Eng Dub &amp; Hindi streams...
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.noReleasesText}>
                    {isAnime ? 'No native streams match this selection.' : 'No releases match this quality/season filter.'}
                  </Text>
                  <GlowingCapsule
                    size="sm"
                    label="Reset filters"
                    onPress={() => {
                      setSelectedQuality('all');
                      setSelectedAudio('all');
                      setSelectedSeason('all');
                      setSelectedEpisode('all');
                    }}
                  />
                </>
              )}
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
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  floatingRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  floatingCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(17, 20, 26, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  floatingCircleSaved: {
    backgroundColor: 'rgba(246, 199, 82, 0.2)',
    borderColor: 'rgba(246, 199, 82, 0.45)',
  },
  wideTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
  },
  scrollContent: {
    paddingBottom: 40,
  },
  bannerFadeTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 88,
  },
  bannerFadeBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 132,
  },
  contentBody: {
    paddingTop: 14,
    gap: 18,
  },
  contentBodyPhone: {
    marginTop: -6,
    paddingTop: 0,
  },
  wideHeroRow: {
    flexDirection: 'row-reverse',
    gap: 24,
    alignItems: 'stretch',
  },
  wideHeroCopy: {
    flex: 1.35,
    gap: 12,
    justifyContent: 'center',
  },
  phoneHeroCopy: {
    gap: 12,
  },
  widePosterStage: {
    flex: 0.9,
    minHeight: 290,
    maxHeight: 360,
    backgroundColor: '#13161c',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  ambientScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(23, 26, 32, 0.5)',
  },
  widePosterImg: {
    height: '88%',
    aspectRatio: 2 / 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  metaPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
  },
  ratingGlassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(246, 199, 82, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(246, 199, 82, 0.28)',
  },
  ratingPillText: {
    color: THEME.colors.primary,
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  metaGlassPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  metaGlassText: {
    color: THEME.colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.successMuted,
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.34)',
  },
  offlineText: {
    color: THEME.colors.success,
    fontSize: 12,
    fontWeight: '700',
  },
  actionsWrap: {
    gap: 10,
    marginTop: 2,
  },
  primaryCtaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: 10,
  },
  primaryBtnWrap: {
    gap: 6,
  },
  phoneCtaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  phonePrimaryPill: {
    flex: 1,
    height: 50,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    backgroundColor: THEME.colors.primary,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 6,
  },
  phonePrimaryPillText: {
    color: '#14161a',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  phoneSecondaryPill: {
    height: 50,
    borderRadius: 25,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  phoneSecondaryPillText: {
    color: THEME.colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  phoneCircleCta: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  phoneResumeProgressWrap: {
    paddingHorizontal: 6,
  },
  resolvingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  resolvingBannerText: {
    flex: 1,
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  cancelResolvePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.errorMuted,
  },
  cancelResolveText: {
    color: THEME.colors.error,
    fontSize: 12,
    fontWeight: '700',
  },
  sourceStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.055)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  sourceQualityTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(246, 199, 82, 0.15)',
  },
  sourceQualityText: {
    color: THEME.colors.primary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  sourceSummaryText: {
    flex: 1,
    color: THEME.colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  sourceChangeAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sourceChangeText: {
    color: THEME.colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  sectionBlock: {
    gap: 10,
  },
  overviewWrap: {
    gap: 4,
    padding: 4,
    marginHorizontal: -4,
    borderRadius: 10,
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
    lineHeight: 21,
  },
  moreLink: {
    color: THEME.colors.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  castRow: {
    gap: 12,
    paddingVertical: 2,
  },
  castChipCard: {
    width: 78,
    alignItems: 'center',
    gap: 6,
  },
  castAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.075)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  directorAvatarRing: {
    borderWidth: 1.5,
    borderColor: 'rgba(246, 199, 82, 0.65)',
  },
  castPhoto: {
    width: '100%',
    height: '100%',
  },
  castInitials: {
    color: THEME.colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  castName: {
    color: THEME.colors.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 15,
  },
  castRoleBadge: {
    color: THEME.colors.primary,
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
  },
  crewMetaStrip: {
    gap: 4,
    paddingTop: 2,
  },
  crewLine: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
  },
  crewKey: {
    color: THEME.colors.textMuted,
    fontWeight: '600',
  },
  releasesSection: {
    gap: 12,
    marginTop: 2,
    marginBottom: 14,
  },
  seriesTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  seasonDlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(246, 199, 82, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(246, 199, 82, 0.34)',
  },
  seasonDlPillText: {
    color: THEME.colors.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  pillsRow: {
    gap: 8,
  },
  seasonPill: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  seasonPillActive: {
    backgroundColor: THEME.colors.primary,
    borderColor: THEME.colors.primary,
  },
  seasonPillText: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  seasonPillTextActive: {
    color: '#14161a',
    fontWeight: '700',
  },
  episodeItemPad: {
    marginBottom: 10,
  },
  episodeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 68,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    overflow: 'hidden',
  },
  episodeCardResuming: {
    borderColor: 'rgba(246, 199, 82, 0.36)',
    backgroundColor: 'rgba(246, 199, 82, 0.06)',
  },
  episodeCardFocused: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 2,
    borderColor: THEME.colors.primary,
  },
  episodeMainBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  episodeMainBtnFocused: {
    backgroundColor: THEME.colors.surfaceElevated,
  },
  epBadgeBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
  },
  epBadgeBoxResuming: {
    backgroundColor: 'rgba(246, 199, 82, 0.16)',
  },
  epBadgeBoxWatched: {
    backgroundColor: THEME.colors.successMuted,
  },
  epNumberText: {
    color: THEME.colors.text,
    fontSize: 13.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  epNumberResuming: {
    color: THEME.colors.primary,
  },
  epNumberWatched: {
    color: THEME.colors.success,
  },
  epNumberFocused: {
    color: THEME.colors.primary,
  },
  epInfo: {
    flex: 1,
    gap: 3,
  },
  epTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  epTitle: {
    color: THEME.colors.text,
    fontSize: 15,
    fontWeight: '600',
    flexShrink: 1,
  },
  epStatusWatched: {
    color: THEME.colors.success,
    fontSize: 11.5,
    fontWeight: '700',
  },
  epStatusResume: {
    color: THEME.colors.primary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  epMeta: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
  },
  epActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingRight: 10,
  },
  epCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  epCircleBtnOffline: {
    backgroundColor: THEME.colors.successMuted,
    borderColor: 'rgba(63, 192, 122, 0.35)',
  },
  epCircleBtnFocused: {
    borderWidth: 2,
    borderColor: THEME.colors.primary,
  },
  epPlayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.primary,
  },
  epProgressText: {
    color: THEME.colors.primary,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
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
  releaseGlassCard: {
    padding: 14,
    gap: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.045)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  releaseGlassCardPicked: {
    borderColor: 'rgba(246, 199, 82, 0.4)',
    backgroundColor: 'rgba(246, 199, 82, 0.05)',
  },
  releaseGlassCardFocused: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 2,
    borderColor: THEME.colors.primary,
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
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.primary,
  },
  preferredTagText: {
    color: '#14161a',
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
    fontSize: 12.5,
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
  releaseCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  releaseIconAction: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  releaseIconText: {
    color: THEME.colors.text,
    fontSize: 12.5,
    fontWeight: '600',
  },
  releaseOfflineBadge: {
    backgroundColor: THEME.colors.successMuted,
  },
  releaseOfflineText: {
    color: THEME.colors.success,
    fontSize: 12.5,
    fontWeight: '700',
  },
  releasePlayPill: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.colors.primary,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  releasePlayPillFocused: {
    backgroundColor: '#ffe082',
    borderWidth: 2.5,
    borderColor: '#ffffff',
    transform: [{ scale: 1.07 }],
  },
  releaseBtnFocused: {
    backgroundColor: THEME.colors.surface,
    borderWidth: 2,
    borderColor: THEME.colors.primary,
    transform: [{ scale: 1.07 }],
  },
  releasePlayPillText: {
    color: '#14161a',
    fontSize: 13,
    fontWeight: '700',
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
  arcCard: {
    width: 108,
    height: 152,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'flex-end',
  },
  arcCardActive: {
    borderColor: THEME.colors.primary,
  },
  arcCardScrim: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    backgroundColor: 'rgba(10,12,18,0.78)',
  },
  arcCardTitle: {
    color: THEME.colors.text,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 14,
  },
  epFillerBadge: {
    color: '#fbbf24',
    fontSize: 11,
    fontWeight: '700',
  },
  epMixedBadge: {
    color: '#60a5fa',
    fontSize: 11,
    fontWeight: '700',
  },
  streamOnlyPill: {
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  streamOnlyText: {
    color: THEME.colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
});
