export type InputDeviceType = 'kbm' | 'gamepad' | 'touch';

export type TouchAimSlot = 'dash' | 'weapon' | 'offhand' | 'mount';

export interface TouchAimPreview {
  active: boolean;
  slot: TouchAimSlot | null;
  dirX: number;
  dirY: number;
  /** 0..1 normalized drag pull magnitude. */
  strength: number;
  cancelled: boolean;
}

export interface TouchJoystickVisual {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
  radius: number;
}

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
  dashDirX: number;
  dashDirY: number;
  hasDashAim: boolean;
  autoAimLockToggle: boolean;
  autoAttackToggle: boolean;
  primaryFireHeld: boolean;
  dashPressed: boolean;
  weaponActivePressed: boolean;
  offhandActivePressed: boolean;
  mountActivePressed: boolean;
  pausePressed: boolean;
  debugTogglePressed: boolean;
  deviceType: InputDeviceType;
}

export function createEmptyTouchAimPreview(): TouchAimPreview {
  return {
    active: false,
    slot: null,
    dirX: 1,
    dirY: 0,
    strength: 0,
    cancelled: false,
  };
}

export function createEmptyTouchJoystickVisual(radius = 56): TouchJoystickVisual {
  return {
    active: false,
    originX: 0,
    originY: 0,
    knobX: 0,
    knobY: 0,
    radius,
  };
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
    dashDirX: 0,
    dashDirY: 0,
    hasDashAim: false,
    autoAimLockToggle: false,
    autoAttackToggle: false,
    primaryFireHeld: false,
    dashPressed: false,
    weaponActivePressed: false,
    offhandActivePressed: false,
    mountActivePressed: false,
    pausePressed: false,
    debugTogglePressed: false,
    deviceType,
  };
}
