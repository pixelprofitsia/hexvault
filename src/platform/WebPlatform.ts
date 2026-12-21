import { createDefaultSave, migrateSave, type SaveState } from '@sim/meta/SaveSchema';
import type { PlatformAdapter, PlatformId } from '@platform/PlatformAdapter';

export const WEB_SAVE_STORAGE_KEY = 'hexvault_save_v1';

/**
 * Default Browser/Web platform adapter backed by localStorage and Navigator Vibration API.
 */
export class WebPlatform implements PlatformAdapter {
  public readonly id: PlatformId = 'web';

  loadSave(): SaveState {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createDefaultSave();
    }
    try {
      const raw = window.localStorage.getItem(WEB_SAVE_STORAGE_KEY);
      if (!raw) {
        return createDefaultSave();
      }
      const parsed: unknown = JSON.parse(raw);
      return migrateSave(parsed);
    } catch {
      return createDefaultSave();
    }
  }

  persistSave(save: SaveState): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    try {
      window.localStorage.setItem(WEB_SAVE_STORAGE_KEY, JSON.stringify(save));
    } catch {
      // Ignore quota/private-mode storage failures gracefully.
    }
  }

  vibrate(patternMs: number | number[]): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(patternMs);
      } catch {
        // Ignore unsupported vibration calls.
      }
    }
  }

  isTouchPrimary(): boolean {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(pointer: coarse)').matches;
    }
    return 'ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
  }
}
