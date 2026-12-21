import type { SaveState } from '@sim/meta/SaveSchema';

export type PlatformId = 'web' | 'electron_steam' | 'capacitor_ios' | 'capacitor_android';

/**
 * Abstracts host platform persistence, haptics, and achievements so core logic
 * stays 100% portable across Web, Steam (Electron), and Mobile (Capacitor).
 */
export interface PlatformAdapter {
  readonly id: PlatformId;
  loadSave(): SaveState;
  persistSave(save: SaveState): void;
  vibrate(patternMs: number | number[]): void;
  unlockAchievement?(deedId: string): void;
  isTouchPrimary(): boolean;
}
