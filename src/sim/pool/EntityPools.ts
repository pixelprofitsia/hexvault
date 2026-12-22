import type {
  DecoyState,
  EnemyState,
  HazardState,
  LootDropState,
  ProjectileState,
  TelegraphState,
  XpGemState,
} from '@sim/types';

export const POOL_CAPACITY = {
  enemies: 2000,
  projectiles: 2000,
  xpGems: 1500,
  lootDrops: 128,
  hazards: 256,
  telegraphs: 128,
  decoys: 32,
} as const;

/** Lower 12 bits hold slot index (0..4095); upper bits hold monotonic generation. */
const SLOT_BITS = 12;
const SLOT_MASK = (1 << SLOT_BITS) - 1;

export interface PoolEntity {
  id: number;
  active: boolean;
}

/**
 * Zero-GC fixed-capacity object pool with O(1) acquire, O(1) swap-remove release,
 * dense `activeIndices` iteration, and generation-tagged O(1) `getById`.
 */
export class ObjectPool<T extends PoolEntity> {
  public readonly capacity: number;
  public readonly items: T[];
  public readonly activeIndices: Int32Array;
  private readonly slotToActivePos: Int32Array;
  private readonly freeStack: Int32Array;
  private freeTop: number;
  private _activeCount = 0;
  private generation = 1;
  private readonly resetFn: (item: T) => void;

  constructor(capacity: number, factory: () => T, resetFn: (item: T) => void) {
    if (capacity > SLOT_MASK) {
      throw new Error(`ObjectPool capacity ${capacity} exceeds max slot mask ${SLOT_MASK}`);
    }
    this.capacity = capacity;
    this.items = new Array<T>(capacity);
    this.activeIndices = new Int32Array(capacity);
    this.slotToActivePos = new Int32Array(capacity);
    this.freeStack = new Int32Array(capacity);
    this.resetFn = resetFn;
    this.freeTop = capacity;

    for (let i = 0; i < capacity; i++) {
      const item = factory();
      item.id = 0;
      item.active = false;
      this.items[i] = item;
      this.slotToActivePos[i] = -1;
      // Push in reverse so slot 0 pops first (deterministic ordering)
      this.freeStack[i] = capacity - 1 - i;
    }
  }

  get activeCount(): number {
    return this._activeCount;
  }

  /** Acquires a pooled entity in O(1) with zero allocations. Returns null if full. */
  acquire(): T | null {
    if (this.freeTop <= 0) return null;
    const slot = this.freeStack[--this.freeTop]!;
    const item = this.items[slot]!;
    this.resetFn(item);

    const gen = this.generation++;
    if (this.generation > 0x7ffff) {
      this.generation = 1;
    }
    item.id = (gen << SLOT_BITS) | slot;
    item.active = true;

    const activePos = this._activeCount++;
    this.activeIndices[activePos] = slot;
    this.slotToActivePos[slot] = activePos;
    return item;
  }

  /** Extracts pool slot index from a generation-tagged entity ID. */
  static slotFromId(id: number): number {
    return id & SLOT_MASK;
  }

  /** O(1) stale-safe lookup by entity ID. */
  getById(id: number): T | null {
    if (id <= 0) return null;
    const slot = id & SLOT_MASK;
    if (slot >= this.capacity) return null;
    const item = this.items[slot]!;
    return item.active && item.id === id ? item : null;
  }

  /** O(1) release by pool slot index. Safe to call while iterating `activeIndices` in reverse. */
  releaseSlot(slot: number): boolean {
    if (slot < 0 || slot >= this.capacity) return false;
    const activePos = this.slotToActivePos[slot]!;
    if (activePos < 0) return false;

    const item = this.items[slot]!;
    item.active = false;

    const lastPos = --this._activeCount;
    if (activePos !== lastPos) {
      const movedSlot = this.activeIndices[lastPos]!;
      this.activeIndices[activePos] = movedSlot;
      this.slotToActivePos[movedSlot] = activePos;
    }
    this.slotToActivePos[slot] = -1;
    this.freeStack[this.freeTop++] = slot;
    return true;
  }

  /** O(1) release by entity ID. */
  releaseById(id: number): boolean {
    if (id <= 0) return false;
    const slot = id & SLOT_MASK;
    if (slot >= this.capacity) return false;
    const item = this.items[slot]!;
    if (!item.active || item.id !== id) return false;
    return this.releaseSlot(slot);
  }

  /** Deterministically clears all active entities without reallocating objects. */
  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      const item = this.items[i]!;
      if (item.active) {
        this.resetFn(item);
        item.active = false;
      }
      item.id = 0;
      this.slotToActivePos[i] = -1;
      this.freeStack[i] = this.capacity - 1 - i;
    }
    this._activeCount = 0;
    this.freeTop = this.capacity;
    this.generation = 1;
  }
}

function createEnemy(): EnemyState {
  return {
    id: 0,
    active: false,
    defId: '',
    role: 'swarmer',
    isElite: false,
    eliteName: undefined,
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    kbVx: 0,
    kbVy: 0,
    radius: 14,
    hp: 1,
    maxHp: 1,
    speed: 100,
    contactDamage: 5,
    knockbackMult: 1,
    facingAngle: 0,
    state: 'chase',
    stateTimer: 0,
    attackCooldown: 0,
    aimX: 0,
    aimY: 0,
    shieldArcAngle: 0,
    buffedTimer: 0,
    markedTimer: 0,
    fragileTimer: 0,
    bleedTimer: 0,
    bleedDps: 0,
    slowTimer: 0,
    hitFlashTimer: 0,
    hitFlashCooldown: 0,
    hitstopTimer: 0,
    squashX: 1,
    squashY: 1,
    bodyColor: '#3A325C',
    accentColor: '#FF1E6E',
    tetherTargetIds: [],
  };
}

function resetEnemy(e: EnemyState): void {
  e.defId = '';
  e.role = 'swarmer';
  e.isElite = false;
  e.eliteName = undefined;
  e.x = 0;
  e.y = 0;
  e.prevX = 0;
  e.prevY = 0;
  e.vx = 0;
  e.vy = 0;
  e.kbVx = 0;
  e.kbVy = 0;
  e.radius = 14;
  e.hp = 1;
  e.maxHp = 1;
  e.speed = 100;
  e.contactDamage = 5;
  e.knockbackMult = 1;
  e.facingAngle = 0;
  e.state = 'chase';
  e.stateTimer = 0;
  e.attackCooldown = 0;
  e.aimX = 0;
  e.aimY = 0;
  e.shieldArcAngle = 0;
  e.buffedTimer = 0;
  e.markedTimer = 0;
  e.fragileTimer = 0;
  e.bleedTimer = 0;
  e.bleedDps = 0;
  e.slowTimer = 0;
  e.hitFlashTimer = 0;
  e.hitFlashCooldown = 0;
  e.hitstopTimer = 0;
  e.squashX = 1;
  e.squashY = 1;
  e.bodyColor = '#3A325C';
  e.accentColor = '#FF1E6E';
  e.tetherTargetIds.length = 0;
}

function createProjectile(): ProjectileState {
  return {
    id: 0,
    active: false,
    friendly: true,
    kind: 'bolt',
    sourceId: '',
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    radius: 6,
    damage: 10,
    isCrit: false,
    knockback: 0,
    pierceLeft: 0,
    bouncesLeft: 0,
    life: 0,
    maxLife: 1,
    color: '#00F0FF',
    accentColor: '#FFE600',
    arcRadians: undefined,
    targetEnemyId: undefined,
    hitEnemyIds: [],
  };
}

function resetProjectile(p: ProjectileState): void {
  p.friendly = true;
  p.kind = 'bolt';
  p.sourceId = '';
  p.x = 0;
  p.y = 0;
  p.prevX = 0;
  p.prevY = 0;
  p.vx = 0;
  p.vy = 0;
  p.angle = 0;
  p.radius = 6;
  p.damage = 10;
  p.isCrit = false;
  p.knockback = 0;
  p.pierceLeft = 0;
  p.bouncesLeft = 0;
  p.life = 0;
  p.maxLife = 1;
  p.color = '#00F0FF';
  p.accentColor = '#FFE600';
  p.arcRadians = undefined;
  p.targetEnemyId = undefined;
  p.hitEnemyIds.length = 0;
}

function createXpGem(): XpGemState {
  return {
    id: 0,
    active: false,
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    vx: 0,
    vy: 0,
    value: 1,
    tier: 1,
    magnetized: false,
    age: 0,
  };
}

function resetXpGem(g: XpGemState): void {
  g.x = 0;
  g.y = 0;
  g.prevX = 0;
  g.prevY = 0;
  g.vx = 0;
  g.vy = 0;
  g.value = 1;
  g.tier = 1;
  g.magnetized = false;
  g.age = 0;
}

function createLootDrop(): LootDropState {
  return {
    id: 0,
    active: false,
    kind: 'shard',
    x: 0,
    y: 0,
    value: 1,
    blueprintId: undefined,
    age: 0,
    magnetized: false,
  };
}

function resetLootDrop(l: LootDropState): void {
  l.kind = 'shard';
  l.x = 0;
  l.y = 0;
  l.value = 1;
  l.blueprintId = undefined;
  l.age = 0;
  l.magnetized = false;
}

function createHazard(): HazardState {
  return {
    id: 0,
    active: false,
    friendly: true,
    kind: 'acid_pool',
    sourceId: '',
    x: 0,
    y: 0,
    endX: undefined,
    endY: undefined,
    radius: 60,
    innerRadius: undefined,
    maxRadius: undefined,
    expandSpeed: undefined,
    angle: undefined,
    angularSpeed: undefined,
    length: undefined,
    width: undefined,
    damagePerSec: 10,
    slowPct: 0,
    pullStrength: 0,
    life: 0,
    maxLife: 1,
    tickTimer: 0,
    color: '#00F5A0',
  };
}

function resetHazard(h: HazardState): void {
  h.friendly = true;
  h.kind = 'acid_pool';
  h.sourceId = '';
  h.x = 0;
  h.y = 0;
  h.endX = undefined;
  h.endY = undefined;
  h.radius = 60;
  h.innerRadius = undefined;
  h.maxRadius = undefined;
  h.expandSpeed = undefined;
  h.angle = undefined;
  h.angularSpeed = undefined;
  h.length = undefined;
  h.width = undefined;
  h.damagePerSec = 10;
  h.slowPct = 0;
  h.pullStrength = 0;
  h.life = 0;
  h.maxLife = 1;
  h.tickTimer = 0;
  h.color = '#00F5A0';
}

function createTelegraph(): TelegraphState {
  return {
    id: 0,
    active: false,
    shape: 'circle',
    x: 0,
    y: 0,
    angle: 0,
    radius: 60,
    arcRadians: undefined,
    length: undefined,
    width: undefined,
    elapsed: 0,
    duration: 0.75,
    color: '#FF1E6E',
    ownerId: 0,
    label: undefined,
  };
}

function resetTelegraph(t: TelegraphState): void {
  t.shape = 'circle';
  t.x = 0;
  t.y = 0;
  t.angle = 0;
  t.radius = 60;
  t.arcRadians = undefined;
  t.length = undefined;
  t.width = undefined;
  t.elapsed = 0;
  t.duration = 0.75;
  t.color = '#FF1E6E';
  t.ownerId = 0;
  t.label = undefined;
}

function createDecoy(): DecoyState {
  return {
    id: 0,
    active: false,
    x: 0,
    y: 0,
    radius: 18,
    tauntRadius: 240,
    life: 0,
    maxLife: 2.5,
    detonateDamage: 40,
    detonateRadius: 110,
    color: '#00F0FF',
  };
}

function resetDecoy(d: DecoyState): void {
  d.x = 0;
  d.y = 0;
  d.radius = 18;
  d.tauntRadius = 240;
  d.life = 0;
  d.maxLife = 2.5;
  d.detonateDamage = 40;
  d.detonateRadius = 110;
  d.color = '#00F0FF';
}

export class EntityPools {
  public readonly enemies = new ObjectPool<EnemyState>(
    POOL_CAPACITY.enemies,
    createEnemy,
    resetEnemy,
  );
  public readonly projectiles = new ObjectPool<ProjectileState>(
    POOL_CAPACITY.projectiles,
    createProjectile,
    resetProjectile,
  );
  public readonly xpGems = new ObjectPool<XpGemState>(
    POOL_CAPACITY.xpGems,
    createXpGem,
    resetXpGem,
  );
  public readonly lootDrops = new ObjectPool<LootDropState>(
    POOL_CAPACITY.lootDrops,
    createLootDrop,
    resetLootDrop,
  );
  public readonly hazards = new ObjectPool<HazardState>(
    POOL_CAPACITY.hazards,
    createHazard,
    resetHazard,
  );
  public readonly telegraphs = new ObjectPool<TelegraphState>(
    POOL_CAPACITY.telegraphs,
    createTelegraph,
    resetTelegraph,
  );
  public readonly decoys = new ObjectPool<DecoyState>(
    POOL_CAPACITY.decoys,
    createDecoy,
    resetDecoy,
  );

  clearAll(): void {
    this.enemies.clear();
    this.projectiles.clear();
    this.xpGems.clear();
    this.lootDrops.clear();
    this.hazards.clear();
    this.telegraphs.clear();
    this.decoys.clear();
  }
}
