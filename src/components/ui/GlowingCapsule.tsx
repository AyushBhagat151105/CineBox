import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle, TextStyle, StyleProp } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';

export type CapsuleVariant = 'default' | 'primary' | 'active' | 'ghost' | 'danger';
export type CapsuleSize = 'sm' | 'md' | 'lg';

interface GlowingCapsuleProps {
  label?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  trailingIcon?: keyof typeof Ionicons.glyphMap;
  variant?: CapsuleVariant;
  size?: CapsuleSize;
  active?: boolean;
  disabled?: boolean;
  badge?: string | number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  focusable?: boolean;
  accessibilityLabel?: string;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Illuminated 36px capsule button per design.md:
 * low-alpha blue wash (#10121d), crisp upper rim, #d1e4fa ink, and #c2ccff active/focus glint.
 */
export function GlowingCapsule({
  label,
  icon,
  trailingIcon,
  variant = 'default',
  size = 'md',
  active = false,
  disabled = false,
  badge,
  onPress,
  style,
  textStyle,
  focusable = true,
  accessibilityLabel,
}: GlowingCapsuleProps) {
  const [focused, setFocused] = useState(false);
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const resolvedVariant: CapsuleVariant = active && variant === 'default' ? 'active' : variant;

  const isPrimary = resolvedVariant === 'primary';
  const isActive = resolvedVariant === 'active';
  const isDanger = resolvedVariant === 'danger';
  const isGhost = resolvedVariant === 'ghost';

  const bgColor = isPrimary
    ? 'rgba(186, 214, 247, 0.14)'
    : isActive
      ? THEME.colors.capsuleFillActive
      : isDanger
        ? THEME.colors.errorMuted
        : isGhost
          ? 'transparent'
          : THEME.colors.capsuleFill;

  const borderColor = focused
    ? THEME.colors.buttonGlow
    : isPrimary || isActive
      ? 'rgba(194, 204, 255, 0.34)'
      : isDanger
        ? 'rgba(242, 99, 123, 0.35)'
        : isGhost
          ? THEME.colors.borderSubtle
          : THEME.colors.capsuleBorder;

  const inkColor = isDanger
    ? THEME.colors.error
    : isPrimary || isActive || focused
      ? THEME.colors.headingLight
      : THEME.colors.actionInk;

  const height = (size === 'sm' ? 30 : size === 'lg' ? 42 : 36) + (Platform.isTV ? 8 : 0);
  const paddingHorizontal = label ? (size === 'sm' ? 12 : size === 'lg' ? 18 : 16) : 0;
  const minWidth = label ? undefined : height;
  const iconSize = size === 'sm' ? 13 : size === 'lg' ? 16 : 14;

  return (
    <AnimatedPressable
      focusable={focusable && !disabled}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPressIn={() => {
        scale.value = withSpring(THEME.motion.pressScale, { damping: 18, stiffness: 320 });
      }}
      onPressOut={() => {
        scale.value = withSpring(1, { damping: 16, stiffness: 260 });
      }}
      style={[
        styles.capsule,
        {
          height,
          minWidth,
          paddingHorizontal,
          backgroundColor: bgColor,
          borderColor,
          opacity: disabled ? 0.45 : 1,
        },
        Platform.isTV && focused && { borderWidth: 2, borderColor: THEME.colors.headingLight },
        animatedStyle,
        style,
      ]}>
      {/* Cool upper rim highlight inside top edge */}
      <View
        pointerEvents="none"
        style={[
          styles.upperRim,
          {
            backgroundColor: isPrimary || isActive
              ? 'rgba(216, 236, 248, 0.34)'
              : THEME.colors.upperRim,
          },
        ]}
      />

      {icon ? <Ionicons name={icon} size={iconSize} color={inkColor} /> : null}
      {label ? (
        <Text
          numberOfLines={1}
          style={[
            styles.label,
            size === 'sm' && styles.labelSm,
            size === 'lg' && styles.labelLg,
            { color: inkColor },
            Platform.isTV && { fontSize: 16 },
            textStyle,
          ]}>
          {label}
        </Text>
      ) : null}
      {badge !== undefined ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
      {trailingIcon ? <Ionicons name={trailingIcon} size={iconSize} color={inkColor} /> : null}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  upperRim: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 1,
    opacity: 0.7,
  },
  label: {
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: 0,
  },
  labelSm: {
    fontSize: 12,
  },
  labelLg: {
    fontSize: 14,
    fontWeight: '600',
  },
  badge: {
    backgroundColor: 'rgba(194, 204, 255, 0.14)',
    borderRadius: THEME.borderRadius.full,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  badgeText: {
    color: THEME.colors.buttonGlow,
    fontSize: 10,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
