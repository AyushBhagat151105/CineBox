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
 * Shared dark translucent sheet/dialog shell (#090a14, 28px corners, cool upper rim)
 * with gesture-handler swipe-down dismissal on mobile portrait.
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
  const translateY = useSharedValue(0);

  const handleClose = () => {
    translateY.value = 0;
    onClose?.();
  };

  const panGesture = Gesture.Pan()
    .enabled(dismissible && !centered && Boolean(onClose))
    .onUpdate((e) => {
      if (e.translationY > 0) {
        translateY.value = e.translationY;
      }
    })
    .onEnd((e) => {
      if (e.translationY > 90 || e.velocityY > 650) {
        translateY.value = withTiming(
          320,
          { duration: 180, easing: Easing.in(Easing.cubic) },
          () => {
            if (onClose) runOnJS(handleClose)();
          }
        );
      } else {
        translateY.value = withSpring(0, { damping: 20, stiffness: 300 });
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

          <GestureDetector gesture={panGesture}>
            <Animated.View
              entering={FadeIn.duration(180)}
              style={[
                styles.sheet,
                centered ? styles.sheetCentered : styles.sheetBottom,
                !centered && { paddingBottom: Math.max(20, insets.bottom + 12) },
                { maxWidth },
                animatedSheetStyle,
                cardStyle,
              ]}>
              {/* Cool upper rim highlight */}
              <View pointerEvents="none" style={styles.upperRim} />
              {/* Subtle registration dots on top corners */}
              <View pointerEvents="none" style={[styles.regDot, styles.regDotLeft]} />
              <View pointerEvents="none" style={[styles.regDot, styles.regDotRight]} />

              {!centered ? (
                <View style={styles.handleWrap}>
                  <View style={styles.handle} />
                </View>
              ) : null}

              {children}
            </Animated.View>
          </GestureDetector>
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
    backgroundColor: 'rgba(5, 6, 15, 0.84)',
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
    backgroundColor: '#090a14',
    borderWidth: 1,
    borderColor: THEME.colors.border,
    overflow: 'hidden',
    position: 'relative',
  },
  sheetBottom: {
    borderTopLeftRadius: THEME.borderRadius.sheet,
    borderTopRightRadius: THEME.borderRadius.sheet,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  sheetCentered: {
    borderRadius: THEME.borderRadius.sheet,
    padding: 22,
  },
  upperRim: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 1,
    backgroundColor: THEME.colors.upperRim,
  },
  regDot: {
    position: 'absolute',
    top: 12,
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: THEME.colors.headingBlue,
    opacity: 0.45,
  },
  regDotLeft: { left: 16 },
  regDotRight: { right: 16 },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: 6,
    marginBottom: 4,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(186, 207, 247, 0.24)',
  },
});
