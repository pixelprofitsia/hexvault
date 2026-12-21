import { describe, expect, it } from 'vitest';
import {
  ISO_ELLIPSE_RX,
  ISO_ELLIPSE_RY,
  ISO_SCALE_X,
  ISO_SCALE_Y,
  isoDepth,
  isoToWorld,
  screenDirToWorldDir,
  worldAngleToIsoAngle,
  worldDirToIsoDir,
  worldToIso,
  worldToIsoX,
  worldToIsoY,
} from '@engine/IsoProjection';

describe('2:1 Dimetric Isometric Projection (src/engine/IsoProjection.ts)', () => {
  it('enforces exact 2:1 diamond aspect ratio', () => {
    expect(ISO_SCALE_X).toBe(0.78);
    expect(ISO_SCALE_Y).toBe(0.39);
    expect(worldToIsoX(100, 0)).toBeCloseTo(2 * worldToIsoY(100, 0), 8);
    expect(ISO_ELLIPSE_RX / ISO_ELLIPSE_RY).toBeCloseTo(2, 8);
  });

  it('round-trips worldToIso <-> isoToWorld accurately across map coordinates', () => {
    const samples: Array<[number, number]> = [
      [0, 0],
      [1300, 1050],
      [2600, 2100],
      [-340.5, 812.25],
      [999.125, 145.75],
    ];
    const isoScratch = { x: 0, y: 0 };
    const worldScratch = { x: 0, y: 0 };

    for (const [wx, wy] of samples) {
      const iso = worldToIso(wx, wy, isoScratch);
      expect(iso).toBe(isoScratch);
      expect(iso.x).toBeCloseTo(worldToIsoX(wx, wy), 8);
      expect(iso.y).toBeCloseTo(worldToIsoY(wx, wy), 8);

      const back = isoToWorld(iso.x, iso.y, worldScratch);
      expect(back).toBe(worldScratch);
      expect(back.x).toBeCloseTo(wx, 6);
      expect(back.y).toBeCloseTo(wy, 6);
    }
  });

  it('maps screen-up (0, -1), screen-right (1, 0), and diagonals cleanly to exact screen travel', () => {
    // Screen UP (0, -1) -> world vector projects straight UP (0, -1) on screen
    const upWorld = screenDirToWorldDir(0, -1);
    expect(Math.hypot(upWorld.x, upWorld.y)).toBeCloseTo(1, 6);
    const upScreen = worldDirToIsoDir(upWorld.x, upWorld.y);
    expect(upScreen.x).toBeCloseTo(0, 6);
    expect(upScreen.y).toBeCloseTo(-1, 6);

    // Screen RIGHT (1, 0) -> world vector projects straight RIGHT (1, 0) on screen
    const rightWorld = screenDirToWorldDir(1, 0);
    expect(Math.hypot(rightWorld.x, rightWorld.y)).toBeCloseTo(1, 6);
    const rightScreen = worldDirToIsoDir(rightWorld.x, rightWorld.y);
    expect(rightScreen.x).toBeCloseTo(1, 6);
    expect(rightScreen.y).toBeCloseTo(0, 6);

    // Partial analog thumbstick magnitude (0.3, -0.4 -> mag 0.5) preserves magnitude & exact screen angle
    const analogWorld = screenDirToWorldDir(0.3, -0.4);
    expect(Math.hypot(analogWorld.x, analogWorld.y)).toBeCloseTo(0.5, 6);
    const analogScreen = worldDirToIsoDir(analogWorld.x, analogWorld.y);
    expect(analogScreen.x).toBeCloseTo(0.6, 5);
    expect(analogScreen.y).toBeCloseTo(-0.8, 5);

    // Zero vector returns (0, 0) safely without NaN
    expect(screenDirToWorldDir(0, 0)).toEqual({ x: 0, y: 0 });
    expect(worldDirToIsoDir(0, 0)).toEqual({ x: 0, y: 0 });
  });

  it('computes isometric angles and painter depth consistently', () => {
    const rightWorld = screenDirToWorldDir(1, 0);
    expect(worldAngleToIsoAngle(Math.atan2(rightWorld.y, rightWorld.x))).toBeCloseTo(0, 6);

    const downWorld = screenDirToWorldDir(0, 1);
    expect(worldAngleToIsoAngle(Math.atan2(downWorld.y, downWorld.x))).toBeCloseTo(
      Math.PI / 2,
      6,
    );

    expect(isoDepth(100, 100)).toBeLessThan(isoDepth(150, 120));
    expect(isoDepth(200, 100)).toBe(300);
  });
});
