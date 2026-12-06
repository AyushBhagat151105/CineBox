import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '@/constants/theme';

const DISPLAY_FONT = Platform.OS === 'ios' ? 'Georgia' : 'serif';

const destinations = [
  ['Home', '/'],
  ['Discover', '/discover'],
  ['Search', '/search'],
  ['Library', '/downloads'],
  ['Settings', '/settings'],
] as const;

export function TVSidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const [focus, setFocus] = useState('');

  return (
    <View style={[styles.bar, { paddingTop: Math.max(insets.top, 8) }]}>
      <Text style={styles.brand}>CineBox</Text>
      <View style={styles.tabs}>
        {destinations.map(([label, path]) => {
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
                if (!active) router.replace(path);
              }}
              style={[styles.tab, active && styles.active, focused && styles.focus]}>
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
    paddingHorizontal: 28,
    paddingBottom: 6,
    gap: 16,
    backgroundColor: THEME.colors.background,
    borderBottomWidth: 1,
    borderColor: THEME.colors.borderSubtle,
  },
  brand: {
    color: THEME.colors.text,
    fontSize: 24,
    fontFamily: DISPLAY_FONT,
    marginRight: 12,
  },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tab: {
    paddingHorizontal: 14,
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: 6,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  active: {
    borderBottomColor: THEME.colors.primary,
  },
  focus: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  label: {
    color: THEME.colors.textMuted,
    fontSize: 16,
    fontWeight: '500',
  },
  selected: {
    color: THEME.colors.text,
    fontWeight: '600',
  },
  focusedLabel: {
    color: THEME.colors.text,
  },
});
