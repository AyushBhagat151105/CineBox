import React from 'react';
import { StyleSheet, View, ViewStyle, StyleProp } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

interface CircuitBackdropProps {
  style?: StyleProp<ViewStyle>;
  variant?: 'spotlight' | 'lattice';
}

/**
 * Lightweight SVG circuit-board staging with orthogonal chamfer paths,
 * corner registration dots, and subtle cool spotlight wash (design.md).
 */
export function CircuitBackdrop({ style, variant = 'spotlight' }: CircuitBackdropProps) {
  return (
    <View pointerEvents="none" style={[styles.container, style]}>
      <Svg width="100%" height="100%" viewBox="0 0 390 280" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="spotGlow" cx="50%" cy="18%" r="68%">
            <Stop offset="0%" stopColor="#98c0ef" stopOpacity={variant === 'spotlight' ? '0.18' : '0.09'} />
            <Stop offset="48%" stopColor="#663af3" stopOpacity="0.04" />
            <Stop offset="100%" stopColor="#05060f" stopOpacity="0" />
          </RadialGradient>
        </Defs>

        <Rect x="0" y="0" width="390" height="280" fill="url(#spotGlow)" />

        {/* Orthogonal chamfered circuit traces */}
        <Path
          d="M 18 42 H 92 L 108 58 H 282 L 298 42 H 372"
          stroke="rgba(186, 207, 247, 0.11)"
          strokeWidth="1"
          fill="none"
        />
        <Path
          d="M 48 16 V 76 L 64 92 V 210 L 48 226 V 264"
          stroke="rgba(186, 207, 247, 0.07)"
          strokeWidth="1"
          fill="none"
        />
        <Path
          d="M 342 16 V 76 L 326 92 V 210 L 342 226 V 264"
          stroke="rgba(186, 207, 247, 0.07)"
          strokeWidth="1"
          fill="none"
        />
        <Path
          d="M 110 236 H 280"
          stroke="rgba(186, 207, 247, 0.09)"
          strokeWidth="1"
          strokeDasharray="4 4"
          fill="none"
        />

        {/* Registration nodes */}
        <Circle cx="18" cy="42" r="2.2" fill="#98c0ef" fillOpacity="0.45" />
        <Circle cx="372" cy="42" r="2.2" fill="#98c0ef" fillOpacity="0.45" />
        <Circle cx="108" cy="58" r="2" fill="#c2ccff" fillOpacity="0.55" />
        <Circle cx="282" cy="58" r="2" fill="#c2ccff" fillOpacity="0.55" />
        <Circle cx="64" cy="92" r="1.8" fill="#98c0ef" fillOpacity="0.3" />
        <Circle cx="326" cy="92" r="1.8" fill="#98c0ef" fillOpacity="0.3" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
});
