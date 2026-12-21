import type { LevelMapDef, MapObstacle } from '@data/schemas';

export interface CircleCollisionResult {
  x: number;
  y: number;
  hit: boolean;
  hitSolidWall: boolean;
  hitPerimeter: boolean;
  normalX: number;
  normalY: number;
}

export interface ProjectileCollisionResult {
  hit: boolean;
  x: number;
  y: number;
  normalX: number;
  normalY: number;
  obstacleId: string;
}

export function createCircleCollisionResult(): CircleCollisionResult {
  return {
    x: 0,
    y: 0,
    hit: false,
    hitSolidWall: false,
    hitPerimeter: false,
    normalX: 0,
    normalY: 0,
  };
}

export function createProjectileCollisionResult(): ProjectileCollisionResult {
  return {
    hit: false,
    x: 0,
    y: 0,
    normalX: 0,
    normalY: 0,
    obstacleId: '',
  };
}

function pushCircleOutOfRect(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  out: CircleCollisionResult,
  isSolid: boolean,
): boolean {
  const halfW = rw * 0.5;
  const halfH = rh * 0.5;
  const minX = rx - halfW;
  const maxX = rx + halfW;
  const minY = ry - halfH;
  const maxY = ry + halfH;

  const closestX = cx < minX ? minX : cx > maxX ? maxX : cx;
  const closestY = cy < minY ? minY : cy > maxY ? maxY : cy;

  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= r * r) {
    return false;
  }

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const pen = r - dist;
    out.x = cx + nx * pen;
    out.y = cy + ny * pen;
    out.normalX = nx;
    out.normalY = ny;
  } else {
    // Center is inside rect (e.g., vault ended on top of a LOW_BARRIER):
    // push cleanly out along nearest edge!
    const distLeft = cx - minX;
    const distRight = maxX - cx;
    const distTop = cy - minY;
    const distBottom = maxY - cy;

    let minDist = distLeft;
    let nx = -1;
    let ny = 0;
    let targetX = minX - r;
    let targetY = cy;

    if (distRight < minDist) {
      minDist = distRight;
      nx = 1;
      ny = 0;
      targetX = maxX + r;
      targetY = cy;
    }
    if (distTop < minDist) {
      minDist = distTop;
      nx = 0;
      ny = -1;
      targetX = cx;
      targetY = minY - r;
    }
    if (distBottom < minDist) {
      nx = 0;
      ny = 1;
      targetX = cx;
      targetY = maxY + r;
    }

    out.x = targetX;
    out.y = targetY;
    out.normalX = nx;
    out.normalY = ny;
  }

  out.hit = true;
  if (isSolid) out.hitSolidWall = true;
  return true;
}

function pushCircleOutOfCircle(
  cx: number,
  cy: number,
  r: number,
  ox: number,
  oy: number,
  orad: number,
  out: CircleCollisionResult,
  isSolid: boolean,
): boolean {
  const dx = cx - ox;
  const dy = cy - oy;
  const minDist = r + orad;
  const distSq = dx * dx + dy * dy;
  if (distSq >= minDist * minDist) return false;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    out.x = ox + nx * minDist;
    out.y = oy + ny * minDist;
    out.normalX = nx;
    out.normalY = ny;
  } else {
    out.x = ox + minDist;
    out.y = oy;
    out.normalX = 1;
    out.normalY = 0;
  }

  out.hit = true;
  if (isSolid) out.hitSolidWall = true;
  return true;
}

/**
 * Resolves a circle entity against map perimeter and obstacles with smooth tangent slide.
 * When `canVault` is true (Dash / Mount), skips `LOW_BARRIER` obstacles.
 * When `canVault` ends while overlapping a `LOW_BARRIER`, safely pushes out to nearest edge.
 */
export function resolveCircleObstacles(
  x: number,
  y: number,
  radius: number,
  canVault: boolean,
  map: LevelMapDef,
  out: CircleCollisionResult,
): CircleCollisionResult {
  out.x = x;
  out.y = y;
  out.hit = false;
  out.hitSolidWall = false;
  out.hitPerimeter = false;
  out.normalX = 0;
  out.normalY = 0;

  const obstacles = map.obstacles;
  const obsLen = obstacles.length;

  // Two relaxation passes keep corners & adjacent pillars rock-steady; early-exit if clear on pass 0
  for (let pass = 0; pass < 2; pass++) {
    let passHit = false;
    for (let i = 0; i < obsLen; i++) {
      const obs = obstacles[i]!;
      if (canVault && obs.vaultableByDash) continue;
      const isSolid = obs.kind === 'SOLID_WALL';
      if (obs.shape === 'circle') {
        if (
          pushCircleOutOfCircle(
            out.x,
            out.y,
            radius,
            obs.x,
            obs.y,
            obs.radius ?? 32,
            out,
            isSolid,
          )
        ) {
          passHit = true;
        }
      } else {
        if (
          pushCircleOutOfRect(
            out.x,
            out.y,
            radius,
            obs.x,
            obs.y,
            obs.width ?? 64,
            obs.height ?? 64,
            out,
            isSolid,
          )
        ) {
          passHit = true;
        }
      }
    }

    // Clamp to playable arena perimeter
    const minX = map.perimeterInset + radius;
    const maxX = map.width - map.perimeterInset - radius;
    const minY = map.perimeterInset + radius;
    const maxY = map.height - map.perimeterInset - radius;

    if (out.x < minX) {
      out.x = minX;
      out.hit = true;
      out.hitSolidWall = true;
      out.hitPerimeter = true;
      out.normalX = 1;
      out.normalY = 0;
      passHit = true;
    } else if (out.x > maxX) {
      out.x = maxX;
      out.hit = true;
      out.hitSolidWall = true;
      out.hitPerimeter = true;
      out.normalX = -1;
      out.normalY = 0;
      passHit = true;
    }

    if (out.y < minY) {
      out.y = minY;
      out.hit = true;
      out.hitSolidWall = true;
      out.hitPerimeter = true;
      out.normalX = 0;
      out.normalY = 1;
      passHit = true;
    } else if (out.y > maxY) {
      out.y = maxY;
      out.hit = true;
      out.hitSolidWall = true;
      out.hitPerimeter = true;
      out.normalX = 0;
      out.normalY = -1;
      passHit = true;
    }

    if (!passHit) break;
  }

  return out;
}

const projScratch = createCircleCollisionResult();

/**
 * Checks whether a moving projectile collides with perimeter bounds or any obstacle
 * where `blocksProjectiles === true`. Writes hit point and outward reflection normal into `out`.
 */
export function checkProjectileWallCollision(
  prevX: number,
  prevY: number,
  x: number,
  y: number,
  radius: number,
  map: LevelMapDef,
  out: ProjectileCollisionResult,
): boolean {
  out.hit = false;
  out.x = x;
  out.y = y;
  out.normalX = 0;
  out.normalY = 0;
  out.obstacleId = '';

  const minX = map.perimeterInset + radius;
  const maxX = map.width - map.perimeterInset - radius;
  const minY = map.perimeterInset + radius;
  const maxY = map.height - map.perimeterInset - radius;

  if (x <= minX) {
    out.hit = true;
    out.x = minX;
    out.y = y;
    out.normalX = 1;
    out.normalY = 0;
    out.obstacleId = 'perimeter_left';
    return true;
  }
  if (x >= maxX) {
    out.hit = true;
    out.x = maxX;
    out.y = y;
    out.normalX = -1;
    out.normalY = 0;
    out.obstacleId = 'perimeter_right';
    return true;
  }
  if (y <= minY) {
    out.hit = true;
    out.x = x;
    out.y = minY;
    out.normalX = 0;
    out.normalY = 1;
    out.obstacleId = 'perimeter_top';
    return true;
  }
  if (y >= maxY) {
    out.hit = true;
    out.x = x;
    out.y = maxY;
    out.normalX = 0;
    out.normalY = -1;
    out.obstacleId = 'perimeter_bottom';
    return true;
  }

  // Test midpoint + endpoint so fast bullets never tunnel through narrow pillars
  const obstacles = map.obstacles;
  const len = obstacles.length;
  const midX = (prevX + x) * 0.5;
  const midY = (prevY + y) * 0.5;

  for (let i = 0; i < len; i++) {
    const obs: MapObstacle = obstacles[i]!;
    if (!obs.blocksProjectiles) continue;

    projScratch.hit = false;
    projScratch.x = midX;
    projScratch.y = midY;
    let collided = false;

    if (obs.shape === 'circle') {
      const orad = obs.radius ?? 32;
      collided = pushCircleOutOfCircle(midX, midY, radius, obs.x, obs.y, orad, projScratch, true);
      if (!collided) {
        projScratch.x = x;
        projScratch.y = y;
        collided = pushCircleOutOfCircle(x, y, radius, obs.x, obs.y, orad, projScratch, true);
      }
    } else {
      const w = obs.width ?? 64;
      const h = obs.height ?? 64;
      collided = pushCircleOutOfRect(midX, midY, radius, obs.x, obs.y, w, h, projScratch, true);
      if (!collided) {
        projScratch.x = x;
        projScratch.y = y;
        collided = pushCircleOutOfRect(x, y, radius, obs.x, obs.y, w, h, projScratch, true);
      }
    }

    if (collided) {
      out.hit = true;
      out.x = projScratch.x;
      out.y = projScratch.y;
      out.normalX = projScratch.normalX;
      out.normalY = projScratch.normalY;
      out.obstacleId = obs.id;
      return true;
    }
  }

  return false;
}

/** Checks if a circle overlaps any blocking obstacle (useful for safe enemy spawning). */
export function isPositionBlocked(
  x: number,
  y: number,
  radius: number,
  map: LevelMapDef,
  ignoreLowBarriers = false,
): boolean {
  const minX = map.perimeterInset + radius;
  const maxX = map.width - map.perimeterInset - radius;
  const minY = map.perimeterInset + radius;
  const maxY = map.height - map.perimeterInset - radius;
  if (x < minX || x > maxX || y < minY || y > maxY) return true;

  const obstacles = map.obstacles;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i]!;
    if (ignoreLowBarriers && obs.vaultableByDash) continue;
    if (obs.shape === 'circle') {
      const dx = x - obs.x;
      const dy = y - obs.y;
      const minDist = radius + (obs.radius ?? 32);
      if (dx * dx + dy * dy < minDist * minDist) return true;
    } else {
      const halfW = (obs.width ?? 64) * 0.5;
      const halfH = (obs.height ?? 64) * 0.5;
      const cx = x < obs.x - halfW ? obs.x - halfW : x > obs.x + halfW ? obs.x + halfW : x;
      const cy = y < obs.y - halfH ? obs.y - halfH : y > obs.y + halfH ? obs.y + halfH : y;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < radius * radius) return true;
    }
  }
  return false;
}
