import { Platform, useWindowDimensions } from 'react-native';

export type LayoutBreakpoint = 'compact' | 'medium' | 'expanded';

export interface ResponsiveLayout {
  width: number;
  height: number;
  breakpoint: LayoutBreakpoint;
  isTV: boolean;
  isWide: boolean;
  isCompact: boolean;
  isLandscape: boolean;
  contentWidth: number;
  numColumns: number;
  cardSpacing: number;
  horizontalPadding: number;
  cardWidth: number;
  cardHeight: number;
}

export function getFloatingDockClearance(bottomInset: number, isTV = Platform.isTV): number {
  return isTV ? 40 : 96 + bottomInset;
}

/**
 * Reactive layout hook replacing stale module-level Dimensions.get('window') constants.
 * Breakpoints aligned with Screening Room mobile/tablet/TV targets.
 */
export function useResponsiveLayout(mobilePadding = 16): ResponsiveLayout {
  const { width, height } = useWindowDimensions();
  const isTV = Platform.isTV;
  const breakpoint: LayoutBreakpoint =
    isTV || width >= 1025 ? 'expanded' : width >= 641 ? 'medium' : 'compact';
  const isWide = isTV || width >= 800;
  const contentWidth = Math.max(240, width);
  const numColumns = breakpoint === 'expanded' ? (width >= 1150 ? 6 : 5) : breakpoint === 'medium' ? 4 : 3;
  const cardSpacing = isWide ? 14 : 10;
  const horizontalPadding = isWide ? 24 : mobilePadding;
  const cardWidth = Math.floor(
    (contentWidth - horizontalPadding * 2 - cardSpacing * (numColumns - 1)) / numColumns
  );

  return {
    width,
    height,
    breakpoint,
    isTV,
    isWide,
    isCompact: breakpoint === 'compact',
    isLandscape: width > height,
    contentWidth,
    numColumns,
    cardSpacing,
    horizontalPadding,
    cardWidth,
    cardHeight: Math.round(cardWidth * 1.48),
  };
}
