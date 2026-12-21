import { GamepadAdapter } from './GamepadAdapter';
import { TouchAdapter } from './TouchAdapter';
import { createEmptyInputFrame, type InputDeviceType, type InputFrame } from './types';

export type ScreenToWorldFn = (clientX: number, clientY: number) => { x: number; y: number };

export interface InputManagerOptions {
  canvas?: HTMLElement | null;
  screenToWorld?: ScreenToWorldFn;
  touchAdapter?: TouchAdapter;
  gamepadAdapter?: GamepadAdapter;
  initialDeviceType?: InputDeviceType;
  /** Post-modal grace window in ms to block accidental canvas LMB/RMB casts (default 150ms). */
  modalGraceMs?: number;
}

const DEFAULT_MODAL_GRACE_MS = 150;

function nowTimestamp(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Unified cross-platform InputManager producing canonical `InputFrame` snapshots for the 60 Hz sim.
 *
 * Dual-bound canonical map:
 * - Move: WASD / Arrows | Left Stick (D-Pad fallback) | Touch Thumbstick
 * - Aim: Cursor -> world coords | Right Stick override | Tab auto-aim lock toggle
 * - Dash: Space / Shift | LB / A | Touch Anchor
 * - Weapon Active: Q + canvas-only LMB | RT / X | Touch Arc 1
 * - Offhand Active: E + canvas-only RMB (contextmenu suppressed) | LT / B | Touch Arc 2
 * - Mount Surge: R / F | RB / Y | Touch Arc 3
 * - Pause: Escape / P | Start
 * - Debug HUD: Backquote (`)
 */
export class InputManager {
  public readonly gamepad: GamepadAdapter;
  public readonly touch: TouchAdapter;

  private canvas: HTMLElement | null = null;
  private screenToWorld: ScreenToWorldFn | null = null;
  private deviceType: InputDeviceType;
  private readonly modalGraceMs: number;

  private attached = false;
  private modalOpen = false;
  private modalGraceUntilMs = 0;

  private readonly heldKeys = new Set<string>();
  private mouseClientX = 0;
  private mouseClientY = 0;
  private hasMousePosition = false;
  private lastAimDirX = 1;
  private lastAimDirY = 0;

  // Edge-triggered KB+M action latches
  private dashQueued = false;
  private weaponQueued = false;
  private offhandQueued = false;
  private mountQueued = false;
  private pauseQueued = false;
  private debugToggleQueued = false;
  private autoAimToggleQueued = false;

  constructor(options: InputManagerOptions = {}) {
    this.gamepad = options.gamepadAdapter ?? new GamepadAdapter();
    this.touch = options.touchAdapter ?? new TouchAdapter();
    this.modalGraceMs = options.modalGraceMs ?? DEFAULT_MODAL_GRACE_MS;
    this.deviceType =
      options.initialDeviceType ?? (this.touch.isTouchDetected() ? 'touch' : 'kbm');
    this.screenToWorld = options.screenToWorld ?? null;

    this.touch.setOnTouchDetected(() => {
      this.deviceType = 'touch';
    });

    if (options.canvas) {
      this.setCanvas(options.canvas);
    }
  }

  public getDeviceType(): InputDeviceType {
    return this.deviceType;
  }

  public setScreenToWorld(fn: ScreenToWorldFn | null): void {
    this.screenToWorld = fn;
  }

  public setCanvas(canvas: HTMLElement | null): void {
    if (this.canvas === canvas) return;
    if (this.canvas && this.attached) {
      this.unbindCanvasListeners(this.canvas);
    }
    this.canvas = canvas;
    if (this.canvas && this.attached) {
      this.bindCanvasListeners(this.canvas);
    }
  }

  /**
   * Marks whether a UI modal/screen (Hub, Level-Up, Pause, Summary) is open.
   * Closing a modal automatically starts the 150ms post-modal grace window.
   */
  public setModalOpen(open: boolean, nowMs?: number): void {
    if (open) {
      this.modalOpen = true;
      this.clearCombatEdges();
    } else if (this.modalOpen) {
      this.notifyModalClosed(nowMs);
    }
  }

  /**
   * Enforces a 150ms post-modal grace window so clicks dismissing UI modals/cards
   * can never misfire LMB/RMB spells onto the canvas on the next frame.
   */
  public notifyModalClosed(nowMs?: number): void {
    this.modalOpen = false;
    this.modalGraceUntilMs = (nowMs ?? nowTimestamp()) + this.modalGraceMs;
    this.clearCombatEdges();
  }

  public isInModalGrace(nowMs?: number): boolean {
    return this.modalOpen || (nowMs ?? nowTimestamp()) < this.modalGraceUntilMs;
  }

  public clearCombatEdges(): void {
    this.dashQueued = false;
    this.weaponQueued = false;
    this.offhandQueued = false;
    this.mountQueued = false;
    this.touch.clearQueuedActions();
  }

  public attach(canvas?: HTMLElement | null, screenToWorld?: ScreenToWorldFn): void {
    if (canvas !== undefined) {
      this.setCanvas(canvas);
    }
    if (screenToWorld !== undefined) {
      this.screenToWorld = screenToWorld;
    }
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;

    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', this.handleWindowPointerDown, { passive: true });
    window.addEventListener('blur', this.handleBlur);

    this.touch.attach(window);

    if (this.canvas) {
      this.bindCanvasListeners(this.canvas);
    }
  }

  public detach(): void {
    if (!this.attached || typeof window === 'undefined') return;
    this.attached = false;

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerdown', this.handleWindowPointerDown);
    window.removeEventListener('blur', this.handleBlur);

    this.touch.detach();

    if (this.canvas) {
      this.unbindCanvasListeners(this.canvas);
    }

    this.heldKeys.clear();
    this.clearCombatEdges();
  }

  public destroy(): void {
    this.detach();
    this.canvas = null;
    this.screenToWorld = null;
  }

  /**
   * Produces a unified `InputFrame` for the current simulation tick and consumes
   * all edge-triggered action latches.
   */
  public sample(playerWorldX = 0, playerWorldY = 0): InputFrame {
    const pad = this.gamepad.poll();
    const touchState = this.touch.consumeState();

    // Update active device type on concrete activity
    if (touchState.hasActivity) {
      this.deviceType = 'touch';
    } else if (pad.hasActivity) {
      this.deviceType = 'gamepad';
    }

    // 1. Movement vector: Keyboard + Gamepad + Touch (clamped to unit circle)
    const kbMoveX =
      (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight') ? 1 : 0) -
      (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft') ? 1 : 0);
    const kbMoveY =
      (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown') ? 1 : 0) -
      (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') ? 1 : 0);

    let moveX = kbMoveX;
    let moveY = kbMoveY;
    if (kbMoveX !== 0 || kbMoveY !== 0) {
      const len = Math.hypot(kbMoveX, kbMoveY);
      moveX = kbMoveX / len;
      moveY = kbMoveY / len;
    } else if (pad.moveX !== 0 || pad.moveY !== 0) {
      moveX = pad.moveX;
      moveY = pad.moveY;
    } else if (touchState.moveX !== 0 || touchState.moveY !== 0) {
      moveX = touchState.moveX;
      moveY = touchState.moveY;
    }

    // 2. Aiming: Right stick override -> Cursor world aim -> Last facing/auto-aim
    let aimWorldX = playerWorldX + this.lastAimDirX * 160;
    let aimWorldY = playerWorldY + this.lastAimDirY * 160;
    let aimDirX = this.lastAimDirX;
    let aimDirY = this.lastAimDirY;
    let hasManualAim = false;

    if (pad.hasAim) {
      aimDirX = pad.aimDirX;
      aimDirY = pad.aimDirY;
      aimWorldX = playerWorldX + aimDirX * 240;
      aimWorldY = playerWorldY + aimDirY * 240;
      hasManualAim = true;
      this.lastAimDirX = aimDirX;
      this.lastAimDirY = aimDirY;
    } else if (this.deviceType === 'kbm' && this.hasMousePosition && this.screenToWorld) {
      const worldPt = this.screenToWorld(this.mouseClientX, this.mouseClientY);
      if (Number.isFinite(worldPt.x) && Number.isFinite(worldPt.y)) {
        aimWorldX = worldPt.x;
        aimWorldY = worldPt.y;
        const dx = aimWorldX - playerWorldX;
        const dy = aimWorldY - playerWorldY;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.001) {
          aimDirX = dx / dist;
          aimDirY = dy / dist;
          this.lastAimDirX = aimDirX;
          this.lastAimDirY = aimDirY;
        }
        hasManualAim = true;
      }
    } else if (moveX !== 0 || moveY !== 0) {
      const mLen = Math.hypot(moveX, moveY);
      this.lastAimDirX = moveX / mLen;
      this.lastAimDirY = moveY / mLen;
      aimDirX = this.lastAimDirX;
      aimDirY = this.lastAimDirY;
      aimWorldX = playerWorldX + aimDirX * 160;
      aimWorldY = playerWorldY + aimDirY * 160;
    }

    const frame = createEmptyInputFrame(this.deviceType);
    frame.moveX = moveX;
    frame.moveY = moveY;
    frame.aimWorldX = aimWorldX;
    frame.aimWorldY = aimWorldY;
    frame.aimDirX = aimDirX;
    frame.aimDirY = aimDirY;
    frame.hasManualAim = hasManualAim;
    frame.autoAimLockToggle = this.autoAimToggleQueued || pad.autoAimLockToggle;
    frame.dashPressed = this.dashQueued || pad.dashPressed || touchState.dashPressed;
    frame.weaponActivePressed =
      this.weaponQueued || pad.weaponActivePressed || touchState.weaponActivePressed;
    frame.offhandActivePressed =
      this.offhandQueued || pad.offhandActivePressed || touchState.offhandActivePressed;
    frame.mountActivePressed =
      this.mountQueued || pad.mountActivePressed || touchState.mountActivePressed;
    frame.pausePressed = this.pauseQueued || pad.pausePressed || touchState.pausePressed;
    frame.debugTogglePressed = this.debugToggleQueued;

    // Reset edge-triggered latches
    this.dashQueued = false;
    this.weaponQueued = false;
    this.offhandQueued = false;
    this.mountQueued = false;
    this.pauseQueued = false;
    this.debugToggleQueued = false;
    this.autoAimToggleQueued = false;

    return frame;
  }

  /** Alias for `sample()` for callers expecting `poll()`. */
  public poll(playerWorldX = 0, playerWorldY = 0): InputFrame {
    return this.sample(playerWorldX, playerWorldY);
  }

  private bindCanvasListeners(el: HTMLElement): void {
    el.addEventListener('pointerdown', this.handleCanvasPointerDown);
    el.addEventListener('contextmenu', this.handleContextMenu);
  }

  private unbindCanvasListeners(el: HTMLElement): void {
    el.removeEventListener('pointerdown', this.handleCanvasPointerDown);
    el.removeEventListener('contextmenu', this.handleContextMenu);
  }

  private isCanvasTarget(target: EventTarget | null): boolean {
    if (!this.canvas || !target) return false;
    if (target instanceof Element && target.closest('#ui-root, [data-ui-interactive]')) {
      return false;
    }
    if (this.canvas instanceof HTMLCanvasElement) {
      return target === this.canvas;
    }
    return target === this.canvas || (target instanceof HTMLCanvasElement && this.canvas.contains(target));
  }

  private readonly handleContextMenu = (e: Event): void => {
    if (this.isCanvasTarget(e.target)) {
      e.preventDefault();
    }
  };

  private readonly handleCanvasPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      this.deviceType = 'touch';
      return;
    }

    this.deviceType = 'kbm';
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    this.hasMousePosition = true;

    // Strictly gate LMB/RMB to canvas target only + enforce 150ms post-modal grace window
    if (!this.isCanvasTarget(e.target)) return;
    if (this.isInModalGrace()) return;

    if (e.button === 0) {
      this.weaponQueued = true;
    } else if (e.button === 2) {
      e.preventDefault();
      this.offhandQueued = true;
    }
  };

  private readonly handleWindowPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      this.deviceType = 'touch';
    } else if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      this.deviceType = 'kbm';
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
      this.hasMousePosition = true;
    }
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    this.hasMousePosition = true;
    if (this.deviceType !== 'kbm') {
      this.deviceType = 'kbm';
    }
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    // Always allow Debug HUD toggle (`) and Escape even if focus drifted
    if (code === 'Backquote' && !e.repeat) {
      e.preventDefault();
      this.debugToggleQueued = true;
      return;
    }

    if (isEditableTarget(e.target) && code !== 'Escape') {
      return;
    }

    if (this.deviceType !== 'kbm') {
      this.deviceType = 'kbm';
    }

    this.heldKeys.add(code);

    if (code === 'Tab') {
      if (!this.modalOpen) {
        e.preventDefault();
        if (!e.repeat) {
          this.autoAimToggleQueued = true;
        }
      }
      return;
    }

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      // Prevent accidental page scroll or button re-activation during gameplay
      if (!this.modalOpen) {
        e.preventDefault();
      }
    }

    if (e.repeat) return;

    switch (code) {
      case 'Space':
      case 'ShiftLeft':
      case 'ShiftRight':
        if (!this.modalOpen) this.dashQueued = true;
        break;
      case 'KeyQ':
        if (!this.modalOpen) this.weaponQueued = true;
        break;
      case 'KeyE':
        if (!this.modalOpen) this.offhandQueued = true;
        break;
      case 'KeyR':
      case 'KeyF':
        if (!this.modalOpen) this.mountQueued = true;
        break;
      case 'Escape':
      case 'KeyP':
        this.pauseQueued = true;
        break;
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private readonly handleBlur = (): void => {
    this.heldKeys.clear();
  };
}

export { GamepadAdapter, TouchAdapter, createEmptyInputFrame };
export type { InputDeviceType, InputFrame };
