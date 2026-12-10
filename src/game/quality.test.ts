import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_QUALITY_TIER, OCEAN_STAR_HIGH_BASELINE, QUALITY_PRESETS } from '../render/quality.ts';

test('A51 preserves the main high preset and starts new players on medium', () => {
  assert.equal(DEFAULT_QUALITY_TIER, 'medium');
  assert.deepEqual(QUALITY_PRESETS.high, OCEAN_STAR_HIGH_BASELINE);
  assert.deepEqual(OCEAN_STAR_HIGH_BASELINE, {
    renderScale: 1,
    adaptiveEffects: false,
    dprCap: 2,
    ssaoScale: 1,
    reflectionSize: [768, 432],
    shadow: { mapSize: 4096, halfExtent: 115, radius: 4.5, followsPlayer: false, cascaded: false },
    bloomStrength: 0.09,
    dof: { taps: 8, strength: 1, maxRadius: 2.4 },
    outline: true,
    aa: 'smaa',
    streamRadii: [{ request: 40, unload: 48 }, { request: 80, unload: 92 }, { request: 160, unload: 184 }],
    lodScale: 1,
    density: { particles: 1, fish: 1, bubbles: 1 },
    shaderLevel: 2,
    godRayCount: 32,
  });
});

test('A50 presets change each render, streaming, LOD and density budget', () => {
  const tiers = Object.values(QUALITY_PRESETS);
  const values = tiers.map((p) => ({
    renderScale: p.renderScale,
    dprCap: p.dprCap,
    ssaoScale: p.ssaoScale,
    reflectionSize: JSON.stringify(p.reflectionSize),
    shadowSize: p.shadow.mapSize,
    shadowRange: p.shadow.halfExtent,
    shadowRadius: p.shadow.radius,
    bloomStrength: p.bloomStrength,
    dofTaps: p.dof.taps,
    dofStrength: p.dof.strength,
    dofRadius: p.dof.maxRadius,
    aa: p.aa,
    lodScale: p.lodScale,
    ...p.density,
    shaderLevel: p.shaderLevel,
    godRayCount: p.godRayCount,
    ...Object.fromEntries(p.streamRadii.flatMap(({ request, unload }, i) =>
      [[`request radius ${i}`, request], [`unload radius ${i}`, unload]])),
  }));
  for (const field of Object.keys(values[0])) {
    assert.equal(new Set(values.map((value) => value[field as keyof typeof value])).size, 3, field);
  }
  assert.deepEqual(tiers.map((p) => p.outline), [false, true, true]);
  assert.deepEqual(tiers.map((p) => p.shadow.followsPlayer), [true, true, false]);
  assert.deepEqual(tiers.map((p) => p.shadow.cascaded), [false, true, false]);
  assert.deepEqual(tiers.map((p) => p.adaptiveEffects), [false, true, false]);
});
