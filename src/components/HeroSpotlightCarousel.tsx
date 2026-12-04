import React, { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { CatalogItem } from '@/types';
import { THEME } from '@/constants/theme';
import { cleanMovieTitle } from '@/utils';
import { CircuitBackdrop } from './ui/CircuitBackdrop';
import { FrostHeading } from './ui/FrostHeading';
import { GlowingCapsule } from './ui/GlowingCapsule';

interface HeroSpotlightCarouselProps {
  items: CatalogItem[];
  contentWidth: number;
  horizontalPadding: number;
  isWide: boolean;
  isScreenFocused: boolean;
  isSaved: (mediaId: string) => boolean;
  onOpenDetails: (item: CatalogItem) => void;
  onToggleSave: (item: CatalogItem) => void;
}

const AUTO_ADVANCE_MS = 4800;

/**
 * Interactive swipeable & auto-advancing Spotlit Product Fan hero carousel.
 * Renders pure native images for zero-jank 60fps gestures on Home.
 */
export const HeroSpotlightCarousel: React.FC<HeroSpotlightCarouselProps> = React.memo(
  ({
    items,
    contentWidth,
    horizontalPadding,
    isWide,
    isScreenFocused,
    isSaved,
    onOpenDetails,
    onToggleSave,
  }) => {
    const heroItems = items.slice(0, 6);
    const listRef = useRef<FlatList<CatalogItem>>(null);
    const [activeIndex, setActiveIndex] = useState(0);
    const [isDragging, setIsDragging] = useState(false);
    const [focusedSlide, setFocusedSlide] = useState<number | null>(null);

    const slideGap = 12;
    const sidePeek = isWide ? 80 : 32;
    const cardWidth = Math.max(240, Math.min(620, contentWidth - sidePeek * 2));
    const cardHeight = isWide ? 275 : 228;
    const slideStride = cardWidth + slideGap;
    const sideInset = Math.max(horizontalPadding, Math.round((contentWidth - cardWidth) / 2));

    const firstItemId = heroItems[0]?.id?.value;
    useEffect(() => {
      setActiveIndex(0);
      if (heroItems.length > 0) {
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
      }
    }, [firstItemId, heroItems.length]);

    useEffect(() => {
      if (Platform.isTV || !isScreenFocused || isDragging || heroItems.length <= 1) return;

      const timer = setInterval(() => {
        setActiveIndex((prev) => {
          const next = (prev + 1) % heroItems.length;
          listRef.current?.scrollToOffset({
            offset: next * slideStride,
            animated: true,
          });
          return next;
        });
      }, AUTO_ADVANCE_MS);

      return () => clearInterval(timer);
    }, [isScreenFocused, isDragging, heroItems.length, slideStride]);

    if (heroItems.length === 0) return null;

    const currentItem = heroItems[Math.min(activeIndex, heroItems.length - 1)] || heroItems[0];
    const isCurrentSaved = isSaved(currentItem.id.value);

    const handleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetX = e.nativeEvent.contentOffset.x;
      const idx = Math.round(offsetX / slideStride);
      const clamped = Math.max(0, Math.min(heroItems.length - 1, idx));
      setActiveIndex(clamped);
      setIsDragging(false);
    };

    const jumpToIndex = (idx: number) => {
      const clamped = Math.max(0, Math.min(heroItems.length - 1, idx));
      setActiveIndex(clamped);
      listRef.current?.scrollToOffset({
        offset: clamped * slideStride,
        animated: true,
      });
    };

    return (
      <View style={styles.stage}>
        <CircuitBackdrop variant="spotlight" />

        <FlatList
          ref={listRef}
          horizontal
          data={heroItems}
          keyExtractor={(item, idx) => `hero_${item.id.provider}_${item.id.value}_${idx}`}
          showsHorizontalScrollIndicator={false}
          snapToInterval={slideStride}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          nestedScrollEnabled
          contentContainerStyle={{
            paddingHorizontal: sideInset,
          }}
          ItemSeparatorComponent={() => <View style={{ width: slideGap }} />}
          getItemLayout={(_, index) => ({
            length: cardWidth,
            offset: sideInset + index * slideStride,
            index,
          })}
          onScrollBeginDrag={() => setIsDragging(true)}
          onScrollEndDrag={(e) => {
            if (Math.abs(e.nativeEvent.velocity?.x || 0) < 0.15) {
              handleScrollEnd(e);
            }
          }}
          onMomentumScrollEnd={handleScrollEnd}
          renderItem={({ item, index }) => {
            const isCenter = index === activeIndex;
            const isFocused = focusedSlide === index;
            const imgUri = item.backdropUrl || item.posterUrl;

            return (
              <Pressable
                focusable={true}
                onFocus={() => {
                  setFocusedSlide(index);
                  if (!isCenter) jumpToIndex(index);
                }}
                onBlur={() => setFocusedSlide((prev) => (prev === index ? null : prev))}
                onPress={() => onOpenDetails(item)}
                style={[
                  styles.slideFrame,
                  {
                    width: cardWidth,
                    height: cardHeight,
                    opacity: isCenter ? 1 : 0.45,
                    transform: [{ scale: isCenter ? 1 : 0.94 }],
                  },
                  isFocused && styles.slideFrameFocused,
                ]}>
                {imgUri ? (
                  <Image source={{ uri: imgUri }} style={styles.backdropImg} resizeMode="cover" />
                ) : (
                  <View style={styles.fallbackImg}>
                    <Ionicons name="film-outline" size={40} color={THEME.colors.textMuted} />
                  </View>
                )}

                <View pointerEvents="none" style={styles.upperRim} />

                <View pointerEvents="none" style={styles.heroScrimWrap}>
                  <Svg width="100%" height="100%">
                    <Defs>
                      <LinearGradient id={`heroScrim_${index}`} x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0%" stopColor="#05060f" stopOpacity="0.08" />
                        <Stop offset="52%" stopColor="#05060f" stopOpacity="0.62" />
                        <Stop offset="100%" stopColor="#05060f" stopOpacity="0.96" />
                      </LinearGradient>
                    </Defs>
                    <Rect
                      x="0"
                      y="0"
                      width="100%"
                      height="100%"
                      fill={`url(#heroScrim_${index})`}
                    />
                  </Svg>
                </View>

                <View style={styles.heroOverlay}>
                  <View style={styles.heroTagRow}>
                    <View style={styles.spotlightChip}>
                      <View style={styles.spotlightDot} />
                      <Text style={styles.spotlightChipText}>
                        Spotlight {index + 1}/{heroItems.length}
                      </Text>
                    </View>
                    {item.rating ? (
                      <Text style={styles.heroMetaText}>★ {Number(item.rating).toFixed(1)}</Text>
                    ) : null}
                    {item.year ? <Text style={styles.heroMetaText}>{item.year}</Text> : null}
                  </View>

                  <FrostHeading size={20} lineHeight={25} numberOfLines={2}>
                    {cleanMovieTitle(item.title)}
                  </FrostHeading>
                </View>
              </Pressable>
            );
          }}
        />

        {heroItems.length > 1 ? (
          <View style={styles.dotsRow}>
            {heroItems.map((h, idx) => {
              const active = idx === activeIndex;
              return (
                <Pressable
                  key={`dot_${h.id.value}_${idx}`}
                  hitSlop={8}
                  onPress={() => jumpToIndex(idx)}
                  style={[styles.dot, active && styles.dotActive]}
                />
              );
            })}
          </View>
        ) : null}

        <View style={styles.heroActionsRow}>
          <GlowingCapsule
            variant="primary"
            size="md"
            icon="play"
            label="Watch now"
            onPress={() => onOpenDetails(currentItem)}
          />
          <GlowingCapsule
            variant={isCurrentSaved ? 'active' : 'default'}
            size="md"
            icon={isCurrentSaved ? 'bookmark' : 'bookmark-outline'}
            label={isCurrentSaved ? 'In Vault' : 'Add to Vault'}
            onPress={() => onToggleSave(currentItem)}
          />
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  stage: {
    paddingTop: 12,
    paddingBottom: 6,
    position: 'relative',
    overflow: 'hidden',
  },
  slideFrame: {
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
    overflow: 'hidden',
    backgroundColor: THEME.colors.tile,
    justifyContent: 'flex-end',
    position: 'relative',
  },
  slideFrameFocused: {
    borderColor: THEME.colors.buttonGlow,
    borderWidth: 2,
  },
  backdropImg: {
    ...StyleSheet.absoluteFill,
  },
  fallbackImg: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.tile,
  },
  upperRim: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1,
    backgroundColor: THEME.colors.upperRim,
    zIndex: 2,
  },
  heroScrimWrap: {
    ...StyleSheet.absoluteFill,
  },
  heroOverlay: {
    padding: 14,
    gap: 6,
    zIndex: 3,
  },
  heroTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  spotlightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.capsuleBorder,
    borderRadius: THEME.borderRadius.full,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  spotlightDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: THEME.colors.buttonGlow,
  },
  spotlightChipText: {
    color: THEME.colors.headingLight,
    fontSize: 10.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  heroMetaText: {
    color: THEME.colors.textSecondary,
    fontSize: 11.5,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(186, 207, 247, 0.22)',
  },
  dotActive: {
    width: 18,
    backgroundColor: THEME.colors.buttonGlow,
  },
  heroActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 10,
  },
});
