import React, { useState } from 'react';
import {
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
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
  onFocus?: () => void;
  onBlur?: () => void;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  focusable?: boolean;
  hasTVPreferredFocus?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'tab';
}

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
  onFocus,
  onBlur,
  style,
  textStyle,
  focusable = true,
  hasTVPreferredFocus = false,
  accessibilityLabel,
  accessibilityRole = 'button',
}: GlowingCapsuleProps) {
  const [focused, setFocused] = useState(false);
  const resolvedVariant: CapsuleVariant = active && variant === 'default' ? 'active' : variant;

  const isPrimary = resolvedVariant === 'primary';
  const isActive = resolvedVariant === 'active';
  const isDanger = resolvedVariant === 'danger';
  const isGhost = resolvedVariant === 'ghost';

  const bgColor = isPrimary
    ? (focused ? '#ffe082' : THEME.colors.primary)
    : isActive
      ? THEME.colors.capsuleFillActive
      : isDanger
        ? THEME.colors.errorMuted
        : isGhost
          ? (focused ? THEME.colors.surfaceElevated : 'transparent')
          : (focused ? THEME.colors.surfaceElevated : THEME.colors.capsuleFill);

  const borderColor = focused
    ? (isPrimary ? '#ffffff' : THEME.colors.primary)
    : isPrimary || isActive
      ? THEME.colors.primary
      : isDanger
        ? 'rgba(242, 99, 123, 0.45)'
        : isGhost
          ? THEME.colors.borderSubtle
          : THEME.colors.capsuleBorder;

  const inkColor = isDanger
    ? THEME.colors.error
    : isPrimary
      ? THEME.colors.background
      : isActive || focused
        ? THEME.colors.text
        : THEME.colors.actionInk;

  const height = size === 'lg' ? 50 : size === 'sm' ? (Platform.isTV ? 48 : 42) : 46;
  const paddingHorizontal = label ? (size === 'sm' ? 14 : size === 'lg' ? 20 : 16) : 0;
  const minWidth = label ? undefined : height;
  const iconSize = size === 'sm' ? 15 : size === 'lg' ? 18 : 16;

  return (
    <Pressable
      focusable={focusable && !disabled}
      hasTVPreferredFocus={hasTVPreferredFocus}
      disabled={disabled}
      hitSlop={Platform.isTV ? undefined : 3}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ selected: active, disabled }}
      accessibilityLabel={accessibilityLabel || label}
      onPress={onPress}
      onFocus={() => {
        setFocused(true);
        onFocus?.();
      }}
      onBlur={() => {
        setFocused(false);
        onBlur?.();
      }}
      style={({ pressed }) => [
        styles.capsule,
        {
          minHeight: height,
          minWidth,
          paddingHorizontal,
          backgroundColor: bgColor,
          borderColor,
          borderWidth: focused || Platform.isTV ? 2 : 1,
          opacity: disabled ? 0.45 : 1,
          transform: focused && Platform.isTV ? [{ scale: 1.06 }] : undefined,
        },
        focused && isPrimary && styles.focusedPrimaryRing,
        pressed && { opacity: 0.8 },
        style,
      ]}>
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
    </Pressable>
  );
}

const styles = StyleSheet.create({
  capsule: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0,
  },
  labelSm: {
    fontSize: 13,
  },
  labelLg: {
    fontSize: 15,
    fontWeight: '700',
  },
  badge: {
    backgroundColor: 'rgba(246, 199, 82, 0.16)',
    borderRadius: THEME.borderRadius.full,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  badgeText: {
    color: THEME.colors.primary,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  focusedPrimaryRing: {
    shadowColor: '#ffffff',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 8,
  },
});
