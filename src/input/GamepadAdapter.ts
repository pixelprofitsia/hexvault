export interface GamepadPollState {
  connected: boolean;
  moveX: number;
  moveY: number;
  aimDirX: number;
  aimDirY: number;
  hasAim: boolean;
  autoAimLockToggle: boolean;
  dashPressed: boolean;
  weaponActivePressed: boolean;
  offhandActivePressed: boolean;
  mountActivePressed: boolean;
  pausePressed: boolean;
  hasActivity: boolean;
}

const DEFAULT_DEADZONE = 0.2;
const TRIGGER_THRESHOLD = 0.35;

/**
 * Standard W3C Gamepad button indices:
 * 0: A (Dash alias)        4: LB (Dash primary)
 * 1: B (Offhand alias)     5: RB (Mount primary)
 * 2: X (Weapon alias)      6: LT (Offhand primary)
 * 3: Y (Mount alias)       7: RT (Weapon primary)
 * 8: Back/Select           9: Start (Pause)
 * 11: R3 (Auto-aim lock)   12..15: D-Pad Up/Down/Left/Right
 */
export class GamepadAdapter {
  private readonly deadzone: number;
  private prevDash = false;
  private prevWeapon = false;
  private prevOffhand = false;
  private prevMount = false;
  private prevPause = false;
  private prevAutoAimToggle = false;
  private connected = false;

  constructor(deadzone = DEFAULT_DEADZONE) {
    this.deadzone = deadzone;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public reset(): void {
    this.prevDash = false;
    this.prevWeapon = false;
    this.prevOffhand = false;
    this.prevMount = false;
    this.prevPause = false;
    this.prevAutoAimToggle = false;
  }

  public poll(): GamepadPollState {
    const empty: GamepadPollState = {
      connected: false,
      moveX: 0,
      moveY: 0,
      aimDirX: 0,
      aimDirY: 0,
      hasAim: false,
      autoAimLockToggle: false,
      dashPressed: false,
      weaponActivePressed: false,
      offhandActivePressed: false,
      mountActivePressed: false,
      pausePressed: false,
      hasActivity: false,
    };

    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      this.connected = false;
      return empty;
    }

    const pads = navigator.getGamepads();
    let pad: Gamepad | null = null;
    if (pads) {
      for (let i = 0; i < pads.length; i++) {
        const candidate = pads[i];
        if (candidate && candidate.connected) {
          pad = candidate;
          break;
        }
      }
    }

    if (!pad) {
      this.connected = false;
      this.reset();
      return empty;
    }

    this.connected = true;

    const axes = pad.axes;
    const buttons = pad.buttons;

    // Left stick movement with radial deadzone rescaling
    let [moveX, moveY] = this.applyRadialDeadzone(axes[0] ?? 0, axes[1] ?? 0);

    // D-Pad movement fallback when left stick is idle
    if (moveX === 0 && moveY === 0) {
      const up = this.isButtonDown(buttons[12]);
      const down = this.isButtonDown(buttons[13]);
      const left = this.isButtonDown(buttons[14]);
      const right = this.isButtonDown(buttons[15]);
      const dx = (right ? 1 : 0) - (left ? 1 : 0);
      const dy = (down ? 1 : 0) - (up ? 1 : 0);
      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy);
        moveX = dx / len;
        moveY = dy / len;
      }
    }

    // Right stick manual aim override
    const [rawAimX, rawAimY] = this.applyRadialDeadzone(axes[2] ?? 0, axes[3] ?? 0);
    const aimLen = Math.hypot(rawAimX, rawAimY);
    const hasAim = aimLen > 0.001;
    const aimDirX = hasAim ? rawAimX / aimLen : 0;
    const aimDirY = hasAim ? rawAimY / aimLen : 0;

    // Canonical HEXVAULT dual-bound controls:
    // Dash: LB (4) / A (0)
    // Weapon: RT (7) / X (2)
    // Offhand: LT (6) / B (1)
    // Mount: RB (5) / Y (3)
    // Pause: Start (9)
    // Auto-Aim Lock Toggle: R3 (11) / Back (8)
    const dashDown = this.isButtonDown(buttons[4]) || this.isButtonDown(buttons[0]);
    const weaponDown = this.isTriggerDown(buttons[7]) || this.isButtonDown(buttons[2]);
    const offhandDown = this.isTriggerDown(buttons[6]) || this.isButtonDown(buttons[1]);
    const mountDown = this.isButtonDown(buttons[5]) || this.isButtonDown(buttons[3]);
    const pauseDown = this.isButtonDown(buttons[9]);
    const autoAimDown = this.isButtonDown(buttons[11]) || this.isButtonDown(buttons[8]);

    const dashPressed = dashDown && !this.prevDash;
    const weaponActivePressed = weaponDown && !this.prevWeapon;
    const offhandActivePressed = offhandDown && !this.prevOffhand;
    const mountActivePressed = mountDown && !this.prevMount;
    const pausePressed = pauseDown && !this.prevPause;
    const autoAimLockToggle = autoAimDown && !this.prevAutoAimToggle;

    this.prevDash = dashDown;
    this.prevWeapon = weaponDown;
    this.prevOffhand = offhandDown;
    this.prevMount = mountDown;
    this.prevPause = pauseDown;
    this.prevAutoAimToggle = autoAimDown;

    const hasActivity =
      moveX !== 0 ||
      moveY !== 0 ||
      hasAim ||
      dashDown ||
      weaponDown ||
      offhandDown ||
      mountDown ||
      pauseDown ||
      autoAimDown;

    return {
      connected: true,
      moveX,
      moveY,
      aimDirX,
      aimDirY,
      hasAim,
      autoAimLockToggle,
      dashPressed,
      weaponActivePressed,
      offhandActivePressed,
      mountActivePressed,
      pausePressed,
      hasActivity,
    };
  }

  private applyRadialDeadzone(x: number, y: number): [number, number] {
    const mag = Math.hypot(x, y);
    if (mag <= this.deadzone) {
      return [0, 0];
    }
    const scaled = Math.min(1, (mag - this.deadzone) / (1 - this.deadzone));
    const factor = scaled / mag;
    return [x * factor, y * factor];
  }

  private isButtonDown(btn: GamepadButton | undefined): boolean {
    return Boolean(btn && (btn.pressed || btn.value > 0.5));
  }

  private isTriggerDown(btn: GamepadButton | undefined): boolean {
    return Boolean(btn && (btn.pressed || btn.value > TRIGGER_THRESHOLD));
  }
}
