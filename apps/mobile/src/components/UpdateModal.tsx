import React, { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';
import { updaterService, UpdateInfo } from '@/services/updater';
import {
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  ScaleProgressBar,
  SheetModalShell,
} from './ui';

interface UpdateModalProps {
  updateInfo: UpdateInfo | null;
  visible: boolean;
  onClose: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({ updateInfo, visible, onClose }) => {
  const [status, setStatus] = useState<'idle' | 'downloading' | 'ready'>('idle');
  const [progress, setProgress] = useState(0);
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [speedBytesPerSec, setSpeedBytesPerSec] = useState(0);
  const [isLaunching, setIsLaunching] = useState(false);

  useEffect(() => {
    if (!updateInfo || !visible) return;
    let isMounted = true;
    updaterService
      .isApkAlreadyDownloaded(updateInfo)
      .then((downloaded) => {
        if (!isMounted) return;
        setStatus(downloaded ? 'ready' : 'idle');
        setProgress(downloaded ? 1 : 0);
        setReceivedBytes(downloaded ? updateInfo.apkSizeBytes : 0);
        setSpeedBytesPerSec(0);
      })
      .catch(() => {
        if (isMounted) setStatus('idle');
      });
    return () => {
      isMounted = false;
    };
  }, [updateInfo, visible]);

  if (!updateInfo || !visible) return null;

  const handleStartDownload = async () => {
    setStatus('downloading');
    setProgress(0);
    setReceivedBytes(0);
    setSpeedBytesPerSec(0);
    try {
      await updaterService.downloadApk(updateInfo, (p, received = 0, _total, speed = 0) => {
        setProgress(p);
        setReceivedBytes(received);
        setSpeedBytesPerSec(speed);
      });
      setStatus('ready');
      setProgress(1);
      setReceivedBytes(updateInfo.apkSizeBytes);
      setSpeedBytesPerSec(0);
      try {
        await updaterService.launchInstaller(updateInfo);
      } catch {
        // User can tap Install Now manually if prompt blocked
      }
    } catch (err: any) {
      setStatus('idle');
      setSpeedBytesPerSec(0);
      const message = err?.message || 'Check your connection and retry.';
      if (message === 'Download cancelled.') return;
      Alert.alert('Download Failed', message, [
        { text: 'Retry', onPress: () => void handleStartDownload() },
        {
          text: 'Open in Browser',
          onPress: () => void Linking.openURL(updateInfo.downloadUrl),
        },
        { text: 'Close', style: 'cancel' },
      ]);
    }
  };

  const handleCancelDownload = () => {
    void updaterService.cancelDownload(updateInfo.version);
    setStatus('idle');
    setSpeedBytesPerSec(0);
  };

  const handleLaunchInstaller = async () => {
    setIsLaunching(true);
    try {
      await updaterService.launchInstaller(updateInfo);
    } catch {
      Alert.alert(
        'Installer Permission Required',
        'Allow "Install Unknown Apps" for CineBox in system settings to finish updating.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Open Settings',
            onPress: () => updaterService.openInstallPermissionSettings(),
          },
        ]
      );
    } finally {
      setIsLaunching(false);
    }
  };

  const progressPercent = Math.round(progress * 100);

  return (
    <SheetModalShell
      visible={visible}
      onClose={onClose}
      dismissible={status !== 'downloading'}
      centered
      maxWidth={400}>
      <View style={styles.header}>
        <View style={styles.iconWrap}>
          <Ionicons
            name={status === 'ready' ? 'checkmark-circle-outline' : 'arrow-down-circle-outline'}
            size={22}
            color={status === 'ready' ? THEME.colors.success : THEME.colors.headingLight}
          />
        </View>
        <View style={styles.headerText}>
          <FrostHeading size={19} lineHeight={24}>
            {status === 'ready' ? 'Ready to install' : 'Update available'}
          </FrostHeading>
          <Text style={styles.versionLine}>
            v{updateInfo.version}
            {updateInfo.apkSizeMb ? ` · ${updateInfo.apkSizeMb} MB APK` : ''}
          </Text>
        </View>
        {status !== 'downloading' ? (
          <GlowingCapsule size="sm" icon="close" onPress={onClose} accessibilityLabel="Close" />
        ) : null}
      </View>

      <LuminousGlassCard tone="tile" style={styles.notesCard}>
        <Text style={styles.notesLabel}>Release highlights</Text>
        <ScrollView style={styles.changelogBox} showsVerticalScrollIndicator={false}>
          <Text style={styles.changelogText}>{updateInfo.releaseNotes}</Text>
        </ScrollView>
      </LuminousGlassCard>

      {status === 'downloading' ? (
        <View style={styles.progressSection}>
          <ScaleProgressBar
            progress={progress}
            height={4}
            fillColor={THEME.colors.buttonGlow}
          />
          <Text style={styles.progressText}>
            {receivedBytes > 0
              ? `Downloading ${formatMb(receivedBytes)} / ${formatMb(updateInfo.apkSizeBytes)} · ${progressPercent}%${speedBytesPerSec > 0 ? ` · ${formatMb(speedBytesPerSec)}/s` : ''}`
              : 'Connecting to GitHub…'}
          </Text>
          <GlowingCapsule variant="ghost" size="md" label="Cancel" onPress={handleCancelDownload} />
        </View>
      ) : status === 'ready' ? (
        <View style={styles.actionsCol}>
          <GlowingCapsule
            variant="primary"
            size="lg"
            hasTVPreferredFocus
            icon="shield-checkmark-outline"
            label={isLaunching ? 'Opening installer...' : 'Install Now'}
            disabled={isLaunching}
            onPress={handleLaunchInstaller}
          />
          <GlowingCapsule
            size="md"
            icon="settings-outline"
            label="Allow Unknown Apps"
            onPress={() => updaterService.openInstallPermissionSettings()}
          />
          <GlowingCapsule variant="ghost" size="md" label="Done" onPress={onClose} />
        </View>
      ) : (
        <View style={styles.actionsRow}>
          <GlowingCapsule
            variant="ghost"
            size="lg"
            label="Later"
            onPress={onClose}
            style={{ flex: 1 }}
          />
          <GlowingCapsule
            variant="primary"
            size="lg"
            hasTVPreferredFocus
            icon="download-outline"
            label="Update Now"
            onPress={handleStartDownload}
            style={{ flex: 1.4 }}
          />
        </View>
      )}
    </SheetModalShell>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  versionLine: {
    color: THEME.colors.headingBlue,
    fontSize: 12,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  notesCard: {
    padding: 13,
    gap: 6,
    marginBottom: 16,
  },
  notesLabel: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
    fontWeight: '500',
  },
  changelogBox: {
    maxHeight: 150,
  },
  changelogText: {
    color: THEME.colors.textQuote,
    fontSize: 12.5,
    lineHeight: 19,
  },
  progressSection: {
    gap: 8,
    paddingVertical: 6,
  },
  progressText: {
    color: THEME.colors.headingBlue,
    fontSize: 12.5,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  actionsCol: {
    gap: 9,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
});
