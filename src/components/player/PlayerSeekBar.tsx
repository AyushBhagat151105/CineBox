import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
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

  const updatePreview = (sec: number | null) => {
    setScrubPreviewSec(sec);
  };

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
      if (onInteraction) scheduleOnRN(onInteraction);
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
      if (onInteraction) scheduleOnRN(onInteraction);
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
      scheduleOnRN(onSeekCommit, targetMs);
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
      scheduleOnRN(onSeekCommit, targetMs);
      if (onInteraction) scheduleOnRN(onInteraction);
    },
  });

  const composed = useCompetingGestures(panGesture, tapGesture);

  const bufferedStyle = useAnimatedStyle(() => {
    const dur = durationMsSV.value;
    if (dur <= 0) return { width: '0%' };
    const pct = Math.max(0, Math.min(100, (bufferedMsSV.value / dur) * 100));
    return { width: `${pct}%` };
  });

  const progressStyle = useAnimatedStyle(() => {
    const dur = durationMsSV.value;
    if (dur <= 0) return { width: '0%' };
    const activeMs = isScrubbingSV.value ? scrubMsSV.value : positionMsSV.value;
    const pct = Math.max(0, Math.min(100, (activeMs / dur) * 100));
    return { width: `${pct}%` };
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
    height: 30,
    justifyContent: 'center',
    position: 'relative',
  },
  trackBg: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    overflow: 'hidden',
    position: 'relative',
  },
  trackBuffered: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  trackFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#e50914',
  },
  trackFillUnseekable: {
    backgroundColor: '#f59e0b',
  },
  thumb: {
    position: 'absolute',
    left: 0,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#e50914',
    borderWidth: 2,
    borderColor: '#ffffff',
    elevation: 4,
  },
  scrubBubble: {
    position: 'absolute',
    bottom: 34,
    width: 64,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(12, 12, 18, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
  },
  scrubBubbleText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
});
