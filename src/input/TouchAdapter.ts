import {
  createEmptyTouchAimPreview,
  createEmptyTouchJoystickVisual,
  type TouchAimPreview,
  type TouchAimSlot,
  type TouchJoystickVisual,
} from './types';

export type TouchActionName = TouchAimSlot | 'pause';

export interface TouchActionDragVisual {
  slot: TouchAimSlot | null;
  dragX: number;
  dragY: number;
  dragging: boolean;
  cancelled: boolean;
}

export interface TouchFrameState {
  moveX: number;
  moveY: number;
  dashPressed: boolean;
  hasDashAim: boolean;
  dashDirX: number;
  dashDirY: number;
  weaponActivePressed: boolean;
  offhandActivePressed: boolean;
  mountActivePressed: boolean;
  hasSpellAim: boolean;
  spellAimDirX: number;
  spellAimDirY: number;
  hasManualAimPad: boolean;
  manualAimPadDirX: number;
  manualAimPadDirY: number;
  primaryFireHeld: boolean;
  pausePressed: boolean;
  hasActivity: boolean;
  touchDetected: boolean;
}

/** Backward-compatible alias for `TouchFrameState`. */
export type TouchPollState = TouchFrameState;

export interface CancelRectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const JOYSTICK_RADIUS = 56;
const JOYSTICK_DEADZONE = 0.15;
const AIM_PAD_DEADZONE_PX = 8;
const ACTION_DRAG_THRESHOLD_PX = 14;
const ACTION_DRAG_MAX_PX = 68;
const ACTION_KNOB_MAX_PX = 30;
const CANCEL_PULL_DIST_PX = 130;
const CANCEL_RECT_PAD_PX = 14;

/**
 * Brawl Stars / Halls of Torment Mobile two-thumb TouchAdapter:
 * - Floating dynamic left-thumb joystick (spawns at touch-down, 56px clamp, 0.15 deadzone)
 * - Right-half twin-stick manual aim pad (when AIM: MANUAL is active, isolated pointer ID)
 * - Right-thumb Tap-to-Auto-Cast (<14px) + Hold-Drag-to-Aim (>=14px) + Cancel Zone on all 4 slots
 * - Strict pointer ID isolation across joystick, manual aim pad, and action drag
 */
export class TouchAdapter {
  private moveX = 0;
  private moveY = 0;

  // Floating dynamic left joystick state
  private joyPointerId: number | null = null;
  private joyVisual: TouchJoystickVisual = createEmptyTouchJoystickVisual(JOYSTICK_RADIUS);

  // Right-half manual aim pad state (active when !autoAimLocked)
  private aimPointerId: number | null = null;
  private aimPadVisual: TouchJoystickVisual = createEmptyTouchJoystickVisual(JOYSTICK_RADIUS);
  private manualAimActive = false;
  private manualAimDirX = 1;
  private manualAimDirY = 0;
  private manualFireHeld = false;

  // Right-thumb Tap / Hold-Drag-to-Aim state
  private actionPointerId: number | null = null;
  private actionSlot: TouchAimSlot | null = null;
  private actionOriginX = 0;
  private actionOriginY = 0;
  private actionDragVisual: TouchActionDragVisual = {
    slot: null,
    dragX: 0,
    dragY: 0,
    dragging: false,
    cancelled: false,
  };
  private aimPreview: TouchAimPreview = createEmptyTouchAimPreview();

  // Queued single-tick release actions & aimed vectors
  private dashQueued = false;
  private hasDashAimQueued = false;
  private dashDirXQueued = 0;
  private dashDirYQueued = 0;

  private weaponQueued = false;
  private offhandQueued = false;
  private mountQueued = false;
  private hasSpellAimQueued = false;
  private spellAimDirXQueued = 1;
  private spellAimDirYQueued = 0;

  private pauseQueued = false;

  private touchDetected = false;
  private forcedTouchMode = false;
  private hadActivitySincePoll = false;
  private onTouchDetectedCb: (() => void) | null = null;
  private attachedTarget: EventTarget | null = null;

  private readonly visualListeners = new Set<() => void>();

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
      const touchPoints =
        typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
      if (coarse || touchPoints) {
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

  public setForcedTouchMode(enabled: boolean): void {
    this.forcedTouchMode = enabled;
    if (enabled) {
      this.markTouchDetected();
    }
    this.notifyVisualListeners();
  }

  public isForcedTouchMode(): boolean {
    return this.forcedTouchMode;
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
    return this.touchDetected || this.forcedTouchMode;
  }

  public subscribeVisual(listener: () => void): () => void {
    this.visualListeners.add(listener);
    return () => {
      this.visualListeners.delete(listener);
    };
  }

  public getJoystickVisual(): Readonly<TouchJoystickVisual> {
    return this.joyVisual;
  }

  public getAimPadVisual(): Readonly<TouchJoystickVisual> {
    return this.aimPadVisual;
  }

  public getAimPreview(): Readonly<TouchAimPreview> {
    return this.aimPreview;
  }

  public getActionDragVisual(): Readonly<TouchActionDragVisual> {
    return this.actionDragVisual;
  }

  // =========================================================================
  // FLOATING DYNAMIC LEFT JOYSTICK
  // =========================================================================

  public onJoystickPointerDown(pointerId: number, clientX: number, clientY: number): void {
    if (
      this.joyPointerId !== null ||
      pointerId === this.actionPointerId ||
      pointerId === this.aimPointerId
    ) {
      return;
    }
    this.markTouchDetected();
    this.joyPointerId = pointerId;
    this.moveX = 0;
    this.moveY = 0;
    this.joyVisual = {
      active: true,
      originX: clientX,
      originY: clientY,
      knobX: clientX,
      knobY: clientY,
      radius: JOYSTICK_RADIUS,
    };
    this.hadActivitySincePoll = true;
    this.notifyVisualListeners();
  }

  public onJoystickPointerMove(pointerId: number, clientX: number, clientY: number): void {
    if (pointerId !== this.joyPointerId) return;

    const dx = clientX - this.joyVisual.originX;
    const dy = clientY - this.joyVisual.originY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(JOYSTICK_RADIUS, dist);
    const nx = dist > 0.001 ? dx / dist : 0;
    const ny = dist > 0.001 ? dy / dist : 0;

    this.joyVisual = {
      active: true,
      originX: this.joyVisual.originX,
      originY: this.joyVisual.originY,
      knobX: this.joyVisual.originX + nx * clamped,
      knobY: this.joyVisual.originY + ny * clamped,
      radius: JOYSTICK_RADIUS,
    };

    const normMag = clamped / JOYSTICK_RADIUS;
    if (normMag <= JOYSTICK_DEADZONE) {
      this.moveX = 0;
      this.moveY = 0;
    } else {
      const scaled = Math.min(1, (normMag - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE));
      this.moveX = nx * scaled;
      this.moveY = ny * scaled;
    }

    this.hadActivitySincePoll = true;
    this.notifyVisualListeners();
  }

  public onJoystickPointerUp(pointerId: number): void {
    if (pointerId !== this.joyPointerId) return;
    this.joyPointerId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.joyVisual = createEmptyTouchJoystickVisual(JOYSTICK_RADIUS);
    this.notifyVisualListeners();
  }

  public onJoystickPointerCancel(pointerId: number): void {
    this.onJoystickPointerUp(pointerId);
  }

  // =========================================================================
  // RIGHT-HALF TWIN-STICK MANUAL AIM PAD (Halls of Torment Manual Aim Mode)
  // =========================================================================

  public onAimPadPointerDown(pointerId: number, clientX: number, clientY: number): void {
    if (
      this.aimPointerId !== null ||
      pointerId === this.joyPointerId ||
      pointerId === this.actionPointerId
    ) {
      return;
    }
    this.markTouchDetected();
    this.aimPointerId = pointerId;
    this.manualFireHeld = true;
    this.aimPadVisual = {
      active: true,
      originX: clientX,
      originY: clientY,
      knobX: clientX,
      knobY: clientY,
      radius: JOYSTICK_RADIUS,
    };
    this.hadActivitySincePoll = true;
    this.notifyVisualListeners();
  }

  public onAimPadPointerMove(pointerId: number, clientX: number, clientY: number): void {
    if (pointerId !== this.aimPointerId) return;

    const dx = clientX - this.aimPadVisual.originX;
    const dy = clientY - this.aimPadVisual.originY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(JOYSTICK_RADIUS, dist);
    const nx = dist > 0.001 ? dx / dist : this.manualAimDirX;
    const ny = dist > 0.001 ? dy / dist : this.manualAimDirY;

    this.aimPadVisual = {
      active: true,
      originX: this.aimPadVisual.originX,
      originY: this.aimPadVisual.originY,
      knobX: this.aimPadVisual.originX + nx * clamped,
      knobY: this.aimPadVisual.originY + ny * clamped,
      radius: JOYSTICK_RADIUS,
    };

    if (dist >= AIM_PAD_DEADZONE_PX) {
      this.manualAimActive = true;
      this.manualAimDirX = nx;
      this.manualAimDirY = ny;
    }

    this.manualFireHeld = true;
    this.hadActivitySincePoll = true;
    this.notifyVisualListeners();
  }

  public onAimPadPointerUp(pointerId: number): void {
    if (pointerId !== this.aimPointerId) return;
    this.aimPointerId = null;
    this.manualFireHeld = false;
    this.manualAimActive = false;
    this.aimPadVisual = createEmptyTouchJoystickVisual(JOYSTICK_RADIUS);
    this.notifyVisualListeners();
  }

  public onAimPadPointerCancel(pointerId: number): void {
    this.onAimPadPointerUp(pointerId);
  }

  public resetAimPad(): void {
    if (this.aimPointerId === null && !this.manualAimActive && !this.manualFireHeld) {
      return;
    }
    this.aimPointerId = null;
    this.manualFireHeld = false;
    this.manualAimActive = false;
    this.aimPadVisual = createEmptyTouchJoystickVisual(JOYSTICK_RADIUS);
    this.notifyVisualListeners();
  }

  // =========================================================================
  // RIGHT-THUMB TAP-TO-AUTO-CAST / HOLD-DRAG-TO-AIM / CANCEL ZONE
  // =========================================================================

  public onActionPointerDown(
    slot: TouchAimSlot,
    pointerId: number,
    clientX: number,
    clientY: number,
  ): void {
    if (
      this.actionPointerId !== null ||
      pointerId === this.joyPointerId ||
      pointerId === this.aimPointerId
    ) {
      return;
    }
    this.markTouchDetected();
    this.actionPointerId = pointerId;
    this.actionSlot = slot;
    this.actionOriginX = clientX;
    this.actionOriginY = clientY;
    this.actionDragVisual = {
      slot,
      dragX: 0,
      dragY: 0,
      dragging: false,
      cancelled: false,
    };
    this.aimPreview = createEmptyTouchAimPreview();
    this.hadActivitySincePoll = true;
    this.notifyVisualListeners();
  }

  public onActionPointerMove(
    pointerId: number,
    clientX: number,
    clientY: number,
    cancelRect?: CancelRectLike | null,
  ): void {
    if (pointerId !== this.actionPointerId || this.actionSlot === null) {
      return;
    }

    const dx = clientX - this.actionOriginX;
    const dy = clientY - this.actionOriginY;
    const dist = Math.hypot(dx, dy);
    const nx = dist > 0.001 ? dx / dist : this.aimPreview.dirX;
    const ny = dist > 0.001 ? dy / dist : this.aimPreview.dirY;

    const knobDist = Math.min(ACTION_KNOB_MAX_PX, dist);
    const dragX = dist > 0.001 ? nx * knobDist : 0;
    const dragY = dist > 0.001 ? ny * knobDist : 0;

    const inCancelRect = cancelRect
      ? clientX >= cancelRect.left - CANCEL_RECT_PAD_PX &&
        clientX <= cancelRect.right + CANCEL_RECT_PAD_PX &&
        clientY >= cancelRect.top - CANCEL_RECT_PAD_PX &&
        clientY <= cancelRect.bottom + CANCEL_RECT_PAD_PX
      : false;
    const pulledIntoCancelArc = dist > CANCEL_PULL_DIST_PX && dx < -32 && dy < -32;
    const cancelled = cancelRect ? inCancelRect : pulledIntoCancelArc;

    const isDragging = dist >= ACTION_DRAG_THRESHOLD_PX;
    if (isDragging || cancelled) {
      const strength = Math.max(
        0,
        Math.min(1, (dist - ACTION_DRAG_THRESHOLD_PX) / (ACTION_DRAG_MAX_PX - ACTION_DRAG_THRESHOLD_PX)),
      );
      this.aimPreview = {
        active: true,
        slot: this.actionSlot,
        dirX: nx,
        dirY: ny,
        strength,
        cancelled,
      };
    } else {
      this.aimPreview = createEmptyTouchAimPreview();
    }

    this.actionDragVisual = {
      slot: this.actionSlot,
      dragX,
      dragY,
      dragging: isDragging || cancelled,
      cancelled,
    };

    this.hadActivitySincePoll = true;
    this.notifyVisualListeners();
  }

  public onActionPointerUp(pointerId: number): void {
    if (pointerId !== this.actionPointerId || this.actionSlot === null) {
      return;
    }

    const slot = this.actionSlot;
    const wasAimed = this.aimPreview.active;
    const wasCancelled = this.aimPreview.cancelled;
    const dirX = this.aimPreview.dirX;
    const dirY = this.aimPreview.dirY;

    this.clearActiveActionDrag();

    if (!wasCancelled) {
      this.hadActivitySincePoll = true;
      switch (slot) {
        case 'dash':
          this.dashQueued = true;
          if (wasAimed) {
            this.hasDashAimQueued = true;
            this.dashDirXQueued = dirX;
            this.dashDirYQueued = dirY;
          }
          break;
        case 'weapon':
          this.weaponQueued = true;
          if (wasAimed) {
            this.hasSpellAimQueued = true;
            this.spellAimDirXQueued = dirX;
            this.spellAimDirYQueued = dirY;
          }
          break;
        case 'offhand':
          this.offhandQueued = true;
          if (wasAimed) {
            this.hasSpellAimQueued = true;
            this.spellAimDirXQueued = dirX;
            this.spellAimDirYQueued = dirY;
          }
          break;
        case 'mount':
          this.mountQueued = true;
          if (wasAimed) {
            this.hasSpellAimQueued = true;
            this.spellAimDirXQueued = dirX;
            this.spellAimDirYQueued = dirY;
          }
          break;
      }
    }
  }

  public onActionPointerCancel(pointerId: number): void {
    if (pointerId !== this.actionPointerId) return;
    this.clearActiveActionDrag();
  }

  // =========================================================================
  // IMPERATIVE COMPATIBILITY HELPERS
  // =========================================================================

  public setStickVector(x: number, y: number): void {
    this.markTouchDetected();
    const mag = Math.hypot(x, y);
    if (mag <= JOYSTICK_DEADZONE) {
      this.moveX = 0;
      this.moveY = 0;
      return;
    }
    const clampedMag = Math.min(1, (mag - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE));
    const scale = clampedMag / mag;
    this.moveX = x * scale;
    this.moveY = y * scale;
    this.hadActivitySincePoll = true;
  }

  public resetStick(): void {
    this.joyPointerId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.joyVisual = createEmptyTouchJoystickVisual(JOYSTICK_RADIUS);
    this.notifyVisualListeners();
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
    this.hasDashAimQueued = false;
    this.dashDirXQueued = 0;
    this.dashDirYQueued = 0;
    this.weaponQueued = false;
    this.offhandQueued = false;
    this.mountQueued = false;
    this.hasSpellAimQueued = false;
    this.spellAimDirXQueued = 1;
    this.spellAimDirYQueued = 0;
    this.pauseQueued = false;
  }

  /** Clears every active touch pointer, joystick/aim visuals, aim preview, and queued presses. */
  public resetAll(): void {
    this.joyPointerId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.joyVisual = createEmptyTouchJoystickVisual(JOYSTICK_RADIUS);
    this.aimPointerId = null;
    this.manualAimActive = false;
    this.manualFireHeld = false;
    this.aimPadVisual = createEmptyTouchJoystickVisual(JOYSTICK_RADIUS);
    this.actionPointerId = null;
    this.actionSlot = null;
    this.actionDragVisual = {
      slot: null,
      dragX: 0,
      dragY: 0,
      dragging: false,
      cancelled: false,
    };
    this.aimPreview = createEmptyTouchAimPreview();
    this.clearQueuedActions();
    this.hadActivitySincePoll = false;
    this.notifyVisualListeners();
  }

  public reset(): void {
    this.resetAll();
  }

  public consumeFrame(): TouchFrameState {
    const state: TouchFrameState = {
      moveX: this.moveX,
      moveY: this.moveY,
      dashPressed: this.dashQueued,
      hasDashAim: this.hasDashAimQueued,
      dashDirX: this.dashDirXQueued,
      dashDirY: this.dashDirYQueued,
      weaponActivePressed: this.weaponQueued,
      offhandActivePressed: this.offhandQueued,
      mountActivePressed: this.mountQueued,
      hasSpellAim: this.hasSpellAimQueued,
      spellAimDirX: this.spellAimDirXQueued,
      spellAimDirY: this.spellAimDirYQueued,
      hasManualAimPad: this.manualAimActive,
      manualAimPadDirX: this.manualAimDirX,
      manualAimPadDirY: this.manualAimDirY,
      primaryFireHeld: this.manualFireHeld,
      pausePressed: this.pauseQueued,
      hasActivity:
        this.hadActivitySincePoll ||
        this.moveX !== 0 ||
        this.moveY !== 0 ||
        this.manualAimActive ||
        this.manualFireHeld ||
        this.dashQueued ||
        this.weaponQueued ||
        this.offhandQueued ||
        this.mountQueued ||
        this.pauseQueued,
      touchDetected: this.isTouchDetected(),
    };

    this.clearQueuedActions();
    this.hadActivitySincePoll = false;
    return state;
  }

  /** Backward-compatible alias for `consumeFrame()`. */
  public consumeState(): TouchPollState {
    return this.consumeFrame();
  }

  private clearActiveActionDrag(): void {
    this.actionPointerId = null;
    this.actionSlot = null;
    this.actionDragVisual = {
      slot: null,
      dragX: 0,
      dragY: 0,
      dragging: false,
      cancelled: false,
    };
    this.aimPreview = createEmptyTouchAimPreview();
    this.notifyVisualListeners();
  }

  private notifyVisualListeners(): void {
    for (const listener of this.visualListeners) {
      listener();
    }
  }
}
