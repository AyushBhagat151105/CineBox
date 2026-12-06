import React from 'react';
import { StyleSheet, View, ViewStyle, StyleProp } from 'react-native';
import { THEME } from '@/constants/theme';

interface LuminousGlassCardProps {
  children: React.ReactNode;
  tone?: 'tile' | 'glass' | 'surface' | 'wash';
  radius?: number;
  cornerDots?: boolean;
  glintBorder?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Flat Screening Room surface panel with crisp border and optional gold focus/highlight border.
 */
export function LuminousGlassCard({
  children,
  tone = 'glass',
  radius = THEME.borderRadius.md,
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
          borderColor: glintBorder ? THEME.colors.primary : THEME.colors.border,
          borderWidth: glintBorder ? 2 : 1,
        },
        style,
      ]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    position: 'relative',
  },
});
