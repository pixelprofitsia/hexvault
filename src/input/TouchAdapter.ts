export type TouchActionName = 'dash' | 'weapon' | 'offhand' | 'mount' | 'pause';

export interface TouchPollState {
  moveX: number;
  moveY: number;
  dashPressed: boolean;
  weaponActivePressed: boolean;
  offhandActivePressed: boolean;
  mountActivePressed: boolean;
  pausePressed: boolean;
  hasActivity: boolean;
  touchDetected: boolean;
}

const STICK_DEADZONE = 0.1;

/**
 * Tracks virtual thumbstick vector + 4 touch action triggers (`dash`, `weapon`, `offhand`, `mount`)
 * and auto-detects `pointerType === 'touch'`.
 */
export class TouchAdapter {
  private moveX = 0;
  private moveY = 0;
  private dashQueued = false;
  private weaponQueued = false;
  private offhandQueued = false;
  private mountQueued = false;
  private pauseQueued = false;
  private touchDetected = false;
  private hadActivitySincePoll = false;
  private onTouchDetectedCb: (() => void) | null = null;
  private attachedTarget: EventTarget | null = null;

  private readonly handlePointerDown = (e: Event): void => {
    const pe = e as PointerEvent;
    if (pe.pointerType === 'touch') {
      this.markTouchDetected();
    }
  };

  constructor(onTouchDetected?: () => void) {
    this.onTouchDetectedCb = onTouchDetected ?? null;
    if (typeof window !== 'undefined') {
      const coarse =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      if (coarse) {
        this.touchDetected = true;
      }
    }
  }

  public setOnTouchDetected(cb: (() => void) | null): void {
    this.onTouchDetectedCb = cb;
  }

  public attach(target: EventTarget | null = typeof window !== 'undefined' ? window : null): void {
    this.detach();
    if (!target) return;
    this.attachedTarget = target;
    target.addEventListener('pointerdown', this.handlePointerDown, { passive: true, capture: true });
  }

  public detach(): void {
    if (this.attachedTarget) {
      this.attachedTarget.removeEventListener('pointerdown', this.handlePointerDown, true);
      this.attachedTarget = null;
    }
  }

  public markTouchDetected(): void {
    const wasDetected = this.touchDetected;
    this.touchDetected = true;
    this.hadActivitySincePoll = true;
    if (!wasDetected && this.onTouchDetectedCb) {
      this.onTouchDetectedCb();
    }
  }

  public isTouchDetected(): boolean {
    return this.touchDetected;
  }

  public setStickVector(x: number, y: number): void {
    this.markTouchDetected();
    const mag = Math.hypot(x, y);
    if (mag <= STICK_DEADZONE) {
      this.moveX = 0;
      this.moveY = 0;
      return;
    }
    const clampedMag = Math.min(1, (mag - STICK_DEADZONE) / (1 - STICK_DEADZONE));
    const scale = clampedMag / mag;
    this.moveX = x * scale;
    this.moveY = y * scale;
    this.hadActivitySincePoll = true;
  }

  public resetStick(): void {
    this.moveX = 0;
    this.moveY = 0;
  }

  public triggerAction(action: TouchActionName): void {
    this.markTouchDetected();
    this.hadActivitySincePoll = true;
    switch (action) {
      case 'dash':
        this.dashQueued = true;
        break;
      case 'weapon':
        this.weaponQueued = true;
        break;
      case 'offhand':
        this.offhandQueued = true;
        break;
      case 'mount':
        this.mountQueued = true;
        break;
      case 'pause':
        this.pauseQueued = true;
        break;
    }
  }

  public clearQueuedActions(): void {
    this.dashQueued = false;
    this.weaponQueued = false;
    this.offhandQueued = false;
    this.mountQueued = false;
    this.pauseQueued = false;
  }

  public reset(): void {
    this.resetStick();
    this.clearQueuedActions();
    this.hadActivitySincePoll = false;
  }

  public consumeState(): TouchPollState {
    const state: TouchPollState = {
      moveX: this.moveX,
      moveY: this.moveY,
      dashPressed: this.dashQueued,
      weaponActivePressed: this.weaponQueued,
      offhandActivePressed: this.offhandQueued,
      mountActivePressed: this.mountQueued,
      pausePressed: this.pauseQueued,
      hasActivity:
        this.hadActivitySincePoll ||
        this.moveX !== 0 ||
        this.moveY !== 0 ||
        this.dashQueued ||
        this.weaponQueued ||
        this.offhandQueued ||
        this.mountQueued ||
        this.pauseQueued,
      touchDetected: this.touchDetected,
    };

    this.clearQueuedActions();
    this.hadActivitySincePoll = false;
    return state;
  }
}
