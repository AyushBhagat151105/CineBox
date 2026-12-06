import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle, StyleProp } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';

interface RuledEyebrowProps {
  label: string;
  actionLabel?: string;
  onActionPress?: () => void;
  style?: StyleProp<ViewStyle>;
  centered?: boolean;
}

export function RuledEyebrow({
  label,
  actionLabel,
  onActionPress,
  style,
  centered = false,
}: RuledEyebrowProps) {
  const [actionFocused, setActionFocused] = useState(false);

  return (
    <View style={[styles.container, style]}>
      {centered ? <View style={styles.ruleLine} /> : null}

      <View style={styles.labelWrap}>
        <View style={styles.dot} />
        <Text style={styles.label}>{label}</Text>
      </View>

      <View style={styles.ruleLine} />

      {actionLabel && onActionPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          focusable
          onFocus={() => setActionFocused(true)}
          onBlur={() => setActionFocused(false)}
          onPress={onActionPress}
          style={({ pressed }) => [
            styles.actionBtn,
            actionFocused && styles.actionBtnFocused,
            pressed && { opacity: 0.8 },
          ]}
          hitSlop={8}>
          <Text style={[styles.actionText, actionFocused && styles.actionTextFocused]}>
            {actionLabel}
          </Text>
          <Ionicons
            name="chevron-forward"
            size={14}
            color={actionFocused ? THEME.colors.primary : THEME.colors.textSecondary}
          />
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
  ruleLine: {
    flex: 1,
    height: 1,
    backgroundColor: THEME.colors.borderSubtle,
  },
  labelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: THEME.colors.primary,
  },
  label: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minHeight: Platform.isTV ? 44 : 36,
    paddingHorizontal: 10,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  actionBtnFocused: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  actionText: {
    color: THEME.colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  actionTextFocused: {
    color: THEME.colors.primary,
  },
});
