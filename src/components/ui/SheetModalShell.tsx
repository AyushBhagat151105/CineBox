import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  ViewStyle,
  StyleProp,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { THEME } from '@/constants/theme';

interface SheetModalShellProps {
  visible: boolean;
  onClose?: () => void;
  dismissible?: boolean;
  children: React.ReactNode;
  maxWidth?: number;
  centered?: boolean;
  cardStyle?: StyleProp<ViewStyle>;
}

/**
 * Screening Room modal/sheet shell with swipe-down dismissal on mobile and reduced-motion support.
 */
export function SheetModalShell({
  visible,
  onClose,
  dismissible = true,
  children,
  maxWidth = 480,
  centered = false,
  cardStyle,
}: SheetModalShellProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const translateY = useSharedValue(0);

  const handleClose = () => {
    translateY.value = 0;
    onClose?.();
  };

  const panGesture = Gesture.Pan()
    .enabled(dismissible && !centered && !Platform.isTV && Boolean(onClose))
    .onUpdate((e) => {
      if (e.translationY > 0) {
        translateY.value = e.translationY;
      }
    })
    .onEnd((e) => {
      if (e.translationY > 90 || e.velocityY > 650) {
        translateY.value = withTiming(
          320,
          { duration: reducedMotion ? 0 : 180, easing: Easing.in(Easing.cubic) },
          () => {
            if (onClose) runOnJS(handleClose)();
          }
        );
      } else {
        translateY.value = reducedMotion ? 0 : withSpring(0, { damping: 20, stiffness: 300 });
      }
    });

  const animatedSheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => {
        if (dismissible && onClose) handleClose();
      }}>
      <GestureHandlerRootView style={styles.root}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.overlay, centered ? styles.overlayCenter : styles.overlayBottom]}>
          <Pressable
            focusable={false}
            accessible={false}
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (dismissible && onClose) handleClose();
            }}
          />

          <Animated.View
            entering={reducedMotion ? undefined : FadeIn.duration(160)}
            style={[
              styles.sheet,
              centered ? styles.sheetCentered : styles.sheetBottom,
              !centered && { paddingBottom: Math.max(20, insets.bottom + 12) },
              { maxWidth },
              animatedSheetStyle,
              cardStyle,
            ]}>
            {!centered && !Platform.isTV ? (
              <GestureDetector gesture={panGesture}>
                <View style={styles.handleWrap}>
                  <View style={styles.handle} />
                </View>
              </GestureDetector>
            ) : null}

            {children}
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    backgroundColor: THEME.colors.scrim,
  },
  overlayBottom: {
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  overlayCenter: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    overflow: 'hidden',
    position: 'relative',
  },
  sheetBottom: {
    borderTopLeftRadius: THEME.borderRadius.xl,
    borderTopRightRadius: THEME.borderRadius.xl,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 6,
    maxHeight: '88%',
  },
  sheetCentered: {
    borderRadius: THEME.borderRadius.lg,
    padding: 22,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: 12,
    marginBottom: 2,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: THEME.colors.border,
  },
});
