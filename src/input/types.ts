export type InputDeviceType = 'kbm' | 'gamepad' | 'touch';

/**
 * Unified platform-agnostic input snapshot consumed by the headless simulation.
 * Edge-triggered booleans (`*Pressed`, `autoAimLockToggle`) are true only on the
 * tick the action was triggered (or while consumed from the input buffer).
 */
export interface InputFrame {
  moveX: number;
  moveY: number;
  aimWorldX: number;
  aimWorldY: number;
  aimDirX: number;
  aimDirY: number;
  hasManualAim: boolean;
  autoAimLockToggle: boolean;
  dashPressed: boolean;
  weaponActivePressed: boolean;
  offhandActivePressed: boolean;
  mountActivePressed: boolean;
  pausePressed: boolean;
  debugTogglePressed: boolean;
  deviceType: InputDeviceType;
}

export function createEmptyInputFrame(deviceType: InputDeviceType = 'kbm'): InputFrame {
  return {
    moveX: 0,
    moveY: 0,
    aimWorldX: 0,
    aimWorldY: 0,
    aimDirX: 1,
    aimDirY: 0,
    hasManualAim: false,
    autoAimLockToggle: false,
    dashPressed: false,
    weaponActivePressed: false,
    offhandActivePressed: false,
    mountActivePressed: false,
    pausePressed: false,
    debugTogglePressed: false,
    deviceType,
  };
}
