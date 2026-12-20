import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '@/constants/theme';
import { formatClockTime } from '@/utils';
import { PlayerSeekBar } from './PlayerSeekBar';
import { TrackDrawerTab } from './TrackSelectorModal';
import { type ResizeMode } from '../../../modules/cinebox-player/src';

export interface GestureFeedbackState {
  type: 'brightness' | 'volume' | 'seek_back' | 'seek_forward';
  label: string;
}

interface PlayerHudOverlayProps {
  title: string;
  season?: number;
  episode?: number;
  isPlaying: boolean;
  isBuffering: boolean;
  isSeekable: boolean;
  isLocked: boolean;
  hudVisible: boolean;
  isTV: boolean;
  pipSupported: boolean;
  resizeMode: ResizeMode;
  playbackSpeed: number;
  skipSeconds: number;
  audioCount: number;
  subtitleCount: number;
  hasNextEpisode: boolean;
  nextEpisodeLabel?: string;
  upNextSecondsLeft: number | null;
  skipSegment?: { kind: 'intro' | 'outro'; end: number } | null;
  errorState: { message: string; isCodecError: boolean } | null;
  gestureFeedback?: GestureFeedbackState | null;
  displayPositionSec: number;
  displayDurationSec: number;
  previewMs?: number | null;
  hudOpacitySV: SharedValue<number>;
  positionMsSV: SharedValue<number>;
  durationMsSV: SharedValue<number>;
  bufferedMsSV: SharedValue<number>;
  scrubMsSV: SharedValue<number>;
  isScrubbingSV: SharedValue<boolean>;
  onInteraction: () => void;
  onTimelineBlur: () => void;
  onTimelineSelect: () => void;
  onBack: () => void;
  onTogglePlay: () => void;
  onSeekRelative: (deltaSec: number) => void;
  onSeekCommit: (positionMs: number) => void;
  onToggleLock: () => void;
  onCycleResizeMode: () => void;
  onEnterPip: () => void;
  onOpenDrawer: (tab: TrackDrawerTab) => void;
  onOpenExternalPlayer: () => void;
  onPlayNextEpisode: () => void;
  onCancelUpNext: () => void;
  onSkipSegment?: () => void;
  onRetryStream: () => void;
}

function friendlyErrorMessage(raw: string, isCodecError: boolean): string {
  if (isCodecError) {
    return 'This video format is not supported by hardware decoding. Try an external player like VLC or switch mirrors.';
  }
  if (/unable to play stream|preflight validation|all mirrors/i.test(raw)) {
    return 'Could not connect to a playable stream mirror right now. Retry or try another player.';
  }
  return raw;
}

export const PlayerHudOverlay: React.FC<PlayerHudOverlayProps> = ({
  title,
  season,
  episode,
  isPlaying,
  isBuffering,
  isSeekable,
  isLocked,
  hudVisible,
  isTV,
  pipSupported,
  resizeMode,
  playbackSpeed,
  skipSeconds,
  audioCount,
  subtitleCount,
  hasNextEpisode,
  nextEpisodeLabel,
  upNextSecondsLeft,
  skipSegment = null,
  errorState,
  gestureFeedback = null,
  displayPositionSec,
  displayDurationSec,
  previewMs = null,
  hudOpacitySV,
  positionMsSV,
  durationMsSV,
  bufferedMsSV,
  scrubMsSV,
  isScrubbingSV,
  onInteraction,
  onTimelineBlur,
  onTimelineSelect,
  onBack,
  onTogglePlay,
  onSeekRelative,
  onSeekCommit,
  onToggleLock,
  onCycleResizeMode,
  onEnterPip,
  onOpenDrawer,
  onOpenExternalPlayer,
  onPlayNextEpisode,
  onCancelUpNext,
  onSkipSegment,
  onRetryStream,
}) => {
  const insets = useSafeAreaInsets();
  const [focusedBtn, setFocusedBtn] = useState<string | null>(null);

  const hudStyle = useAnimatedStyle(() => ({
    opacity: hudOpacitySV.value,
  }));

  const remainingSec = Math.max(0, displayDurationSec - displayPositionSec);
  const remotePreviewSec = previewMs !== null ? Math.floor(previewMs / 1000) : null;

  if (errorState) {
    return (
      <View style={styles.errorBackdrop}>
        <View style={styles.errorCard}>
          <Ionicons name="alert-circle" size={38} color={THEME.colors.error} />
          <Text style={styles.errorTitle}>
            {errorState.isCodecError ? 'Hardware Decoder Issue' : 'Stream Playback Error'}
          </Text>
          <Text style={styles.errorMsg}>
            {friendlyErrorMessage(errorState.message, errorState.isCodecError)}
          </Text>
          <View style={styles.errorActions}>
            <Pressable
              focusable
              hasTVPreferredFocus
              onFocus={() => setFocusedBtn('err_ext')}
              onBlur={() => setFocusedBtn(null)}
              onPress={onOpenExternalPlayer}
              style={[styles.errPrimaryBtn, focusedBtn === 'err_ext' && styles.focusedPrimaryRing]}>
              <Ionicons name="open-outline" size={16} color={THEME.colors.background} />
              <Text style={styles.errPrimaryText}>Open External</Text>
            </Pressable>
            <Pressable
              focusable
              onFocus={() => setFocusedBtn('err_retry')}
              onBlur={() => setFocusedBtn(null)}
              onPress={onRetryStream}
              style={[styles.errSecondaryBtn, focusedBtn === 'err_retry' && styles.focusedRing]}>
              <Ionicons name="refresh" size={16} color={THEME.colors.text} />
              <Text style={styles.errBtnText}>Retry</Text>
            </Pressable>
            <Pressable
              focusable
              onFocus={() => setFocusedBtn('err_back')}
              onBlur={() => setFocusedBtn(null)}
              onPress={onBack}
              style={[styles.errSecondaryBtn, focusedBtn === 'err_back' && styles.focusedRing]}>
              <Text style={styles.errBtnText}>Back</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {gestureFeedback && (
        <View pointerEvents="none" style={styles.feedbackContainer}>
          <View style={styles.feedbackPill}>
            <Ionicons
              name={
                gestureFeedback.type === 'brightness'
                  ? 'sunny'
                  : gestureFeedback.type === 'volume'
                    ? 'volume-high'
                    : gestureFeedback.type === 'seek_back'
                      ? 'play-back'
                      : 'play-forward'
              }
              size={20}
              color={THEME.colors.primary}
            />
            <Text style={styles.feedbackText}>{gestureFeedback.label}</Text>
          </View>
        </View>
      )}

      {isBuffering && (
        <View pointerEvents="none" style={styles.centerBuffering}>
          <ActivityIndicator size="large" color={THEME.colors.primary} />
        </View>
      )}

      {isTV && !hudVisible && upNextSecondsLeft === null && !skipSegment ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityLabel="Show playback controls"
          accessibilityRole="button"
          focusable
          hasTVPreferredFocus
          onPress={onInteraction}
        />
      ) : isLocked ? (
        <Animated.View
          style={[styles.lockContainer, hudStyle]}
          pointerEvents={hudVisible ? 'box-none' : 'none'}>
          <Pressable
            focusable
            accessibilityRole="button"
            accessibilityLabel="Unlock screen controls"
            onPress={() => {
              onToggleLock();
              onInteraction();
            }}
            style={styles.unlockPill}>
            <Ionicons name="lock-closed" size={16} color={THEME.colors.primary} />
            <Text style={styles.unlockText}>Screen Locked · Tap to Unlock</Text>
          </Pressable>
        </Animated.View>
      ) : (
        <Animated.View
          style={[
            styles.hudContainer,
            {
              paddingTop: Math.max(14, insets.top),
              paddingBottom: Math.max(14, insets.bottom),
              paddingLeft: Math.max(18, insets.left),
              paddingRight: Math.max(18, insets.right),
            },
            hudStyle,
          ]}
          pointerEvents={hudVisible ? 'box-none' : 'none'}>
          {/* Top Bar */}
          <View style={styles.topBar}>
            <View style={styles.topLeft}>
              <Pressable
                focusable
                accessibilityRole="button"
                accessibilityLabel="Back"
                onFocus={() => {
                  setFocusedBtn('back');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={onBack}
                style={[styles.iconCircle, focusedBtn === 'back' && styles.focusedRing]}>
                <Ionicons name="arrow-back" size={20} color={THEME.colors.text} />
              </Pressable>

              <View style={styles.titleBlock}>
                <Text numberOfLines={1} style={styles.titleText}>
                  {title}
                </Text>
                {season !== undefined && episode !== undefined && (
                  <Text style={styles.subTitleText}>
                    Season {season} · Episode {episode}
                  </Text>
                )}
              </View>
            </View>

            <View style={styles.topRight}>
              <Pressable
                focusable
                accessibilityRole="button"
                accessibilityLabel="Cycle aspect ratio"
                onFocus={() => {
                  setFocusedBtn('fit');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={() => {
                  onCycleResizeMode();
                  onInteraction();
                }}
                style={[styles.topPillBtn, focusedBtn === 'fit' && styles.focusedRing]}>
                <Ionicons name="scan-outline" size={15} color={THEME.colors.text} />
                <Text style={styles.topPillText}>
                  {resizeMode === 'cover' ? 'FILL' : resizeMode === 'stretch' ? 'STRETCH' : 'FIT'}
                </Text>
              </Pressable>

              {pipSupported && !isTV && (
                <Pressable
                  focusable
                  accessibilityRole="button"
                  accessibilityLabel="Picture in Picture"
                  onFocus={() => {
                    setFocusedBtn('pip');
                    onInteraction();
                  }}
                  onBlur={() => setFocusedBtn(null)}
                  onPress={onEnterPip}
                  style={[styles.iconCircle, focusedBtn === 'pip' && styles.focusedRing]}>
                  <Ionicons name="browsers-outline" size={18} color={THEME.colors.text} />
                </Pressable>
              )}

              <Pressable
                focusable
                accessibilityRole="button"
                accessibilityLabel="Open in external player"
                onFocus={() => {
                  setFocusedBtn('ext');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={onOpenExternalPlayer}
                style={[styles.topPillBtn, focusedBtn === 'ext' && styles.focusedRing]}>
                <Ionicons name="open-outline" size={15} color={THEME.colors.text} />
                <Text style={styles.topPillText}>VLC / EXT</Text>
              </Pressable>

              {!isTV && (
                <Pressable
                  focusable
                  accessibilityRole="button"
                  accessibilityLabel="Lock controls"
                  onFocus={() => {
                    setFocusedBtn('lock');
                    onInteraction();
                  }}
                  onBlur={() => setFocusedBtn(null)}
                  onPress={() => {
                    onToggleLock();
                    onInteraction();
                  }}
                  style={[styles.iconCircle, focusedBtn === 'lock' && styles.focusedRing]}>
                  <Ionicons name="lock-open-outline" size={18} color={THEME.colors.text} />
                </Pressable>
              )}
            </View>
          </View>

          {/* Center Transport Controls */}
          <View style={styles.centerRow} pointerEvents="box-none">
            <Pressable
              focusable
              disabled={!isSeekable}
              accessibilityRole="button"
              accessibilityLabel={`Rewind ${skipSeconds} seconds`}
              onFocus={() => {
                setFocusedBtn('rew');
                onInteraction();
              }}
              onBlur={() => setFocusedBtn(null)}
              onPress={() => {
                onSeekRelative(-skipSeconds);
                onInteraction();
              }}
              style={[
                styles.transportBtn,
                !isSeekable && styles.disabledControl,
                focusedBtn === 'rew' && styles.focusedRing,
              ]}>
              <Ionicons name="play-back" size={24} color={THEME.colors.text} />
              <Text style={styles.skipBadgeText}>{skipSeconds}s</Text>
            </Pressable>

            <Pressable
              focusable
              hasTVPreferredFocus={isTV}
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
              onFocus={() => {
                setFocusedBtn('play');
                onInteraction();
              }}
              onBlur={() => setFocusedBtn(null)}
              onPress={() => {
                onTogglePlay();
                onInteraction();
              }}
              style={[styles.playPauseBtn, focusedBtn === 'play' && styles.focusedRing]}>
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={32}
                color={THEME.colors.text}
                style={!isPlaying ? { marginLeft: 3 } : undefined}
              />
            </Pressable>

            <Pressable
              focusable
              disabled={!isSeekable}
              accessibilityRole="button"
              accessibilityLabel={`Forward ${skipSeconds} seconds`}
              onFocus={() => {
                setFocusedBtn('fwd');
                onInteraction();
              }}
              onBlur={() => setFocusedBtn(null)}
              onPress={() => {
                onSeekRelative(skipSeconds);
                onInteraction();
              }}
              style={[
                styles.transportBtn,
                !isSeekable && styles.disabledControl,
                focusedBtn === 'fwd' && styles.focusedRing,
              ]}>
              <Ionicons name="play-forward" size={24} color={THEME.colors.text} />
              <Text style={styles.skipBadgeText}>{skipSeconds}s</Text>
            </Pressable>
          </View>

          {/* Bottom Scrubber & Grouped Controls */}
          <View style={styles.bottomBar}>
            <View style={styles.timeRow}>
              <View style={[styles.timeBadge, remotePreviewSec !== null && styles.timeBadgePreview]}>
                <Text style={styles.timeText}>{formatClockTime(displayPositionSec)}</Text>
              </View>

              {isTV && isSeekable && (
                <View style={styles.hintBadge}>
                  <Text style={styles.hintText}>
                    {focusedBtn === 'timeline'
                      ? 'Hold Left or Right · Select to jump · Back to cancel'
                      : 'Press Down to scrub timeline'}
                  </Text>
                </View>
              )}
              {!isSeekable && (
                <View style={styles.hintBadge}>
                  <Text style={styles.unseekableWarn}>Seek unavailable</Text>
                </View>
              )}

              <View style={styles.timeBadge}>
                <Text style={styles.timeText}>
                  {displayDurationSec > 0
                    ? `-${formatClockTime(remainingSec)} · ${formatClockTime(displayDurationSec)}`
                    : formatClockTime(displayDurationSec)}
                </Text>
              </View>
            </View>

            <View>
              <PlayerSeekBar
                positionMsSV={positionMsSV}
                durationMsSV={durationMsSV}
                bufferedMsSV={bufferedMsSV}
                scrubMsSV={scrubMsSV}
                isScrubbingSV={isScrubbingSV}
                isSeekable={isSeekable}
                remotePreviewSec={remotePreviewSec}
                onSeekCommit={onSeekCommit}
                onInteraction={onInteraction}
              />
              {isTV && isSeekable && displayDurationSec > 0 && (
                <Pressable
                  testID="cinebox-player-timeline"
                  accessibilityRole="adjustable"
                  accessibilityLabel="Movie timeline"
                  focusable
                  onFocus={() => {
                    setFocusedBtn('timeline');
                    onInteraction();
                  }}
                  onBlur={() => {
                    setFocusedBtn(null);
                    onTimelineBlur();
                  }}
                  onPress={onTimelineSelect}
                  style={[styles.timelineFocusBox, focusedBtn === 'timeline' && styles.focusedRing]}
                />
              )}
            </View>

            <View style={styles.bottomActions}>
              <Pressable
                focusable
                accessibilityRole="button"
                accessibilityLabel={`Audio tracks (${audioCount})`}
                onFocus={() => {
                  setFocusedBtn('audio');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={() => onOpenDrawer('audio')}
                style={[styles.drawerBtn, focusedBtn === 'audio' && styles.focusedRing]}>
                <Ionicons name="volume-high-outline" size={16} color={THEME.colors.text} />
                <Text style={styles.drawerBtnText}>Audio ({audioCount})</Text>
              </Pressable>

              <Pressable
                focusable
                accessibilityRole="button"
                accessibilityLabel={`Subtitles (${subtitleCount})`}
                onFocus={() => {
                  setFocusedBtn('subs');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={() => onOpenDrawer('subtitles')}
                style={[styles.drawerBtn, focusedBtn === 'subs' && styles.focusedRing]}>
                <Ionicons name="chatbox-ellipses-outline" size={16} color={THEME.colors.text} />
                <Text style={styles.drawerBtnText}>Subtitles ({subtitleCount})</Text>
              </Pressable>

              <Pressable
                focusable
                accessibilityRole="button"
                accessibilityLabel="Quality, mirrors and speed controls"
                onFocus={() => {
                  setFocusedBtn('controls');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={() => onOpenDrawer('streams')}
                style={[styles.drawerBtn, focusedBtn === 'controls' && styles.focusedRing]}>
                <Ionicons name="options-outline" size={16} color={THEME.colors.text} />
                <Text style={styles.drawerBtnText}>
                  Mirrors & Speed{playbackSpeed !== 1 ? ` · ${playbackSpeed}x` : ''}
                </Text>
              </Pressable>

              {hasNextEpisode && (
                <Pressable
                  focusable
                  accessibilityRole="button"
                  accessibilityLabel="Next episode"
                  onFocus={() => {
                    setFocusedBtn('next');
                    onInteraction();
                  }}
                  onBlur={() => setFocusedBtn(null)}
                  onPress={onPlayNextEpisode}
                  style={[styles.nextEpBtn, focusedBtn === 'next' && styles.focusedPrimaryRing]}>
                  <Ionicons name="play-skip-forward" size={15} color={THEME.colors.background} />
                  <Text style={styles.nextEpBtnText}>Next Ep</Text>
                </Pressable>
              )}
            </View>
          </View>
        </Animated.View>
      )}

      {skipSegment && onSkipSegment && !isLocked && upNextSecondsLeft === null && (
        <Pressable
          focusable
          accessibilityRole="button"
          accessibilityLabel={skipSegment.kind === 'intro' ? 'Skip intro' : 'Skip outro'}
          onFocus={() => setFocusedBtn('skip_segment')}
          onBlur={() => setFocusedBtn(null)}
          onPress={onSkipSegment}
          style={[
            styles.skipSegmentBtn,
            {
              right: Math.max(18, insets.right),
              bottom: hudVisible ? Math.max(118, insets.bottom + 102) : Math.max(28, insets.bottom + 18),
            },
            focusedBtn === 'skip_segment' && styles.focusedPrimaryRing,
          ]}>
          <Ionicons name="play-skip-forward" size={15} color={THEME.colors.background} />
          <Text style={styles.skipSegmentText}>
            {skipSegment.kind === 'intro' ? 'Skip Intro' : 'Skip Outro'}
          </Text>
        </Pressable>
      )}

      {upNextSecondsLeft !== null && hasNextEpisode && (
        <View style={styles.upNextCard}>
          <Text style={styles.upNextLabel}>UP NEXT IN {upNextSecondsLeft}s</Text>
          <Text numberOfLines={1} style={styles.upNextTitle}>
            {nextEpisodeLabel || 'Next Episode'}
          </Text>
          <View style={styles.upNextActions}>
            <Pressable
              focusable
              accessibilityRole="button"
              accessibilityLabel="Cancel up next"
              onFocus={() => setFocusedBtn('up_cancel')}
              onBlur={() => setFocusedBtn(null)}
              onPress={onCancelUpNext}
              style={[styles.upNextCancelBtn, focusedBtn === 'up_cancel' && styles.focusedRing]}>
              <Text style={styles.upNextCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              focusable
              hasTVPreferredFocus={isTV}
              accessibilityRole="button"
              accessibilityLabel="Play next episode now"
              onFocus={() => setFocusedBtn('up_play')}
              onBlur={() => setFocusedBtn(null)}
              onPress={onPlayNextEpisode}
              style={[styles.upNextPlayBtn, focusedBtn === 'up_play' && styles.focusedPrimaryRing]}>
              <Ionicons name="play" size={14} color={THEME.colors.background} />
              <Text style={styles.upNextPlayText}>Play Now</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  hudContainer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(12, 14, 18, 0.52)',
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(23, 26, 32, 0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: THEME.colors.border,
  },
  topPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(23, 26, 32, 0.88)',
    borderWidth: 2,
    borderColor: THEME.colors.border,
  },
  topPillText: {
    color: THEME.colors.text,
    fontSize: 12.5,
    fontWeight: '600',
  },
  titleBlock: {
    flex: 1,
  },
  titleText: {
    color: THEME.colors.text,
    fontSize: 16.5,
    fontWeight: '600',
  },
  subTitleText: {
    color: THEME.colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '500',
  },
  centerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 44,
  },
  transportBtn: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(23, 26, 32, 0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: THEME.colors.border,
  },
  skipBadgeText: {
    color: THEME.colors.text,
    fontSize: 11,
    fontWeight: '700',
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  playPauseBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(23, 26, 32, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: THEME.colors.border,
  },
  disabledControl: {
    opacity: 0.4,
  },
  bottomBar: {
    gap: 8,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  timeBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: 'rgba(23, 26, 32, 0.88)',
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
  },
  timeBadgePreview: {
    borderColor: THEME.colors.primary,
  },
  timeText: {
    color: THEME.colors.text,
    fontSize: 13.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  hintBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: 'rgba(23, 26, 32, 0.82)',
  },
  hintText: {
    color: THEME.colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '500',
  },
  unseekableWarn: {
    color: THEME.colors.warning,
    fontSize: 12,
    fontWeight: '600',
  },
  timelineFocusBox: {
    ...StyleSheet.absoluteFill,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  bottomActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
  },
  drawerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    height: 46,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(23, 26, 32, 0.9)',
    borderWidth: 2,
    borderColor: THEME.colors.border,
  },
  drawerBtnText: {
    color: THEME.colors.text,
    fontSize: 13.5,
    fontWeight: '600',
  },
  nextEpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    height: 46,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.primary,
    marginLeft: 'auto',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  nextEpBtnText: {
    color: THEME.colors.background,
    fontSize: 13.5,
    fontWeight: '700',
  },
  centerBuffering: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackContainer: {
    position: 'absolute',
    top: '20%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(23, 26, 32, 0.94)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  feedbackText: {
    color: THEME.colors.text,
    fontSize: 15,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  lockContainer: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 32,
  },
  unlockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(23, 26, 32, 0.92)',
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  unlockText: {
    color: THEME.colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  upNextCard: {
    position: 'absolute',
    right: 22,
    bottom: 92,
    width: 268,
    padding: 16,
    borderRadius: 16,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    gap: 8,
  },
  upNextLabel: {
    color: THEME.colors.primary,
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.4,
    fontVariant: ['tabular-nums'],
  },
  upNextTitle: {
    color: THEME.colors.text,
    fontSize: 14.5,
    fontWeight: '600',
  },
  upNextActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  upNextCancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.tile,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: THEME.colors.borderSubtle,
  },
  upNextCancelText: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  upNextPlayBtn: {
    flex: 1.2,
    flexDirection: 'row',
    gap: 5,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  upNextPlayText: {
    color: THEME.colors.background,
    fontSize: 13,
    fontWeight: '700',
  },
  errorBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: THEME.colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorCard: {
    width: '90%',
    maxWidth: 440,
    backgroundColor: THEME.colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  errorTitle: {
    color: THEME.colors.text,
    fontSize: 18,
    fontWeight: '600',
  },
  errorMsg: {
    color: THEME.colors.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 8,
  },
  errPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    height: 46,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.primary,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  errPrimaryText: {
    color: THEME.colors.background,
    fontSize: 14,
    fontWeight: '700',
  },
  errSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 46,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.tile,
    borderWidth: 2,
    borderColor: THEME.colors.border,
  },
  errBtnText: {
    color: THEME.colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  skipSegmentBtn: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.primary,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  skipSegmentText: {
    color: THEME.colors.background,
    fontSize: 13.5,
    fontWeight: '700',
  },
  focusedRing: {
    borderColor: THEME.colors.primary,
    borderWidth: 2,
  },
  focusedPrimaryRing: {
    borderColor: THEME.colors.text,
    borderWidth: 2,
  },
});
