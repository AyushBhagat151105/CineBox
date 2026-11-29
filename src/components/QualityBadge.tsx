import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { THEME } from '@/constants/theme';

interface QualityBadgeProps {
  quality: string;
  isDualAudio?: boolean;
}

export const QualityBadge: React.FC<QualityBadgeProps> = ({ quality, isDualAudio }) => {
  const is4K = /4k|2160/i.test(quality);
  const is1080 = /1080/i.test(quality);

  const label = is4K ? '4K UHD' : is1080 ? '1080p' : quality;
  const inkColor = is4K
    ? THEME.colors.headingLight
    : is1080
      ? THEME.colors.headingBlue
      : THEME.colors.actionInk;

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.badge,
          is4K && styles.badgeGlint,
        ]}>
        <Text style={[styles.text, { color: inkColor }]}>{label}</Text>
      </View>
      {isDualAudio ? (
        <View style={styles.dualAudio}>
          <Text style={styles.dualText}>Dual Audio</Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
  },
  badgeGlint: {
    borderColor: 'rgba(194, 204, 255, 0.34)',
  },
  text: {
    fontSize: 10.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  dualAudio: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.successMuted,
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.3)',
  },
  dualText: {
    color: THEME.colors.success,
    fontSize: 10,
    fontWeight: '600',
  },
});
