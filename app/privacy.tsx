import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { THEME } from '@/constants/theme';
import {
  CircuitBackdrop,
  FrostHeading,
  GlowingCapsule,
  LuminousGlassCard,
  RuledEyebrow,
} from '@/components/ui';

const LEGAL_SECTIONS = [
  {
    eyebrow: 'Legal architecture',
    title: 'No content hosting',
    icon: 'server-outline' as const,
    body: 'CineBox does not upload, store, host, or distribute any media files, copyrighted videos, or streams on any server.',
    note: 'The app operates exclusively as a federated search indexer and media playback client. It parses publicly accessible third-party web directories in real time and streams directly to your device.',
  },
  {
    eyebrow: 'Third-party infrastructure',
    title: 'Direct CDN sessions',
    icon: 'cloud-outline' as const,
    body: 'When you play a stream, your device establishes a direct connection with the third-party host or CDN serving the file. CineBox has no control over external hosts or their availability.',
  },
  {
    eyebrow: 'Sponsor advisory',
    title: 'Rewarded offers & ad safety',
    icon: 'megaphone-outline' as const,
    body: 'Public releases may display rewarded sponsor offers via Android Chrome Custom Tabs. CineBox does not endorse, verify, or manage third-party advertiser websites.',
    note: 'You are never required to download third-party APKs or grant browser notifications on sponsor landing pages.',
  },
  {
    eyebrow: 'Intellectual property',
    title: 'DMCA & takedown notices',
    icon: 'document-text-outline' as const,
    body: 'CineBox does not host, upload, or control any media streams. Takedown requests must be directed to the external file host or CDN serving the resource.',
  },
  {
    eyebrow: 'Compliance & terms',
    title: 'User responsibility',
    icon: 'shield-outline' as const,
    body: 'CineBox is an open-source interoperability client. Users are solely responsible for ensuring usage conforms with local digital media regulations.',
  },
];

export default function PrivacyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        <GlowingCapsule
          icon="arrow-back"
          hasTVPreferredFocus
          onPress={() => router.back()}
          accessibilityLabel="Go back"
        />
        <Text style={styles.topBarTitle}>Privacy & Disclaimer</Text>
        <View style={styles.topBarSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 36 }]}
        showsVerticalScrollIndicator={false}>
        <LuminousGlassCard
          tone="glass"
          radius={THEME.borderRadius.sheet}
          cornerDots
          style={styles.heroCard}>
          <CircuitBackdrop variant="lattice" />
          <View style={styles.statusPill}>
            <Ionicons name="shield-checkmark" size={13} color={THEME.colors.success} />
            <Text style={styles.statusPillText}>Client-side architecture</Text>
          </View>
          <FrostHeading size={22}>Your privacy is built in</FrostHeading>
          <Text style={styles.heroSubtitle}>
            CineBox is an open-source federated indexer and native media player. Zero accounts, zero analytics, and full on-device control.
          </Text>
        </LuminousGlassCard>

        <RuledEyebrow label="Data sovereignty" style={styles.eyebrowGap} />

        <LuminousGlassCard tone="tile" cornerDots style={styles.sectionCard}>
          <View style={styles.rowHeader}>
            <Ionicons name="eye-off-outline" size={16} color={THEME.colors.headingBlue} />
            <Text style={styles.cardTitle}>Zero tracking & telemetry</Text>
          </View>
          {[
            {
              title: 'No user accounts',
              desc: 'No email, phone number, sign-in, or profile syncing is required.',
            },
            {
              title: 'Zero tracking SDKs',
              desc: 'No analytics, crash aggregators, or advertising IDs are bundled.',
            },
            {
              title: '100% local storage',
              desc: 'Watch history, bookmarks, and library files remain strictly inside your device sandbox.',
            },
          ].map((point) => (
            <View key={point.title} style={styles.featureItem}>
              <View style={styles.bulletDot} />
              <View style={styles.featureTextWrap}>
                <Text style={styles.featureTitle}>{point.title}</Text>
                <Text style={styles.featureDesc}>{point.desc}</Text>
              </View>
            </View>
          ))}
        </LuminousGlassCard>

        {LEGAL_SECTIONS.map((sec) => (
          <View key={sec.title} style={styles.sectionBlock}>
            <RuledEyebrow label={sec.eyebrow} />
            <LuminousGlassCard tone="glass" style={styles.sectionCard}>
              <View style={styles.rowHeader}>
                <Ionicons name={sec.icon} size={16} color={THEME.colors.actionInk} />
                <Text style={styles.cardTitle}>{sec.title}</Text>
              </View>
              <Text style={styles.cardBody}>{sec.body}</Text>
              {sec.note ? (
                <>
                  <View style={styles.divider} />
                  <Text style={styles.cardSubBody}>{sec.note}</Text>
                </>
              ) : null}
            </LuminousGlassCard>
          </View>
        ))}

        <View style={styles.footerWrap}>
          <Text style={styles.footerVersion}>
            CineBox v{Constants.expoConfig?.version || '2.2.1'}
          </Text>
          <Text style={styles.footerTagline}>Screening Room · On-device playback</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
  },
  topBarTitle: {
    color: THEME.colors.headingLight,
    fontSize: 16,
    fontWeight: '600',
  },
  topBarSpacer: {
    width: 36,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  heroCard: {
    padding: 20,
    gap: 10,
  },
  statusPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.colors.successMuted,
    borderWidth: 1,
    borderColor: 'rgba(63, 192, 122, 0.25)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: THEME.borderRadius.full,
  },
  statusPillText: {
    color: THEME.colors.success,
    fontSize: 11.5,
    fontWeight: '600',
  },
  heroSubtitle: {
    color: THEME.colors.textSecondary,
    fontSize: 13.5,
    lineHeight: 20,
  },
  eyebrowGap: {
    marginTop: 4,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionCard: {
    padding: 16,
    gap: 10,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    color: THEME.colors.headingLight,
    fontSize: 15,
    fontWeight: '600',
  },
  cardBody: {
    color: THEME.colors.textQuote,
    fontSize: 13.5,
    lineHeight: 20,
  },
  cardSubBody: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
    lineHeight: 19,
  },
  divider: {
    height: 1,
    backgroundColor: THEME.colors.border,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  bulletDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: THEME.colors.headingBlue,
    marginTop: 7,
  },
  featureTextWrap: {
    flex: 1,
    gap: 2,
  },
  featureTitle: {
    color: THEME.colors.headingLight,
    fontSize: 13.5,
    fontWeight: '500',
  },
  featureDesc: {
    color: THEME.colors.textMuted,
    fontSize: 12.5,
    lineHeight: 18,
  },
  footerWrap: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 4,
  },
  footerVersion: {
    color: THEME.colors.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  footerTagline: {
    color: THEME.colors.textMuted,
    fontSize: 11,
  },
});
