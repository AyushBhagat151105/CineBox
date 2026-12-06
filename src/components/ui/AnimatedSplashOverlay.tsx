import React, { useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';
import { FrostHeading } from './FrostHeading';
import { ScaleProgressBar } from './ScaleProgressBar';

interface AnimatedSplashOverlayProps {
  ready: boolean;
  onFinish: () => void;
}

export function AnimatedSplashOverlay({ ready, onFinish }: AnimatedSplashOverlayProps) {
  const reducedMotion = useReducedMotion();
  const markOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const progressSV = useSharedValue(ready ? 1 : 0.35);

  useEffect(() => {
    if (!reducedMotion) {
      markOpacity.set(withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic) }));
      progressSV.set(
        withTiming(ready ? 1 : 0.72, {
          duration: ready ? 420 : 800,
          easing: Easing.out(Easing.cubic),
        })
      );
    } else {
      markOpacity.set(1);
      progressSV.set(ready ? 1 : 0.72);
    }

    if (!ready) return;
    const t = setTimeout(onFinish, reducedMotion ? 180 : 620);
    return () => clearTimeout(t);
  }, [ready, reducedMotion, onFinish, markOpacity, progressSV]);

  const markStyle = useAnimatedStyle(() => ({
    opacity: markOpacity.value,
  }));

  return (
    <Animated.View
      exiting={reducedMotion ? undefined : FadeOut.duration(200)}
      style={styles.overlay}>
      <View style={styles.center}>
        <Animated.View style={[styles.emblemCard, markStyle]}>
          <View style={styles.markFrame}>
            <Ionicons name="film-outline" size={38} color={THEME.colors.primary} />
          </View>
          <FrostHeading serif size={34} lineHeight={40}>
            CineBox
          </FrostHeading>
          <Text style={styles.tagline}>
            {Platform.isTV ? 'Screening Room · Android TV' : 'Screening Room'}
          </Text>
        </Animated.View>

        <View style={styles.progressWrap}>
          <ScaleProgressBar
            sharedProgress={progressSV}
            height={3}
            fillColor={THEME.colors.primary}
            trackColor={THEME.colors.borderSubtle}
          />
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: THEME.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
  },
  emblemCard: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  markFrame: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagline: {
    color: THEME.colors.textMuted,
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: 0.3,
  },
  progressWrap: {
    width: 148,
  },
});
