export const QUALITY_STORAGE_KEY = 'seer.quality';
export const MUTE_STORAGE_KEY = 'oceanstar.muted';

const LEGACY_MUTE_KEY = 'seer.muted';
const DEEP_WATER_DEBUG_KEY = 'seer.debug.deep';
const PREFERENCE_KEYS = new Set([QUALITY_STORAGE_KEY, MUTE_STORAGE_KEY, 'seer.volume', 'oceanstar.volume', DEEP_WATER_DEBUG_KEY]);

export function readDeepWaterDebugFlag(): boolean {
  try {
    return window.localStorage.getItem(DEEP_WATER_DEBUG_KEY) === '1';
  } catch {
    return false;
  }
}

export function migratePlayerStorage(): void {
  try {
    const storage = window.localStorage;
    // Game progress now starts fresh. Limit cleanup to the game's namespaces on this origin.
    for (const key of Object.keys(storage)) {
      if ((key.startsWith('oceanstar.') || key.startsWith('seer.')) && !PREFERENCE_KEYS.has(key) && key !== LEGACY_MUTE_KEY) {
        storage.removeItem(key);
      }
    }
    const legacyMute = storage.getItem(LEGACY_MUTE_KEY);
    if (legacyMute === null) return;
    if ((legacyMute === '1' || legacyMute === '0') && storage.getItem(MUTE_STORAGE_KEY) === null) {
      storage.setItem(MUTE_STORAGE_KEY, legacyMute);
    }
    storage.removeItem(LEGACY_MUTE_KEY);
  } catch {
    // The game can start even when browser storage is unavailable.
  }
}
