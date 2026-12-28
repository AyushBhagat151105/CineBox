import { MUSIC_ENABLED } from '@cinebox/core/utils/music';
import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '@/constants/theme';
import { CineBoxMark } from './ui/CineBoxMark';

const DISPLAY_FONT = Platform.OS === 'ios' ? 'Georgia' : 'serif';

const DESTINATIONS: {
  label: string;
  path: '/' | '/discover' | '/collections' | '/search' | '/downloads' | '/settings' | '/music';
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { label: 'Home', path: '/', icon: 'home-outline' },
  { label: 'Discover', path: '/discover', icon: 'compass-outline' },
  { label: 'Music', path: '/music', icon: 'musical-notes-outline' },
  { label: 'Sagas', path: '/collections', icon: 'albums-outline' },
  { label: 'Search', path: '/search', icon: 'search-outline' },
  { label: 'Library', path: '/downloads', icon: 'download-outline' },
  { label: 'Settings', path: '/settings', icon: 'settings-outline' },
];

export function TVSidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const [focus, setFocus] = useState('');

  return (
    <View style={[styles.bar, { paddingTop: Math.max(insets.top, 10) }]}>
      <View style={styles.brandRow}>
        <CineBoxMark size={20} />
        <Text style={styles.brand}>CineBox</Text>
      </View>

      <View style={styles.pillRail}>
        {DESTINATIONS.map(({ label, path, icon }) => {
          if (!MUSIC_ENABLED && path === '/music') return null;
          const active = pathname === path || (path === '/downloads' && pathname === '/favorites');
          const focused = focus === path;
          return (
            <Pressable
              key={path}
              focusable
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: active }}
              onFocus={() => setFocus(path)}
              onBlur={() => setFocus((prev) => (prev === path ? '' : prev))}
              onPress={() => {
                if (path === '/music') router.push(path);
                else if (!active) router.replace(path as any);
              }}
              style={[styles.tab, active && styles.active, focused && styles.focus]}>
              <Ionicons
                name={icon}
                size={16}
                color={focused || active ? THEME.colors.primary : THEME.colors.textMuted}
              />
              <Text style={[styles.label, active && styles.selected, focused && styles.focusedLabel]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingBottom: 10,
    gap: 16,
    backgroundColor: THEME.colors.background,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brand: {
    color: THEME.colors.text,
    fontSize: 22,
    fontFamily: DISPLAY_FONT,
    fontWeight: '700',
  },
  pillRail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 4,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(237, 233, 223, 0.1)',
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: THEME.borderRadius.full,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  active: {
    backgroundColor: THEME.colors.capsuleFillActive,
  },
  focus: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  label: {
    color: THEME.colors.textMuted,
    fontSize: 15,
    fontWeight: '500',
  },
  selected: {
    color: THEME.colors.primary,
    fontWeight: '600',
  },
  focusedLabel: {
    color: THEME.colors.text,
  },
});
