export {
  getOceanStarMaterials,
  MATERIAL_CLASS_IDS,
  MATERIAL_CLASS_PRESETS,
  stylizeGenshinToon,
  type GenshinSharedUniforms,
  type MaterialClassId,
  type MaterialClassPresetSpec,
  type OceanStarMaterials,
  type TerrainPbrTextures,
} from './materials.ts';
export {
  initGlbLoaders,
  loadCc0ShellAsset,
  OCEAN_STAR_GLB_CATALOG,
  OCEAN_STAR_GLB_COUNT,
  OceanStarGlbBank,
  oceanStarGlbBank,
  type GlbLoadState,
  type GlbLoadSummary,
  type LoadedGlbAsset,
  type OceanStarGlbId,
} from './glb-loader.ts';
export {
  buildExpanded360Horizon,
  buildLandmarkSilhouetteGeometry,
  buildMonolithicSandstoneTerraceGeometry,
  buildRidgeBackdrop,
  type DistantBackdropMeta,
  type ExpandedHorizonResult,
} from './landmarks.ts';
export {
  buildChunkedTerrainSystem,
  type ChunkedTerrainStats,
  type ChunkedTerrainSystem,
} from './terrainChunks.ts';
export {
  getHeightFogSnapshot,
  HEIGHT_FOG_DEFAULTS,
  isUnderwaterFogChunkPatched,
  patchUnderwaterHeightFogChunk,
  type HeightFogConfigSnapshot,
  type UnderwaterHeightFogUniforms,
} from './fogRig.ts';
export {
  buildDefaultOceanStarLinearSeams,
  createOceanStarContactShadows,
  type LinearContactSpec,
  type OceanStarContactShadowResult,
  type RadialContactSpec,
} from './contactShadow.ts';
export {
  createAlgaeRibbonGeometry,
  createBoulderGeometry,
  createFishSilhouetteGeometry,
  createGrassTuftGeometry,
  createJellyfishGeometry,
  createPebbleGeometry,
  createSeagrassBladeGeometry,
  createSeashellFallbackGeometry,
  createSmallCoralGeometry,
  createSmallFishGeometry,
  paintVerticalGradient,
  safeMerge,
} from './props.ts';
