import React from 'react';
import { StyleSheet, Text, View, Pressable, ViewStyle, StyleProp } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';

interface RuledEyebrowProps {
  label: string;
  actionLabel?: string;
  onActionPress?: () => void;
  style?: StyleProp<ViewStyle>;
  centered?: boolean;
}

/**
 * Sentence-case muted label flanked by fading horizontal hairlines (design.md Ruled Eyebrow).
 * Replaces loud uppercase boxy section headers cleanly.
 */
export function RuledEyebrow({
  label,
  actionLabel,
  onActionPress,
  style,
  centered = false,
}: RuledEyebrowProps) {
  return (
    <View style={[styles.container, style]}>
      {centered ? (
        <View style={styles.ruleFlex}>
          <Svg height={1} width="100%">
            <Defs>
              <LinearGradient id="ruleLeft" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#98c0ef" stopOpacity="0" />
                <Stop offset="100%" stopColor="#98c0ef" stopOpacity="0.22" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="1" fill="url(#ruleLeft)" />
          </Svg>
        </View>
      ) : null}

      <View style={styles.labelWrap}>
        <View style={styles.dot} />
        <Text style={styles.label}>{label}</Text>
      </View>

      <View style={styles.ruleFlex}>
        <Svg height={1} width="100%">
          <Defs>
            <LinearGradient id="ruleRight" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor="#98c0ef" stopOpacity="0.22" />
              <Stop offset="100%" stopColor="#98c0ef" stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="1" fill="url(#ruleRight)" />
        </Svg>
      </View>

      {actionLabel && onActionPress ? (
        <Pressable onPress={onActionPress} style={styles.actionBtn} hitSlop={8}>
          <Text style={styles.actionText}>{actionLabel}</Text>
          <Ionicons name="chevron-forward" size={12} color={THEME.colors.actionInk} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  ruleFlex: {
    flex: 1,
    height: 1,
    justifyContent: 'center',
  },
  labelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: THEME.colors.headingBlue,
    opacity: 0.7,
  },
  label: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  actionText: {
    color: THEME.colors.actionInk,
    fontSize: 12,
    fontWeight: '500',
  },
});
