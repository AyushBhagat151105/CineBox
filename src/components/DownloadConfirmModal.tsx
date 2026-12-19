import React from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';
import { formatBytes } from '@/services/downloader';
import {
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  ScaleProgressBar,
  SheetModalShell,
} from './ui';

export interface DownloadConfirmModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  releaseName: string;
  quality?: string;
  sizeFormatted?: string;
  sizeBytes?: number;
  season?: number;
  episode?: number;
  posterUrl?: string;
  freeSpaceBytes?: number;
  isStarting?: boolean;
  statusText?: string | null;
}

export const DownloadConfirmModal: React.FC<DownloadConfirmModalProps> = ({
  visible,
  onClose,
  onConfirm,
  title,
  releaseName,
  quality = '1080p',
  sizeFormatted,
  sizeBytes = 0,
  season,
  episode,
  posterUrl,
  freeSpaceBytes = 10 * 1024 * 1024 * 1024,
  isStarting = false,
  statusText,
}) => {
  if (!visible) return null;

  const hasKnownSize = sizeBytes > 0;
  const hasEnoughSpace = hasKnownSize ? freeSpaceBytes > sizeBytes : true;
  const freeSpaceText = formatBytes(freeSpaceBytes);
  const displaySize = sizeFormatted || (hasKnownSize ? formatBytes(sizeBytes) : 'Unknown size');
  const spaceRemainingAfter =
    hasKnownSize && freeSpaceBytes > sizeBytes ? formatBytes(freeSpaceBytes - sizeBytes) : null;
  const usageFraction =
    hasKnownSize && freeSpaceBytes > 0
      ? Math.min(1, Math.max(0.06, sizeBytes / freeSpaceBytes))
      : 0;

  return (
    <SheetModalShell visible={visible} onClose={onClose}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <FrostHeading size={19} lineHeight={24}>
            Save to Library
          </FrostHeading>
          <Text style={styles.headerSub}>Offline print storage verification</Text>
        </View>
        <GlowingCapsule
          size="sm"
          icon="close"
          onPress={onClose}
          accessibilityLabel="Close"
        />
      </View>

      <View style={styles.mediaRow}>
        {posterUrl ? (
          <Image source={{ uri: posterUrl }} style={styles.poster} resizeMode="cover" />
        ) : (
          <View style={[styles.poster, styles.posterFallback]}>
            <Ionicons name="film-outline" size={22} color={THEME.colors.textMuted} />
          </View>
        )}

        <View style={styles.mediaInfo}>
          <Text numberOfLines={2} style={styles.mediaTitle}>
            {title}
          </Text>
          <View style={styles.pillsRow}>
            {season !== undefined && episode !== undefined ? (
              <View style={styles.pill}>
                <Text style={styles.pillText}>
                  S{season} E{episode}
                </Text>
              </View>
            ) : null}
            <View style={styles.pill}>
              <Text style={[styles.pillText, { color: THEME.colors.headingLight }]}>
                {quality.toUpperCase()}
              </Text>
            </View>
            <View style={styles.pill}>
              <Text style={[styles.pillText, { color: THEME.colors.success }]}>{displaySize}</Text>
            </View>
          </View>
          <Text numberOfLines={1} style={styles.filenameText}>
            {releaseName}
          </Text>
        </View>
      </View>

      <LuminousGlassCard tone="tile" style={styles.storageBox}>
        <View style={styles.storageTop}>
          <Text style={styles.storageLabel}>Device storage</Text>
          <Text style={styles.storageFree}>{freeSpaceText} free</Text>
        </View>
        {hasKnownSize ? (
          <>
            <ScaleProgressBar
              progress={usageFraction}
              height={4}
              fillColor={hasEnoughSpace ? THEME.colors.buttonGlow : THEME.colors.error}
            />
            <Text style={styles.storageAfter}>
              {spaceRemainingAfter ? (
                <>
                  Remaining after download:{' '}
                  <Text style={styles.storageAfterBold}>{spaceRemainingAfter}</Text>
                </>
              ) : (
                'Not enough free space for this file.'
              )}
            </Text>
          </>
        ) : (
          <Text style={styles.storageAfter}>
            File size not listed yet. Confirm free space before downloading.
          </Text>
        )}
        {!hasEnoughSpace ? (
          <Text style={styles.warningText}>Insufficient free storage to complete this save.</Text>
        ) : null}
      </LuminousGlassCard>

      <View style={styles.actionsRow}>
        <GlowingCapsule
          variant="ghost"
          size="lg"
          label="Cancel"
          onPress={onClose}
          style={{ flex: 1 }}
        />
        <GlowingCapsule
          variant="primary"
          size="lg"
          hasTVPreferredFocus
          icon={isStarting ? undefined : 'download-outline'}
          label={isStarting ? 'Preparing...' : 'Allow & Save'}
          disabled={!hasEnoughSpace || isStarting}
          onPress={onConfirm}
          style={{ flex: 1.5 }}
        />
      </View>
      {isStarting ? (
        <View style={styles.startingHint}>
          <ActivityIndicator size="small" color={THEME.colors.headingBlue} />
          {statusText ? <Text style={styles.statusHintText}>{statusText}</Text> : null}
        </View>
      ) : null}
    </SheetModalShell>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerLeft: {
    gap: 2,
  },
  headerSub: {
    color: THEME.colors.textMuted,
    fontSize: 12,
  },
  mediaRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  poster: {
    width: 62,
    height: 92,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  posterFallback: {
    backgroundColor: THEME.colors.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaInfo: {
    flex: 1,
    justifyContent: 'center',
    gap: 6,
  },
  mediaTitle: {
    color: THEME.colors.headingLight,
    fontSize: 15,
    fontWeight: '600',
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  pillText: {
    color: THEME.colors.actionInk,
    fontSize: 10.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  filenameText: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
  },
  storageBox: {
    padding: 13,
    gap: 8,
    marginBottom: 16,
  },
  storageTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  storageLabel: {
    color: THEME.colors.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  storageFree: {
    color: THEME.colors.headingLight,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  storageAfter: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
  },
  storageAfterBold: {
    color: THEME.colors.headingBlue,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  warningText: {
    color: THEME.colors.error,
    fontSize: 12,
    fontWeight: '500',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  startingHint: {
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  statusHintText: {
    color: THEME.colors.textSecondary,
    fontSize: 12,
  },
});
