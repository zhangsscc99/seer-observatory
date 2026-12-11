import { OCEAN_STAR_COLOR_SPEC } from '../game/ocean-star.ts';
import { OCEAN_STAR_STREAM_DEFAULTS, type OceanStarStreamConfig } from '../game/ocean-star-streaming.ts';
import { QUALITY_STORAGE_KEY } from '../player-preferences.ts';

export type QualityTier = 'low' | 'medium' | 'high';

export interface QualityPreset {
  readonly renderScale: number;
  readonly adaptiveEffects: boolean;
  readonly dprCap: number;
  readonly ssaoScale: number;
  readonly reflectionSize: readonly [width: number, height: number] | null;
  readonly shadow: {
    readonly mapSize: number;
    readonly halfExtent: number;
    readonly radius: number;
    readonly followsPlayer: boolean;
    readonly cascaded: boolean;
  };
  readonly bloomStrength: number;
  readonly dof: { readonly taps: 0 | 4 | 8; readonly strength: number; readonly maxRadius: number };
  readonly outline: boolean;
  readonly aa: 'off' | 'fxaa' | 'smaa';
  readonly streamRadii: OceanStarStreamConfig['radii'];
  readonly lodScale: number;
  readonly density: { readonly particles: number; readonly fish: number; readonly bubbles: number };
  readonly shaderLevel: number;
  readonly godRayCount: number;
}

// Render settings from main at f61edfa, before A50/A51.
export const OCEAN_STAR_HIGH_BASELINE = {
  renderScale: 1,
  adaptiveEffects: false,
  dprCap: 2,
  ssaoScale: 1,
  reflectionSize: [768, 432],
  shadow: { mapSize: 4096, halfExtent: 115, radius: 4.5, followsPlayer: false, cascaded: false },
  bloomStrength: OCEAN_STAR_COLOR_SPEC.bloom.strengthHigh,
  dof: { taps: 8, strength: 1, maxRadius: 2.4 },
  outline: true,
  aa: 'smaa',
  streamRadii: OCEAN_STAR_STREAM_DEFAULTS.radii,
  lodScale: 1,
  density: { particles: 1, fish: 1, bubbles: 1 },
  shaderLevel: 2,
  godRayCount: 32,
} as const satisfies QualityPreset;

export const QUALITY_PRESETS: Readonly<Record<QualityTier, QualityPreset>> = {
  low: {
    renderScale: 0.75,
    adaptiveEffects: false,
    dprCap: 1,
    ssaoScale: 0,
    reflectionSize: null,
    shadow: { mapSize: 1024, halfExtent: 30, radius: 2, followsPlayer: true, cascaded: false },
    bloomStrength: 0,
    dof: { taps: 0, strength: 0, maxRadius: 0 },
    outline: false,
    aa: 'off',
    streamRadii: [{ request: 30, unload: 36 }, { request: 60, unload: 69 }, { request: 120, unload: 138 }],
    lodScale: 0.7,
    density: { particles: 0.45, fish: 0.45, bubbles: 0.4 },
    shaderLevel: 0,
    godRayCount: 14,
  },
  medium: {
    renderScale: 0.9,
    adaptiveEffects: true,
    dprCap: 1.5,
    ssaoScale: 0.5,
    reflectionSize: [384, 216],
    shadow: { mapSize: 2048, halfExtent: 64, radius: 3.2, followsPlayer: true, cascaded: true },
    bloomStrength: OCEAN_STAR_COLOR_SPEC.bloom.strengthMedium,
    dof: { taps: 4, strength: 0.65, maxRadius: 1.35 },
    outline: true,
    aa: 'fxaa',
    streamRadii: [{ request: 36, unload: 43 }, { request: 72, unload: 83 }, { request: 144, unload: 166 }],
    lodScale: 0.9,
    density: { particles: 0.8, fish: 0.85, bubbles: 0.75 },
    shaderLevel: 1,
    godRayCount: 24,
  },
  high: OCEAN_STAR_HIGH_BASELINE,
};

export const DEFAULT_QUALITY_TIER: QualityTier = 'medium';

function isQualityTier(value: string | null): value is QualityTier {
  return value === 'low' || value === 'medium' || value === 'high';
}

export function readQualityTier(): QualityTier {
  // Keep explicit deep links for the reference-camera and benchmark tooling.
  const forced = new URLSearchParams(window.location.search).get('quality');
  if (isQualityTier(forced)) return forced;
  try {
    const saved = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    if (isQualityTier(saved)) return saved;
  } catch {
    // Storage restrictions still allow an in-session selection.
  }
  return DEFAULT_QUALITY_TIER;
}

export function saveQualityTier(tier: QualityTier): void {
  try {
    window.localStorage.setItem(QUALITY_STORAGE_KEY, tier);
  } catch {
    // Storage restrictions still allow an in-session selection.
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has('quality')) {
    url.searchParams.delete('quality');
    window.history.replaceState(window.history.state, '', url);
  }
}
