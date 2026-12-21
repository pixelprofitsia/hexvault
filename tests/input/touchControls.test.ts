import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '@engine/GameLoop';
import { screenDirToWorldDir, worldToIsoX, worldToIsoY } from '@engine/IsoProjection';
import { InputManager } from '@input/InputManager';
import { TouchAdapter, type CancelRectLike } from '@input/TouchAdapter';
import { createDefaultSave } from '@sim/meta/SaveSchema';
import { SimWorld } from '@sim/SimWorld';

describe('v0.2.0 Mobile Landscape Two-Thumb Touch Controls', () => {
  it('spawns floating dynamic joystick at touch-down, applies 0.15 deadzone, 56px clamp, and pointer ID isolation', () => {
    const touch = new TouchAdapter();
    let visualUpdates = 0;
    const unsub = touch.subscribeVisual(() => {
      visualUpdates++;
    });

    // Touch down at (140, 260) with pointerId=1
    touch.onJoystickPointerDown(1, 140, 260);
    expect(touch.getJoystickVisual()).toEqual({
      active: true,
      originX: 140,
      originY: 260,
      knobX: 140,
      knobY: 260,
      radius: 56,
    });

    // Inside 0.15 deadzone (0.15 * 56 = 8.4px -> move 6px) produces zero movement
    touch.onJoystickPointerMove(1, 146, 260);
    let frame = touch.consumeFrame();
    expect(frame.moveX).toBe(0);
    expect(frame.moveY).toBe(0);

    // Drag well past 56px radius (150px right) clamps knob to 56px and outputs normalized 1.0
    touch.onJoystickPointerMove(1, 290, 260);
    expect(touch.getJoystickVisual().knobX).toBeCloseTo(140 + 56, 3);
    expect(touch.getJoystickVisual().knobY).toBeCloseTo(260, 3);
    frame = touch.consumeFrame();
    expect(frame.moveX).toBeCloseTo(1, 4);
    expect(frame.moveY).toBeCloseTo(0, 4);

    // Multi-touch isolation: simultaneously drag right-thumb Weapon button with pointerId=2
    touch.onActionPointerDown('weapon', 2, 740, 280);
    touch.onActionPointerMove(2, 740, 220); // drag UP
    // Wrong pointerId on joystick move is ignored
    touch.onJoystickPointerMove(2, 140, 320);
    // Releasing right-thumb pointerId=2 does NOT disturb active left joystick pointerId=1
    touch.onActionPointerUp(2);

    expect(touch.getJoystickVisual().active).toBe(true);
    frame = touch.consumeFrame();
    expect(frame.moveX).toBeCloseTo(1, 4);
    expect(frame.weaponActivePressed).toBe(true);
    expect(frame.hasSpellAim).toBe(true);
    expect(frame.spellAimDirY).toBeCloseTo(-1, 3);

    // Release joystick pointerId=1 cleanly resets move vector & visual
    touch.onJoystickPointerUp(1);
    expect(touch.getJoystickVisual().active).toBe(false);
    frame = touch.consumeFrame();
    expect(frame.moveX).toBe(0);
    expect(frame.moveY).toBe(0);
    expect(visualUpdates).toBeGreaterThan(0);

    unsub();
  });

  it('fires auto-cast on quick tap (<14px) with hasDashAim=false / hasSpellAim=false', () => {
    const touch = new TouchAdapter();

    // Quick tap Dash (8px jitter < 14px threshold)
    touch.onActionPointerDown('dash', 10, 760, 300);
    touch.onActionPointerMove(10, 766, 295);
    expect(touch.getAimPreview().active).toBe(false);
    touch.onActionPointerUp(10);

    let frame = touch.consumeFrame();
    expect(frame.dashPressed).toBe(true);
    expect(frame.hasDashAim).toBe(false);

    // Quick tap Weapon Active
    touch.onActionPointerDown('weapon', 11, 690, 250);
    touch.onActionPointerMove(11, 694, 252);
    expect(touch.getAimPreview().active).toBe(false);
    touch.onActionPointerUp(11);

    frame = touch.consumeFrame();
    expect(frame.weaponActivePressed).toBe(true);
    expect(frame.hasSpellAim).toBe(false);

    // Quick tap Offhand & Mount
    touch.onActionPointerDown('offhand', 12, 720, 210);
    touch.onActionPointerUp(12);
    frame = touch.consumeFrame();
    expect(frame.offhandActivePressed).toBe(true);
    expect(frame.hasSpellAim).toBe(false);

    touch.onActionPointerDown('mount', 13, 780, 200);
    touch.onActionPointerUp(13);
    frame = touch.consumeFrame();
    expect(frame.mountActivePressed).toBe(true);
    expect(frame.hasSpellAim).toBe(false);
  });

  it('activates live TouchAimPreview on hold-drag (>=14px) and emits directional vector on release', () => {
    const touch = new TouchAdapter();

    // Hold-drag Offhand straight diagonally up-left (-1, -1) normalized
    touch.onActionPointerDown('offhand', 21, 700, 260);
    touch.onActionPointerMove(21, 660, 220); // dx=-40, dy=-40 -> dist ~56.6 >= 14

    const preview = touch.getAimPreview();
    expect(preview.active).toBe(true);
    expect(preview.slot).toBe('offhand');
    expect(preview.cancelled).toBe(false);
    expect(preview.strength).toBeGreaterThan(0.5);
    expect(preview.dirX).toBeCloseTo(-Math.SQRT1_2, 3);
    expect(preview.dirY).toBeCloseTo(-Math.SQRT1_2, 3);

    touch.onActionPointerUp(21);
    // Preview resets immediately upon release
    expect(touch.getAimPreview().active).toBe(false);

    const frame = touch.consumeFrame();
    expect(frame.offhandActivePressed).toBe(true);
    expect(frame.hasSpellAim).toBe(true);
    expect(frame.spellAimDirX).toBeCloseTo(-Math.SQRT1_2, 3);
    expect(frame.spellAimDirY).toBeCloseTo(-Math.SQRT1_2, 3);
  });

  it('cancels cast cleanly when dragged into cancelRect with zero trigger on release', () => {
    const touch = new TouchAdapter();
    const cancelRect: CancelRectLike = { left: 560, right: 650, top: 120, bottom: 170 };

    touch.onActionPointerDown('weapon', 31, 740, 280);
    touch.onActionPointerMove(31, 600, 145, cancelRect);

    const preview = touch.getAimPreview();
    expect(preview.active).toBe(true);
    expect(preview.cancelled).toBe(true);
    expect(touch.getActionDragVisual().cancelled).toBe(true);

    touch.onActionPointerUp(31);
    expect(touch.getAimPreview().active).toBe(false);

    const frame = touch.consumeFrame();
    expect(frame.weaponActivePressed).toBe(false);
    expect(frame.dashPressed).toBe(false);
    expect(frame.offhandActivePressed).toBe(false);
    expect(frame.mountActivePressed).toBe(false);
    expect(frame.hasSpellAim).toBe(false);
  });

  it('clears stuck pointers, joystick, aim preview, and queued actions on resetAll()', () => {
    const touch = new TouchAdapter();
    touch.onJoystickPointerDown(41, 120, 240);
    touch.onJoystickPointerMove(41, 190, 240);
    touch.onActionPointerDown('dash', 42, 740, 300);
    touch.onActionPointerMove(42, 740, 240);

    expect(touch.getJoystickVisual().active).toBe(true);
    expect(touch.getAimPreview().active).toBe(true);

    touch.resetAll();

    expect(touch.getJoystickVisual().active).toBe(false);
    expect(touch.getAimPreview().active).toBe(false);
    expect(touch.getActionDragVisual().slot).toBeNull();

    const frame = touch.consumeFrame();
    expect(frame.moveX).toBe(0);
    expect(frame.moveY).toBe(0);
    expect(frame.dashPressed).toBe(false);
    expect(frame.hasDashAim).toBe(false);
  });

  it('integrates with InputManager + headless SimWorld in 2:1 isometric basis: drag-dash screen-UP while moving screen-RIGHT, and drag-aimed spell fires screen-LEFT then resumes Smart Auto-Target', () => {
    // 1. Directional drag-dash screen-UP (0, -1) while left joystick moves screen-RIGHT (1, 0)
    const inputMgr = new InputManager({ initialDeviceType: 'touch' });
    inputMgr.setForcedTouchMode(true);
    expect(inputMgr.getDeviceType()).toBe('touch');

    const save = createDefaultSave();
    save.ownedGear['vortex_lantern'] = { level: 1 };
    save.equippedGear.offhand = 'vortex_lantern';
    const world = new SimWorld(save);
    world.debugToggleGodMode();
    world.startRun(901);

    const startX = world.player.x;
    const startY = world.player.y;

    const expectedScreenUpWorld = screenDirToWorldDir(0, -1);
    const expectedScreenRightWorld = screenDirToWorldDir(1, 0);

    // Hold left joystick screen-RIGHT (pointerId=1) + drag Dash screen-UP (pointerId=2) and release
    inputMgr.touch.onJoystickPointerDown(1, 120, 250);
    inputMgr.touch.onJoystickPointerMove(1, 200, 250); // screen RIGHT (1, 0)
    inputMgr.touch.onActionPointerDown('dash', 2, 760, 300);
    inputMgr.touch.onActionPointerMove(2, 760, 230); // drag straight screen-UP (0, -1)
    expect(inputMgr.getTouchAimPreview().active).toBe(true);
    expect(inputMgr.getTouchAimPreview().slot).toBe('dash');
    inputMgr.touch.onActionPointerUp(2);

    // Step across the 155ms dash travel (~10 ticks) while joystick keeps pulling screen-RIGHT
    for (let t = 0; t < 10; t++) {
      const frame = inputMgr.sample(world.player.x, world.player.y);
      if (t === 0) {
        expect(frame.dashPressed).toBe(true);
        expect(frame.hasDashAim).toBe(true);
        expect(frame.dashDirX).toBeCloseTo(expectedScreenUpWorld.x, 3);
        expect(frame.dashDirY).toBeCloseTo(expectedScreenUpWorld.y, 3);
        expect(frame.moveX).toBeCloseTo(expectedScreenRightWorld.x, 3);
        expect(frame.moveY).toBeCloseTo(expectedScreenRightWorld.y, 3);
      }
      world.step(FIXED_DT, frame);
      world.events.drain();
    }

    // Hero moved straight UP on screen in 2:1 isometric projection despite joystick holding RIGHT!
    const deltaX = world.player.x - startX;
    const deltaY = world.player.y - startY;
    expect(worldToIsoY(deltaX, deltaY)).toBeLessThan(-80);
    expect(Math.abs(worldToIsoX(deltaX, deltaY))).toBeLessThan(25);

    // Release joystick before testing spell drag-aim override
    inputMgr.touch.onJoystickPointerUp(1);

    // 2. Drag-aimed Offhand spell overrides autoAimLocked=true straight screen-LEFT, then resumes Smart Auto-Target
    (world.player as { autoAimLocked: boolean }).autoAimLocked = true;

    // Place a high-HP target directly screen-RIGHT of player (+135, -135 -> isoX > 0, isoY = 0)
    world.debugSpawnEnemies(1, 'shielder');
    const rightEnemy = world.enemies.find((e) => e.active && e.role === 'shielder')!;
    rightEnemy.x = world.player.x + 135;
    rightEnemy.y = world.player.y - 135;
    rightEnemy.hp = 5000;
    rightEnemy.maxHp = 5000;

    // Step 1 idle tick so Smart Auto-Target locks aim screen-RIGHT
    world.step(FIXED_DT, inputMgr.sample(world.player.x, world.player.y));
    world.events.drain();
    expect(worldToIsoX(Math.cos(world.player.aimAngle), Math.sin(world.player.aimAngle))).toBeGreaterThan(
      0.8,
    );

    // Now drag Offhand (Vortex Lantern Gravity Well) straight screen-LEFT (-1, 0) and release!
    inputMgr.touch.onActionPointerDown('offhand', 3, 720, 220);
    inputMgr.touch.onActionPointerMove(3, 650, 220); // dx = -70 -> straight screen-LEFT
    inputMgr.touch.onActionPointerUp(3);

    const castFrame = inputMgr.sample(world.player.x, world.player.y);
    const expectedScreenLeftWorld = screenDirToWorldDir(-1, 0);
    expect(castFrame.deviceType).toBe('touch');
    expect(castFrame.offhandActivePressed).toBe(true);
    expect(castFrame.hasManualAim).toBe(true);
    expect(castFrame.aimDirX).toBeCloseTo(expectedScreenLeftWorld.x, 3);
    expect(castFrame.aimDirY).toBeCloseTo(expectedScreenLeftWorld.y, 3);

    world.step(FIXED_DT, castFrame);
    world.events.drain();

    // Gravity well projected straight screen-LEFT of player despite autoAimLocked=true & screen-RIGHT enemy!
    const well = world.hazards.find((h) => h.active && h.kind === 'gravity_well');
    expect(well).toBeDefined();
    const wellDx = well!.x - world.player.x;
    const wellDy = well!.y - world.player.y;
    expect(worldToIsoX(wellDx, wellDy)).toBeLessThan(-100);
    expect(Math.abs(worldToIsoY(wellDx, wellDy))).toBeLessThan(12);

    // On the very next tick (no manual touch drag), Smart Auto-Target resumes toward screen-RIGHT enemy!
    rightEnemy.x = world.player.x + 135;
    rightEnemy.y = world.player.y - 135;
    const nextFrame = inputMgr.sample(world.player.x, world.player.y);
    expect(nextFrame.hasManualAim).toBe(false);
    world.step(FIXED_DT, nextFrame);
    world.events.drain();
    expect(worldToIsoX(Math.cos(world.player.aimAngle), Math.sin(world.player.aimAngle))).toBeGreaterThan(
      0.8,
    );
  });
});
