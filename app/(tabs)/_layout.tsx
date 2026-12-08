import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TVSidebar } from '@/components';
import { THEME } from '@/constants/theme';
import { useResponsiveLayout } from '@/utils/responsive';

export default function TabLayout() {
  const { isWide } = useResponsiveLayout();
  const insets = useSafeAreaInsets();
  const bottomInset = Platform.OS === 'ios' ? Math.max(insets.bottom, 20) : insets.bottom;

  return (
    <View style={styles.rootContainer}>
      {isWide && <TVSidebar />}
      <View style={styles.contentArea}>
        <Tabs
          screenOptions={{
            headerShown: false,
            lazy: true,
            freezeOnBlur: true,
            tabBarActiveTintColor: THEME.colors.buttonGlow,
            tabBarInactiveTintColor: THEME.colors.textMuted,
            tabBarStyle: isWide
              ? { display: 'none' }
              : {
                  backgroundColor: THEME.colors.tile,
                  borderTopColor: THEME.colors.border,
                  borderTopWidth: 1,
                  height: 60 + bottomInset,
                  paddingBottom: 8 + bottomInset,
                  paddingTop: 8,
                },
            tabBarLabelStyle: {
              fontSize: 11,
              fontWeight: '500',
              letterSpacing: 0.1,
            },
          }}>
          <Tabs.Screen
            name="index"
            options={{
              title: 'Home',
              tabBarIcon: ({ size, focused }) => (
                <Ionicons
                  name={focused ? 'film' : 'film-outline'}
                  size={size - 2}
                  color={focused ? THEME.colors.buttonGlow : THEME.colors.textMuted}
                />
              ),
            }}
          />
          <Tabs.Screen
            name="discover"
            options={{
              title: 'Discover',
              tabBarIcon: ({ size, focused }) => (
                <Ionicons
                  name={focused ? 'compass' : 'compass-outline'}
                  size={size - 2}
                  color={focused ? THEME.colors.primary : THEME.colors.textMuted}
                />
              ),
            }}
          />
          <Tabs.Screen
            name="search"
            options={{
              title: 'Search',
              tabBarIcon: ({ size, focused }) => (
                <Ionicons
                  name={focused ? 'search' : 'search-outline'}
                  size={size - 2}
                  color={focused ? THEME.colors.buttonGlow : THEME.colors.textMuted}
                />
              ),
            }}
          />
          <Tabs.Screen
            name="downloads"
            options={{
              title: 'Library',
              tabBarIcon: ({ size, focused }) => (
                <Ionicons
                  name={focused ? 'download' : 'download-outline'}
                  size={size - 2}
                  color={focused ? THEME.colors.buttonGlow : THEME.colors.textMuted}
                />
              ),
            }}
          />
          <Tabs.Screen
            name="favorites"
            options={{
              href: null,
            }}
          />
          <Tabs.Screen
            name="settings"
            options={{
              title: 'Settings',
              tabBarIcon: ({ size, focused }) => (
                <Ionicons
                  name={focused ? 'settings' : 'settings-outline'}
                  size={size - 2}
                  color={focused ? THEME.colors.buttonGlow : THEME.colors.textMuted}
                />
              ),
            }}
          />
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
});
