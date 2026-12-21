import type { EnemyRole, GearSlot } from '@data/schemas';

export type LootDropKind = 'shard' | 'blueprint' | 'boss_core' | 'health_orb' | 'chest';

export type SimEvent =
  | {
      type: 'hit';
      x: number;
      y: number;
      damage: number;
      enemyId: number;
      sourceId: string;
      isCrit: boolean;
      isArmorReduced?: boolean;
      knockbackAngle?: number;
    }
  | {
      type: 'crit';
      x: number;
      y: number;
      damage: number;
      enemyId: number;
      sourceId: string;
    }
  | {
      type: 'kill';
      x: number;
      y: number;
      enemyId: number;
      enemyDefId: string;
      role: EnemyRole;
      isElite: boolean;
      isBoss: boolean;
      killerSourceId?: string;
    }
  | {
      type: 'dash';
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      dirX: number;
      dirY: number;
      capeId: string;
      chargesRemaining: number;
    }
  | {
      type: 'graze';
      x: number;
      y: number;
      cdRefundSec: number;
      sourceType: 'enemy' | 'projectile' | 'shockwave';
    }
  | {
      type: 'spell_cast';
      slot: GearSlot;
      spellId: string;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      radius?: number;
    }
  | {
      type: 'weapon_fire';
      weaponId: string;
      x: number;
      y: number;
      angle: number;
      count: number;
      evolved?: boolean;
    }
  | {
      type: 'xp_pickup';
      x: number;
      y: number;
      value: number;
      tier: 1 | 2 | 3;
      comboStep: number;
    }
  | {
      type: 'level_up';
      level: number;
      x: number;
      y: number;
    }
  | {
      type: 'evolution';
      weaponId: string;
      evolutionId: string;
      evolutionName: string;
      x: number;
      y: number;
    }
  | {
      type: 'loot_drop';
      x: number;
      y: number;
      kind: LootDropKind;
      amount: number;
      blueprintId?: string;
    }
  | {
      type: 'shrine_trigger';
      shrineId: string;
      x: number;
      y: number;
      stage: 'activated' | 'completed';
    }
  | {
      type: 'portal_open';
      x: number;
      y: number;
      reason: 'early_window' | 'boss_defeated';
      durationSec?: number;
    }
  | {
      type: 'extract_success';
      shardsBanked: number;
      bossCoresBanked: number;
      blueprintsBanked: string[];
      greedMultiplier: number;
      bossDefeated: boolean;
    }
  | {
      type: 'boss_spawn';
      bossId: string;
      bossName: string;
      x: number;
      y: number;
      maxHp: number;
      arenaCenterX: number;
      arenaCenterY: number;
      arenaRadius: number;
    }
  | {
      type: 'boss_phase';
      bossId: string;
      phase: 1 | 2;
      x: number;
      y: number;
    }
  | {
      type: 'boss_defeated';
      bossId: string;
      bossName: string;
      x: number;
      y: number;
    }
  | {
      type: 'player_hurt';
      x: number;
      y: number;
      damage: number;
      hpRemaining: number;
      maxHp: number;
      shieldAbsorbed: boolean;
    }
  | {
      type: 'player_death';
      x: number;
      y: number;
      shardsRetained: number;
      securedBlueprintId?: string;
    }
  | {
      type: 'barrel_explode';
      interactableId: string;
      x: number;
      y: number;
      radius: number;
      enemiesHit: number;
    }
  | {
      type: 'wave_start';
      waveIndex: number;
      waveNumber: number;
      title: string;
      elapsedSec: number;
    }
  | {
      type: 'projectile_erased';
      x: number;
      y: number;
      count: number;
      sourceId: string;
    }
  | {
      type: 'callout';
      x: number;
      y: number;
      text: string;
      color: string;
      scale?: number;
    };

export type SimEventListener = (event: SimEvent) => void;

/**
 * Zero-allocation double-buffered event bus connecting headless sim to renderer/audio/UI.
 *
 * - `emit()` appends to the write buffer (and synchronously invokes any `subscribe` listeners).
 * - `drain()` swaps the two internal buffers in O(1) with zero array allocations, optionally
 *   passing each event to a consumer callback, and returns the drained read buffer (valid until
 *   the next `drain()` call).
 */
export class EventBus {
  private writeBuf: SimEvent[] = [];
  private readBuf: SimEvent[] = [];
  private readonly listeners = new Set<SimEventListener>();

  emit(event: SimEvent): void {
    this.writeBuf.push(event);
    if (this.listeners.size > 0) {
      for (const listener of this.listeners) {
        listener(event);
      }
    }
  }

  /**
   * Swaps internal buffers and returns all events emitted since the previous drain.
   * Returned array reference is reused on subsequent drains; do not retain it across frames.
   */
  drain(visitor?: SimEventListener): readonly SimEvent[] {
    const tmp = this.readBuf;
    this.readBuf = this.writeBuf;
    this.writeBuf = tmp;
    this.writeBuf.length = 0;

    if (visitor) {
      const buf = this.readBuf;
      for (let i = 0; i < buf.length; i++) {
        visitor(buf[i]!);
      }
    }
    return this.readBuf;
  }

  /** Subscribes to events immediately upon emit. Returns an unsubscribe function. */
  subscribe(listener: SimEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get pendingCount(): number {
    return this.writeBuf.length;
  }

  clear(): void {
    this.writeBuf.length = 0;
    this.readBuf.length = 0;
  }
}
