import beierPortrait from '../../../assets-src/models/pets/beier-preview.png?url';
import liyayuPortrait from '../../../assets-src/models/pets/liyayu-preview.png?url';
import yanhuohouPortrait from '../../../assets-src/models/pets/yanhuohou-preview.png?url';
import type { PetId } from '../../game/inventory.ts';

export const PET_PORTRAITS: Record<PetId, string> = {
  yanhuohou: yanhuohouPortrait,
  beier: beierPortrait,
  liyayu: liyayuPortrait,
};
