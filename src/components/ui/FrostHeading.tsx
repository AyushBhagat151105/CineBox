import React from 'react';
import { Platform, StyleSheet, Text, TextStyle, StyleProp } from 'react-native';
import { THEME } from '@/constants/theme';

interface FrostHeadingProps {
  children: string;
  size?: number;
  lineHeight?: number;
  numberOfLines?: number;
  gradientWordmark?: boolean;
  serif?: boolean;
  width?: number;
  style?: StyleProp<TextStyle>;
}

const DISPLAY_FONT = Platform.OS === 'ios' ? 'Georgia' : 'serif';

export function FrostHeading({
  children,
  size = 24,
  lineHeight,
  numberOfLines = 2,
  gradientWordmark = false,
  serif = true,
  style,
}: FrostHeadingProps) {
  const computedLineHeight = lineHeight ?? Math.round(size * 1.18);
  const useSerif = serif || gradientWordmark;

  return (
    <Text
      numberOfLines={numberOfLines}
      style={[
        styles.heading,
        useSerif && styles.serif,
        {
          fontSize: size,
          lineHeight: computedLineHeight,
        },
        style,
      ]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  heading: {
    color: THEME.colors.text,
    fontWeight: '600',
    letterSpacing: 0,
  },
  serif: {
    fontFamily: DISPLAY_FONT,
    fontWeight: '400',
  },
});
