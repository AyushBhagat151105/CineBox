export const THEME = {
  colors: {
    background: '#171a20',
    tile: '#1c2026',
    surface: '#20242a',
    surfaceElevated: '#292d34',
    surfaceHover: '#333840',
    border: '#45494f',
    borderSubtle: '#34383e',
    upperRim: 'transparent',
    capsuleFill: '#22262d',
    capsuleFillActive: '#383329',
    capsuleBorder: '#525251',
    headingLight: '#ede9df',
    headingBlue: '#f6c752',
    actionInk: '#ede9df',
    buttonGlow: '#f6c752',
    focusOutline: '#f6c752',
    primary: '#f6c752',
    accent: '#f6c752',
    accentMuted: '#373329',
    onAccent: '#14161a',
    dockSurface: 'rgba(24, 27, 34, 0.97)',
    demoPurple: '#675734',
    primaryMuted: '#373329',
    primaryGlow: 'transparent',
    text: '#ede9df',
    textQuote: '#dbd6cb',
    textSecondary: '#c5c1b8',
    textMuted: '#aba9a4',
    scrim: 'rgba(12, 14, 18, 0.86)',
    scrimSoft: 'rgba(23, 26, 32, 0.72)',

    // Semantic Status
    gold: '#eab308',
    success: '#3fc07a',
    successMuted: 'rgba(63, 192, 122, 0.12)',
    warning: '#e5a93b',
    warningMuted: 'rgba(229, 169, 59, 0.12)',
    error: '#f2637b',
    errorMuted: 'rgba(242, 99, 123, 0.14)',
  },
  motion: {
    glassDurationMs: 420,
    hudDurationMs: 220,
    staggerCap: 6,
    staggerDelayMs: 35,
    pressScale: 0.97,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    xxxl: 32,
  },
  borderRadius: {
    xs: 6,
    sm: 10,
    md: 12, // browser / frame
    lg: 16, // feature tiles
    xl: 24,
    sheet: 28, // conversion / sheet radius
    full: 9999, // capsules
  },
} as const;

export type ThemeColors = typeof THEME.colors;
