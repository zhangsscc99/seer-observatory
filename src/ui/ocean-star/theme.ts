// Unified white semi-transparent glassmorphism design tokens for Ocean Star HUD.
// Single source of truth for all colors, blur, borders, shadows, radii, and typography
// across buttons, panels, hint bars, loading screen, toasts, error alerts, and joystick.
// Per DIRECTIVES C5 & GOAL-QUALITY.md §5.5: zero colored solid fills, gradients, neon, or emoji.
import type { ZoneId } from '../../game/ocean-star.ts';

export const OCEAN_STAR_THEME = {
  // Glass surfaces (pure white semi-transparent)
  surface: 'rgba(255, 255, 255, 0.14)',
  surfaceHover: 'rgba(255, 255, 255, 0.22)',
  surfaceActive: 'rgba(255, 255, 255, 0.28)',
  surfaceSubtle: 'rgba(255, 255, 255, 0.10)',
  surfaceTrack: 'rgba(255, 255, 255, 0.16)',

  // Low-end / reduced-transparency solid semi-opaque fallback
  surfaceFallback: 'rgba(255, 255, 255, 0.18)',
  surfaceFallbackHover: 'rgba(255, 255, 255, 0.24)',
  surfaceFallbackActive: 'rgba(255, 255, 255, 0.30)',

  // Backdrop blur (gentle brightness balance keeps white glass text crisp over bright clouds)
  backdropBlur: 'blur(14px) brightness(0.74) saturate(1.1)',

  // 1px thin white borders
  borderWidth: '1px',
  borderColor: 'rgba(255, 255, 255, 0.35)',
  borderColorHover: 'rgba(255, 255, 255, 0.50)',
  borderColorSubtle: 'rgba(255, 255, 255, 0.24)',

  // Soft neutral outer shadow + 1px inner top highlight (no colored/neon glow)
  shadowGlass:
    '0 8px 24px rgba(10, 22, 38, 0.16), 0 2px 8px rgba(10, 22, 38, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.46)',
  shadowGlassActive:
    '0 4px 14px rgba(10, 22, 38, 0.20), inset 0 1px 0 rgba(255, 255, 255, 0.58)',
  shadowGlassSubtle:
    '0 4px 16px rgba(10, 22, 38, 0.14), 0 1px 4px rgba(10, 22, 38, 0.10), inset 0 1px 0 rgba(255, 255, 255, 0.38)',

  // Unified border radii (16-22px)
  radiusSm: '16px',
  radiusMd: '18px',
  radiusLg: '20px',
  radiusXl: '22px',
  radiusChip: '8px',

  // Typography & pure white text hierarchy
  textPrimary: 'rgba(255, 255, 255, 0.92)',
  textSecondary: 'rgba(255, 255, 255, 0.72)',
  textMuted: 'rgba(255, 255, 255, 0.52)',
  textShadow: '0 1px 2px rgba(8, 18, 32, 0.58), 0 2px 8px rgba(8, 18, 32, 0.26)',
  iconFilter: 'drop-shadow(0 1px 2px rgba(8, 18, 32, 0.50))',
  fontFamily:
    "'PingFang SC', 'Hiragino Sans GB', 'SF Pro Text', 'Noto Sans SC', 'Microsoft YaHei', system-ui, -apple-system, sans-serif",

  // Monochrome white indicators & neutral modal scrim
  indicator: 'rgba(255, 255, 255, 0.88)',
  spinnerTrack: 'rgba(255, 255, 255, 0.22)',
  overlayScrim: 'rgba(10, 22, 38, 0.24)',

  // Mobile ergonomics
  touchMin: '48px',
} as const;

export const OCEAN_STAR_CSS_VARS: Readonly<Record<string, string>> = {
  '--os-surface-blur': OCEAN_STAR_THEME.surface,
  '--os-surface-blur-hover': OCEAN_STAR_THEME.surfaceHover,
  '--os-surface-blur-active': OCEAN_STAR_THEME.surfaceActive,
  '--os-glass-bg-subtle': OCEAN_STAR_THEME.surfaceSubtle,
  '--os-glass-bg-track': OCEAN_STAR_THEME.surfaceTrack,
  '--os-glass-bg-fallback': OCEAN_STAR_THEME.surfaceFallback,
  '--os-glass-bg-fallback-hover': OCEAN_STAR_THEME.surfaceFallbackHover,
  '--os-glass-bg-fallback-active': OCEAN_STAR_THEME.surfaceFallbackActive,
  '--os-blur-amount': OCEAN_STAR_THEME.backdropBlur,
  '--os-border-width': OCEAN_STAR_THEME.borderWidth,
  '--os-border': OCEAN_STAR_THEME.borderColor,
  '--os-border-hover': OCEAN_STAR_THEME.borderColorHover,
  '--os-border-subtle': OCEAN_STAR_THEME.borderColorSubtle,
  '--os-shadow': OCEAN_STAR_THEME.shadowGlass,
  '--os-shadow-active': OCEAN_STAR_THEME.shadowGlassActive,
  '--os-shadow-subtle': OCEAN_STAR_THEME.shadowGlassSubtle,
  '--os-radius-sm': OCEAN_STAR_THEME.radiusSm,
  '--os-radius-md': OCEAN_STAR_THEME.radiusMd,
  '--os-radius-lg': OCEAN_STAR_THEME.radiusLg,
  '--os-radius-xl': OCEAN_STAR_THEME.radiusXl,
  '--os-radius-chip': OCEAN_STAR_THEME.radiusChip,
  '--os-text-primary': OCEAN_STAR_THEME.textPrimary,
  '--os-text-secondary': OCEAN_STAR_THEME.textSecondary,
  '--os-text-muted': OCEAN_STAR_THEME.textMuted,
  '--os-text-shadow': OCEAN_STAR_THEME.textShadow,
  '--os-icon-filter': OCEAN_STAR_THEME.iconFilter,
  '--os-font': OCEAN_STAR_THEME.fontFamily,
  '--os-indicator': OCEAN_STAR_THEME.indicator,
  '--os-spinner-track': OCEAN_STAR_THEME.spinnerTrack,
  '--os-scrim': OCEAN_STAR_THEME.overlayScrim,
  '--os-touch-min': OCEAN_STAR_THEME.touchMin,
};

export interface ZoneVisual {
  shortName: string;
  markerOpacity: number;
}

export const ZONE_VISUALS: Record<ZoneId, ZoneVisual> = {
  'left-cliff': { shortName: '左岩壁区', markerOpacity: 0.92 },
  'center-path': { shortName: '中央沙路', markerOpacity: 0.84 },
  'right-terrace': { shortName: '右台地区', markerOpacity: 0.92 },
};

/**
 * Detects whether to degrade glass blur to solid semi-transparent white fill
 * (rgba(255,255,255,0.18)) for low-end devices, missing backdrop-filter support,
 * prefers-reduced-transparency, or explicit `?glassFallback=1` query override.
 */
export function detectGlassFallback(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('glassFallback') === '1') return true;
    if (params.get('glassFallback') === '0') return false;
  } catch {
    /* ignore invalid search strings */
  }
  const supportsBackdrop =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    (CSS.supports('backdrop-filter', 'blur(14px)') ||
      CSS.supports('-webkit-backdrop-filter', 'blur(14px)'));
  if (!supportsBackdrop) return true;
  if (window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches) return true;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const lowCores = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2;
  const lowMemory = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2;
  return lowCores || lowMemory;
}

/**
 * Injects all glassmorphism tokens onto the root element so every HUD node
 * (including body-mounted touch joystick and overlays) consumes the single token set.
 */
export function applyOceanStarTheme(
  root: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null,
  forceFallback?: boolean,
): boolean {
  if (!root) return false;
  for (const [key, value] of Object.entries(OCEAN_STAR_CSS_VARS)) {
    root.style.setProperty(key, value);
  }
  const fallback = forceFallback ?? detectGlassFallback();
  root.dataset.osGlass = fallback ? 'fallback' : 'blur';
  return fallback;
}

// Apply tokens immediately at module load so first paint already has all CSS variables.
if (typeof document !== 'undefined') {
  applyOceanStarTheme(document.documentElement);
}
