import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  Extrapolation,
  SharedValue,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TVSidebar } from '@/components';
import { THEME } from '@/constants/theme';
import { FloatingDockGeometry, computeFloatingDockGeometry, getDockIndicatorX } from '@/utils';
import { useResponsiveLayout } from '@/utils/responsive';

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

const DOCK_TIMING_MS = 165;
const DOCK_EASING = Easing.out(Easing.cubic);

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
  collections: { label: 'Sagas', activeIcon: 'albums', inactiveIcon: 'albums-outline' },
  search: { label: 'Search', activeIcon: 'search', inactiveIcon: 'search-outline' },
  downloads: { label: 'Library', activeIcon: 'download', inactiveIcon: 'download-outline' },
};

interface DockTabLayersProps {
  label: string;
  activeIcon: keyof typeof Ionicons.glyphMap;
  inactiveIcon: keyof typeof Ionicons.glyphMap;
  geometry: FloatingDockGeometry;
  pillTop: number;
  slotLeft: SharedValue<number>;
  slotActive: SharedValue<number>;
}

const DockTabLayers = React.memo(function DockTabLayers({
  label,
  activeIcon,
  inactiveIcon,
  geometry,
  pillTop,
  slotLeft,
  slotActive,
}: DockTabLayersProps) {
  const { circleSize, activeWidth, pillHeight, compactPhone } = geometry;
  const iconNudge = (activeWidth - circleSize) * 0.2;

  const inactiveStyle = useAnimatedStyle(() => ({
    opacity: 1 - slotActive.value,
    transform: [{ translateX: slotLeft.value + iconNudge * slotActive.value }],
  }));

  const activeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(slotActive.value, [0.22, 0.92], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateX: slotLeft.value }],
  }));

  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.dockCircleItem,
          {
            top: pillTop,
            width: circleSize,
            height: pillHeight,
            borderRadius: pillHeight / 2,
          },
          inactiveStyle,
        ]}>
        <Ionicons name={inactiveIcon} size={20} color="rgba(237, 233, 223, 0.74)" />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.dockActiveContent,
          {
            top: pillTop,
            width: activeWidth,
            height: pillHeight,
            gap: compactPhone ? 5 : 6,
          },
          activeStyle,
        ]}>
        <Ionicons name={activeIcon} size={18} color="#15171c" />
        <Text
          numberOfLines={1}
          style={[styles.dockActiveLabel, compactPhone && styles.dockActiveLabelCompact]}>
          {label}
        </Text>
      </Animated.View>
    </>
  );
});

function getSlotLeft(
  geometry: FloatingDockGeometry,
  idx: number,
  activeIdx: number,
  slotCount = 5
): number {
  if (activeIdx < 0) {
    const innerWidth = geometry.dockWidth - geometry.paddingHorizontal * 2;
    const evenGap =
      slotCount > 1 ? (innerWidth - slotCount * geometry.circleSize) / (slotCount - 1) : 0;
    return geometry.paddingHorizontal + idx * (geometry.circleSize + evenGap);
  }
  const slotShift = geometry.activeWidth - geometry.circleSize;
  return (
    geometry.paddingHorizontal +
    idx * (geometry.circleSize + geometry.gap) +
    (idx > activeIdx ? slotShift : 0)
  );
}

function FloatingPillTabBar({ state, emitter, navigateToTab }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const { width } = useResponsiveLayout();
  const reducedMotion = Boolean(useReducedMotion());
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const visibleRoutes = useMemo(
    () => state.routes.filter((r) => Boolean(DOCK_TABS[r.name])),
    [state.routes]
  );
  const geometry = useMemo(
    () => computeFloatingDockGeometry(width, visibleRoutes.length || 5),
    [width, visibleRoutes.length]
  );

  const activeRouteKey = state.routes[state.index]?.key;
  const activeVisibleIndex = visibleRoutes.findIndex((r) => r.key === activeRouteKey);
  const targetX = getDockIndicatorX(geometry, Math.max(0, activeVisibleIndex));

  const slotCount = visibleRoutes.length || 5;
  const left0 = useSharedValue(getSlotLeft(geometry, 0, activeVisibleIndex, slotCount));
  const left1 = useSharedValue(getSlotLeft(geometry, 1, activeVisibleIndex, slotCount));
  const left2 = useSharedValue(getSlotLeft(geometry, 2, activeVisibleIndex, slotCount));
  const left3 = useSharedValue(getSlotLeft(geometry, 3, activeVisibleIndex, slotCount));
  const left4 = useSharedValue(getSlotLeft(geometry, 4, activeVisibleIndex, slotCount));
  const active0 = useSharedValue(activeVisibleIndex === 0 ? 1 : 0);
  const active1 = useSharedValue(activeVisibleIndex === 1 ? 1 : 0);
  const active2 = useSharedValue(activeVisibleIndex === 2 ? 1 : 0);
  const active3 = useSharedValue(activeVisibleIndex === 3 ? 1 : 0);
  const active4 = useSharedValue(activeVisibleIndex === 4 ? 1 : 0);
  const indicatorX = useSharedValue(targetX);
  const indicatorOpacity = useSharedValue(activeVisibleIndex >= 0 ? 1 : 0);
  const prevVisibleIdxRef = useRef(activeVisibleIndex);
  const lastAnimatedTargetRef = useRef(activeVisibleIndex);
  const prevGeometryRef = useRef(geometry);
  const pendingNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const animateDockTo = useCallback(
    (targetIdx: number, immediate: boolean) => {
      const nextOpacity = targetIdx >= 0 ? 1 : 0;
      const nextX = getDockIndicatorX(geometry, Math.max(0, targetIdx));
      const slotLefts = [left0, left1, left2, left3, left4];
      const slotActives = [active0, active1, active2, active3, active4];

      const setIfChanged = (sv: SharedValue<number>, nextVal: number) => {
        if (immediate) {
          sv.set(nextVal);
          return;
        }
        if (Math.abs(sv.value - nextVal) < 0.001) return;
        sv.set(withTiming(nextVal, { duration: DOCK_TIMING_MS, easing: DOCK_EASING }));
      };

      for (let i = 0; i < 5; i += 1) {
        setIfChanged(slotLefts[i], getSlotLeft(geometry, i, targetIdx, slotCount));
        setIfChanged(slotActives[i], targetIdx === i ? 1 : 0);
      }
      setIfChanged(indicatorOpacity, nextOpacity);
      if (targetIdx >= 0) {
        setIfChanged(indicatorX, nextX);
      }
    },
    [
      geometry,
      left0,
      left1,
      left2,
      left3,
      left4,
      active0,
      active1,
      active2,
      active3,
      active4,
      indicatorOpacity,
      indicatorX,
      slotCount,
    ]
  );

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
      if (pendingNavTimerRef.current !== null) {
        clearTimeout(pendingNavTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const geometryChanged = prevGeometryRef.current !== geometry;
    prevGeometryRef.current = geometry;

    const tabChanged = prevVisibleIdxRef.current !== activeVisibleIndex;
    prevVisibleIdxRef.current = activeVisibleIndex;

    if (geometryChanged) {
      lastAnimatedTargetRef.current = activeVisibleIndex;
      animateDockTo(activeVisibleIndex, true);
      return;
    }

    if (!tabChanged) return;
    if (lastAnimatedTargetRef.current === activeVisibleIndex) return;

    lastAnimatedTargetRef.current = activeVisibleIndex;
    animateDockTo(activeVisibleIndex, reducedMotion);
  }, [activeVisibleIndex, geometry, reducedMotion, animateDockTo]);

  const indicatorStyle = useAnimatedStyle(() => ({
    opacity: indicatorOpacity.value,
    transform: [{ translateX: indicatorX.value }],
  }));

  if (keyboardVisible) return null;

  const bottomOffset =
    Platform.OS === 'ios' ? Math.max(insets.bottom, 14) : Math.max(insets.bottom, 12);
  const pillTop = (geometry.dockHeight - geometry.pillHeight) / 2;
  const slotLefts = [left0, left1, left2, left3, left4];
  const slotActives = [active0, active1, active2, active3, active4];

  return (
    <View pointerEvents="box-none" style={[styles.dockAnchor, { bottom: bottomOffset }]}>
      <View
        style={[
          styles.dockPill,
          {
            width: geometry.dockWidth,
            height: geometry.dockHeight,
            borderRadius: geometry.dockHeight / 2,
          },
        ]}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.dockActiveHighlight,
            {
              top: pillTop,
              width: geometry.activeWidth,
              height: geometry.pillHeight,
              borderRadius: geometry.pillHeight / 2,
            },
            indicatorStyle,
          ]}
        />

        {visibleRoutes.map((route, idx) => {
          const meta = DOCK_TABS[route.name];
          return (
            <DockTabLayers
              key={`layer_${route.key}`}
              label={meta.label}
              activeIcon={meta.activeIcon}
              inactiveIcon={meta.inactiveIcon}
              geometry={geometry}
              pillTop={pillTop}
              slotLeft={slotLefts[idx]}
              slotActive={slotActives[idx]}
            />
          );
        })}

        {visibleRoutes.map((route, idx) => {
          const meta = DOCK_TABS[route.name];
          const isFocused = activeVisibleIndex === idx;
          const hitLeft = getSlotLeft(geometry, idx, activeVisibleIndex, slotCount);
          const hitWidth = isFocused ? geometry.activeWidth : geometry.circleSize;

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              // Complete the GPU transform pill glide first so Screen switch never stalls mid-flight
              lastAnimatedTargetRef.current = idx;
              animateDockTo(idx, reducedMotion);
              if (pendingNavTimerRef.current !== null) {
                clearTimeout(pendingNavTimerRef.current);
                pendingNavTimerRef.current = null;
              }
              if (reducedMotion) {
                navigateToTab(route.key);
              } else {
                pendingNavTimerRef.current = setTimeout(() => {
                  pendingNavTimerRef.current = null;
                  navigateToTab(route.key);
                }, DOCK_TIMING_MS);
              }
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
              accessibilityRole="tab"
              accessibilityLabel={meta.label}
              accessibilityState={{ selected: isFocused }}
              onPress={onPress}
              onLongPress={onLongPress}
              style={{
                position: 'absolute',
                top: 0,
                left: hitLeft,
                width: hitWidth,
                height: geometry.dockHeight,
              }}
            />
          );
        })}
      </View>
    </View>
  );
}

export default function TabLayout() {
  const { isTV, width } = useResponsiveLayout();
  const useTopRail = isTV || width >= 641;

  return (
    <View style={styles.rootContainer}>
      {useTopRail && <TVSidebar />}
      <View style={styles.contentArea}>
        <Tabs
          detachInactiveScreens={isTV}
          tabBar={useTopRail ? () => null : (props) => <FloatingPillTabBar {...props} />}
          screenOptions={{
            headerShown: false,
            lazy: true,
            freezeOnBlur: isTV,
            tabBarHideOnKeyboard: true,
          }}>
          <Tabs.Screen name="index" options={{ title: 'Home' }} />
          <Tabs.Screen name="discover" options={{ title: 'Discover' }} />
          <Tabs.Screen name="collections" options={{ title: 'Sagas' }} />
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
    position: 'relative',
    backgroundColor: THEME.colors.dockSurface,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.32,
    shadowRadius: 10,
    elevation: 4,
  },
  dockActiveHighlight: {
    position: 'absolute',
    left: 0,
    backgroundColor: THEME.colors.text,
  },
  dockCircleItem: {
    position: 'absolute',
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  dockActiveContent: {
    position: 'absolute',
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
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
});
