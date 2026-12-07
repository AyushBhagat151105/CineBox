import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ProviderId, Release } from '@/types';
import { THEME } from '@/constants/theme';
import { cleanDisplayTitle } from '@/utils';
import { downloaderService, formatBytes } from '@/services/downloader';
import {
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  RuledEyebrow,
  SheetModalShell,
} from './ui';

export interface SeasonEdition {
  key: string;
  quality: string;
  printType: string;
  sampleFilename: string;
  sizePerEpisode?: string;
  totalEstimatedSize?: string;
  totalEpisodes: number;
  episodes: Array<{ episodeNumber: number; release: Release }>;
  isDualAudio: boolean;
  tags: string[];
}

export function extractSeasonEditions(releases: Release[], seasonNumber: number): SeasonEdition[] {
  const targetReleases = releases.filter(
    (r) => (r.season === seasonNumber || r.season === undefined) && r.episode !== undefined
  );

  const map = new Map<
    string,
    {
      key: string;
      quality: string;
      printType: string;
      sampleFilename: string;
      episodesMap: Map<number, Release>;
      isDualAudio: boolean;
      sampleRelease: Release;
      tags: string[];
    }
  >();

  for (const r of targetReleases) {
    const f = (r.filename || '').toUpperCase();
    const is1080p = f.includes('1080P');
    const is720p = f.includes('720P');
    const is480p = f.includes('480P');
    const is4K =
      !is1080p &&
      !is720p &&
      !is480p &&
      (f.includes('2160P') || f.includes('4K') || f.includes('UHD') || r.quality === '4K');

    const isRemux = /\bREMUX\b/i.test(f);
    const isHdr = /\b(HDR10\+|HDR10|HDR|DOVI|DV|DOLBY[\s._-]?VISION)\b/i.test(f);
    const isHevc = f.includes('HEVC') || f.includes('X265') || f.includes('10BIT');
    const isDual = /dual|hindi|multi/i.test(r.filename);

    const qualityLabel = is4K
      ? '4K UHD'
      : is1080p
        ? '1080p FHD'
        : is720p
          ? '720p HD'
          : is480p
            ? '480p SD'
            : r.quality || '1080p';
    const printType = isRemux
      ? 'REMUX'
      : isHdr
        ? 'HDR / DV'
        : isHevc
          ? '10-Bit HEVC'
          : 'WEB-DL x264';

    const tags: string[] = [];
    if (isDual) tags.push('Dual Audio (Hindi + Eng)');
    if (f.includes('ATMOS')) tags.push('Dolby Atmos');
    if (f.includes('DD5.1') || f.includes('DD+')) tags.push('5.1 Surround');
    if (f.includes('ESUB') || f.includes('ESUBS')) tags.push('English Subs');
    if (isHdr) tags.push('HDR10 / DV');
    if (isHevc) tags.push('10-Bit HEVC');

    const cleanSignature = (r.filename || '')
      .replace(/S0?\d+\s*E0?\d+/gi, '')
      .replace(/·\s*E\d+/gi, '')
      .replace(/\bE0?\d+\b/gi, '')
      .replace(/\[.*?E\d+.*?\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    const key = `${qualityLabel}_${printType}_${isDual ? 'dual' : 'orig'}_${cleanSignature.slice(0, 35)}`;

    if (!map.has(key)) {
      map.set(key, {
        key,
        quality: qualityLabel,
        printType,
        sampleFilename: r.filename,
        episodesMap: new Map(),
        isDualAudio: isDual,
        sampleRelease: r,
        tags,
      });
    }
    map.get(key)!.episodesMap.set(r.episode!, r);
  }

  return Array.from(map.values()).map((ed) => {
    const eps = Array.from(ed.episodesMap.entries())
      .map(([epNum, rel]) => ({ episodeNumber: epNum, release: rel }))
      .sort((a, b) => a.episodeNumber - b.episodeNumber);

    const count = eps.length;
    let totalEstimatedSize = '';
    if (ed.sampleRelease.sizeBytes && ed.sampleRelease.sizeBytes > 0) {
      totalEstimatedSize = formatBytes(ed.sampleRelease.sizeBytes * count);
    } else if (ed.sampleRelease.size) {
      const match = ed.sampleRelease.size.match(/([\d.]+)\s*(GB|MB|KB)/i);
      if (match) {
        const val = parseFloat(match[1]);
        const unit = match[2].toUpperCase();
        const total = val * count;
        totalEstimatedSize =
          unit === 'MB' && total >= 1024
            ? `~${(total / 1024).toFixed(1)} GB`
            : `~${total.toFixed(1)} ${unit}`;
      }
    }

    return {
      key: ed.key,
      quality: ed.quality,
      printType: ed.printType,
      sampleFilename: ed.sampleFilename,
      sizePerEpisode: ed.sampleRelease.size,
      totalEstimatedSize,
      totalEpisodes: count,
      episodes: eps,
      isDualAudio: ed.isDualAudio,
      tags: ed.tags,
    };
  });
}

export interface SeasonDownloadModalProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  provider: ProviderId;
  mediaId: string;
  posterUrl?: string;
  availableSeasons: number[];
  initialSeason?: number;
  releases: Release[];
  onSeasonQueued?: (seasonNum: number, count: number) => void;
}

export const SeasonDownloadModal: React.FC<SeasonDownloadModalProps> = ({
  visible,
  onClose,
  title,
  provider,
  mediaId,
  posterUrl,
  availableSeasons,
  initialSeason,
  releases,
  onSeasonQueued,
}) => {
  const { height: screenHeight } = useWindowDimensions();
  const [selectedSeason, setSelectedSeason] = useState<number>(
    initialSeason || availableSeasons[0] || 1
  );
  const [isEnqueuing, setIsEnqueuing] = useState(false);

  React.useEffect(() => {
    if (!visible) return;
    if (initialSeason !== undefined) {
      setSelectedSeason(initialSeason);
    } else if (availableSeasons.length > 0) {
      setSelectedSeason((prev) =>
        availableSeasons.includes(prev) ? prev : availableSeasons[0]
      );
    }
  }, [visible, initialSeason, availableSeasons]);

  const editions = useMemo(
    () => extractSeasonEditions(releases, selectedSeason),
    [releases, selectedSeason]
  );

  if (!visible) return null;

  const handleQueueEdition = async (edition: SeasonEdition) => {
    if (isEnqueuing) return;
    setIsEnqueuing(true);
    try {
      const queuedCount = await downloaderService.enqueueSeason({
        mediaId,
        title,
        provider,
        seasonNumber: selectedSeason,
        episodes: edition.episodes.map((e) => ({
          episodeNumber: e.episodeNumber,
          release: e.release,
        })),
        posterUrl,
      });

      onClose();
      if (onSeasonQueued) {
        onSeasonQueued(selectedSeason, queuedCount);
      } else {
        Alert.alert(
          'Season Queued',
          `Added ${queuedCount} episodes of Season ${selectedSeason} to the download queue.`
        );
      }
    } catch (err: any) {
      Alert.alert('Queue Error', err?.message || 'Could not queue season downloads');
    } finally {
      setIsEnqueuing(false);
    }
  };

  return (
    <SheetModalShell visible={visible} onClose={onClose} dismissible={!isEnqueuing} maxWidth={520}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <FrostHeading size={19} lineHeight={24} numberOfLines={1}>
            {`Save Season ${selectedSeason}`}
          </FrostHeading>
          <Text numberOfLines={1} style={styles.headerSub}>
            {cleanDisplayTitle(title)} · Sequential background queue
          </Text>
        </View>
        <GlowingCapsule
          size="sm"
          icon="close"
          hasTVPreferredFocus
          disabled={isEnqueuing}
          onPress={onClose}
          accessibilityLabel="Close"
        />
      </View>

      {availableSeasons.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.seasonTabs}>
          {availableSeasons.map((s) => (
            <GlowingCapsule
              key={s}
              size="sm"
              label={`Season ${s}`}
              active={selectedSeason === s}
              onPress={() => setSelectedSeason(s)}
            />
          ))}
        </ScrollView>
      ) : null}

      <RuledEyebrow label="Select print edition" style={styles.eyebrowGap} />

      <ScrollView
        style={{ maxHeight: screenHeight * 0.54 }}
        contentContainerStyle={styles.editionsList}
        showsVerticalScrollIndicator={false}>
        {isEnqueuing ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={THEME.colors.headingBlue} />
            <Text style={styles.loadingText}>Queueing episodes into Library...</Text>
          </View>
        ) : editions.length > 0 ? (
          editions.map((ed) => (
            <LuminousGlassCard key={ed.key} tone="tile" style={styles.editionCard}>
              <View style={styles.editionTop}>
                <View style={styles.badgeGroup}>
                  <View style={styles.pill}>
                    <Text style={styles.pillHighlight}>{ed.quality}</Text>
                  </View>
                  <View style={styles.pill}>
                    <Text style={styles.pillText}>{ed.printType}</Text>
                  </View>
                </View>

                <Text style={styles.epCount}>
                  {ed.totalEpisodes} {ed.totalEpisodes === 1 ? 'Episode' : 'Episodes'}
                </Text>
              </View>

              {ed.tags.length > 0 ? (
                <Text numberOfLines={1} style={styles.tagsLine}>
                  {ed.tags.slice(0, 3).join(' · ')}
                </Text>
              ) : null}

              <Text numberOfLines={2} style={styles.filename}>
                {ed.sampleFilename}
              </Text>

              <View style={styles.editionFooter}>
                <View>
                  {ed.sizePerEpisode ? (
                    <Text style={styles.sizeSub}>~{ed.sizePerEpisode} / ep</Text>
                  ) : null}
                  {ed.totalEstimatedSize ? (
                    <Text style={styles.sizeTotal}>Total {ed.totalEstimatedSize}</Text>
                  ) : null}
                </View>

                <GlowingCapsule
                  variant="primary"
                  size="md"
                  icon="download-outline"
                  label={`Queue ${ed.totalEpisodes} Eps`}
                  onPress={() => handleQueueEdition(ed)}
                />
              </View>
            </LuminousGlassCard>
          ))
        ) : (
          <View style={styles.loadingWrap}>
            <Ionicons name="alert-circle-outline" size={32} color={THEME.colors.textMuted} />
            <Text style={styles.loadingText}>
              No episode prints found for Season {selectedSeason}.
            </Text>
          </View>
        )}
      </ScrollView>
    </SheetModalShell>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  headerLeft: {
    flex: 1,
    gap: 2,
  },
  headerSub: {
    color: THEME.colors.textMuted,
    fontSize: 12,
  },
  seasonTabs: {
    gap: 8,
    marginBottom: 12,
  },
  eyebrowGap: {
    marginBottom: 10,
  },
  editionsList: {
    gap: 10,
    paddingBottom: 6,
  },
  editionCard: {
    padding: 13,
    gap: 7,
  },
  editionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgeGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
  },
  pillHighlight: {
    color: THEME.colors.headingLight,
    fontSize: 11,
    fontWeight: '600',
  },
  pillText: {
    color: THEME.colors.textSecondary,
    fontSize: 11,
    fontWeight: '500',
  },
  epCount: {
    color: THEME.colors.success,
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  tagsLine: {
    color: THEME.colors.headingBlue,
    fontSize: 11.5,
  },
  filename: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
    lineHeight: 16,
  },
  editionFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  sizeSub: {
    color: THEME.colors.textMuted,
    fontSize: 11,
  },
  sizeTotal: {
    color: THEME.colors.headingLight,
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  loadingWrap: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
});
