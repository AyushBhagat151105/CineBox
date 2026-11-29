export const THEME = {
  colors: {
    // Luminous Circuit Theater — Canvas & Low-Alpha Glass Surfaces
    background: '#05060f', // --color-canvas: midnight canvas
    tile: '#070811', // --color-tile: ~1% blue-white lift
    surface: '#090a14', // --color-glass: ~2% translucent panel
    surfaceElevated: '#10121d', // --color-wash: ~6% raised blue wash
    surfaceHover: '#161928',
    border: '#1b1e2a', // --color-edge: subtle blue hairline
    borderSubtle: 'rgba(186, 207, 247, 0.08)',
    upperRim: 'rgba(216, 236, 248, 0.20)',
    capsuleFill: 'rgba(186, 214, 247, 0.06)',
    capsuleFillActive: 'rgba(186, 214, 247, 0.14)',
    capsuleBorder: 'rgba(186, 215, 247, 0.14)',

    // Brand Frost & Periwinkle Glint
    headingLight: '#d8ecf8', // --color-heading-light
    headingBlue: '#98c0ef', // --color-heading-blue
    actionInk: '#d1e4fa', // --color-action-ink
    buttonGlow: '#c2ccff', // --color-button-glow
    focusOutline: 'rgba(194, 204, 255, 0.36)',

    // Primary / Interactive Demo Accent (per design.md: instrument demos & active highlights)
    primary: '#c2ccff',
    demoPurple: '#663af3', // --color-demo-purple
    primaryMuted: 'rgba(186, 214, 247, 0.08)',
    primaryGlow: 'rgba(174, 207, 242, 0.24)',

    // Typography Hierarchy
    text: '#d8ecf8',
    textQuote: '#c7d3ea', // --color-quote
    textSecondary: '#9da7ba', // --color-body
    textMuted: '#81899b', // --color-muted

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
