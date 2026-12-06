import { SHOW_SPONSOR_OFFERS } from '@/services/ads';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import 'react-native-reanimated';
import { configureReanimatedLogger, ReanimatedLogLevel } from 'react-native-reanimated';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { THEME } from '@/constants/theme';
import { useAppStore } from '@/store';
import { AnimatedSplashOverlay, RewardedAdModal, UpdateModal } from '@/components';
import { downloaderService } from '@/services/downloader';
import { updaterService, UpdateInfo } from '@/services/updater';

configureReanimatedLogger({
  level: ReanimatedLogLevel.warn,
  strict: false, // Prevents third-party RNGH v3 internal handler updates from flooding dev console
});

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  const loadStorage = useAppStore((s) => s.loadStorage);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    loadStorage()
      .then(() => {
        downloaderService.initialize().catch(() => {});
      })
      .catch(() => {});
  }, [loadStorage]);

  useEffect(() => {
    if (!loaded) return;
    let active = true;
    SplashScreen.hideAsync();
    // Silently check for GitHub OTA updates on app mount
    updaterService.checkForUpdates().then((info) => {
      if (active && info) setUpdateInfo(info);
    });
    return () => {
      active = false;
    };
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: THEME.colors.surface },
          headerTintColor: THEME.colors.text,
          contentStyle: { backgroundColor: THEME.colors.background },
          animation: 'fade_from_bottom',
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="details"
          options={{
            title: 'Details',
            headerShown: false,
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen
          name="player"
          options={{
            headerShown: false,
            presentation: 'fullScreenModal',
            animation: 'fade',
          }}
        />
        <Stack.Screen
          name="privacy"
          options={{
            headerShown: false,
            animation: 'slide_from_right',
          }}
        />
      </Stack>
      {SHOW_SPONSOR_OFFERS && <RewardedAdModal />}
      <UpdateModal
        updateInfo={updateInfo}
        visible={!!updateInfo}
        onClose={() => setUpdateInfo(null)}
      />
      {!splashDone ? (
        <AnimatedSplashOverlay ready={loaded} onFinish={() => setSplashDone(true)} />
      ) : null}
    </GestureHandlerRootView>
  );
}
