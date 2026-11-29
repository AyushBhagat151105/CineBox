import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import 'react-native-reanimated';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { useAppStore } from '@/store';
import { RewardedAdModal, UpdateModal } from '@/components';
import { downloaderService } from '@/services/downloader';
import { updaterService, UpdateInfo } from '@/services/updater';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  const loadStorage = useAppStore((s) => s.loadStorage);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    let active = true;
    loadStorage().then(() => {
      if (active) {
        downloaderService.initialize().catch(() => {});
      }
    });
    if (loaded) {
      SplashScreen.hideAsync();
      // Silently check for GitHub OTA updates on app mount
      updaterService.checkForUpdates().then((info) => {
        if (active && info) setUpdateInfo(info);
      });
    }
    return () => {
      active = false;
    };
  }, [loaded, loadStorage]);

  if (!loaded) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: '#121216' },
          headerTintColor: '#ffffff',
          contentStyle: { backgroundColor: '#0a0a0c' },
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
      <RewardedAdModal />
      <UpdateModal
        updateInfo={updateInfo}
        visible={!!updateInfo}
        onClose={() => setUpdateInfo(null)}
      />
    </GestureHandlerRootView>
  );
}
