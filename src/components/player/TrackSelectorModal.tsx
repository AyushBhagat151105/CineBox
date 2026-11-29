import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Release } from '@/types';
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
  const [activeTab, setActiveTab] = useState<TrackDrawerTab>(initialTab);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [subUrlInput, setSubUrlInput] = useState('');

  React.useEffect(() => {
    if (visible) {
      setActiveTab(initialTab);
    }
  }, [visible, initialTab]);

  if (!visible) return null;

  const anySubSelected = subtitleTracks.some((s) => s.isSelected);

  const handleLoadSubUrl = () => {
    const trimmed = subUrlInput.trim();
    if (!trimmed.startsWith('http') && !trimmed.startsWith('file://')) return;
    onAddExternalSubtitle(trimmed, 'Custom Subtitle');
    setSubUrlInput('');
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
          {/* Header */}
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
                      size={14}
                      color={active || focused ? '#d8ecf8' : '#81899b'}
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
              onFocus={() => setFocusedKey('close')}
              onBlur={() => setFocusedKey(null)}
              onPress={onClose}
              style={[styles.closeBtn, focusedKey === 'close' && styles.focusedRing]}>
              <Ionicons name="close" size={18} color="#d1e4fa" />
            </Pressable>
          </View>

          {/* Body */}
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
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
                          <Ionicons name="checkmark-circle" size={20} color="#c2ccff" />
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
                    <Ionicons name="checkmark-circle" size={20} color="#c2ccff" />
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
                        <Ionicons name="checkmark-circle" size={20} color="#c2ccff" />
                      )}
                    </Pressable>
                  );
                })}

                <View style={styles.sidecarBox}>
                  <Text style={styles.sidecarLabel}>Load External Subtitle (.srt / .vtt URL)</Text>
                  <View style={styles.sidecarInputRow}>
                    <TextInput
                      value={subUrlInput}
                      onChangeText={setSubUrlInput}
                      placeholder="https://example.com/subtitles.srt"
                      placeholderTextColor="#81899b"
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
                  <Ionicons name="open-outline" size={18} color="#d1e4fa" />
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
                          <View style={styles.metaPill}>
                            <Text style={styles.metaPillText}>{rel.quality}</Text>
                          </View>
                          {rel.size ? (
                            <View style={styles.metaPill}>
                              <Text style={styles.metaPillText}>{rel.size}</Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                      {isSwitching ? (
                        <ActivityIndicator size="small" color="#c2ccff" />
                      ) : isActive ? (
                        <Ionicons name="checkmark-circle" size={20} color="#c2ccff" />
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
                      {active && <Ionicons name="checkmark-circle" size={20} color="#c2ccff" />}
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
    backgroundColor: 'rgba(5, 6, 15, 0.84)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  backdropDismiss: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    width: '92%',
    maxWidth: 680,
    maxHeight: '86%',
    backgroundColor: '#090a14',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#1b1e2a',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1b1e2a',
    gap: 8,
  },
  tabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 9999,
    backgroundColor: '#070811',
    borderWidth: 1,
    borderColor: '#1b1e2a',
  },
  tabBtnActive: {
    backgroundColor: 'rgba(186, 214, 247, 0.14)',
    borderColor: 'rgba(194, 204, 255, 0.34)',
  },
  tabText: {
    color: '#81899b',
    fontSize: 12,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#d8ecf8',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#10121d',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(186, 215, 247, 0.14)',
  },
  body: {
    maxHeight: 360,
  },
  bodyContent: {
    padding: 14,
  },
  listGap: {
    gap: 8,
  },
  emptyText: {
    color: '#81899b',
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 20,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#070811',
    borderWidth: 1,
    borderColor: '#1b1e2a',
    gap: 12,
  },
  optionRowActive: {
    borderColor: 'rgba(194, 204, 255, 0.38)',
    backgroundColor: '#10121d',
  },
  optionLeft: {
    flex: 1,
    gap: 4,
  },
  optionTitle: {
    color: '#d8ecf8',
    fontSize: 13.5,
    fontWeight: '600',
  },
  optionSub: {
    color: '#9da7ba',
    fontSize: 11.5,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaPill: {
    backgroundColor: '#10121d',
    borderWidth: 1,
    borderColor: '#1b1e2a',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  metaPillText: {
    color: '#d1e4fa',
    fontSize: 10,
    fontWeight: '600',
  },
  warnPill: {
    backgroundColor: 'rgba(242, 99, 123, 0.14)',
  },
  warnPillText: {
    color: '#f2637b',
    fontSize: 10,
    fontWeight: '600',
  },
  sidecarBox: {
    marginTop: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#070811',
    borderWidth: 1,
    borderColor: '#1b1e2a',
    gap: 8,
  },
  sidecarLabel: {
    color: '#c7d3ea',
    fontSize: 12,
    fontWeight: '600',
  },
  sidecarInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sidecarInput: {
    flex: 1,
    height: 36,
    borderRadius: 9999,
    backgroundColor: '#05060f',
    borderWidth: 1,
    borderColor: '#1b1e2a',
    paddingHorizontal: 14,
    color: '#d8ecf8',
    fontSize: 12.5,
  },
  sidecarBtn: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 9999,
    backgroundColor: 'rgba(186, 214, 247, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(194, 204, 255, 0.34)',
  },
  sidecarBtnText: {
    color: '#d8ecf8',
    fontSize: 12.5,
    fontWeight: '600',
  },
  externalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#10121d',
    borderWidth: 1,
    borderColor: 'rgba(194, 204, 255, 0.28)',
  },
  externalBtnTitle: {
    color: '#d8ecf8',
    fontSize: 13,
    fontWeight: '600',
  },
  externalBtnSub: {
    color: '#98c0ef',
    fontSize: 11,
    marginTop: 2,
  },
  sectionLabel: {
    color: '#81899b',
    fontSize: 11.5,
    fontWeight: '500',
  },
  speedGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  speedChip: {
    paddingHorizontal: 14,
    height: 34,
    justifyContent: 'center',
    borderRadius: 9999,
    backgroundColor: '#070811',
    borderWidth: 1,
    borderColor: '#1b1e2a',
  },
  speedChipActive: {
    backgroundColor: 'rgba(186, 214, 247, 0.14)',
    borderColor: 'rgba(194, 204, 255, 0.36)',
  },
  speedText: {
    color: '#9da7ba',
    fontSize: 12.5,
    fontWeight: '600',
  },
  speedTextActive: {
    color: '#d8ecf8',
  },
  focusedRing: {
    borderColor: '#c2ccff',
    borderWidth: 2,
  },
});
