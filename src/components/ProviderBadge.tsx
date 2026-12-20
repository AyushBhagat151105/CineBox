import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ProviderId } from '@/types';
import { getProviderLabel } from '@/utils';
import { THEME } from '@/constants/theme';

interface ProviderBadgeProps {
  provider: ProviderId;
  size?: 'small' | 'medium';
}

const PROVIDER_CONFIG: Record<ProviderId, { label: string; tint: string }> = {
  hdhub4u: {
    label: getProviderLabel('hdhub4u'),
    tint: THEME.colors.headingBlue,
  },
  fourkhdhub: {
    label: getProviderLabel('fourkhdhub'),
    tint: THEME.colors.buttonGlow,
  },
  dudefilms: {
    label: getProviderLabel('dudefilms'),
    tint: THEME.colors.success,
  },
  zorotv: {
    label: getProviderLabel('zorotv'),
    tint: '#4ade80',
  },
};

export const ProviderBadge: React.FC<ProviderBadgeProps> = ({ provider, size = 'small' }) => {
  const config = PROVIDER_CONFIG[provider] || {
    label: provider,
    tint: THEME.colors.actionInk,
  };
  const isSmall = size === 'small';

  return (
    <View style={[styles.badge, isSmall ? styles.smallBadge : styles.mediumBadge]}>
      <View style={[styles.dot, { backgroundColor: config.tint }]} />
      <Text
        style={[
          styles.text,
          { color: config.tint },
          isSmall ? styles.smallText : styles.mediumText,
        ]}>
        {config.label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  smallBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  mediumBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  text: {
    fontWeight: '600',
  },
  smallText: {
    fontSize: 10,
  },
  mediumText: {
    fontSize: 11.5,
  },
});
