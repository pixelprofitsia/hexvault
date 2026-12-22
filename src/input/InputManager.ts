import { screenDirToWorldDir } from '@engine/IsoProjection';
import { GamepadAdapter } from './GamepadAdapter';
import { TouchAdapter } from './TouchAdapter';
import {
  createEmptyInputFrame,
  type InputDeviceType,
  type InputFrame,
  type TouchAimPreview,
} from './types';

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
 * - Move: WASD / Arrows | Left Stick (D-Pad fallback) | Floating Touch Thumbstick
 * - Aim: Cursor -> world coords | Right Stick override | Touch Drag-to-Aim release | Tab auto-aim lock
 * - Dash: Space / Shift | LB / A | Touch 76px Anchor (Tap or Drag-to-Aim)
 * - Weapon Active: Q + canvas-only LMB | RT / X | Touch Fan 1 (Tap or Drag-to-Aim)
 * - Offhand Active: E + canvas-only RMB (contextmenu suppressed) | LT / B | Touch Fan 2
 * - Mount Surge: R / F | RB / Y | Touch Fan 3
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
  private autoAttackEnabled = true;
  private autoAimEnabled = true;
  private mouseLeftHeld = false;

  private readonly heldKeys = new Set<string>();
  private mouseClientX = 0;
  private mouseClientY = 0;
  private hasMousePosition = false;
  private lastAimDirX = Math.SQRT1_2;
  private lastAimDirY = -Math.SQRT1_2;

  // Reusable zero-alloc scratch vectors for 2:1 isometric screen->world projection
  private readonly tmpMoveWorld = { x: 0, y: 0 };
  private readonly tmpAimWorld = { x: 0, y: 0 };
  private readonly tmpDashWorld = { x: 0, y: 0 };

  // Edge-triggered KB+M action latches
  private dashQueued = false;
  private weaponQueued = false;
  private offhandQueued = false;
  private mountQueued = false;
  private pauseQueued = false;
  private debugToggleQueued = false;
  private autoAimToggleQueued = false;
  private autoAttackToggleQueued = false;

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
    if (this.touch.isForcedTouchMode()) {
      return 'touch';
    }
    return this.deviceType;
  }

  /** Forces touch controls & `deviceType === 'touch'` (used by `?mobile=1` preview). */
  public setForcedTouchMode(enabled: boolean): void {
    this.touch.setForcedTouchMode(enabled);
    if (enabled) {
      this.deviceType = 'touch';
    }
  }

  public setAutoAttackEnabled(enabled: boolean): void {
    this.autoAttackEnabled = enabled;
  }

  public setAutoAimEnabled(enabled: boolean): void {
    this.autoAimEnabled = enabled;
  }

  public isAutoAimEnabled(): boolean {
    return this.autoAimEnabled;
  }

  public getTouchAimPreview(): Readonly<TouchAimPreview> {
    return this.touch.getAimPreview();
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
   * Opening a modal resets all touch pointers/aim previews cleanly; closing enforces the 150ms grace.
   */
  public setModalOpen(open: boolean, nowMs?: number): void {
    if (open) {
      if (!this.modalOpen) {
        this.touch.resetAll();
      }
      this.modalOpen = true;
      this.mouseLeftHeld = false;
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
    this.mouseLeftHeld = false;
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
    window.addEventListener('pointerup', this.handleWindowPointerUp, { passive: true });
    window.addEventListener('pointercancel', this.handleWindowPointerUp, { passive: true });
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
    window.removeEventListener('pointerup', this.handleWindowPointerUp);
    window.removeEventListener('pointercancel', this.handleWindowPointerUp);
    window.removeEventListener('blur', this.handleBlur);

    this.touch.detach();

    if (this.canvas) {
      this.unbindCanvasListeners(this.canvas);
    }

    this.heldKeys.clear();
    this.mouseLeftHeld = false;
    this.touch.resetAll();
    this.clearCombatEdges();
  }

  public destroy(): void {
    this.detach();
    this.canvas = null;
    this.screenToWorld = null;
  }

  /**
   * Produces a unified `InputFrame` for the current simulation tick and consumes
   * all edge-triggered action latches and single-tick touch drag-aim release vectors.
   */
  public sample(playerWorldX = 0, playerWorldY = 0): InputFrame {
    const pad = this.gamepad.poll();
    const touchState = this.touch.consumeFrame();

    // Update active device type on concrete activity (forced touch stays 'touch')
    if (this.touch.isForcedTouchMode() || touchState.hasActivity) {
      this.deviceType = 'touch';
    } else if (pad.hasActivity) {
      this.deviceType = 'gamepad';
    }

    // 1. Movement vector: screen-space (WASD / Gamepad L-Stick / Touch Joystick) -> 2:1 Iso world basis
    const kbMoveX =
      (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight') ? 1 : 0) -
      (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft') ? 1 : 0);
    const kbMoveY =
      (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown') ? 1 : 0) -
      (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') ? 1 : 0);

    let screenMoveX = 0;
    let screenMoveY = 0;
    if (kbMoveX !== 0 || kbMoveY !== 0) {
      const len = Math.hypot(kbMoveX, kbMoveY);
      screenMoveX = kbMoveX / len;
      screenMoveY = kbMoveY / len;
    } else if (pad.moveX !== 0 || pad.moveY !== 0) {
      screenMoveX = pad.moveX;
      screenMoveY = pad.moveY;
    } else if (touchState.moveX !== 0 || touchState.moveY !== 0) {
      screenMoveX = touchState.moveX;
      screenMoveY = touchState.moveY;
    }

    let moveX = 0;
    let moveY = 0;
    if (screenMoveX !== 0 || screenMoveY !== 0) {
      const wMove = screenDirToWorldDir(screenMoveX, screenMoveY, this.tmpMoveWorld);
      moveX = wMove.x;
      moveY = wMove.y;
    }

    // 2. Aiming: Touch drag-aim spell release -> Touch manual aim pad -> Right stick -> Cursor world aim -> Auto-aim
    let aimWorldX = playerWorldX + this.lastAimDirX * 160;
    let aimWorldY = playerWorldY + this.lastAimDirY * 160;
    let aimDirX = this.lastAimDirX;
    let aimDirY = this.lastAimDirY;
    let hasManualAim = false;

    if (touchState.hasSpellAim) {
      const wAim = screenDirToWorldDir(
        touchState.spellAimDirX,
        touchState.spellAimDirY,
        this.tmpAimWorld,
      );
      const aLen = Math.hypot(wAim.x, wAim.y);
      if (aLen > 0.001) {
        aimDirX = wAim.x / aLen;
        aimDirY = wAim.y / aLen;
      }
      aimWorldX = playerWorldX + aimDirX * 240;
      aimWorldY = playerWorldY + aimDirY * 240;
      hasManualAim = true;
      this.lastAimDirX = aimDirX;
      this.lastAimDirY = aimDirY;
    } else if (!this.autoAimEnabled && touchState.hasManualAimPad) {
      const wAim = screenDirToWorldDir(
        touchState.manualAimPadDirX,
        touchState.manualAimPadDirY,
        this.tmpAimWorld,
      );
      const aLen = Math.hypot(wAim.x, wAim.y);
      if (aLen > 0.001) {
        aimDirX = wAim.x / aLen;
        aimDirY = wAim.y / aLen;
      }
      aimWorldX = playerWorldX + aimDirX * 240;
      aimWorldY = playerWorldY + aimDirY * 240;
      hasManualAim = true;
      this.lastAimDirX = aimDirX;
      this.lastAimDirY = aimDirY;
    } else if (pad.hasAim) {
      const wAim = screenDirToWorldDir(pad.aimDirX, pad.aimDirY, this.tmpAimWorld);
      const aLen = Math.hypot(wAim.x, wAim.y);
      if (aLen > 0.001) {
        aimDirX = wAim.x / aLen;
        aimDirY = wAim.y / aLen;
      }
      aimWorldX = playerWorldX + aimDirX * 240;
      aimWorldY = playerWorldY + aimDirY * 240;
      hasManualAim = true;
      this.lastAimDirX = aimDirX;
      this.lastAimDirY = aimDirY;
    } else if (this.deviceType === 'kbm' && this.hasMousePosition && this.screenToWorld) {
      // PixiRenderer.screenToWorld already applies inverse isoToWorld -> pure world space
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

    // 3. Directional touch drag-dash vector mapped from screen-space -> 2:1 Iso world basis
    let dashDirX = 0;
    let dashDirY = 0;
    let hasDashAim = false;
    if (touchState.hasDashAim) {
      const wDash = screenDirToWorldDir(
        touchState.dashDirX,
        touchState.dashDirY,
        this.tmpDashWorld,
      );
      const dLen = Math.hypot(wDash.x, wDash.y);
      if (dLen > 0.001) {
        dashDirX = wDash.x / dLen;
        dashDirY = wDash.y / dLen;
        hasDashAim = true;
      }
    }

    const rtHeld = pad.connected && this.isGamepadRightTriggerHeld();
    const padWeaponActive = !this.autoAttackEnabled && rtHeld ? false : pad.weaponActivePressed;

    const frame = createEmptyInputFrame(this.getDeviceType());
    frame.moveX = moveX;
    frame.moveY = moveY;
    frame.aimWorldX = aimWorldX;
    frame.aimWorldY = aimWorldY;
    frame.aimDirX = aimDirX;
    frame.aimDirY = aimDirY;
    frame.hasManualAim = hasManualAim;
    frame.hasDashAim = hasDashAim;
    frame.dashDirX = dashDirX;
    frame.dashDirY = dashDirY;
    frame.autoAimLockToggle = this.autoAimToggleQueued || pad.autoAimLockToggle;
    frame.autoAttackToggle = this.autoAttackToggleQueued;
    frame.primaryFireHeld =
      (!this.modalOpen && this.mouseLeftHeld) ||
      touchState.primaryFireHeld ||
      (!this.autoAttackEnabled && rtHeld);
    frame.dashPressed = this.dashQueued || pad.dashPressed || touchState.dashPressed;
    frame.weaponActivePressed =
      this.weaponQueued || padWeaponActive || touchState.weaponActivePressed;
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
    this.autoAttackToggleQueued = false;

    return frame;
  }

  private isGamepadRightTriggerHeld(): boolean {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return false;
    }
    const pads = navigator.getGamepads();
    if (!pads) return false;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p && p.connected) {
        const rt = p.buttons[7];
        return Boolean(rt && (rt.pressed || rt.value > 0.35));
      }
    }
    return false;
  }

  /** Alias for `sample()` for callers expecting `poll()`. */
  public poll(playerWorldX = 0, playerWorldY = 0): InputFrame {
    return this.sample(playerWorldX, playerWorldY);
  }

  private bindCanvasListeners(el: HTMLElement): void {
    el.addEventListener('pointerdown', this.handleCanvasPointerDown);
    el.addEventListener('contextmenu', this.handleContextMenu);
    el.addEventListener('selectstart', this.handlePreventDefault);
    el.addEventListener('touchstart', this.handleCanvasTouchStart, { passive: false });
    el.addEventListener('gesturestart', this.handlePreventDefault, { passive: false });
    el.addEventListener('gesturechange', this.handlePreventDefault, { passive: false });
    el.addEventListener('gestureend', this.handlePreventDefault, { passive: false });
  }

  private unbindCanvasListeners(el: HTMLElement): void {
    el.removeEventListener('pointerdown', this.handleCanvasPointerDown);
    el.removeEventListener('contextmenu', this.handleContextMenu);
    el.removeEventListener('selectstart', this.handlePreventDefault);
    el.removeEventListener('touchstart', this.handleCanvasTouchStart);
    el.removeEventListener('gesturestart', this.handlePreventDefault);
    el.removeEventListener('gesturechange', this.handlePreventDefault);
    el.removeEventListener('gestureend', this.handlePreventDefault);
  }

  private isCanvasTarget(target: EventTarget | null): boolean {
    if (!this.canvas || !target) return false;
    if (target instanceof Element && target.closest('#ui-root, [data-ui-interactive]')) {
      return false;
    }
    if (this.canvas instanceof HTMLCanvasElement) {
      return target === this.canvas;
    }
    return (
      target === this.canvas ||
      (target instanceof HTMLCanvasElement && this.canvas.contains(target))
    );
  }

  private readonly handlePreventDefault = (e: Event): void => {
    e.preventDefault();
  };

  private readonly handleCanvasTouchStart = (e: TouchEvent): void => {
    // Guard against iOS Safari accidental multi-finger pinch-zoom / double-tap zoom on canvas
    if (e.touches.length > 1 || e.cancelable) {
      e.preventDefault();
    }
  };

  private readonly handleContextMenu = (e: Event): void => {
    if (this.isCanvasTarget(e.target)) {
      e.preventDefault();
    }
  };

  private readonly handleCanvasPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || this.touch.isForcedTouchMode()) {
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
      this.mouseLeftHeld = true;
      // When Auto-Attack is OFF, LMB cleanly fires the primary bow/sword instead of casting Weapon Active (Q)
      if (this.autoAttackEnabled) {
        this.weaponQueued = true;
      }
    } else if (e.button === 2) {
      e.preventDefault();
      this.offhandQueued = true;
    }
  };

  private readonly handleWindowPointerUp = (e: PointerEvent): void => {
    if (e.button === 0 || e.buttons === 0) {
      this.mouseLeftHeld = false;
    }
  };

  private readonly handleWindowPointerDown = (e: PointerEvent): void => {
    if (this.touch.isForcedTouchMode()) {
      this.deviceType = 'touch';
      return;
    }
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
    if (e.pointerType === 'touch' || this.touch.isForcedTouchMode()) return;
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

    if (!this.touch.isForcedTouchMode() && this.deviceType !== 'kbm') {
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
      case 'KeyT':
        if (!this.modalOpen) this.autoAttackToggleQueued = true;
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
    this.mouseLeftHeld = false;
    this.touch.resetAll();
  };
}

export { GamepadAdapter, TouchAdapter, createEmptyInputFrame };
export type { InputDeviceType, InputFrame, TouchAimPreview };
