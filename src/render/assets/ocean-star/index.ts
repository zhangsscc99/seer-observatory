export {
  getOceanStarMaterials,
  stylizeGenshinToon,
  type GenshinSharedUniforms,
  type OceanStarMaterials,
} from './materials.ts';
export {
  initGlbLoaders,
  OCEAN_STAR_GLB_CATALOG,
  OCEAN_STAR_GLB_COUNT,
  OceanStarGlbBank,
  oceanStarGlbBank,
  type GlbLoadState,
  type GlbLoadSummary,
  type LoadedGlbAsset,
  type OceanStarGlbId,
} from './glb-loader.ts';
export { buildRidgeBackdrop } from './landmarks.ts';
export {
  createBoulderGeometry,
  createFishSilhouetteGeometry,
  createGrassTuftGeometry,
  createPebbleGeometry,
  paintVerticalGradient,
  safeMerge,
} from './props.ts';
