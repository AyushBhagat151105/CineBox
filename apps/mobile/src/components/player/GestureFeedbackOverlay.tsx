import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';
import type { GestureFeedbackState } from './PlayerHudOverlay';

export interface GestureFeedbackOverlayRef {
  show: (feedback: GestureFeedbackState) => void;
  clear: () => void;
}

/**
 * Isolated overlay pill for seek/brightness/volume feedback so gesture updates never re-render PlayerScreen.
 */
export const GestureFeedbackOverlay = forwardRef<GestureFeedbackOverlayRef>(
  function GestureFeedbackOverlay(_props, ref) {
    const [feedback, setFeedback] = useState<GestureFeedbackState | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (timerRef.current) clearTimeout(timerRef.current);
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        show: (next: GestureFeedbackState) => {
          setFeedback((prev) =>
            prev && prev.type === next.type && prev.label === next.label ? prev : next
          );
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => {
            setFeedback(null);
          }, 900);
        },
        clear: () => {
          if (timerRef.current) clearTimeout(timerRef.current);
          setFeedback(null);
        },
      }),
      []
    );

    if (!feedback) return null;

    const iconName =
      feedback.type === 'brightness'
        ? 'sunny'
        : feedback.type === 'volume'
          ? 'volume-high'
          : feedback.type === 'seek_back'
            ? 'play-back'
            : 'play-forward';

    return (
      <View pointerEvents="none" style={styles.feedbackContainer}>
        <View style={styles.feedbackPill}>
          <Ionicons name={iconName} size={20} color={THEME.colors.primary} />
          <Text style={styles.feedbackText}>{feedback.label}</Text>
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  feedbackContainer: {
    position: 'absolute',
    top: '20%',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 20,
  },
  feedbackPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(23, 26, 32, 0.94)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  feedbackText: {
    color: THEME.colors.text,
    fontSize: 15,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
