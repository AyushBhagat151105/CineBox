import React, { useEffect, useState } from 'react';
import {
  Animated,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '@/constants/theme';
import { CatalogItem } from '@/types';
import { cleanDisplayTitle } from '@/utils';
import { GlowingCapsule } from './ui/GlowingCapsule';

export interface PickForMeEntry {
  key: string;
  item: CatalogItem;
  shelfLabel: string;
}

interface PickForMeModalProps {
  visible: boolean;
  entry: PickForMeEntry | null;
  onClose: () => void;
  onShuffle: () => void;
  onOpenDetails: (item: CatalogItem) => void;
  canShuffle: boolean;
}

export function PickForMeModal({
  visible,
  entry,
  onClose,
  onShuffle,
  onOpenDetails,
  canShuffle,
}: PickForMeModalProps) {
  const { height: windowHeight } = useWindowDimensions();
  const [cardScale] = useState(() => new Animated.Value(0.96));
  const posterHeight = Math.max(150, Math.min(280, Math.round(windowHeight * 0.36)));
  const posterWidth = Math.round(posterHeight * (2 / 3));

  useEffect(() => {
    if (!visible || !entry) return;
    cardScale.setValue(0.94);
    Animated.spring(cardScale, {
      toValue: 1,
      friction: 7,
      tension: 120,
      useNativeDriver: true,
    }).start();
  }, [visible, entry, cardScale]);

  if (!visible || !entry) return null;

  const { item, shelfLabel } = entry;
  const displayTitle = cleanDisplayTitle(item.title);
  const metaParts: string[] = [];
  if (item.year) metaParts.push(item.year);
  metaParts.push(item.mediaType === 'series' ? 'Series' : 'Film');
  const ratingValue = item.rating ? parseFloat(item.rating) : NaN;
  const hasRating = Number.isFinite(ratingValue) && ratingValue > 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()} style={styles.cardWrap}>
          <Animated.View
            style={[
              styles.card,
              { maxHeight: Math.round(windowHeight * 0.86), transform: [{ scale: cardScale }] },
            ]}>
            <View style={styles.headerRow}>
              <View style={styles.eyebrowRow}>
                <View style={styles.eyebrowDot} />
                <Text style={styles.eyebrowText}>Picked for you</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close pick modal"
                onPress={onClose}
                style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.72 }]}>
                <Ionicons name="close" size={20} color={THEME.colors.text} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.bodyContent}>
              <View style={[styles.posterFrame, { width: posterWidth, height: posterHeight }]}>
                {item.posterUrl ? (
                  <Image
                    source={{ uri: item.posterUrl }}
                    style={styles.posterImage}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={styles.posterFallback}>
                    <Ionicons name="film-outline" size={38} color={THEME.colors.textMuted} />
                  </View>
                )}
              </View>

              <Text style={styles.title} numberOfLines={2}>
                {displayTitle}
              </Text>

              <View style={styles.metaRow}>
                {hasRating ? (
                  <View style={styles.ratingPill}>
                    <Ionicons name="star" size={12} color={THEME.colors.primary} />
                    <Text style={styles.ratingText}>{ratingValue.toFixed(1)}</Text>
                  </View>
                ) : null}
                <Text style={styles.metaText}>{metaParts.join(' · ')}</Text>
                <View style={styles.shelfPill}>
                  <Text style={styles.shelfPillText} numberOfLines={1}>
                    {shelfLabel}
                  </Text>
                </View>
              </View>

              {item.description ? (
                <Text style={styles.description} numberOfLines={3}>
                  {item.description}
                </Text>
              ) : null}
            </ScrollView>

            <View style={styles.actionsRow}>
              <GlowingCapsule
                label="Open Details"
                icon="play"
                variant="primary"
                style={styles.primaryAction}
                onPress={() => onOpenDetails(item)}
              />
              <GlowingCapsule
                label="Shuffle"
                icon="shuffle"
                variant="default"
                disabled={!canShuffle}
                onPress={onShuffle}
              />
            </View>
          </Animated.View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 10, 14, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  cardWrap: {
    width: '100%',
    maxWidth: 360,
  },
  card: {
    width: '100%',
    backgroundColor: THEME.colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    padding: 18,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eyebrowDot: {
    width: 7,
    height: 7,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.primary,
  },
  eyebrowText: {
    color: THEME.colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: THEME.borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  bodyContent: {
    alignItems: 'center',
    gap: 12,
    paddingBottom: 4,
  },
  posterFrame: {
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  posterFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: THEME.colors.text,
    fontSize: 21,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 26,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(229, 193, 106, 0.14)',
  },
  ratingText: {
    color: THEME.colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  metaText: {
    color: THEME.colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  shelfPill: {
    maxWidth: 190,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  shelfPillText: {
    color: THEME.colors.text,
    fontSize: 12,
    fontWeight: '500',
  },
  description: {
    color: THEME.colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  primaryAction: {
    flex: 1,
  },
});
