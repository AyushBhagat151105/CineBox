import React, { useEffect } from 'react';
import { StyleSheet, View, ViewStyle, StyleProp } from 'react-native';
import Animated, {
  Easing,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { THEME } from '@/constants/theme';

interface ScaleProgressBarProps {
  /** Progress between 0 and 1 (ignored if `sharedProgress` is supplied). */
  progress?: number;
  /** Optional UI-thread SharedValue between 0 and 1 for 60fps scrubbars. */
  sharedProgress?: SharedValue<number>;
  height?: number;
  fillColor?: string;
  trackColor?: string;
  style?: StyleProp<ViewStyle>;
  animated?: boolean;
}

/**
 * Pure GPU-thread scaleX progress bar replacing layout-thrashing width strings.
 */
export function ScaleProgressBar(props: ScaleProgressBarProps) {
  const {
    progress = 0,
    sharedProgress,
    height = 3,
    fillColor = THEME.colors.buttonGlow,
    trackColor = 'rgba(237, 233, 223, 0.14)',
    style,
    animated = true,
  } = props;

  if (!animated && !sharedProgress) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
    return (
      <View
        style={[
          styles.track,
          {
            height,
            borderRadius: height / 2,
            backgroundColor: trackColor,
          },
          style,
        ]}>
        <View
          style={{
            height,
            width: `${Math.round(clamped * 1000) / 10}%`,
            borderRadius: height / 2,
            backgroundColor: fillColor,
          }}
        />
      </View>
    );
  }

  return <AnimatedScaleProgressBar {...props} />;
}

function AnimatedScaleProgressBar({
  progress = 0,
  sharedProgress,
  height = 3,
  fillColor = THEME.colors.buttonGlow,
  trackColor = 'rgba(237, 233, 223, 0.14)',
  style,
  animated = true,
}: ScaleProgressBarProps) {
  const internalProgress = useSharedValue(Math.max(0, Math.min(1, progress)));

  useEffect(() => {
    if (sharedProgress) return;
    const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
    if (animated) {
      internalProgress.value = withTiming(clamped, {
        duration: 240,
        easing: Easing.out(Easing.cubic),
      });
    } else {
      internalProgress.value = clamped;
    }
  }, [progress, animated, sharedProgress, internalProgress]);

  const fillStyle = useAnimatedStyle(() => {
    const val = sharedProgress ? sharedProgress.value : internalProgress.value;
    const clamped = val < 0 ? 0 : val > 1 ? 1 : val;
    return {
      transform: [{ scaleX: clamped }],
    };
  });

  return (
    <View
      style={[
        styles.track,
        {
          height,
          borderRadius: height / 2,
          backgroundColor: trackColor,
        },
        style,
      ]}>
      <Animated.View
        style={[
          styles.fill,
          {
            height,
            borderRadius: height / 2,
            backgroundColor: fillColor,
            transformOrigin: 'left',
          },
          fillStyle,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  fill: {
    width: '100%',
  },
});
