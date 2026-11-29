import React, { useMemo } from 'react';
import { StyleSheet, Text, TextStyle, StyleProp, View } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg';
import { THEME } from '@/constants/theme';

interface FrostHeadingProps {
  children: string;
  size?: number;
  lineHeight?: number;
  numberOfLines?: number;
  gradientWordmark?: boolean;
  width?: number;
  style?: StyleProp<TextStyle>;
}

let gradientSeq = 0;

/**
 * Illuminated heading text per design.md:
 * uses SVG vertical gradient (#d8ecf8 -> #98c0ef) for single-line wordmarks
 * and soft luminous frost text with subtle cool glow for wrapping movie titles.
 */
export function FrostHeading({
  children,
  size = 24,
  lineHeight,
  numberOfLines = 2,
  gradientWordmark = false,
  width = 140,
  style,
}: FrostHeadingProps) {
  const gradId = useMemo(() => `frostGrad_${++gradientSeq}`, []);
  const computedLineHeight = lineHeight ?? Math.round(size * 1.18);

  if (gradientWordmark) {
    const svgHeight = computedLineHeight + 4;
    return (
      <View style={{ width, height: svgHeight, justifyContent: 'center' }}>
        <Svg width={width} height={svgHeight}>
          <Defs>
            <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={THEME.colors.headingLight} />
              <Stop offset="100%" stopColor={THEME.colors.headingBlue} />
            </LinearGradient>
          </Defs>
          <SvgText
            fill={`url(#${gradId})`}
            fontSize={size}
            fontWeight="600"
            letterSpacing="0.4"
            x="0"
            y={size}>
            {children}
          </SvgText>
        </Svg>
      </View>
    );
  }

  return (
    <Text
      numberOfLines={numberOfLines}
      style={[
        styles.heading,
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
    color: THEME.colors.headingLight,
    fontWeight: '600',
    letterSpacing: 0,
    textShadowColor: THEME.colors.primaryGlow,
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 12,
  },
});
