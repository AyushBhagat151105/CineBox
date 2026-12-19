import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';
import { Release } from '@/types';
import { parseReleaseTags } from '@/utils';
import {
  type NativeAudioTrack,
  type NativeSubtitleTrack,
  type ResizeMode,
} from '../../../modules/cinebox-player/src';

export type TrackDrawerTab = 'audio' | 'subtitles' | 'streams' | 'playback';

interface TrackSelectorModalProps {
  visible: boolean;
  initialTab?: TrackDrawerTab;
  onClose: () => void;
  audioTracks: NativeAudioTrack[];
  subtitleTracks: NativeSubtitleTrack[];
  candidates: Release[];
  activeReleaseName?: string;
  playbackSpeed: number;
  resizeMode: ResizeMode;
  switchingRelease: string | null;
  onSelectAudio: (track: NativeAudioTrack) => void;
  onSelectSubtitle: (track: NativeSubtitleTrack | null) => void;
  onAddExternalSubtitle: (url: string, label?: string) => void;
  onSelectRelease: (release: Release) => void;
  onSelectSpeed: (speed: number) => void;
  onSelectResizeMode: (mode: ResizeMode) => void;
  onOpenExternalPlayer: () => void;
}

const SPEEDS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
const RESIZE_MODES: { id: ResizeMode; label: string; desc: string }[] = [
  { id: 'contain', label: 'Fit (Original)', desc: 'Preserve full frame & aspect ratio' },
  { id: 'cover', label: 'Fill / Zoom', desc: 'Crop black bars to fill screen' },
  { id: 'stretch', label: 'Stretch', desc: 'Stretch frame to screen edges' },
];

interface MirrorTag {
  label: string;
  accent?: boolean;
}

function getMirrorDisplayTags(rel: Release): MirrorTag[] {
  const combined = `${rel.releaseName || ''} ${rel.filename || ''} ${rel.quality || ''}`;
  const parsed = parseReleaseTags(combined, {
    audioLanguage: rel.audioLanguage,
    size: rel.size,
  });

  const tags: MirrorTag[] = [];
  for (const tag of parsed.tags) {
    if (tag.type === 'imax' && parsed.resolution !== '4K UHD' && parsed.resolution !== '1080p') {
      continue;
    }
    const accent =
      tag.label === '4K UHD' ||
      tag.type === 'hdr' ||
      tag.type === 'remux' ||
      tag.type === 'imax';
    tags.push({ label: tag.label, accent });
  }

  return tags;
}

export const TrackSelectorModal: React.FC<TrackSelectorModalProps> = ({
  visible,
  initialTab = 'audio',
  onClose,
  audioTracks,
  subtitleTracks,
  candidates,
  activeReleaseName,
  playbackSpeed,
  resizeMode,
  switchingRelease,
  onSelectAudio,
  onSelectSubtitle,
  onAddExternalSubtitle,
  onSelectRelease,
  onSelectSpeed,
  onSelectResizeMode,
  onOpenExternalPlayer,
}) => {
  const { height: windowHeight } = useWindowDimensions();
  const bodyMaxHeight = Math.max(150, Math.min(380, Math.round(windowHeight * 0.56)));
  const [activeTab, setActiveTab] = useState<TrackDrawerTab>(initialTab);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [subUrlInput, setSubUrlInput] = useState('');
  const [subNotice, setSubNotice] = useState<{ text: string; isError: boolean } | null>(null);

  React.useEffect(() => {
    if (visible) {
      setActiveTab(initialTab);
      setSubNotice(null);
    }
  }, [visible, initialTab]);

  if (!visible) return null;

  const anySubSelected = subtitleTracks.some((s) => s.isSelected);

  const handleLoadSubUrl = () => {
    const trimmed = subUrlInput.trim();
    if (!trimmed) {
      setSubNotice({ text: 'Paste a subtitle URL ending in .srt or .vtt.', isError: true });
      return;
    }
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith('file://') && !trimmed.startsWith('content://')) {
      setSubNotice({ text: 'URL must start with https://, http://, or file://.', isError: true });
      return;
    }
    onAddExternalSubtitle(trimmed, 'Custom Subtitle');
    setSubUrlInput('');
    setSubNotice({ text: 'External subtitle loaded.', isError: false });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropDismiss} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.tabsRow}>
              {(
                [
                  { id: 'audio', label: `Audio (${audioTracks.length})`, icon: 'volume-high' },
                  { id: 'subtitles', label: `Subtitles (${subtitleTracks.length})`, icon: 'chatbox-ellipses' },
                  { id: 'streams', label: `Mirrors (${candidates.length})`, icon: 'layers' },
                  { id: 'playback', label: 'Speed & Fit', icon: 'options' },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                const focused = focusedKey === `tab_${tab.id}`;
                return (
                  <Pressable
                    key={tab.id}
                    focusable
                    hasTVPreferredFocus={Platform.isTV && active}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onFocus={() => setFocusedKey(`tab_${tab.id}`)}
                    onBlur={() => setFocusedKey(null)}
                    onPress={() => setActiveTab(tab.id)}
                    style={[
                      styles.tabBtn,
                      active && styles.tabBtnActive,
                      focused && styles.focusedRing,
                    ]}>
                    <Ionicons
                      name={tab.icon}
                      size={15}
                      color={active ? THEME.colors.primary : focused ? THEME.colors.text : THEME.colors.textMuted}
                    />
                    <Text
                      style={[
                        styles.tabText,
                        (active || focused) && styles.tabTextActive,
                      ]}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              focusable
              accessibilityRole="button"
              accessibilityLabel="Close controls"
              onFocus={() => setFocusedKey('close')}
              onBlur={() => setFocusedKey(null)}
              onPress={onClose}
              style={[styles.closeBtn, focusedKey === 'close' && styles.focusedRing]}>
              <Ionicons name="close" size={20} color={THEME.colors.text} />
            </Pressable>
          </View>

          <ScrollView style={[styles.body, { maxHeight: bodyMaxHeight }]} contentContainerStyle={styles.bodyContent}>
            {activeTab === 'audio' && (
              <View style={styles.listGap}>
                {audioTracks.length === 0 ? (
                  <Text style={styles.emptyText}>
                    No selectable audio tracks exposed for this stream.
                  </Text>
                ) : (
                  audioTracks.map((track) => {
                    const focused = focusedKey === `aud_${track.id}`;
                    const channelLabel =
                      track.channels >= 8
                        ? '7.1'
                        : track.channels >= 6
                          ? '5.1'
                          : track.channels === 2
                            ? 'Stereo'
                            : `${track.channels}ch`;
                    return (
                      <Pressable
                        key={track.id}
                        focusable
                        onFocus={() => setFocusedKey(`aud_${track.id}`)}
                        onBlur={() => setFocusedKey(null)}
                        onPress={() => {
                          onSelectAudio(track);
                          onClose();
                        }}
                        style={[
                          styles.optionRow,
                          track.isSelected && styles.optionRowActive,
                          focused && styles.focusedRing,
                        ]}>
                        <View style={styles.optionLeft}>
                          <Text style={styles.optionTitle}>{track.label}</Text>
                          <View style={styles.badgesRow}>
                            {track.codec ? (
                              <View style={styles.metaPill}>
                                <Text style={styles.metaPillText}>{track.codec}</Text>
                              </View>
                            ) : null}
                            <View style={styles.metaPill}>
                              <Text style={styles.metaPillText}>{channelLabel}</Text>
                            </View>
                            {!track.supported && (
                              <View style={[styles.metaPill, styles.warnPill]}>
                                <Text style={styles.warnPillText}>Unsupported</Text>
                              </View>
                            )}
                          </View>
                        </View>
                        {track.isSelected && (
                          <Ionicons name="checkmark-circle" size={20} color={THEME.colors.primary} />
                        )}
                      </Pressable>
                    );
                  })
                )}
              </View>
            )}

            {activeTab === 'subtitles' && (
              <View style={styles.listGap}>
                <Pressable
                  focusable
                  onFocus={() => setFocusedKey('sub_off')}
                  onBlur={() => setFocusedKey(null)}
                  onPress={() => {
                    onSelectSubtitle(null);
                    onClose();
                  }}
                  style={[
                    styles.optionRow,
                    !anySubSelected && styles.optionRowActive,
                    focusedKey === 'sub_off' && styles.focusedRing,
                  ]}>
                  <Text style={styles.optionTitle}>Off (Disable Subtitles)</Text>
                  {!anySubSelected && (
                    <Ionicons name="checkmark-circle" size={20} color={THEME.colors.primary} />
                  )}
                </Pressable>

                {subtitleTracks.map((sub) => {
                  const focused = focusedKey === `sub_${sub.id}`;
                  const fmt = sub.mimeType.includes('vtt')
                    ? 'VTT'
                    : sub.mimeType.includes('ssa') || sub.mimeType.includes('ass')
                      ? 'ASS/SSA'
                      : sub.mimeType.includes('pgs')
                        ? 'PGS'
                        : 'SRT';
                  return (
                    <Pressable
                      key={sub.id}
                      focusable
                      onFocus={() => setFocusedKey(`sub_${sub.id}`)}
                      onBlur={() => setFocusedKey(null)}
                      onPress={() => {
                        onSelectSubtitle(sub);
                        onClose();
                      }}
                      style={[
                        styles.optionRow,
                        sub.isSelected && styles.optionRowActive,
                        focused && styles.focusedRing,
                      ]}>
                      <View style={styles.optionLeft}>
                        <Text style={styles.optionTitle}>{sub.label}</Text>
                        <View style={styles.badgesRow}>
                          <View style={styles.metaPill}>
                            <Text style={styles.metaPillText}>{fmt}</Text>
                          </View>
                        </View>
                      </View>
                      {sub.isSelected && (
                        <Ionicons name="checkmark-circle" size={20} color={THEME.colors.primary} />
                      )}
                    </Pressable>
                  );
                })}

                <View style={styles.sidecarBox}>
                  <Text style={styles.sidecarLabel}>Load External Subtitle (.srt / .vtt URL)</Text>
                  <View style={styles.sidecarInputRow}>
                    <TextInput
                      value={subUrlInput}
                      onChangeText={(text) => {
                        setSubUrlInput(text);
                        if (subNotice) setSubNotice(null);
                      }}
                      placeholder="https://example.com/subtitles.srt"
                      placeholderTextColor={THEME.colors.textMuted}
                      style={styles.sidecarInput}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <Pressable
                      focusable
                      onFocus={() => setFocusedKey('load_sub')}
                      onBlur={() => setFocusedKey(null)}
                      onPress={handleLoadSubUrl}
                      style={[styles.sidecarBtn, focusedKey === 'load_sub' && styles.focusedRing]}>
                      <Text style={styles.sidecarBtnText}>Load</Text>
                    </Pressable>
                  </View>
                  {subNotice ? (
                    <Text
                      style={{
                        color: subNotice.isError ? THEME.colors.error : THEME.colors.success,
                        fontSize: 12,
                      }}>
                      {subNotice.text}
                    </Text>
                  ) : null}
                </View>
              </View>
            )}

            {activeTab === 'streams' && (
              <View style={styles.listGap}>
                <Pressable
                  focusable
                  onFocus={() => setFocusedKey('ext_player')}
                  onBlur={() => setFocusedKey(null)}
                  onPress={() => {
                    onClose();
                    onOpenExternalPlayer();
                  }}
                  style={[styles.externalBtn, focusedKey === 'ext_player' && styles.focusedRing]}>
                  <Ionicons name="open-outline" size={18} color={THEME.colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.externalBtnTitle}>Open in External Player (VLC / MX / Just)</Text>
                    <Text style={styles.externalBtnSub}>
                      Recommended for Dolby Vision Profile 5 or stylized ASS anime subtitles
                    </Text>
                  </View>
                </Pressable>

                {candidates.map((rel, idx) => {
                  const key = `${rel.provider}_${idx}_${rel.filename}`;
                  const isActive =
                    activeReleaseName === (rel.releaseName || rel.filename) ||
                    activeReleaseName === rel.filename;
                  const isSwitching = switchingRelease === rel.filename;
                  const focused = focusedKey === `rel_${idx}`;
                  const mirrorTags = getMirrorDisplayTags(rel);
                  return (
                    <Pressable
                      key={key}
                      focusable
                      disabled={!!switchingRelease}
                      onFocus={() => setFocusedKey(`rel_${idx}`)}
                      onBlur={() => setFocusedKey(null)}
                      onPress={() => onSelectRelease(rel)}
                      style={[
                        styles.optionRow,
                        isActive && styles.optionRowActive,
                        focused && styles.focusedRing,
                      ]}>
                      <View style={styles.optionLeft}>
                        <Text numberOfLines={2} style={styles.optionTitle}>
                          {rel.filename}
                        </Text>
                        <View style={styles.badgesRow}>
                          {mirrorTags.map((tag, tagIdx) => (
                            <View
                              key={`${tag.label}_${tagIdx}`}
                              style={[styles.metaPill, tag.accent && styles.accentPill]}>
                              <Text
                                style={[
                                  styles.metaPillText,
                                  tag.accent && styles.accentPillText,
                                ]}>
                                {tag.label}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                      {isSwitching ? (
                        <ActivityIndicator size="small" color={THEME.colors.primary} />
                      ) : isActive ? (
                        <Ionicons name="checkmark-circle" size={20} color={THEME.colors.primary} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            )}

            {activeTab === 'playback' && (
              <View style={styles.listGap}>
                <Text style={styles.sectionLabel}>PLAYBACK SPEED</Text>
                <View style={styles.speedGrid}>
                  {SPEEDS.map((spd) => {
                    const active = Math.abs(playbackSpeed - spd) < 0.01;
                    const focused = focusedKey === `spd_${spd}`;
                    return (
                      <Pressable
                        key={spd}
                        focusable
                        onFocus={() => setFocusedKey(`spd_${spd}`)}
                        onBlur={() => setFocusedKey(null)}
                        onPress={() => onSelectSpeed(spd)}
                        style={[
                          styles.speedChip,
                          active && styles.speedChipActive,
                          focused && styles.focusedRing,
                        ]}>
                        <Text style={[styles.speedText, active && styles.speedTextActive]}>
                          {spd}x
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { marginTop: 14 }]}>ASPECT RATIO / FIT</Text>
                {RESIZE_MODES.map((m) => {
                  const active = resizeMode === m.id;
                  const focused = focusedKey === `fit_${m.id}`;
                  return (
                    <Pressable
                      key={m.id}
                      focusable
                      onFocus={() => setFocusedKey(`fit_${m.id}`)}
                      onBlur={() => setFocusedKey(null)}
                      onPress={() => onSelectResizeMode(m.id)}
                      style={[
                        styles.optionRow,
                        active && styles.optionRowActive,
                        focused && styles.focusedRing,
                      ]}>
                      <View style={styles.optionLeft}>
                        <Text style={styles.optionTitle}>{m.label}</Text>
                        <Text style={styles.optionSub}>{m.desc}</Text>
                      </View>
                      {active && <Ionicons name="checkmark-circle" size={20} color={THEME.colors.primary} />}
                    </Pressable>
                  );
                })}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: THEME.colors.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  backdropDismiss: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    width: '92%',
    maxWidth: 720,
    maxHeight: '86%',
    backgroundColor: THEME.colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderSubtle,
    gap: 8,
  },
  tabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    flex: 1,
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.tile,
    borderWidth: 2,
    borderColor: THEME.colors.borderSubtle,
  },
  tabBtnActive: {
    backgroundColor: THEME.colors.capsuleFillActive,
    borderColor: THEME.colors.primary,
  },
  tabText: {
    color: THEME.colors.textMuted,
    fontSize: 13.5,
    fontWeight: '600',
  },
  tabTextActive: {
    color: THEME.colors.text,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.tile,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: THEME.colors.borderSubtle,
  },
  body: {
    maxHeight: 380,
  },
  bodyContent: {
    padding: 14,
  },
  listGap: {
    gap: 8,
  },
  emptyText: {
    color: THEME.colors.textMuted,
    fontSize: 13.5,
    textAlign: 'center',
    paddingVertical: 20,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 13,
    minHeight: 54,
    borderRadius: 6,
    backgroundColor: THEME.colors.tile,
    borderWidth: 2,
    borderColor: THEME.colors.borderSubtle,
    gap: 12,
  },
  optionRowActive: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  optionLeft: {
    flex: 1,
    gap: 4,
  },
  optionTitle: {
    color: THEME.colors.text,
    fontSize: 14.5,
    fontWeight: '600',
  },
  optionSub: {
    color: THEME.colors.textSecondary,
    fontSize: 12,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaPill: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  metaPillText: {
    color: THEME.colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  accentPill: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.capsuleFillActive,
  },
  accentPillText: {
    color: THEME.colors.primary,
  },
  warnPill: {
    backgroundColor: THEME.colors.errorMuted,
  },
  warnPillText: {
    color: THEME.colors.error,
    fontSize: 11,
    fontWeight: '600',
  },
  sidecarBox: {
    marginTop: 8,
    padding: 12,
    borderRadius: 6,
    backgroundColor: THEME.colors.tile,
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
    gap: 8,
  },
  sidecarLabel: {
    color: THEME.colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  sidecarInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sidecarInput: {
    flex: 1,
    height: 46,
    borderRadius: 6,
    backgroundColor: THEME.colors.background,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    paddingHorizontal: 14,
    color: THEME.colors.text,
    fontSize: 13.5,
  },
  sidecarBtn: {
    height: 46,
    paddingHorizontal: 18,
    borderRadius: 6,
    backgroundColor: THEME.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: THEME.colors.border,
  },
  sidecarBtnText: {
    color: THEME.colors.text,
    fontSize: 13.5,
    fontWeight: '600',
  },
  externalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    minHeight: 54,
    borderRadius: 6,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 2,
    borderColor: THEME.colors.border,
  },
  externalBtnTitle: {
    color: THEME.colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  externalBtnSub: {
    color: THEME.colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  sectionLabel: {
    color: THEME.colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  speedGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  speedChip: {
    paddingHorizontal: 16,
    height: 44,
    justifyContent: 'center',
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.tile,
    borderWidth: 2,
    borderColor: THEME.colors.borderSubtle,
  },
  speedChipActive: {
    backgroundColor: THEME.colors.capsuleFillActive,
    borderColor: THEME.colors.primary,
  },
  speedText: {
    color: THEME.colors.textSecondary,
    fontSize: 13.5,
    fontWeight: '600',
  },
  speedTextActive: {
    color: THEME.colors.text,
  },
  focusedRing: {
    borderColor: THEME.colors.primary,
    borderWidth: 2,
  },
});
