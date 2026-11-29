import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeOut,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Polygon, Rect, Stop } from 'react-native-svg';
import { THEME } from '@/constants/theme';
import { CircuitBackdrop } from './CircuitBackdrop';
import { FrostHeading } from './FrostHeading';
import { ScaleProgressBar } from './ScaleProgressBar';

interface AnimatedSplashOverlayProps {
  ready: boolean;
  onFinish: () => void;
}

/**
 * Seamless Luminous Circuit Theater animated intro after native splash hands off on #05060f.
 */
export function AnimatedSplashOverlay({ ready, onFinish }: AnimatedSplashOverlayProps) {
  const markScale = useSharedValue(0.84);
  const markOpacity = useSharedValue(0);
  const textOpacity = useSharedValue(0);
  const textTranslateY = useSharedValue(10);
  const progressSV = useSharedValue(0.05);

  useEffect(() => {
    markOpacity.value = withTiming(1, { duration: 360, easing: Easing.out(Easing.cubic) });
    markScale.value = withSpring(1, { damping: 16, stiffness: 210 });
    textOpacity.value = withDelay(
      140,
      withTiming(1, { duration: 360, easing: Easing.out(Easing.cubic) })
    );
    textTranslateY.value = withDelay(
      140,
      withTiming(0, { duration: 380, easing: Easing.out(Easing.cubic) })
    );
    progressSV.value = withTiming(ready ? 1 : 0.72, {
      duration: 850,
      easing: Easing.out(Easing.cubic),
    });
  }, [markOpacity, markScale, textOpacity, textTranslateY, progressSV, ready]);

  useEffect(() => {
    if (!ready) return;
    progressSV.value = withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) });
    const t = setTimeout(() => {
      runOnJS(onFinish)();
    }, 1050);
    return () => clearTimeout(t);
  }, [ready, onFinish, progressSV]);

  const markStyle = useAnimatedStyle(() => ({
    opacity: markOpacity.value,
    transform: [{ scale: markScale.value }],
  }));

  const textStyle = useAnimatedStyle(() => ({
    opacity: textOpacity.value,
    transform: [{ translateY: textTranslateY.value }],
  }));

  return (
    <Animated.View exiting={FadeOut.duration(260)} style={styles.overlay}>
      <CircuitBackdrop variant="spotlight" />

      <View style={styles.center}>
        <Animated.View style={[styles.emblemCard, markStyle]}>
          <Svg width={92} height={92} viewBox="0 0 120 120">
            <Defs>
              <LinearGradient id="splashPanel" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#14182a" />
                <Stop offset="100%" stopColor="#090a14" />
              </LinearGradient>
              <LinearGradient id="splashPrism" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#d8ecf8" />
                <Stop offset="100%" stopColor="#98c0ef" />
              </LinearGradient>
            </Defs>

            {/* Housing */}
            <Rect
              x="10"
              y="10"
              width="100"
              height="100"
              rx="26"
              fill="url(#splashPanel)"
              stroke="rgba(216,236,248,0.24)"
              strokeWidth="1.6"
            />
            {/* Top circuit rail + corner registration dots */}
            <Path d="M 32 32 H 88" stroke="rgba(186,207,247,0.22)" strokeWidth="1.5" />
            <Circle cx="24" cy="24" r="2.2" fill="#c2ccff" fillOpacity="0.6" />
            <Circle cx="96" cy="24" r="2.2" fill="#c2ccff" fillOpacity="0.6" />
            <Circle cx="24" cy="96" r="2.2" fill="#98c0ef" fillOpacity="0.4" />
            <Circle cx="96" cy="96" r="2.2" fill="#98c0ef" fillOpacity="0.4" />
            {/* Cinema aperture frame + frosted play prism */}
            <Polygon points="49,47 80,65 49,83" fill="url(#splashPrism)" />
          </Svg>
        </Animated.View>

        <Animated.View style={[styles.brandBlock, textStyle]}>
          <FrostHeading gradientWordmark width={144} size={32} lineHeight={38}>
            CineBox
          </FrostHeading>
          <Text style={styles.tagline}>60fps Media3 · Luminous Theater</Text>
        </Animated.View>

        <View style={styles.progressWrap}>
          <ScaleProgressBar
            sharedProgress={progressSV}
            height={3}
            fillColor={THEME.colors.buttonGlow}
            trackColor="rgba(186, 207, 247, 0.14)"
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
    gap: 16,
  },
  emblemCard: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandBlock: {
    alignItems: 'center',
    gap: 4,
  },
  tagline: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
    fontWeight: '500',
    letterSpacing: 0.2,
  },
  progressWrap: {
    width: 148,
    marginTop: 6,
  },
});
