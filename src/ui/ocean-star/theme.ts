// Standalone Ocean Star UI palette & zone metadata calibrated to REF1
// (coastal azure, coral pink, sunlit warm sand — rounded & lightweight).
import type { ZoneId } from '../../game/ocean-star.ts';

export const OCEAN_STAR_THEME = {
  azure: '#3ea8e8',
  azureSoft: '#6cc8f8',
  azureDeep: '#1d5682',
  coral: '#ff749c',
  coralWarm: '#ff966e',
  sandWarm: '#f6cf6e',
  sandCream: '#fffaf0',
  ink: '#183d5d',
  inkSoft: '#3d6382',
  glassLight: 'rgba(255, 251, 242, 0.82)',
  glassTint: 'rgba(232, 247, 255, 0.78)',
  borderWarm: 'rgba(246, 207, 110, 0.78)',
  borderAzure: 'rgba(62, 168, 232, 0.45)',
} as const;

export interface ZoneVisual {
  shortName: string;
  accent: string;
}

export const ZONE_VISUALS: Record<ZoneId, ZoneVisual> = {
  'left-cliff': { shortName: '左岩壁区', accent: OCEAN_STAR_THEME.azure },
  'center-path': { shortName: '中央沙路', accent: OCEAN_STAR_THEME.sandWarm },
  'right-terrace': { shortName: '右台地区', accent: OCEAN_STAR_THEME.coral },
};
