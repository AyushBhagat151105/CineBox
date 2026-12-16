import React, { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TVSidebar } from '@/components';
import { THEME } from '@/constants/theme';
import { useResponsiveLayout } from '@/utils/responsive';

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

const DOCK_TABS: Record<
  string,
  {
    label: string;
    activeIcon: keyof typeof Ionicons.glyphMap;
    inactiveIcon: keyof typeof Ionicons.glyphMap;
  }
> = {
  index: { label: 'Home', activeIcon: 'home', inactiveIcon: 'home-outline' },
  discover: { label: 'Discover', activeIcon: 'compass', inactiveIcon: 'compass-outline' },
  search: { label: 'Search', activeIcon: 'search', inactiveIcon: 'search-outline' },
  downloads: { label: 'Library', activeIcon: 'download', inactiveIcon: 'download-outline' },
  settings: { label: 'Settings', activeIcon: 'settings', inactiveIcon: 'settings-outline' },
};

function FloatingPillTabBar({ state, emitter, navigateToTab }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const { width, breakpoint } = useResponsiveLayout();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  if (keyboardVisible) return null;

  const bottomOffset =
    Platform.OS === 'ios' ? Math.max(insets.bottom, 14) : Math.max(insets.bottom, 12);
  const compactPhone = width < 385;
  const dockWidth = breakpoint === 'compact' ? Math.min(width - 28, 372) : 412;
  const visibleRoutes = state.routes.filter((r) => Boolean(DOCK_TABS[r.name]));

  return (
    <View pointerEvents="box-none" style={[styles.dockAnchor, { bottom: bottomOffset }]}>
      <View style={[styles.dockPill, { width: dockWidth }]}>
        {visibleRoutes.map((route) => {
          const meta = DOCK_TABS[route.name];
          const routeIndex = state.routes.findIndex((r) => r.key === route.key);
          const isFocused = state.index === routeIndex;

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          const onLongPress = () => {
            emitter.emit({
              type: 'tabLongPress',
              target: route.key,
            });
          };

          return (
            <Pressable
              key={route.key}
              hitSlop={4}
              accessibilityRole="tab"
              accessibilityLabel={meta.label}
              accessibilityState={{ selected: isFocused }}
              onPress={onPress}
              onLongPress={onLongPress}
              style={({ pressed }) => [
                isFocused
                  ? [
                      styles.dockPillActive,
                      compactPhone && styles.dockPillActiveCompact,
                    ]
                  : [
                      styles.dockCircle,
                      compactPhone && styles.dockCircleCompact,
                    ],
                pressed && styles.dockItemPressed,
              ]}>
              <Ionicons
                name={isFocused ? meta.activeIcon : meta.inactiveIcon}
                size={isFocused ? 18 : 20}
                color={isFocused ? '#15171c' : 'rgba(237, 233, 223, 0.72)'}
              />
              {isFocused ? (
                <Text
                  numberOfLines={1}
                  style={[styles.dockActiveLabel, compactPhone && styles.dockActiveLabelCompact]}>
                  {meta.label}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabLayout() {
  const { isTV } = useResponsiveLayout();

  return (
    <View style={styles.rootContainer}>
      {isTV && <TVSidebar />}
      <View style={styles.contentArea}>
        <Tabs
          tabBar={isTV ? () => null : (props) => <FloatingPillTabBar {...props} />}
          screenOptions={{
            headerShown: false,
            lazy: true,
            freezeOnBlur: true,
            tabBarHideOnKeyboard: true,
          }}>
          <Tabs.Screen name="index" options={{ title: 'Home' }} />
          <Tabs.Screen name="discover" options={{ title: 'Discover' }} />
          <Tabs.Screen name="search" options={{ title: 'Search' }} />
          <Tabs.Screen name="downloads" options={{ title: 'Library' }} />
          <Tabs.Screen name="favorites" options={{ href: null }} />
          <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
        </Tabs>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  contentArea: {
    flex: 1,
  },
  dockAnchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 40,
  },
  dockPill: {
    height: 62,
    borderRadius: 31,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    gap: 6,
    backgroundColor: 'rgba(24, 27, 34, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.55,
    shadowRadius: 22,
    elevation: 18,
  },
  dockPillActive: {
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: THEME.colors.text,
  },
  dockPillActiveCompact: {
    paddingHorizontal: 12,
    gap: 5,
  },
  dockCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  dockCircleCompact: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  dockActiveLabel: {
    color: '#15171c',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  dockActiveLabelCompact: {
    fontSize: 12.5,
  },
  dockItemPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.95 }],
  },
});
