import type { ZoneId } from '../../game/ocean-star.ts';

export const OCEAN_STAR_THEME = {
  surface: 'rgba(9, 27, 40, 0.88)',
  surfaceHover: 'rgba(13, 34, 48, 0.91)',
  surfaceActive: 'rgba(18, 44, 56, 0.96)',
  surfaceSubtle: 'rgba(187, 232, 237, 0.07)',
  surfaceTrack: 'rgba(201, 242, 246, 0.15)',
  surfaceFallback: 'rgba(9, 27, 40, 0.97)',
  surfaceFallbackHover: 'rgba(13, 34, 48, 0.98)',
  surfaceFallbackActive: 'rgba(18, 44, 56, 0.98)',
  bevel: 'linear-gradient(143deg, rgba(167, 234, 232, 0.13), transparent 49%), linear-gradient(180deg, rgba(174, 232, 245, 0.07), transparent 75%)',
  backdropBlur: 'blur(12px) saturate(1.24)',

  borderColor: 'rgba(187, 237, 244, 0.27)',
  borderColorHover: 'rgba(203, 249, 242, 0.55)',
  borderColorSubtle: 'rgba(187, 237, 244, 0.20)',
  shadowGlass:
    '0 8px 24px rgba(3, 12, 23, 0.29), 0 2px 5px rgba(3, 12, 23, 0.32), inset 0 1px 0 rgba(224, 253, 250, 0.23)',
  shadowGlassActive:
    '0 4px 14px rgba(3, 12, 23, 0.31), 0 1px 3px rgba(3, 12, 23, 0.34), inset 0 1px 0 rgba(224, 253, 250, 0.28)',
  shadowGlassSubtle:
    '0 5px 16px rgba(3, 12, 23, 0.20), 0 1px 4px rgba(3, 12, 23, 0.24), inset 0 1px 0 rgba(224, 253, 250, 0.20)',

  textPrimary: '#f1f9f9',
  textSecondary: 'rgba(255, 255, 255, 0.72)',
  textShadow: '0 1px 2px rgba(3, 12, 23, 0.45)',
  fontFamily:
    "'PingFang SC', 'Hiragino Sans GB', 'SF Pro Text', 'Noto Sans SC', 'Microsoft YaHei', system-ui, -apple-system, sans-serif",

  indicator: '#a4eee2',
  warmAccent: '#ffcca6',
  overlayScrim: 'rgba(3, 14, 27, 0.48)',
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
  '--os-glass-sheen': OCEAN_STAR_THEME.bevel,
  '--os-blur-amount': OCEAN_STAR_THEME.backdropBlur,
  '--os-border': OCEAN_STAR_THEME.borderColor,
  '--os-border-hover': OCEAN_STAR_THEME.borderColorHover,
  '--os-border-subtle': OCEAN_STAR_THEME.borderColorSubtle,
  '--os-shadow': OCEAN_STAR_THEME.shadowGlass,
  '--os-shadow-active': OCEAN_STAR_THEME.shadowGlassActive,
  '--os-shadow-subtle': OCEAN_STAR_THEME.shadowGlassSubtle,
  '--os-text-primary': OCEAN_STAR_THEME.textPrimary,
  '--os-text-secondary': OCEAN_STAR_THEME.textSecondary,
  '--os-text-shadow': OCEAN_STAR_THEME.textShadow,
  '--os-font': OCEAN_STAR_THEME.fontFamily,
  '--os-indicator': OCEAN_STAR_THEME.indicator,
  '--os-warm-accent': OCEAN_STAR_THEME.warmAccent,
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

/** Select the glass fallback for constrained devices or reduced transparency. */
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
