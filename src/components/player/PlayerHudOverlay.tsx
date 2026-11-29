import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
  errorState: { message: string; isCodecError: boolean } | null;
  gestureFeedback: GestureFeedbackState | null;
  displayPositionSec: number;
  displayDurationSec: number;
  hudOpacitySV: SharedValue<number>;
  positionMsSV: SharedValue<number>;
  durationMsSV: SharedValue<number>;
  bufferedMsSV: SharedValue<number>;
  scrubMsSV: SharedValue<number>;
  isScrubbingSV: SharedValue<boolean>;
  onInteraction: () => void;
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
  onRetryStream: () => void;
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
  errorState,
  gestureFeedback,
  displayPositionSec,
  displayDurationSec,
  hudOpacitySV,
  positionMsSV,
  durationMsSV,
  bufferedMsSV,
  scrubMsSV,
  isScrubbingSV,
  onInteraction,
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
  onRetryStream,
}) => {
  const insets = useSafeAreaInsets();
  const [focusedBtn, setFocusedBtn] = useState<string | null>(null);

  const hudStyle = useAnimatedStyle(() => ({
    opacity: hudOpacitySV.value,
  }));

  if (errorState) {
    return (
      <View style={styles.errorBackdrop}>
        <View style={styles.errorCard}>
          <Ionicons name="alert-circle" size={40} color="#e50914" />
          <Text style={styles.errorTitle}>
            {errorState.isCodecError ? 'Hardware Decoder Issue' : 'Stream Playback Error'}
          </Text>
          <Text style={styles.errorMsg}>{errorState.message}</Text>
          <View style={styles.errorActions}>
            <Pressable
              focusable
              hasTVPreferredFocus
              onFocus={() => setFocusedBtn('err_ext')}
              onBlur={() => setFocusedBtn(null)}
              onPress={onOpenExternalPlayer}
              style={[styles.errPrimaryBtn, focusedBtn === 'err_ext' && styles.focusedRing]}>
              <Ionicons name="open-outline" size={16} color="#ffffff" />
              <Text style={styles.errBtnText}>Open in External Player</Text>
            </Pressable>
            <Pressable
              focusable
              onFocus={() => setFocusedBtn('err_retry')}
              onBlur={() => setFocusedBtn(null)}
              onPress={onRetryStream}
              style={[styles.errSecondaryBtn, focusedBtn === 'err_retry' && styles.focusedRing]}>
              <Ionicons name="refresh" size={16} color="#ffffff" />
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
      {/* Gesture Feedback Pill */}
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
              color="#ffffff"
            />
            <Text style={styles.feedbackText}>{gestureFeedback.label}</Text>
          </View>
        </View>
      )}

      {/* Center Buffering Indicator (visible even when HUD hidden) */}
      {isBuffering && (
        <View pointerEvents="none" style={styles.centerBuffering}>
          <ActivityIndicator size="large" color="#e50914" />
        </View>
      )}

      {/* Locked State Pill */}
      {isLocked ? (
        <Animated.View
          style={[styles.lockContainer, hudStyle]}
          pointerEvents={hudVisible ? 'box-none' : 'none'}>
          <Pressable
            focusable
            onPress={() => {
              onToggleLock();
              onInteraction();
            }}
            style={styles.unlockPill}>
            <Ionicons name="lock-closed" size={16} color="#ffffff" />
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
          pointerEvents={hudVisible || isTV ? 'box-none' : 'none'}>
          {/* Top Bar */}
          <View style={styles.topBar}>
            <View style={styles.topLeft}>
              <Pressable
                focusable
                onFocus={() => {
                  setFocusedBtn('back');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={onBack}
                style={[styles.iconCircle, focusedBtn === 'back' && styles.focusedRing]}>
                <Ionicons name="arrow-back" size={20} color="#ffffff" />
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
                <Ionicons name="scan-outline" size={14} color="#ffffff" />
                <Text style={styles.topPillText}>
                  {resizeMode === 'cover' ? 'FILL' : resizeMode === 'stretch' ? 'STRETCH' : 'FIT'}
                </Text>
              </Pressable>

              {pipSupported && !isTV && (
                <Pressable
                  focusable
                  onFocus={() => {
                    setFocusedBtn('pip');
                    onInteraction();
                  }}
                  onBlur={() => setFocusedBtn(null)}
                  onPress={onEnterPip}
                  style={[styles.iconCircle, focusedBtn === 'pip' && styles.focusedRing]}>
                  <Ionicons name="browsers-outline" size={18} color="#ffffff" />
                </Pressable>
              )}

              <Pressable
                focusable
                onFocus={() => {
                  setFocusedBtn('ext');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={onOpenExternalPlayer}
                style={[styles.topPillBtn, focusedBtn === 'ext' && styles.focusedRing]}>
                <Ionicons name="open-outline" size={14} color="#ffffff" />
                <Text style={styles.topPillText}>VLC / EXT</Text>
              </Pressable>

              {!isTV && (
                <Pressable
                  focusable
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
                  <Ionicons name="lock-open-outline" size={18} color="#ffffff" />
                </Pressable>
              )}
            </View>
          </View>

          {/* Center Transport Controls */}
          <View style={styles.centerRow} pointerEvents="box-none">
            <Pressable
              focusable
              disabled={!isSeekable}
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
              <Ionicons name="play-back" size={24} color="#ffffff" />
              <Text style={styles.skipBadgeText}>{skipSeconds}s</Text>
            </Pressable>

            <Pressable
              focusable
              hasTVPreferredFocus={isTV}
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
                color="#ffffff"
                style={!isPlaying ? { marginLeft: 3 } : undefined}
              />
            </Pressable>

            <Pressable
              focusable
              disabled={!isSeekable}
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
              <Ionicons name="play-forward" size={24} color="#ffffff" />
              <Text style={styles.skipBadgeText}>{skipSeconds}s</Text>
            </Pressable>
          </View>

          {/* Bottom Scrubber & Track Drawers */}
          <View style={styles.bottomBar}>
            <View style={styles.timeRow}>
              <Text style={styles.timeText}>{formatClockTime(displayPositionSec)}</Text>
              {!isSeekable && (
                <Text style={styles.unseekableWarn}>HTTP 200 Stream · Seeking Unavailable</Text>
              )}
              <Text style={styles.timeText}>{formatClockTime(displayDurationSec)}</Text>
            </View>

            <PlayerSeekBar
              positionMsSV={positionMsSV}
              durationMsSV={durationMsSV}
              bufferedMsSV={bufferedMsSV}
              scrubMsSV={scrubMsSV}
              isScrubbingSV={isScrubbingSV}
              isSeekable={isSeekable}
              onSeekCommit={onSeekCommit}
              onInteraction={onInteraction}
            />

            <View style={styles.bottomActions}>
              <Pressable
                focusable
                onFocus={() => {
                  setFocusedBtn('audio');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={() => onOpenDrawer('audio')}
                style={[styles.drawerBtn, focusedBtn === 'audio' && styles.focusedRing]}>
                <Ionicons name="volume-high-outline" size={16} color="#ffffff" />
                <Text style={styles.drawerBtnText}>Audio ({audioCount})</Text>
              </Pressable>

              <Pressable
                focusable
                onFocus={() => {
                  setFocusedBtn('subs');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={() => onOpenDrawer('subtitles')}
                style={[styles.drawerBtn, focusedBtn === 'subs' && styles.focusedRing]}>
                <Ionicons name="chatbox-ellipses-outline" size={16} color="#ffffff" />
                <Text style={styles.drawerBtnText}>Subtitles ({subtitleCount})</Text>
              </Pressable>

              <Pressable
                focusable
                onFocus={() => {
                  setFocusedBtn('streams');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={() => onOpenDrawer('streams')}
                style={[styles.drawerBtn, focusedBtn === 'streams' && styles.focusedRing]}>
                <Ionicons name="layers-outline" size={16} color="#ffffff" />
                <Text style={styles.drawerBtnText}>Quality & Mirrors</Text>
              </Pressable>

              <Pressable
                focusable
                onFocus={() => {
                  setFocusedBtn('speed');
                  onInteraction();
                }}
                onBlur={() => setFocusedBtn(null)}
                onPress={() => onOpenDrawer('playback')}
                style={[styles.drawerBtn, focusedBtn === 'speed' && styles.focusedRing]}>
                <Ionicons name="speedometer-outline" size={16} color="#ffffff" />
                <Text style={styles.drawerBtnText}>{playbackSpeed}x</Text>
              </Pressable>

              {hasNextEpisode && (
                <Pressable
                  focusable
                  onFocus={() => {
                    setFocusedBtn('next');
                    onInteraction();
                  }}
                  onBlur={() => setFocusedBtn(null)}
                  onPress={onPlayNextEpisode}
                  style={[styles.nextEpBtn, focusedBtn === 'next' && styles.focusedRing]}>
                  <Ionicons name="play-skip-forward" size={15} color="#000000" />
                  <Text style={styles.nextEpBtnText}>Next Ep</Text>
                </Pressable>
              )}
            </View>
          </View>
        </Animated.View>
      )}

      {/* Up Next Overlay Card */}
      {upNextSecondsLeft !== null && hasNextEpisode && (
        <View style={styles.upNextCard}>
          <Text style={styles.upNextLabel}>UP NEXT IN {upNextSecondsLeft}s</Text>
          <Text numberOfLines={1} style={styles.upNextTitle}>
            {nextEpisodeLabel || 'Next Episode'}
          </Text>
          <View style={styles.upNextActions}>
            <Pressable
              focusable
              onFocus={() => setFocusedBtn('up_cancel')}
              onBlur={() => setFocusedBtn(null)}
              onPress={onCancelUpNext}
              style={[styles.upNextCancelBtn, focusedBtn === 'up_cancel' && styles.focusedRing]}>
              <Text style={styles.upNextCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              focusable
              hasTVPreferredFocus={isTV}
              onFocus={() => setFocusedBtn('up_play')}
              onBlur={() => setFocusedBtn(null)}
              onPress={onPlayNextEpisode}
              style={[styles.upNextPlayBtn, focusedBtn === 'up_play' && styles.focusedRing]}>
              <Ionicons name="play" size={14} color="#000000" />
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
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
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
    gap: 10,
    flex: 1,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(15, 15, 22, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  topPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: 'rgba(15, 15, 22, 0.72)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  topPillText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },
  titleBlock: {
    flex: 1,
  },
  titleText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
  },
  subTitleText: {
    color: '#d1d5db',
    fontSize: 11.5,
    fontWeight: '600',
  },
  centerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 44,
  },
  transportBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(15, 15, 22, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  skipBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
    marginTop: 1,
  },
  playPauseBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(229, 9, 20, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  disabledControl: {
    opacity: 0.4,
  },
  bottomBar: {
    gap: 6,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeText: {
    color: '#f3f4f6',
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  unseekableWarn: {
    color: '#fbbf24',
    fontSize: 11,
    fontWeight: '700',
  },
  bottomActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  drawerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(15, 15, 22, 0.75)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  drawerBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  nextEpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    marginLeft: 'auto',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  nextEpBtnText: {
    color: '#000000',
    fontSize: 12,
    fontWeight: '800',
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
    backgroundColor: 'rgba(12, 12, 18, 0.85)',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  feedbackText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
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
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: 'rgba(15, 15, 22, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  unlockText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
  },
  upNextCard: {
    position: 'absolute',
    right: 22,
    bottom: 84,
    width: 240,
    padding: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(16, 16, 24, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    gap: 6,
  },
  upNextLabel: {
    color: '#f59e0b',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  upNextTitle: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: '700',
  },
  upNextActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  upNextCancelBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#252536',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  upNextCancelText: {
    color: '#d1d5db',
    fontSize: 12,
    fontWeight: '700',
  },
  upNextPlayBtn: {
    flex: 1.2,
    flexDirection: 'row',
    gap: 4,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  upNextPlayText: {
    color: '#000000',
    fontSize: 12,
    fontWeight: '800',
  },
  errorBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(8, 8, 12, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorCard: {
    width: '90%',
    maxWidth: 420,
    backgroundColor: '#14141e',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2a2a3e',
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  errorTitle: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '800',
  },
  errorMsg: {
    color: '#9ca3af',
    fontSize: 13,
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
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#e50914',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  errSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#242436',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  errBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  focusedRing: {
    borderColor: '#ffffff',
    borderWidth: 2,
  },
});
