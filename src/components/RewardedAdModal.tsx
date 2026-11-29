import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { adService, AdPromptRequest, MONETAG_DIRECT_URL } from '@/services/ads';
import { THEME } from '@/constants/theme';
import {
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  ScaleProgressBar,
  SheetModalShell,
} from './ui';

const COUNTDOWN_SECONDS = 25;

export const RewardedAdModal: React.FC = () => {
  const [request, setRequest] = useState<AdPromptRequest | null>(null);
  const [isPlayingAd, setIsPlayingAd] = useState(false);
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [progressRatio, setProgressRatio] = useState(0);
  const [isCompleted, setIsCompleted] = useState(false);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const endTimeRef = useRef<number | null>(null);

  const syncRemainingFromClock = useCallback(() => {
    const endAt = endTimeRef.current;
    if (!endAt) return;
    const msLeft = Math.max(0, endAt - Date.now());
    setCountdown(Math.ceil(msLeft / 1000));
    setProgressRatio(Math.max(0, Math.min(1, 1 - msLeft / (COUNTDOWN_SECONDS * 1000))));

    if (msLeft <= 0) {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      endTimeRef.current = null;
      setIsCompleted(true);
      setProgressRatio(1);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = adService.subscribe((req) => {
      setRequest(req);
      if (!req) {
        setIsPlayingAd(false);
        setCountdown(COUNTDOWN_SECONDS);
        setProgressRatio(0);
        setIsCompleted(false);
        endTimeRef.current = null;
        if (timerRef.current) clearInterval(timerRef.current);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isPlayingAd || isCompleted) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncRemainingFromClock();
    });
    return () => sub.remove();
  }, [isPlayingAd, isCompleted, syncRemainingFromClock]);

  const openSponsorOffer = async () => {
    if (!MONETAG_DIRECT_URL || Platform.isTV) return;
    try {
      await WebBrowser.openBrowserAsync(MONETAG_DIRECT_URL, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
        toolbarColor: THEME.colors.background,
        controlsColor: THEME.colors.headingLight,
      });
    } catch {
      // Ignored cleanly
    }
  };

  const startAdPlayback = () => {
    setIsPlayingAd(true);
    setCountdown(COUNTDOWN_SECONDS);
    setProgressRatio(0);
    setIsCompleted(false);
    endTimeRef.current = Date.now() + COUNTDOWN_SECONDS * 1000;
    openSponsorOffer();
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(syncRemainingFromClock, 250);
  };

  const handleClaimReward = async () => {
    if (timerRef.current) clearInterval(timerRef.current);
    endTimeRef.current = null;
    if (request) await request.onSuccess();
  };

  const handleCancel = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    endTimeRef.current = null;
    request?.onCancel?.();
  };

  if (!request) return null;

  return (
    <SheetModalShell visible={!!request} onClose={handleCancel} maxWidth={420}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <FrostHeading size={19} lineHeight={24} numberOfLines={1}>
            {isPlayingAd
              ? isCompleted
                ? 'Stream unlocked'
                : 'Sponsor unlock'
              : 'Unlock playback'}
          </FrostHeading>
          <Text numberOfLines={1} style={styles.mediaTitle}>
            {request.title}
          </Text>
        </View>
        <GlowingCapsule size="sm" icon="close" onPress={handleCancel} accessibilityLabel="Close" />
      </View>

      {!isPlayingAd ? (
        <View style={styles.body}>
          <Text style={styles.desc}>
            View 1 quick sponsor clip ({COUNTDOWN_SECONDS}s) to unlock high-speed 4K playback.
          </Text>

          <LuminousGlassCard tone="tile" style={styles.safetyCard}>
            <View style={styles.safetyRow}>
              <Ionicons name="shield-checkmark-outline" size={16} color={THEME.colors.headingBlue} />
              <Text style={styles.safetyText}>
                You do NOT need to download APKs or grant browser notifications. Keep the timer open until unlock finishes.
              </Text>
            </View>
          </LuminousGlassCard>

          <View style={styles.actionsRow}>
            <GlowingCapsule
              variant="ghost"
              size="lg"
              label="Later"
              onPress={handleCancel}
              style={{ flex: 1 }}
            />
            <GlowingCapsule
              variant="primary"
              size="lg"
              icon="play"
              label={`Watch Clip (${COUNTDOWN_SECONDS}s)`}
              onPress={startAdPlayback}
              style={{ flex: 1.6 }}
            />
          </View>
        </View>
      ) : (
        <View style={styles.body}>
          <LuminousGlassCard tone="tile" style={styles.countdownCard}>
            <View style={styles.countdownRow}>
              <Ionicons
                name={isCompleted ? 'checkmark-circle' : 'time-outline'}
                size={22}
                color={isCompleted ? THEME.colors.success : THEME.colors.buttonGlow}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.countdownTitle}>
                  {isCompleted ? 'Playback ready' : `Unlocking in ${countdown}s`}
                </Text>
                <Text style={styles.countdownSub}>
                  {isCompleted
                    ? 'Thank you for supporting 10Gbps streaming nodes.'
                    : 'Viewing sponsor tab in background...'}
                </Text>
              </View>
            </View>

            <ScaleProgressBar
              progress={progressRatio}
              height={4}
              fillColor={isCompleted ? THEME.colors.success : THEME.colors.buttonGlow}
              animated={false}
            />
          </LuminousGlassCard>

          {!isCompleted ? (
            <GlowingCapsule
              size="md"
              icon="open-outline"
              label="Re-open sponsor page"
              onPress={openSponsorOffer}
            />
          ) : (
            <GlowingCapsule
              variant="primary"
              size="lg"
              icon="play"
              label="Start Video Stream"
              onPress={handleClaimReward}
            />
          )}
        </View>
      )}
    </SheetModalShell>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  mediaTitle: {
    color: THEME.colors.headingBlue,
    fontSize: 12.5,
  },
  body: {
    gap: 14,
  },
  desc: {
    color: THEME.colors.textQuote,
    fontSize: 13.5,
    lineHeight: 20,
  },
  safetyCard: {
    padding: 13,
  },
  safetyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  safetyText: {
    flex: 1,
    color: THEME.colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  countdownCard: {
    padding: 15,
    gap: 12,
  },
  countdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  countdownTitle: {
    color: THEME.colors.headingLight,
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  countdownSub: {
    color: THEME.colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
});
