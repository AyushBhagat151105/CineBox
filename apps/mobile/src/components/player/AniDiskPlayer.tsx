import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NavigationBar } from 'expo-navigation-bar';
import * as ScreenOrientation from 'expo-screen-orientation';
import { WebView } from 'react-native-webview';
import { CineBoxPlayerNative } from '../../../modules/cinebox-player/src';
import { GestureFeedbackOverlay, type GestureFeedbackOverlayRef } from './GestureFeedbackOverlay';
import { embedSize } from '@/utils/embedSize';

type Props = { url: string; name: string; episode: number; onClose: () => void };

export function AniDiskPlayer({ url, name, episode, onClose }: Props) {
  const { width, height } = useWindowDimensions();
  const [fill, setFill] = useState(false);
  const [visible, setVisible] = useState(true);
  const [dim, setDim] = useState(0);
  const feedback = useRef<GestureFeedbackOverlayRef>(null);
  const swipe = useRef<{ x: number; y: number; level: number; volume: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reveal = useCallback(() => {
    setVisible(true);
    clearTimeout(timer.current);
    if (!Platform.isTV) timer.current = setTimeout(() => setVisible(false), 3500);
  }, []);

  useEffect(() => {
    CineBoxPlayerNative?.setKeepScreenOn(true);
    let active = true;
    let previous: ScreenOrientation.OrientationLock | undefined;
    if (!Platform.isTV) {
      ScreenOrientation.getOrientationLockAsync().then(lock => {
        if (!active) return;
        previous = lock;
        return ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
      }).catch(() => {});
      if (Platform.OS === 'android') NavigationBar.setHidden(true);
    }
    return () => {
      active = false;
      clearTimeout(timer.current);
      CineBoxPlayerNative?.setKeepScreenOn(false);
      if (previous !== undefined) ScreenOrientation.lockAsync(previous).catch(() => ScreenOrientation.unlockAsync());
      if (Platform.OS === 'android' && !Platform.isTV) NavigationBar.setHidden(false);
    };
  }, []);

  const source = useMemo(() => ({
    html: `<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
      <body style="margin:0;background:black;overflow:hidden"><iframe style="display:block;border:0;width:100%;height:100%"
      sandbox="allow-scripts allow-same-origin" allowfullscreen src="${url}"></iframe></body>`,
  }), [url]);

  return (
    <Modal visible onShow={reveal} statusBarTranslucent navigationBarTranslucent supportedOrientations={['landscape']}
      onRequestClose={onClose}>
      <StatusBar hidden />
      <View style={styles.screen} onTouchStart={reveal} onTouchEnd={reveal}>
        <View
          style={embedSize(width, height, fill, visible)}
          onTouchStart={({ nativeEvent: { pageX, pageY } }) => {
            swipe.current = null;
            if (pageY > height * 0.72 || pageY < height * 0.22) return;
            if (pageX < width * 0.25) {
              swipe.current = { x: pageX, y: pageY, level: 1 - dim, volume: false };
            } else if (pageX > width * 0.75 && CineBoxPlayerNative) {
              const start = { x: pageX, y: pageY, level: -1, volume: true };
              swipe.current = start;
              CineBoxPlayerNative.getStreamVolume().then(value => { start.level = value; });
            }
          }}
          onTouchMove={({ nativeEvent: { pageX, pageY } }) => {
            const start = swipe.current;
            if (!start || start.level < 0) return;
            const dy = start.y - pageY;
            if (Math.abs(dy) < Math.max(12, Math.abs(start.x - pageX))) return;
            const value = Math.max(start.volume ? 0 : 0.2, Math.min(1, start.level + dy / height));
            if (start.volume) CineBoxPlayerNative?.setStreamVolume(value);
            else setDim(1 - value);
            feedback.current?.show({
              type: start.volume ? 'volume' : 'brightness',
              label: `${start.volume ? 'Volume' : 'Brightness'} ${Math.round(value * 100)}%`,
            });
          }}>
          <WebView
            source={source}
            style={styles.web}
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={({ url: target, isTopFrame }) =>
              target === 'about:blank' || target.startsWith('data:text/html') || (!isTopFrame && target === url)}
            allowsFullscreenVideo
            allowsInlineMediaPlayback
            javaScriptCanOpenWindowsAutomatically={false}
            onOpenWindow={() => {}}
            scrollEnabled={false}
            incognito
          />
        </View>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.web, { opacity: dim }]} />
        <GestureFeedbackOverlay ref={feedback} />
        {visible && (
          <View style={styles.toolbar} pointerEvents="box-none">
            <Text pointerEvents="none" style={styles.title}>{name} · E{episode}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={fill ? 'Fit video' : 'Fill screen'}
              style={styles.button} onPress={() => {
                setFill(value => !value);
                if (!fill) setVisible(false);
              }}>
              <Ionicons name={fill ? 'contract-outline' : 'expand-outline'} size={20} color="white" />
              <Text style={styles.label}>{fill ? 'Fit' : 'Fill'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Close player" style={styles.button} onPress={onClose}>
              <Ionicons name="close" size={24} color="white" />
            </Pressable>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: 'black' },
  web: { backgroundColor: 'black' },
  toolbar: { position: 'absolute', top: 12, left: 98, right: 88, flexDirection: 'row', alignItems: 'center', gap: 12 },
  button: { height: 44, minWidth: 44, paddingHorizontal: 10, borderRadius: 22, backgroundColor: '#101114bb',
    flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: 'white', fontSize: 15, fontWeight: '600', textShadowColor: 'black', textShadowRadius: 5 },
  label: { color: 'white', fontWeight: '600' },
});
