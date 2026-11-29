import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { THEME } from '@/constants/theme';
import { formatClockTime } from '@/utils';

interface PlayerSeekBarProps {
  positionMsSV: SharedValue<number>;
  durationMsSV: SharedValue<number>;
  bufferedMsSV: SharedValue<number>;
  scrubMsSV: SharedValue<number>;
  isScrubbingSV: SharedValue<boolean>;
  isSeekable: boolean;
  onSeekCommit: (positionMs: number) => void;
  onInteraction?: () => void;
}

export const PlayerSeekBar: React.FC<PlayerSeekBarProps> = ({
  positionMsSV,
  durationMsSV,
  bufferedMsSV,
  scrubMsSV,
  isScrubbingSV,
  isSeekable,
  onSeekCommit,
  onInteraction,
}) => {
  const trackWidthSV = useSharedValue(1);
  const lastPreviewSecSV = useSharedValue(-1);
  const [scrubPreviewSec, setScrubPreviewSec] = useState<number | null>(null);

  const onSeekCommitRef = useRef(onSeekCommit);
  onSeekCommitRef.current = onSeekCommit;
  const onInteractionRef = useRef(onInteraction);
  onInteractionRef.current = onInteraction;

  const updatePreview = useCallback((sec: number | null) => {
    setScrubPreviewSec(sec);
  }, []);

  const commitSeek = useCallback((targetMs: number) => {
    onSeekCommitRef.current(targetMs);
  }, []);

  const notifyInteraction = useCallback(() => {
    onInteractionRef.current?.();
  }, []);

  const panGesture = usePanGesture({
    enabled: isSeekable,
    activeOffsetX: [-4, 4],
    hitSlop: { top: 16, bottom: 16, left: 10, right: 10 },
    onBegin: (e) => {
      'worklet';
      const dur = durationMsSV.value;
      const w = trackWidthSV.value;
      if (dur <= 0 || w <= 0) return;
      isScrubbingSV.value = true;
      const ratio = Math.max(0, Math.min(1, e.x / w));
      const targetMs = ratio * dur;
      scrubMsSV.value = targetMs;
      const sec = Math.floor(targetMs / 1000);
      lastPreviewSecSV.value = sec;
      scheduleOnRN(updatePreview, sec);
      scheduleOnRN(notifyInteraction);
    },
    onUpdate: (e) => {
      'worklet';
      const dur = durationMsSV.value;
      const w = trackWidthSV.value;
      if (dur <= 0 || w <= 0) return;
      const ratio = Math.max(0, Math.min(1, e.x / w));
      const targetMs = ratio * dur;
      scrubMsSV.value = targetMs;
      const sec = Math.floor(targetMs / 1000);
      if (sec !== lastPreviewSecSV.value) {
        lastPreviewSecSV.value = sec;
        scheduleOnRN(updatePreview, sec);
      }
      scheduleOnRN(notifyInteraction);
    },
    onFinalize: (e) => {
      'worklet';
      const dur = durationMsSV.value;
      const w = trackWidthSV.value;
      const wasScrubbing = isScrubbingSV.value;
      isScrubbingSV.value = false;
      lastPreviewSecSV.value = -1;
      scheduleOnRN(updatePreview, null);
      if (!wasScrubbing || dur <= 0 || w <= 0) return;

      const ratio = Math.max(0, Math.min(1, e.x / w));
      const targetMs = ratio * dur;
      positionMsSV.value = targetMs;
      scheduleOnRN(commitSeek, targetMs);
    },
  });

  const tapGesture = useTapGesture({
    enabled: isSeekable,
    hitSlop: { top: 16, bottom: 16, left: 10, right: 10 },
    onActivate: (e) => {
      'worklet';
      const dur = durationMsSV.value;
      const w = trackWidthSV.value;
      if (dur <= 0 || w <= 0) return;
      const ratio = Math.max(0, Math.min(1, e.x / w));
      const targetMs = ratio * dur;
      positionMsSV.value = targetMs;
      scheduleOnRN(commitSeek, targetMs);
      scheduleOnRN(notifyInteraction);
    },
  });

  const composed = useCompetingGestures(panGesture, tapGesture);

  // Pure GPU-thread scaleX transforms (zero Yoga layout recalculation during scrub)
  const bufferedStyle = useAnimatedStyle(() => {
    const dur = durationMsSV.value;
    if (dur <= 0) return { transform: [{ scaleX: 0 }] };
    const ratio = Math.max(0, Math.min(1, bufferedMsSV.value / dur));
    return { transform: [{ scaleX: ratio }] };
  });

  const progressStyle = useAnimatedStyle(() => {
    const dur = durationMsSV.value;
    if (dur <= 0) return { transform: [{ scaleX: 0 }] };
    const activeMs = isScrubbingSV.value ? scrubMsSV.value : positionMsSV.value;
    const ratio = Math.max(0, Math.min(1, activeMs / dur));
    return { transform: [{ scaleX: ratio }] };
  });

  const thumbStyle = useAnimatedStyle(() => {
    const dur = durationMsSV.value;
    const w = trackWidthSV.value;
    if (dur <= 0 || w <= 0) {
      return { transform: [{ translateX: 0 }, { scale: 0 }] };
    }
    const activeMs = isScrubbingSV.value ? scrubMsSV.value : positionMsSV.value;
    const ratio = Math.max(0, Math.min(1, activeMs / dur));
    const x = ratio * w;
    return {
      transform: [
        { translateX: x - 8 },
        { scale: withSpring(isScrubbingSV.value ? 1.35 : 1, { damping: 18, stiffness: 260 }) },
      ],
    };
  });

  const bubbleStyle = useAnimatedStyle(() => {
    const dur = durationMsSV.value;
    const w = trackWidthSV.value;
    if (!isScrubbingSV.value || dur <= 0 || w <= 0) {
      return { opacity: 0, transform: [{ translateX: 0 }] };
    }
    const ratio = Math.max(0, Math.min(1, scrubMsSV.value / dur));
    const clampedX = Math.max(28, Math.min(w - 28, ratio * w));
    return {
      opacity: 1,
      transform: [{ translateX: clampedX - 32 }],
    };
  });

  return (
    <View style={styles.wrapper}>
      {scrubPreviewSec !== null && (
        <Animated.View pointerEvents="none" style={[styles.scrubBubble, bubbleStyle]}>
          <Text style={styles.scrubBubbleText}>{formatClockTime(scrubPreviewSec)}</Text>
        </Animated.View>
      )}

      <GestureDetector gesture={composed}>
        <View
          style={styles.touchArea}
          onLayout={(e) => {
            trackWidthSV.value = Math.max(1, e.nativeEvent.layout.width);
          }}>
          <View style={styles.trackBg}>
            <Animated.View style={[styles.trackBuffered, bufferedStyle]} />
            <Animated.View
              style={[
                styles.trackFill,
                !isSeekable && styles.trackFillUnseekable,
                progressStyle,
              ]}
            />
          </View>
          {isSeekable && <Animated.View style={[styles.thumb, thumbStyle]} />}
        </View>
      </GestureDetector>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    position: 'relative',
    justifyContent: 'center',
  },
  touchArea: {
    height: 32,
    justifyContent: 'center',
    position: 'relative',
  },
  trackBg: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(186, 207, 247, 0.16)',
    overflow: 'hidden',
    position: 'relative',
  },
  trackBuffered: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(186, 207, 247, 0.28)',
    transformOrigin: 'left',
  },
  trackFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: THEME.colors.demoPurple,
    transformOrigin: 'left',
  },
  trackFillUnseekable: {
    backgroundColor: THEME.colors.warning,
  },
  thumb: {
    position: 'absolute',
    left: 0,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: THEME.colors.buttonGlow,
    borderWidth: 2,
    borderColor: THEME.colors.headingLight,
  },
  scrubBubble: {
    position: 'absolute',
    bottom: 36,
    width: 64,
    paddingVertical: 4,
    borderRadius: 9999,
    backgroundColor: 'rgba(9, 10, 20, 0.94)',
    borderWidth: 1,
    borderColor: THEME.colors.upperRim,
    alignItems: 'center',
  },
  scrubBubbleText: {
    color: THEME.colors.headingLight,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
