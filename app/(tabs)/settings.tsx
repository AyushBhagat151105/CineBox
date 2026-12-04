import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useAppStore } from '@/store';
import { getActiveHDHub4uDomain } from '@/providers/hdhub4u/domain';
import { ADS_ENABLED } from '@/services/ads';
import { updaterService, UpdateInfo } from '@/services/updater';
import {
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  RuledEyebrow,
  UpdateModal,
} from '@/components';
import { THEME } from '@/constants/theme';
import { useResponsiveLayout } from '@/utils/responsive';

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isWide, isTV, horizontalPadding } = useResponsiveLayout(16);

  const clearHistory = useAppStore((s) => s.clearHistory);
  const watchHistoryCount = useAppStore((s) => s.watchHistory.length);
  const favoritesCount = useAppStore((s) => s.favorites.length);
  const skipSeconds = useAppStore((s) => s.skipSeconds);
  const setSkipSeconds = useAppStore((s) => s.setSkipSeconds);
  const preferredPlayer = useAppStore((s) => s.preferredPlayer);
  const setPreferredPlayer = useAppStore((s) => s.setPreferredPlayer);
  const preferredQuality = useAppStore((s) => s.preferredQuality);
  const setPreferredQuality = useAppStore((s) => s.setPreferredQuality);
  const preferredLanguage = useAppStore((s) => s.preferredLanguage);
  const setPreferredLanguage = useAppStore((s) => s.setPreferredLanguage);
  const gesturesEnabled = useAppStore((s) => s.gesturesEnabled);
  const setGesturesEnabled = useAppStore((s) => s.setGesturesEnabled);
  const autoFailoverEnabled = useAppStore((s) => s.autoFailoverEnabled);
  const setAutoFailoverEnabled = useAppStore((s) => s.setAutoFailoverEnabled);

  const [hdhubDomain, setHdhubDomain] = useState<string>('Probing...');
  const [focusedRow, setFocusedRow] = useState<string | null>(null);
  const [probing, setProbing] = useState<boolean>(true);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [manualUpdateInfo, setManualUpdateInfo] = useState<UpdateInfo | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    checkDomains();
  }, []);

  const checkDomains = async () => {
    setProbing(true);
    try {
      const active = await getActiveHDHub4uDomain();
      setHdhubDomain(active.replace(/^https?:\/\//, ''));
    } catch {
      setHdhubDomain('hdhub4u.ms');
    } finally {
      setProbing(false);
    }
  };

  const handleCheckUpdateManual = async () => {
    const version = Constants.expoConfig?.version || '2.0.6';
    if (!ADS_ENABLED) {
      setStatusNotice(`Running CineBox v${version} VIP build — OTA check disabled.`);
      return;
    }
    setCheckingUpdate(true);
    setStatusNotice(null);
    try {
      const info = await updaterService.checkForUpdates();
      if (info) {
        setManualUpdateInfo(info);
      } else {
        setStatusNotice(`Up to date on CineBox v${version}.`);
      }
    } catch {
      setStatusNotice('Could not reach GitHub Releases. Check your connection.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleClearHistory = () => {
    Alert.alert(
      'Clear Watch History',
      'Reset all local playback positions? Offline downloads remain safe.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear all',
          style: 'destructive',
          onPress: async () => {
            await clearHistory();
            setStatusNotice('Watch history cleared.');
          },
        },
      ]
    );
  };

  const activePlayer = preferredPlayer === 'chooser' ? 'ask' : preferredPlayer || 'builtin';
  const appVersion = Constants.expoConfig?.version || '2.0.6';

  const playbackBlock = (
    <View style={styles.sectionBlock}>
      <RuledEyebrow label="Playback engine" />
      <LuminousGlassCard tone="glass" cornerDots style={styles.card}>
        <View style={styles.settingHeaderRow}>
          <View style={styles.settingTextWrap}>
            <Text style={styles.settingTitle}>60fps Media3 + FFmpeg Core</Text>
            <Text style={styles.settingSubtitle}>
              Native SurfaceView hardware decode with AC-3, EAC-3 & DTS audio
            </Text>
          </View>
          <View style={styles.statusChip}>
            <View style={[styles.statusDot, { backgroundColor: THEME.colors.success }]} />
            <Text style={[styles.statusChipText, { color: THEME.colors.success }]}>Active</Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.blockPad}>
          <Text style={styles.settingTitle}>Default video player</Text>
          <Text style={styles.settingSubtitle}>
            Route playback directly or via Android external intent
          </Text>
          <View style={styles.wrapRow}>
            {[
              { id: 'builtin' as const, label: 'CineBox 60fps' },
              { id: 'ask' as const, label: 'Ask' },
              { id: 'vlc' as const, label: 'VLC' },
              { id: 'mx' as const, label: 'MX Player' },
              { id: 'just' as const, label: 'Just Player' },
              { id: 'mpv' as const, label: 'mpv' },
            ].map((item) => (
              <GlowingCapsule
                key={item.id}
                size="sm"
                label={item.label}
                active={activePlayer === item.id}
                onPress={() => setPreferredPlayer(item.id)}
              />
            ))}
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.blockPad}>
          <Text style={styles.settingTitle}>Preferred audio language</Text>
          <Text style={styles.settingSubtitle}>
            Auto-selected when the stream exposes language metadata
          </Text>
          <View style={styles.wrapRow}>
            {['Hindi', 'English', 'Tamil', 'Telugu', 'Japanese'].map((lang) => (
              <GlowingCapsule
                key={lang}
                size="sm"
                label={lang}
                active={preferredLanguage === lang}
                onPress={() => setPreferredLanguage(lang)}
              />
            ))}
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.blockPad}>
          <Text style={styles.settingTitle}>Preferred stream quality</Text>
          <Text style={styles.settingSubtitle}>
            Prioritizes matching prints during Quick Play & Resume
          </Text>
          <View style={styles.wrapRow}>
            {(['Auto', '4K', '1080p', '720p'] as const).map((q) => (
              <GlowingCapsule
                key={q}
                size="sm"
                label={q}
                active={preferredQuality === q}
                onPress={() => setPreferredQuality(q)}
              />
            ))}
          </View>
        </View>
      </LuminousGlassCard>
    </View>
  );

  const gesturesAndGatewaysBlock = (
    <View style={styles.sectionBlock}>
      <RuledEyebrow label="Gestures & network" />
      <LuminousGlassCard tone="glass" style={styles.card}>
        <View style={styles.blockPad}>
          <Text style={styles.settingTitle}>Double-tap & remote skip step</Text>
          <Text style={styles.settingSubtitle}>Applies to touch zones, transport bar & PiP</Text>
          <View style={styles.wrapRow}>
            {[5, 10, 15, 30].map((sec) => (
              <GlowingCapsule
                key={sec}
                size="sm"
                label={`${sec}s`}
                active={(skipSeconds || 10) === sec}
                onPress={() => setSkipSeconds(sec)}
              />
            ))}
          </View>
        </View>

        <View style={styles.divider} />

        {!isTV && (
          <>
            <Pressable
              onPress={() => setGesturesEnabled(!gesturesEnabled)}
              style={styles.toggleRow}>
              <View style={styles.settingTextWrap}>
                <Text style={styles.settingTitle}>Touch cinema swipes</Text>
                <Text style={styles.settingSubtitle}>
                  Left edge brightness · right edge volume · pinch fill
                </Text>
              </View>
              <Switch
                value={gesturesEnabled}
                onValueChange={setGesturesEnabled}
                trackColor={{ false: '#1b1e2a', true: THEME.colors.demoPurple }}
                thumbColor={THEME.colors.headingLight}
              />
            </Pressable>

            <View style={styles.divider} />
          </>
        )}
        <Pressable
          onFocus={() => setFocusedRow('failover')}
          onBlur={() => setFocusedRow(null)}
          onPress={() => setAutoFailoverEnabled(!autoFailoverEnabled)}
          style={[styles.toggleRow, isTV && focusedRow === 'failover' && styles.focusedRow]}>
          <View style={styles.settingTextWrap}>
            <Text style={styles.settingTitle}>Silent mirror auto-failover</Text>
            <Text style={styles.settingSubtitle}>
              Switches to the next mirror automatically if a CDN expires
            </Text>
          </View>
          <Switch
            focusable={!isTV}
            value={autoFailoverEnabled}
            onValueChange={setAutoFailoverEnabled}
            trackColor={{ false: '#1b1e2a', true: THEME.colors.success }}
            thumbColor={THEME.colors.headingLight}
          />
        </Pressable>
      </LuminousGlassCard>

      <RuledEyebrow label="Gateways, updates & data" style={{ marginTop: 8 }} />
      <LuminousGlassCard tone="glass" style={styles.card}>
        <View style={styles.toggleRow}>
          <View style={styles.settingTextWrap}>
            <View style={styles.inlineStatus}>
              <View style={[styles.statusDot, { backgroundColor: THEME.colors.success }]} />
              <Text style={styles.settingTitle}>HDHub4u gateway</Text>
            </View>
            <Text style={styles.settingSubtitle}>Active mirror host: {hdhubDomain}</Text>
          </View>
          {probing ? (
            <ActivityIndicator size="small" color={THEME.colors.headingBlue} />
          ) : (
            <GlowingCapsule size="sm" icon="refresh" label="Re-probe" onPress={checkDomains} />
          )}
        </View>

        <View style={styles.divider} />

        <View style={styles.toggleRow}>
          <View style={styles.settingTextWrap}>
            <View style={styles.inlineStatus}>
              <View style={[styles.statusDot, { backgroundColor: THEME.colors.buttonGlow }]} />
              <Text style={styles.settingTitle}>4KHDHub UHD</Text>
            </View>
            <Text style={styles.settingSubtitle}>2160p IMAX / Remux endpoint online</Text>
          </View>
          <View style={styles.statusChip}>
            <Text style={[styles.statusChipText, { color: THEME.colors.success }]}>Online</Text>
          </View>
        </View>

        <View style={styles.divider} />

        <Pressable
          disabled={checkingUpdate}
          onFocus={() => setFocusedRow('update')}
          onBlur={() => setFocusedRow(null)}
          onPress={handleCheckUpdateManual}
          style={[styles.toggleRow, isTV && focusedRow === 'update' && styles.focusedRow]}>
          <View style={styles.settingTextWrap}>
            <Text style={styles.settingTitle}>Check OTA updates</Text>
            <Text style={styles.settingSubtitle}>
              Installed v{appVersion} {!ADS_ENABLED ? '· VIP Build' : '· GitHub Releases'}
            </Text>
          </View>
          {checkingUpdate ? (
            <ActivityIndicator size="small" color={THEME.colors.headingBlue} />
          ) : (
            <Ionicons name="chevron-forward" size={17} color={THEME.colors.textMuted} />
          )}
        </Pressable>

        <View style={styles.divider} />

        <Pressable onFocus={() => setFocusedRow('privacy')}
          onBlur={() => setFocusedRow(null)}
          onPress={() => router.push('/privacy')} style={[styles.toggleRow, isTV && focusedRow === 'privacy' && styles.focusedRow]}>
          <View style={styles.settingTextWrap}>
            <Text style={styles.settingTitle}>Privacy & legal disclaimer</Text>
            <Text style={styles.settingSubtitle}>Zero telemetry · client-side indexer only</Text>
          </View>
          <Ionicons name="chevron-forward" size={17} color={THEME.colors.textMuted} />
        </Pressable>

        <View style={styles.divider} />

        <View style={styles.toggleRow}>
          <View style={styles.settingTextWrap}>
            <Text style={styles.settingTitle}>Local state</Text>
            <Text style={styles.settingSubtitle}>
              {watchHistoryCount} history items · {favoritesCount} saved in Vault
            </Text>
          </View>
          <GlowingCapsule
            size="sm"
            variant="danger"
            icon="trash-outline"
            label="Clear history"
            onPress={handleClearHistory}
          />
        </View>
      </LuminousGlassCard>
    </View>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        <FrostHeading size={22} lineHeight={26}>
          Settings
        </FrostHeading>
        <Text style={styles.headerSub}>Playback core, gestures, providers & OTA builds</Text>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding, paddingBottom: insets.bottom + 36 },
        ]}
        showsVerticalScrollIndicator={false}>
        {statusNotice ? (
          <LuminousGlassCard tone="wash" glintBorder style={styles.noticeBanner}>
            <Ionicons name="information-circle-outline" size={16} color={THEME.colors.buttonGlow} />
            <Text style={styles.noticeText}>{statusNotice}</Text>
            <Pressable onPress={() => setStatusNotice(null)} hitSlop={8}>
              <Ionicons name="close" size={15} color={THEME.colors.textMuted} />
            </Pressable>
          </LuminousGlassCard>
        ) : null}

        {isWide ? (
          <View style={styles.wideColumns}>
            <View style={styles.wideCol}>{playbackBlock}</View>
            <View style={styles.wideCol}>{gesturesAndGatewaysBlock}</View>
          </View>
        ) : (
          <View style={styles.mobileStack}>
            {playbackBlock}
            {gesturesAndGatewaysBlock}
          </View>
        )}

        <View style={styles.aboutWrap}>
          <Text style={styles.aboutTitle}>
            CineBox v{appVersion} {!ADS_ENABLED ? '· VIP' : ''}
          </Text>
          <Text style={styles.aboutSub}>Luminous Circuit Theater · Engineered for 60fps mobile playback</Text>
        </View>
      </ScrollView>

      <UpdateModal
        updateInfo={manualUpdateInfo}
        visible={!!manualUpdateInfo}
        onClose={() => setManualUpdateInfo(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  header: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderSubtle,
  },
  headerSub: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
    marginTop: 2,
  },
  scrollContent: {
    paddingTop: 14,
    gap: 16,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  noticeText: {
    flex: 1,
    color: THEME.colors.headingLight,
    fontSize: 12.5,
  },
  mobileStack: {
    gap: 18,
  },
  wideColumns: {
    flexDirection: 'row',
    gap: 18,
    alignItems: 'flex-start',
  },
  wideCol: {
    flex: 1,
  },
  sectionBlock: {
    gap: 10,
  },
  card: {
    overflow: 'hidden',
  },
  settingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 15,
    gap: 12,
  },
  blockPad: {
    padding: 15,
    gap: 6,
  },
  focusedRow: { backgroundColor: THEME.colors.surfaceElevated, outlineColor: THEME.colors.buttonGlow, outlineWidth: 2, outlineOffset: -2 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 15,
    gap: 12,
  },
  settingTextWrap: {
    flex: 1,
    gap: 2,
  },
  settingTitle: {
    color: THEME.colors.headingLight,
    fontSize: 14,
    fontWeight: '500',
  },
  settingSubtitle: {
    color: THEME.colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  divider: {
    height: 1,
    backgroundColor: THEME.colors.border,
  },
  inlineStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.successMuted,
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.25)',
  },
  statusChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  aboutWrap: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 4,
  },
  aboutTitle: {
    color: THEME.colors.textQuote,
    fontSize: 13,
    fontWeight: '600',
  },
  aboutSub: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
  },
});
