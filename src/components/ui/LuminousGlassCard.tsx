import React from 'react';
import { StyleSheet, View, ViewStyle, StyleProp } from 'react-native';
import { THEME } from '@/constants/theme';

interface LuminousGlassCardProps {
  children: React.ReactNode;
  tone?: 'tile' | 'glass' | 'wash';
  radius?: number;
  cornerDots?: boolean;
  glintBorder?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Low-alpha luminous panel (#070811 / #090a14 / #10121d) with cool upper rim highlight
 * and optional 3px circuit registration dots in corners (zero heavy exterior shadow).
 */
export function LuminousGlassCard({
  children,
  tone = 'glass',
  radius = THEME.borderRadius.lg,
  cornerDots = false,
  glintBorder = false,
  style,
}: LuminousGlassCardProps) {
  const backgroundColor =
    tone === 'tile'
      ? THEME.colors.tile
      : tone === 'wash'
        ? THEME.colors.surfaceElevated
        : THEME.colors.surface;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor,
          borderRadius: radius,
          borderColor: glintBorder ? 'rgba(194, 204, 255, 0.35)' : THEME.colors.border,
        },
        style,
      ]}>
      {/* Inset upper rim light line */}
      <View
        pointerEvents="none"
        style={[
          styles.upperRim,
          {
            left: Math.min(20, Math.round(radius * 0.7)),
            right: Math.min(20, Math.round(radius * 0.7)),
            backgroundColor: glintBorder ? THEME.colors.buttonGlow : THEME.colors.upperRim,
          },
        ]}
      />

      {cornerDots ? (
        <>
          <View pointerEvents="none" style={[styles.dot, styles.dotTL]} />
          <View pointerEvents="none" style={[styles.dot, styles.dotTR]} />
          <View pointerEvents="none" style={[styles.dot, styles.dotBL]} />
          <View pointerEvents="none" style={[styles.dot, styles.dotBR]} />
        </>
      ) : null}

      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  upperRim: {
    position: 'absolute',
    top: 0,
    height: 1,
    opacity: 0.75,
    zIndex: 1,
  },
  dot: {
    position: 'absolute',
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: THEME.colors.headingBlue,
    opacity: 0.36,
    zIndex: 2,
  },
  dotTL: { top: 8, left: 8 },
  dotTR: { top: 8, right: 8 },
  dotBL: { bottom: 8, left: 8 },
  dotBR: { bottom: 8, right: 8 },
});
