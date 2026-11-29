import { Platform, useWindowDimensions } from 'react-native';

export interface ResponsiveLayout {
  width: number;
  height: number;
  isTV: boolean;
  isWide: boolean;
  isLandscape: boolean;
  sidebarWidth: number;
  contentWidth: number;
  numColumns: number;
  cardSpacing: number;
  horizontalPadding: number;
  cardWidth: number;
  cardHeight: number;
}

/**
 * Reactive layout hook replacing stale module-level Dimensions.get('window') constants.
 * Distinguishes true Android TV (`Platform.isTV`) from wide tablets/desktops (`width > 800`).
 */
export function useResponsiveLayout(mobilePadding = 12): ResponsiveLayout {
  const { width, height } = useWindowDimensions();
  const isTV = Platform.isTV;
  const isWide = isTV || width > 800;
  const sidebarWidth = isWide ? 76 : 0;
  const contentWidth = Math.max(240, width - sidebarWidth);
  const numColumns = isWide ? (width >= 1100 ? 6 : 5) : 3;
  const cardSpacing = isWide ? 14 : 8;
  const horizontalPadding = isWide ? 20 : mobilePadding;
  const cardWidth = Math.floor(
    (contentWidth - horizontalPadding * 2 - cardSpacing * (numColumns - 1)) / numColumns
  );

  return {
    width,
    height,
    isTV,
    isWide,
    isLandscape: width > height,
    sidebarWidth,
    contentWidth,
    numColumns,
    cardSpacing,
    horizontalPadding,
    cardWidth,
    cardHeight: Math.round(cardWidth * 1.48),
  };
}
