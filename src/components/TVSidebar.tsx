import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';

interface NavItem {
  id: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  path: '/(tabs)' | '/(tabs)/search' | '/(tabs)/downloads' | '/(tabs)/settings';
}

const TOP_NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', icon: 'film-outline', path: '/(tabs)' },
  { id: 'search', label: 'Search', icon: 'search-outline', path: '/(tabs)/search' },
];

const BOTTOM_NAV_ITEMS: NavItem[] = [
  { id: 'downloads', label: 'Vault', icon: 'download-outline', path: '/(tabs)/downloads' },
  { id: 'settings', label: 'Settings', icon: 'settings-outline', path: '/(tabs)/settings' },
];

export function TVSidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const isCurrentActive = (item: NavItem) => {
    if (item.id === 'home') {
      return pathname === '/' || pathname === '/(tabs)' || pathname === '/(tabs)/index';
    }
    if (item.id === 'downloads' && pathname.includes('favorites')) {
      return true;
    }
    return pathname.includes(item.id);
  };

  const renderNavButton = (item: NavItem) => {
    const active = isCurrentActive(item);
    const isFocused = focusedId === item.id;

    return (
      <Pressable
        key={item.id}
        focusable={true}
        onFocus={() => setFocusedId(item.id)}
        onBlur={() => setFocusedId((prev) => (prev === item.id ? null : prev))}
        onPress={() => router.replace(item.path)}
        style={[
          styles.navButton,
          active && styles.navButtonActive,
          isFocused && styles.navButtonFocused,
        ]}>
        <Ionicons
          name={item.icon}
          size={20}
          color={
            isFocused
              ? THEME.colors.headingLight
              : active
                ? THEME.colors.buttonGlow
                : THEME.colors.textMuted
          }
        />
        <Text
          style={[
            styles.navLabel,
            active && styles.navLabelActive,
            isFocused && styles.navLabelFocused,
          ]}>
          {item.label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.sidebar}>
      <View style={styles.brandBox}>
        <View style={styles.brandBadge}>
          <View style={styles.brandUpperRim} />
          <Ionicons name="film" size={18} color={THEME.colors.headingLight} />
        </View>
      </View>

      <View style={styles.navGroup}>{TOP_NAV_ITEMS.map(renderNavButton)}</View>
      <View style={styles.centerSpacer} />
      <View style={styles.navGroup}>{BOTTOM_NAV_ITEMS.map(renderNavButton)}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: {
    width: 76,
    backgroundColor: THEME.colors.tile,
    borderRightWidth: 1,
    borderRightColor: THEME.colors.border,
    alignItems: 'center',
    paddingVertical: 18,
    zIndex: 100,
  },
  brandBox: {
    marginBottom: 22,
    alignItems: 'center',
  },
  brandBadge: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: THEME.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
    overflow: 'hidden',
  },
  brandUpperRim: {
    position: 'absolute',
    top: 0,
    left: 8,
    right: 8,
    height: 1,
    backgroundColor: THEME.colors.upperRim,
  },
  navGroup: {
    gap: 14,
    alignItems: 'center',
  },
  centerSpacer: {
    flex: 1,
  },
  navButton: {
    width: 60,
    paddingVertical: 10,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  navButtonActive: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderColor: THEME.colors.capsuleBorder,
  },
  navButtonFocused: {
    borderColor: THEME.colors.buttonGlow,
    backgroundColor: 'rgba(186, 214, 247, 0.14)',
  },
  navLabel: {
    fontSize: 10.5,
    fontWeight: '500',
    color: THEME.colors.textMuted,
  },
  navLabelActive: {
    color: THEME.colors.actionInk,
  },
  navLabelFocused: {
    color: THEME.colors.headingLight,
  },
});
