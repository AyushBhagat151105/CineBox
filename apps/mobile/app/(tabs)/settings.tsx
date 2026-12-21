import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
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
import { getActiveHDHub4uDomain } from '@cinebox/core/providers/hdhub4u/domain';
import { getActiveDudeFilmsDomain } from '@cinebox/core/providers/dudefilms/domain';
import { ADS_ENABLED } from '@/services/ads';
import { updaterService, UpdateInfo } from '@/services/updater';
import { isBuiltinPlayerAvailable } from '../../modules/cinebox-player/src';
import {
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  RuledEyebrow,
  UpdateModal,
} from '@/components';
import { THEME } from '@/constants/theme';
import { getFloatingDockClearance, useResponsiveLayout } from '@/utils/responsive';

const PLAYER_LABELS = {
  builtin: 'CineBox 60fps',
  ask: 'Ask',
  chooser: 'Ask',
  vlc: 'VLC',
  mx: 'MX Player',
  just: 'Just Player',
  mpv: 'mpv',
} as const;

type NodeHealthStatus = 'online' | 'degraded';

interface GatewayNodeDiag {
  id: string;
  label: string;
  role: string;
  host: string;
  latencyMs: number;
  status: NodeHealthStatus;
}

const INITIAL_NODES: GatewayNodeDiag[] = [
  { id: 'node1', label: 'Primary HD Catalog', role: 'Movies & Series', host: 'Probing...', latencyMs: 0, status: 'online' },
  { id: 'node2', label: '4K UHD Catalog', role: 'High-bitrate 4K', host: 'Probing...', latencyMs: 0, status: 'online' },
  { id: 'node3', label: 'Gujarati Catalog', role: 'Regional films', host: 'Probing...', latencyMs: 0, status: 'online' },
];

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

  const [gatewayNodes, setGatewayNodes] = useState<GatewayNodeDiag[]>(INITIAL_NODES);
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState<boolean>(false);
  const [focusedRow, setFocusedRow] = useState<string | null>(null);
  const [probing, setProbing] = useState<boolean>(true);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [manualUpdateInfo, setManualUpdateInfo] = useState<UpdateInfo | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const probeGatewayNodes = useCallback(async (forceRefresh = false): Promise<GatewayNodeDiag[]> => {
    const probeNode1 = async (): Promise<GatewayNodeDiag> => {
      const t0 = Date.now();
      try {
        const origin = await getActiveHDHub4uDomain();
        return {
          id: 'node1',
          label: 'Primary HD Catalog',
          role: 'Movies & Series',
          host: origin.replace(/^https?:\/\//, ''),
          latencyMs: Date.now() - t0,
          status: 'online',
        };
      } catch {
        return {
          id: 'node1',
          label: 'Primary HD Catalog',
          role: 'Movies & Series',
          host: 'unreachable',
          latencyMs: Date.now() - t0,
          status: 'degraded',
        };
      }
    };

    const probeNode2 = async (): Promise<GatewayNodeDiag> => {
      const t0 = Date.now();
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        try {
          const res = await fetch('https://4khdhub.one/', {
            method: 'HEAD',
            signal: controller.signal,
          });
          return {
            id: 'node2',
            label: 'Catalog Node 2',
            role: '4K UHD catalog',
            host: '4khdhub.one',
            latencyMs: Date.now() - t0,
            status: res.ok ? 'online' : 'degraded',
          };
        } finally {
          clearTimeout(timer);
        }
      } catch {
        return {
          id: 'node2',
          label: '4K UHD Catalog',
          role: 'High-bitrate 4K',
          host: '4khdhub.one',
          latencyMs: Date.now() - t0,
          status: 'degraded',
        };
      }
    };

    const probeNode3 = async (): Promise<GatewayNodeDiag> => {
      const t0 = Date.now();
      try {
        const origin = await getActiveDudeFilmsDomain(forceRefresh);
        return {
          id: 'node3',
          label: 'Gujarati Catalog',
          role: 'Regional films',
          host: origin.replace(/^https?:\/\//, ''),
          latencyMs: Date.now() - t0,
          status: 'online',
        };
      } catch {
        return {
          id: 'node3',
          label: 'Gujarati Catalog',
          role: 'Regional films',
          host: 'unreachable',
          latencyMs: Date.now() - t0,
          status: 'degraded',
        };
      }
    };

    return Promise.all([probeNode1(), probeNode2(), probeNode3()]);
  }, []);

  const checkDomains = useCallback(async () => {
    setProbing(true);
    try {
      const nodes = await probeGatewayNodes(true);
      setGatewayNodes(nodes);
    } finally {
      setProbing(false);
    }
  }, [probeGatewayNodes]);

  useEffect(() => {
    let mounted = true;
    probeGatewayNodes(false)
      .then((nodes) => {
        if (mounted) setGatewayNodes(nodes);
      })
      .finally(() => {
        if (mounted) setProbing(false);
      });
    return () => {
      mounted = false;
    };
  }, [probeGatewayNodes]);

  const appVersion = Constants.expoConfig?.version || '2.3.0';

  const handleCheckUpdateManual = async () => {
    if (!ADS_ENABLED) {
      setStatusNotice(`Running CineBox v${appVersion} local build — OTA check disabled.`);
      return;
    }
    setCheckingUpdate(true);
    setStatusNotice(null);
    try {
      const info = await updaterService.checkForUpdates();
      if (info) {
        setManualUpdateInfo(info);
      } else {
        setStatusNotice(`Up to date on CineBox v${appVersion}.`);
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

  const builtinAvailable = isBuiltinPlayerAvailable();
  const activePlayer = preferredPlayer === 'chooser' ? 'ask' : preferredPlayer || 'builtin';
  const activePlayerLabel = PLAYER_LABELS[activePlayer] || 'CineBox 60fps';
  const activeSkip = skipSeconds || 10;

  const playbackBlock = (
    <View style={styles.sectionBlock}>
      <RuledEyebrow label="Playback engine" />
      <LuminousGlassCard tone="surface" style={styles.card}>
        <View style={styles.settingHeaderRow}>
          <View style={styles.settingTextWrap}>
            <Text style={styles.settingTitle}>
              {builtinAvailable ? 'Built-in 60fps Player' : 'External Player Mode'}
            </Text>
            <Text style={styles.settingSubtitle}>
              {builtinAvailable
                ? 'Hardware-decoded playback with surround audio support'
                : 'Built-in player unavailable on this device — opens an external player'}
            </Text>
          </View>
          <View style={[styles.statusChip, !builtinAvailable && styles.statusChipDegraded]}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: builtinAvailable ? THEME.colors.success : THEME.colors.warning },
              ]}
            />
            <Text
              style={[
                styles.statusChipText,
                { color: builtinAvailable ? THEME.colors.success : THEME.colors.warning },
              ]}>
              {builtinAvailable ? 'Active' : 'Fallback'}
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.blockPad}>
          <View style={styles.settingTitleRow}>
            <Text style={styles.settingTitle}>Default video player</Text>
            <Text style={styles.currentValue}>{activePlayerLabel}</Text>
          </View>
          <Text style={styles.settingSubtitle}>
            Play inside CineBox or open an external video app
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
          <View style={styles.settingTitleRow}>
            <Text style={styles.settingTitle}>Preferred audio language</Text>
            <Text style={styles.currentValue}>{preferredLanguage}</Text>
          </View>
          <Text style={styles.settingSubtitle}>
            Auto-selected when the stream exposes language metadata
          </Text>
          <View style={styles.wrapRow}>
            {['Hindi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Japanese'].map((lang) => (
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
          <View style={styles.settingTitleRow}>
            <Text style={styles.settingTitle}>Preferred stream quality</Text>
            <Text style={styles.currentValue}>{preferredQuality}</Text>
          </View>
          <Text style={styles.settingSubtitle}>
            Prioritizes matching streams during Play & Resume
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
      <RuledEyebrow label="Controls & network" />
      <LuminousGlassCard tone="surface" style={styles.card}>
        <View style={styles.blockPad}>
          <View style={styles.settingTitleRow}>
            <Text style={styles.settingTitle}>Skip step</Text>
            <Text style={styles.currentValue}>{activeSkip}s</Text>
          </View>
          <Text style={styles.settingSubtitle}>Applies to ±skip buttons and double-tap zones</Text>
          <View style={styles.wrapRow}>
            {[5, 10, 15, 30].map((sec) => (
              <GlowingCapsule
                key={sec}
                size="sm"
                label={`${sec}s`}
                active={activeSkip === sec}
                onPress={() => setSkipSeconds(sec)}
              />
            ))}
          </View>
        </View>

        <View style={styles.divider} />

        {!isTV && (
          <>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: gesturesEnabled }}
              onPress={() => setGesturesEnabled(!gesturesEnabled)}
              style={styles.toggleRow}>
              <View style={styles.settingTextWrap}>
                <View style={styles.settingTitleRow}>
                  <Text style={styles.settingTitle}>Touch cinema swipes</Text>
                  <Text style={styles.currentValue}>{gesturesEnabled ? 'On' : 'Off'}</Text>
                </View>
                <Text style={styles.settingSubtitle}>
                  Left edge brightness · right edge volume · pinch fill
                </Text>
              </View>
              <Switch
                value={gesturesEnabled}
                onValueChange={setGesturesEnabled}
                trackColor={{ false: THEME.colors.tile, true: THEME.colors.primary }}
                thumbColor={THEME.colors.text}
              />
            </Pressable>

            <View style={styles.divider} />
          </>
        )}

        <Pressable
          focusable
          accessibilityRole="switch"
          accessibilityState={{ checked: autoFailoverEnabled }}
          onFocus={() => setFocusedRow('failover')}
          onBlur={() => setFocusedRow((prev) => (prev === 'failover' ? null : prev))}
          onPress={() => setAutoFailoverEnabled(!autoFailoverEnabled)}
          style={[styles.toggleRow, focusedRow === 'failover' && styles.focusedRow]}>
          <View style={styles.settingTextWrap}>
            <View style={styles.settingTitleRow}>
              <Text style={styles.settingTitle}>Auto-switch broken streams</Text>
              <Text style={styles.currentValue}>{autoFailoverEnabled ? 'On' : 'Off'}</Text>
            </View>
            <Text style={styles.settingSubtitle}>
              Tries the next mirror automatically if a link stops working
            </Text>
          </View>
          <Switch
            focusable={false}
            value={autoFailoverEnabled}
            onValueChange={setAutoFailoverEnabled}
            trackColor={{ false: THEME.colors.tile, true: THEME.colors.success }}
            thumbColor={THEME.colors.text}
          />
        </Pressable>
      </LuminousGlassCard>

      <RuledEyebrow label="Catalog, updates & data" style={{ marginTop: 8 }} />
      <LuminousGlassCard tone="surface" style={styles.card}>
        <Pressable
          focusable
          accessibilityRole="button"
          accessibilityLabel="Catalog and stream health, tap to toggle diagnostics"
          onFocus={() => setFocusedRow('health')}
          onBlur={() => setFocusedRow((prev) => (prev === 'health' ? null : prev))}
          onPress={() => setDiagnosticsExpanded((prev) => !prev)}
          style={[styles.toggleRow, focusedRow === 'health' && styles.focusedRow]}>
          <View style={styles.settingTextWrap}>
            <View style={styles.inlineStatus}>
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor: gatewayNodes.every((n) => n.status === 'online')
                      ? THEME.colors.success
                      : THEME.colors.warning,
                  },
                ]}
              />
              <Text style={styles.settingTitle}>Catalog & stream health</Text>
            </View>
            <Text style={styles.settingSubtitle}>
              {probing
                ? 'Checking catalog nodes...'
                : `${gatewayNodes.filter((n) => n.status === 'online').length}/${gatewayNodes.length} active · ${
                    diagnosticsExpanded ? 'Hide diagnostics' : 'Tap for diagnostics'
                  }`}
            </Text>
          </View>
          {probing ? (
            <ActivityIndicator size="small" color={THEME.colors.primary} />
          ) : (
            <GlowingCapsule size="sm" icon="refresh" label="Re-probe" onPress={checkDomains} />
          )}
        </Pressable>

        {diagnosticsExpanded ? (
          <>
            <View style={styles.divider} />
            <View style={styles.diagBlock}>
              {gatewayNodes.map((node) => (
                <View key={node.id} style={styles.diagRow}>
                  <View style={styles.settingTextWrap}>
                    <View style={styles.inlineStatus}>
                      <View
                        style={[
                          styles.statusDot,
                          {
                            backgroundColor:
                              node.status === 'online'
                                ? THEME.colors.success
                                : THEME.colors.warning,
                          },
                        ]}
                      />
                      <Text style={styles.diagTitle}>{node.label}</Text>
                      <Text style={styles.diagRole}>· {node.role}</Text>
                    </View>
                    <Text style={styles.diagMeta}>
                      {node.host}
                      {node.latencyMs > 0 ? ` · ${node.latencyMs}ms` : ''}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusChip,
                      node.status !== 'online' && styles.statusChipDegraded,
                    ]}>
                    <Text
                      style={[
                        styles.statusChipText,
                        {
                          color:
                            node.status === 'online'
                              ? THEME.colors.success
                              : THEME.colors.warning,
                        },
                      ]}>
                      {node.status === 'online' ? 'Online' : 'Degraded'}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : null}

        <View style={styles.divider} />

        <Pressable
          focusable
          disabled={checkingUpdate}
          accessibilityRole="button"
          accessibilityLabel={`Check OTA updates, installed version ${appVersion}`}
          onFocus={() => setFocusedRow('update')}
          onBlur={() => setFocusedRow((prev) => (prev === 'update' ? null : prev))}
          onPress={handleCheckUpdateManual}
          style={[styles.toggleRow, focusedRow === 'update' && styles.focusedRow]}>
          <View style={styles.settingTextWrap}>
            <View style={styles.settingTitleRow}>
              <Text style={styles.settingTitle}>Check for updates</Text>
              <Text style={styles.currentValue}>v{appVersion}</Text>
            </View>
            <Text style={styles.settingSubtitle}>
              {!ADS_ENABLED ? 'Local build' : 'GitHub Releases'}
            </Text>
          </View>
          {checkingUpdate ? (
            <ActivityIndicator size="small" color={THEME.colors.primary} />
          ) : (
            <Ionicons name="chevron-forward" size={18} color={THEME.colors.textMuted} />
          )}
        </Pressable>

        <View style={styles.divider} />

        <Pressable
          focusable
          accessibilityRole="button"
          accessibilityLabel="Privacy and legal disclaimer"
          onFocus={() => setFocusedRow('privacy')}
          onBlur={() => setFocusedRow((prev) => (prev === 'privacy' ? null : prev))}
          onPress={() => router.push('/privacy')}
          style={[styles.toggleRow, focusedRow === 'privacy' && styles.focusedRow]}>
          <View style={styles.settingTextWrap}>
            <Text style={styles.settingTitle}>Privacy & legal disclaimer</Text>
            <Text style={styles.settingSubtitle}>Zero telemetry · client-side indexer only</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={THEME.colors.textMuted} />
        </Pressable>

        <View style={styles.divider} />

        <View style={styles.toggleRow}>
          <View style={styles.settingTextWrap}>
            <Text style={styles.settingTitle}>Local state</Text>
            <Text style={styles.settingSubtitle}>
              {watchHistoryCount} history items · {favoritesCount} saved in Library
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
    <View style={[styles.container, { paddingTop: isTV ? 8 : insets.top }]}>
      <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
        <FrostHeading serif size={26} lineHeight={30}>
          Settings
        </FrostHeading>
        <Text style={styles.headerSub}>Playback core, controls, providers & updates</Text>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: horizontalPadding,
            paddingBottom: getFloatingDockClearance(insets.bottom, isTV),
          },
        ]}
        showsVerticalScrollIndicator={false}>
        {statusNotice ? (
          <LuminousGlassCard tone="wash" glintBorder style={styles.noticeBanner}>
            <Ionicons name="information-circle-outline" size={18} color={THEME.colors.primary} />
            <Text style={styles.noticeText}>{statusNotice}</Text>
            <Pressable
              focusable
              accessibilityRole="button"
              accessibilityLabel="Dismiss notice"
              onFocus={() => setFocusedRow('notice_close')}
              onBlur={() => setFocusedRow((prev) => (prev === 'notice_close' ? null : prev))}
              onPress={() => setStatusNotice(null)}
              style={[styles.noticeCloseBtn, focusedRow === 'notice_close' && styles.noticeCloseFocus]}>
              <Ionicons name="close" size={16} color={THEME.colors.text} />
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
          <Text style={styles.aboutTitle}>CineBox v{appVersion}</Text>
          <Text style={styles.aboutSub}>Screening Room · 60fps Media3 playback</Text>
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
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderSubtle,
  },
  headerSub: {
    color: THEME.colors.textMuted,
    fontSize: 13,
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
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 8,
  },
  noticeText: {
    flex: 1,
    color: THEME.colors.text,
    fontSize: 13,
  },
  noticeCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeCloseFocus: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surface,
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
  focusedRow: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderColor: THEME.colors.primary,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    gap: 12,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: 6,
  },
  settingTextWrap: {
    flex: 1,
    gap: 3,
  },
  settingTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  settingTitle: {
    color: THEME.colors.text,
    fontSize: Platform.isTV ? 16 : 14.5,
    fontWeight: '600',
  },
  currentValue: {
    color: THEME.colors.primary,
    fontSize: Platform.isTV ? 14.5 : 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  settingSubtitle: {
    color: THEME.colors.textMuted,
    fontSize: Platform.isTV ? 13.5 : 12.5,
    lineHeight: 18,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  divider: {
    height: 1,
    backgroundColor: THEME.colors.borderSubtle,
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
    borderRadius: THEME.borderRadius.xs,
    backgroundColor: THEME.colors.successMuted,
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.3)',
  },
  statusChipDegraded: {
    backgroundColor: THEME.colors.warningMuted,
    borderColor: 'rgba(229, 169, 59, 0.35)',
  },
  statusChipText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  diagBlock: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
    backgroundColor: THEME.colors.tile,
  },
  diagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  diagTitle: {
    color: THEME.colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  diagRole: {
    color: THEME.colors.textMuted,
    fontSize: 12,
  },
  diagMeta: {
    color: THEME.colors.textMuted,
    fontSize: 11.5,
    paddingLeft: 13,
  },
  aboutWrap: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 4,
  },
  aboutTitle: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  aboutSub: {
    color: THEME.colors.textMuted,
    fontSize: 12,
  },
});
