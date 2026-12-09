export type StreamLod = 0 | 1 | 2;
export type Bounds3 = readonly [minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number];

export interface OceanStarStreamConfig {
  radii: readonly [
    { request: number; unload: number },
    { request: number; unload: number },
    { request: number; unload: number },
  ];
  unloadDelayMs: number;
  fadeMs: number;
  frameCpuMs: number;
  maxNewTriangles: number;
  maxGeometryBytes: number;
  prefetchM: number;
}

export const OCEAN_STAR_STREAM_DEFAULTS: OceanStarStreamConfig = {
  radii: [
    { request: 40, unload: 48 },
    { request: 80, unload: 92 },
    { request: 160, unload: 184 },
  ],
  unloadDelayMs: 2000,
  fadeMs: 320,
  frameCpuMs: 2,
  maxNewTriangles: 16_384,
  maxGeometryBytes: 512 * 1024,
  prefetchM: 12,
};

export function horizontalDistanceToBounds(x: number, z: number, bounds: Bounds3): number {
  const dx = Math.max(bounds[0] - x, 0, x - bounds[3]);
  const dz = Math.max(bounds[2] - z, 0, z - bounds[5]);
  return Math.hypot(dx, dz);
}

export function streamRetryDelay(attempt: number): number {
  return Math.min(32_000, 1000 * 2 ** Math.max(0, attempt - 1));
}
