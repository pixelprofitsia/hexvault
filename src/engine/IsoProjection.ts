/**
 * Pure 2:1 Dimetric Isometric projection math for HEXVAULT v0.4.0.
 * Zero imports from pixi.js, react, or DOM — shared cleanly by renderer & input
 * while keeping headless simulation in pure orthogonal circular world space.
 */

export const ISO_SCALE_X = 0.78;
export const ISO_SCALE_Y = 0.39;

/** Exact semi-axis multipliers when projecting an orthogonal world circle of radius R into 2:1 iso space. */
export const ISO_ELLIPSE_RX = Math.SQRT2 * ISO_SCALE_X;
export const ISO_ELLIPSE_RY = Math.SQRT2 * ISO_SCALE_Y;

export interface Vec2Like {
  x: number;
  y: number;
}

/** Projects orthogonal world (wx, wy) to isometric screen X. */
export function worldToIsoX(wx: number, wy: number): number {
  return (wx - wy) * ISO_SCALE_X;
}

/** Projects orthogonal world (wx, wy) to isometric screen Y. */
export function worldToIsoY(wx: number, wy: number): number {
  return (wx + wy) * ISO_SCALE_Y;
}

/** Projects orthogonal world (wx, wy) to isometric screen space. Zero-alloc when `out` is provided. */
export function worldToIso(wx: number, wy: number, out?: Vec2Like): Vec2Like {
  const ix = (wx - wy) * ISO_SCALE_X;
  const iy = (wx + wy) * ISO_SCALE_Y;
  if (out) {
    out.x = ix;
    out.y = iy;
    return out;
  }
  return { x: ix, y: iy };
}

/** Exact closed-form inverse mapping isometric screen (ix, iy) back to orthogonal world (wx, wy). */
export function isoToWorld(ix: number, iy: number, out?: Vec2Like): Vec2Like {
  const u = ix / ISO_SCALE_X; // wx - wy
  const v = iy / ISO_SCALE_Y; // wx + wy
  const wx = (u + v) * 0.5;
  const wy = (v - u) * 0.5;
  if (out) {
    out.x = wx;
    out.y = wy;
    return out;
  }
  return { x: wx, y: wy };
}

/**
 * Maps a screen-space directional input vector (sx, sy) — where (0, -1) is screen UP and (1, 0)
 * is screen RIGHT — into an orthogonal world movement/aim direction preserving magnitude up to 1.0,
 * so moving or aiming along any screen angle travels cleanly along that exact screen direction.
 */
export function screenDirToWorldDir(sx: number, sy: number, out?: Vec2Like): Vec2Like {
  const inMag = Math.hypot(sx, sy);
  if (inMag <= 1e-6) {
    if (out) {
      out.x = 0;
      out.y = 0;
      return out;
    }
    return { x: 0, y: 0 };
  }

  const u = sx / ISO_SCALE_X;
  const v = sy / ISO_SCALE_Y;
  const rawWx = (u + v) * 0.5;
  const rawWy = (v - u) * 0.5;
  const rawLen = Math.hypot(rawWx, rawWy);

  const clampedMag = inMag > 1 ? 1 : inMag;
  const scale = rawLen > 1e-6 ? clampedMag / rawLen : 0;
  const wx = rawWx * scale;
  const wy = rawWy * scale;

  if (out) {
    out.x = wx;
    out.y = wy;
    return out;
  }
  return { x: wx, y: wy };
}

/** Maps a world velocity/aim direction vector into a normalized isometric screen direction. */
export function worldDirToIsoDir(wx: number, wy: number, out?: Vec2Like): Vec2Like {
  const ix = (wx - wy) * ISO_SCALE_X;
  const iy = (wx + wy) * ISO_SCALE_Y;
  const len = Math.hypot(ix, iy);
  if (len <= 1e-6) {
    if (out) {
      out.x = 0;
      out.y = 0;
      return out;
    }
    return { x: 0, y: 0 };
  }
  const nx = ix / len;
  const ny = iy / len;
  if (out) {
    out.x = nx;
    out.y = ny;
    return out;
  }
  return { x: nx, y: ny };
}

/** Converts an orthogonal world angle (radians) to its corresponding isometric screen angle (radians). */
export function worldAngleToIsoAngle(worldAngle: number): number {
  const c = Math.cos(worldAngle);
  const s = Math.sin(worldAngle);
  return Math.atan2(worldToIsoY(c, s), worldToIsoX(c, s));
}

/** Exact painter's depth order key in 2:1 isometric space (proportional to iso Y). */
export function isoDepth(wx: number, wy: number): number {
  return wx + wy;
}
