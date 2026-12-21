import { getGearDef } from '@data/index';
import type { ActiveSpellDef } from '@data/schemas';
import type { InputFrame } from '@input/types';
import { getGearCdReduction } from '@sim/meta/HubActions';
import { applyDamageToEnemy, type CombatContext } from '@sim/systems/ProjectileSystem';
import type { ActiveSpellSlotState, PlayerState } from '@sim/types';

const SPELL_BUFFER_SEC = 0.12; // 7 ticks @ 60 Hz

export class ActiveSpellSystem {
  private weaponBuffer = 0;
  private weaponBufHasAim = false;
  private weaponBufAimAngle = 0;

  private offhandBuffer = 0;
  private offhandBufHasAim = false;
  private offhandBufAimAngle = 0;

  private mountBuffer = 0;
  private mountBufHasAim = false;
  private mountBufAimAngle = 0;

  private trampleHitTickTimer = 0;
  private phaseNeedleTimer = 0;
  /** Zero-GC per-tick trample hit cooldown map (enemy slot -> remaining cooldown). */
  private readonly trampleCooldownBySlot = new Float32Array(2000);

  reset(): void {
    this.weaponBuffer = 0;
    this.weaponBufHasAim = false;
    this.weaponBufAimAngle = 0;
    this.offhandBuffer = 0;
    this.offhandBufHasAim = false;
    this.offhandBufAimAngle = 0;
    this.mountBuffer = 0;
    this.mountBufHasAim = false;
    this.mountBufAimAngle = 0;
    this.trampleHitTickTimer = 0;
    this.phaseNeedleTimer = 0;
    this.trampleCooldownBySlot.fill(0);
  }

  /** Initializes all 3 active spell slots from equipped Hub Gear + Hub Forge CDR. */
  syncSpellSlots(player: PlayerState, save: CombatContext['save']): void {
    const configure = (
      slotKey: 'weapon' | 'offhand' | 'mount',
      gearId: string,
      target: ActiveSpellSlotState,
    ) => {
      const gear = getGearDef(gearId);
      const def = gear?.activeSpell;
      if (!def) {
        target.spellId = '';
        target.name = '';
        target.cooldownMax = 1;
        target.cooldownRemaining = 0;
        target.activeDuration = 0;
        target.activeRemaining = 0;
        return;
      }
      const gearCdr = getGearCdReduction(save, gearId);
      const maxCd = Math.max(1.2, def.cooldownSec * (1 - gearCdr) * player.activeCdrMult);
      target.slot = slotKey;
      target.spellId = def.id;
      target.name = def.name;
      target.cooldownMax = maxCd;
      target.cooldownRemaining = Math.min(target.cooldownRemaining, maxCd);
      target.activeDuration = def.durationSec ?? 0;
      target.accentColor = def.accentColor;
    };

    configure('weapon', player.equippedGear.weapon, player.spells.weapon);
    configure('offhand', player.equippedGear.offhand, player.spells.offhand);
    configure('mount', player.equippedGear.mount, player.spells.mount);
    player.mountId = player.equippedGear.mount;
  }

  /** Called on every enemy kill to shave Mount Surge cooldown (-0.12s/kill). */
  onEnemyKillRefund(player: PlayerState): void {
    const mountGear = getGearDef(player.equippedGear.mount);
    const refund = mountGear?.activeSpell?.killCdRefundSec ?? 0.12;
    if (refund > 0 && player.spells.mount.cooldownRemaining > 0 && player.mountActiveTimer <= 0) {
      player.spells.mount.cooldownRemaining = Math.max(
        0,
        player.spells.mount.cooldownRemaining - refund,
      );
    }
  }

  update(ctx: CombatContext, input: InputFrame, dt: number): void {
    const player = ctx.player;
    const autoCast = ctx.save.settings.autoCastActives;

    // 1. Tick spell cooldowns & active timers
    this.tickSlot(player.spells.weapon, dt);
    this.tickSlot(player.spells.offhand, dt);
    this.tickSlot(player.spells.mount, dt);

    // Refresh cooldown max cleanly if player upgraded active_cdr passive
    this.refreshMaxCooldowns(ctx);

    // 2. Input buffers (120ms) preserving explicit touch/manual drag-aim vectors across buffered frames
    const capturedAim = this.extractExplicitAimAngle(player, input);

    if (input.weaponActivePressed) {
      this.weaponBuffer = SPELL_BUFFER_SEC;
      this.weaponBufHasAim = capturedAim !== null;
      if (capturedAim !== null) this.weaponBufAimAngle = capturedAim;
    } else if (this.weaponBuffer > 0) {
      this.weaponBuffer = Math.max(0, this.weaponBuffer - dt);
      if (this.weaponBuffer <= 0) this.weaponBufHasAim = false;
    }

    if (input.offhandActivePressed) {
      this.offhandBuffer = SPELL_BUFFER_SEC;
      this.offhandBufHasAim = capturedAim !== null;
      if (capturedAim !== null) this.offhandBufAimAngle = capturedAim;
    } else if (this.offhandBuffer > 0) {
      this.offhandBuffer = Math.max(0, this.offhandBuffer - dt);
      if (this.offhandBuffer <= 0) this.offhandBufHasAim = false;
    }

    if (input.mountActivePressed) {
      this.mountBuffer = SPELL_BUFFER_SEC;
      this.mountBufHasAim = capturedAim !== null;
      if (capturedAim !== null) this.mountBufAimAngle = capturedAim;
    } else if (this.mountBuffer > 0) {
      this.mountBuffer = Math.max(0, this.mountBuffer - dt);
      if (this.mountBuffer <= 0) this.mountBufHasAim = false;
    }

    // Optional Auto-Cast Assist for chill / one-handed mobile play
    const hasNearbyThreat =
      autoCast && ctx.spatialHash.queryRadius(player.x, player.y, 440, ctx.queryBuf) > 0;

    // 3. Cast Weapon Active
    if ((this.weaponBuffer > 0 || hasNearbyThreat) && player.spells.weapon.cooldownRemaining <= 0) {
      const gear = getGearDef(player.equippedGear.weapon);
      if (gear?.activeSpell) {
        const useAim = this.weaponBuffer > 0 && this.weaponBufHasAim;
        const aimAngle = useAim ? this.weaponBufAimAngle : undefined;
        this.weaponBuffer = 0;
        this.weaponBufHasAim = false;
        this.castSpell(ctx, gear.activeSpell, player.spells.weapon, aimAngle);
      }
    }

    // 4. Cast Offhand Active
    if ((this.offhandBuffer > 0 || hasNearbyThreat) && player.spells.offhand.cooldownRemaining <= 0) {
      const gear = getGearDef(player.equippedGear.offhand);
      if (gear?.activeSpell) {
        const useAim = this.offhandBuffer > 0 && this.offhandBufHasAim;
        const aimAngle = useAim ? this.offhandBufAimAngle : undefined;
        this.offhandBuffer = 0;
        this.offhandBufHasAim = false;
        this.castSpell(ctx, gear.activeSpell, player.spells.offhand, aimAngle);
      }
    }

    // 5. Cast Mount Surge
    if (
      (this.mountBuffer > 0 || (hasNearbyThreat && ctx.pools.enemies.activeCount >= 12)) &&
      player.spells.mount.cooldownRemaining <= 0 &&
      player.mountActiveTimer <= 0
    ) {
      const gear = getGearDef(player.equippedGear.mount);
      if (gear?.activeSpell) {
        const useAim = this.mountBuffer > 0 && this.mountBufHasAim;
        const aimAngle = useAim ? this.mountBufAimAngle : undefined;
        this.mountBuffer = 0;
        this.mountBufHasAim = false;
        this.castSpell(ctx, gear.activeSpell, player.spells.mount, aimAngle);
      }
    }

    // 6. Active Mount Ride Loop (Bowling Trample or Phase Glide)
    if (player.mountActiveTimer > 0) {
      this.updateActiveMount(ctx, dt);
    }
  }

  private tickSlot(slot: ActiveSpellSlotState, dt: number): void {
    if (slot.cooldownRemaining > 0) {
      slot.cooldownRemaining = Math.max(0, slot.cooldownRemaining - dt);
    }
    if (slot.activeRemaining > 0) {
      slot.activeRemaining = Math.max(0, slot.activeRemaining - dt);
    }
  }

  private refreshMaxCooldowns(ctx: CombatContext): void {
    const player = ctx.player;
    const updateOne = (gearId: string, slot: ActiveSpellSlotState) => {
      const gear = getGearDef(gearId);
      const def = gear?.activeSpell;
      if (!def) return;
      const gearCdr = getGearCdReduction(ctx.save, gearId);
      slot.cooldownMax = Math.max(1.2, def.cooldownSec * (1 - gearCdr) * player.activeCdrMult);
    };
    updateOne(player.equippedGear.weapon, player.spells.weapon);
    updateOne(player.equippedGear.offhand, player.spells.offhand);
    updateOne(player.equippedGear.mount, player.spells.mount);
  }

  private computeLiveDamage(ctx: CombatContext, coeff: number): number {
    const p = ctx.player;
    const levelScale = 1 + (p.level - 1) * 0.1;
    return Math.round(32 * coeff * p.damageMult * levelScale);
  }

  private extractExplicitAimAngle(player: PlayerState, input: InputFrame): number | null {
    if (!input.hasManualAim) return null;
    // Touch drag-aim release ALWAYS overrides autoAimLocked for that cast
    if (player.autoAimLocked && input.deviceType !== 'touch') return null;

    if (Math.hypot(input.aimDirX, input.aimDirY) > 0.1) {
      return Math.atan2(input.aimDirY, input.aimDirX);
    }
    const dx = input.aimWorldX - player.x;
    const dy = input.aimWorldY - player.y;
    if (dx * dx + dy * dy > 4) {
      return Math.atan2(dy, dx);
    }
    return null;
  }

  private castSpell(
    ctx: CombatContext,
    def: ActiveSpellDef,
    slotState: ActiveSpellSlotState,
    overrideAimAngle?: number,
  ): void {
    const player = ctx.player;
    slotState.cooldownRemaining = slotState.cooldownMax;
    slotState.activeDuration = def.durationSec ?? 0;
    slotState.activeRemaining = def.durationSec ?? 0;

    const castAngle = overrideAimAngle ?? player.aimAngle;
    const dirX = Math.cos(castAngle);
    const dirY = Math.sin(castAngle);
    const dmg = this.computeLiveDamage(ctx, def.damageCoeff);

    ctx.events.emit({
      type: 'spell_cast',
      slot: def.slotSource,
      spellId: def.id,
      x: player.x,
      y: player.y,
      dirX,
      dirY,
      radius: (def.params.radius ?? 180) * player.areaMult,
    });

    switch (def.behaviorType) {
      case 'cleave_wave':
        this.executeCleaveWave(ctx, def, dmg, castAngle, dirX, dirY);
        break;
      case 'fan_burst':
        this.executeFanBurst(ctx, def, dmg, castAngle);
        break;
      case 'projectile_erase_nova':
        this.executeProjectileEraseNova(ctx, def, dmg);
        break;
      case 'gravity_well':
        this.executeGravityWell(ctx, def, dmg, dirX, dirY);
        break;
      case 'trample_surge':
      case 'phase_glide':
        this.startMountSurge(ctx, def, castAngle, overrideAimAngle !== undefined);
        break;
    }
  }

  private executeCleaveWave(
    ctx: CombatContext,
    def: ActiveSpellDef,
    dmg: number,
    castAngle: number,
    dirX: number,
    dirY: number,
  ): void {
    const player = ctx.player;
    const p = ctx.pools.projectiles.acquire();
    if (!p) return;

    const range = (def.params.range ?? 240) * player.areaMult;
    p.friendly = true;
    p.kind = 'wave_slash';
    p.sourceId = def.id;
    p.x = player.x + dirX * 26;
    p.y = player.y + dirY * 26;
    p.prevX = p.x;
    p.prevY = p.y;
    p.vx = dirX * 420;
    p.vy = dirY * 420;
    p.angle = castAngle;
    p.radius = range * 0.52;
    p.arcRadians = ((def.params.arcDeg ?? 115) * Math.PI) / 180;
    p.damage = Math.round(dmg * 1.45);
    p.isCrit = false;
    p.knockback = def.params.knockback ?? 460;
    p.pierceLeft = 999;
    p.bouncesLeft = 0;
    p.life = 0.24;
    p.maxLife = 0.24;
    p.color = def.accentColor;
    p.accentColor = '#FFE600';
  }

  private executeFanBurst(
    ctx: CombatContext,
    def: ActiveSpellDef,
    dmg: number,
    castAngle: number,
  ): void {
    const player = ctx.player;
    const count = Math.round(def.params.shots ?? def.params.count ?? 8);
    const spreadRad = ((def.params.spreadDeg ?? 48) * Math.PI) / 180;
    const speed = def.params.speed ?? 880;
    const bounces = Math.round(def.params.extraBounces ?? def.params.bounces ?? 3);
    const pierce = Math.round(def.params.pierce ?? 2);
    const kb = def.params.knockback ?? 260;

    for (let i = 0; i < count; i++) {
      const p = ctx.pools.projectiles.acquire();
      if (!p) break;
      const frac = count > 1 ? i / (count - 1) - 0.5 : 0;
      const ang = castAngle + frac * spreadRad;
      p.friendly = true;
      p.kind = 'bolt';
      p.sourceId = def.id;
      p.x = player.x + Math.cos(ang) * 18;
      p.y = player.y + Math.sin(ang) * 18;
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx = Math.cos(ang) * speed;
      p.vy = Math.sin(ang) * speed;
      p.angle = ang;
      p.radius = 8;
      p.damage = Math.round(dmg * 0.85);
      p.isCrit = false;
      p.knockback = kb;
      p.pierceLeft = pierce;
      p.bouncesLeft = bounces;
      p.life = 0.9;
      p.maxLife = 0.9;
      p.color = def.accentColor;
      p.accentColor = '#FFE600';
    }
  }

  private executeProjectileEraseNova(ctx: CombatContext, def: ActiveSpellDef, dmg: number): void {
    const player = ctx.player;
    const radius = (def.params.radius ?? 185) * player.areaMult;
    const radiusSq = radius * radius;
    const markSec = def.params.markDurationSec ?? def.params.markSec ?? 4.0;
    const pushForce = def.params.pushForce ?? 480;

    // 1. Vaporize all hostile projectiles inside nova radius!
    const projPool = ctx.pools.projectiles;
    const projs = projPool.items;
    const activeProjs = projPool.activeIndices;
    let erasedCount = 0;

    for (let k = projPool.activeCount - 1; k >= 0; k--) {
      const slot = activeProjs[k]!;
      const p = projs[slot]!;
      if (p.friendly) continue;
      const dx = p.x - player.x;
      const dy = p.y - player.y;
      if (dx * dx + dy * dy <= radiusSq) {
        erasedCount++;
        projPool.releaseSlot(slot);
      }
    }

    if (erasedCount > 0) {
      ctx.events.emit({
        type: 'projectile_erased',
        x: player.x,
        y: player.y,
        count: erasedCount,
        sourceId: def.id,
      });
      ctx.events.emit({
        type: 'callout',
        x: player.x,
        y: player.y - 42,
        text: `ERASED ×${erasedCount}!`,
        color: '#00F0FF',
        scale: 1.15,
      });
    }

    // 2. Blast enemies outward + apply Marked (+25% dmg taken)
    const count = ctx.spatialHash.queryRadius(player.x, player.y, radius + 30, ctx.queryBuf);
    const enemies = ctx.pools.enemies.items;
    for (let i = 0; i < count; i++) {
      const e = enemies[ctx.queryBuf[i]!]!;
      if (!e.active || e.hp <= 0) continue;
      const dx = e.x - player.x;
      const dy = e.y - player.y;
      const hitR = radius + e.radius;
      if (dx * dx + dy * dy <= hitR * hitR) {
        applyDamageToEnemy(ctx, e, Math.round(dmg * 1.1), def.id, {
          bypassShield: true,
          knockback: pushForce,
          kbFromX: player.x,
          kbFromY: player.y,
          applyMarkSec: markSec,
          heavyHitstop: true,
        });
      }
    }

    // Also arm Explosive Pylons in range!
    for (let j = 0; j < ctx.interactables.length; j++) {
      const inter = ctx.interactables[j]!;
      if (inter.kind !== 'EXPLOSIVE_PYLON' || !inter.active || inter.armedTimer > 0) continue;
      const dx = inter.x - player.x;
      const dy = inter.y - player.y;
      if (dx * dx + dy * dy <= radiusSq) {
        ctx.onPylonDamaged(inter, 99);
      }
    }
  }

  private executeGravityWell(
    ctx: CombatContext,
    def: ActiveSpellDef,
    dmg: number,
    dirX: number,
    dirY: number,
  ): void {
    const player = ctx.player;
    const h = ctx.pools.hazards.acquire();
    if (!h) return;

    const castDist = def.params.throwDist ?? def.params.castRange ?? 175;
    const inset = ctx.map.perimeterInset + 60;
    const tx = Math.max(inset, Math.min(ctx.map.width - inset, player.x + dirX * castDist));
    const ty = Math.max(inset, Math.min(ctx.map.height - inset, player.y + dirY * castDist));

    h.friendly = true;
    h.kind = 'gravity_well';
    h.sourceId = def.id;
    h.x = tx;
    h.y = ty;
    h.radius = (def.params.radius ?? 175) * player.areaMult;
    h.damagePerSec = Math.round(dmg * 0.95);
    h.slowPct = def.params.slowPct ?? 0.35;
    h.pullStrength = def.params.pullStrength ?? 340;
    h.life = def.durationSec ?? 2.6;
    h.maxLife = h.life;
    h.tickTimer = 0.05;
    h.color = def.accentColor;
  }

  private startMountSurge(
    ctx: CombatContext,
    def: ActiveSpellDef,
    castAngle: number,
    hasExplicitAim: boolean,
  ): void {
    const player = ctx.player;
    const dur = def.durationSec ?? 3.5;
    player.mountDuration = dur;
    player.mountActiveTimer = dur;
    player.mountId = player.equippedGear.mount;
    player.isVaulting = true;
    this.trampleCooldownBySlot.fill(0);
    this.phaseNeedleTimer = 0.08;

    // If Mount button was drag-aimed on mobile (or aimed cast), snap facing & launch impulse along dragged vector!
    if (hasExplicitAim) {
      player.facingAngle = castAngle;
      player.aimAngle = castAngle;
      const launchSpeed = player.moveSpeed * (def.behaviorType === 'phase_glide' ? 1.65 : 1.6);
      player.vx = Math.cos(castAngle) * launchSpeed;
      player.vy = Math.sin(castAngle) * launchSpeed;
    }

    ctx.events.emit({
      type: 'callout',
      x: player.x,
      y: player.y - 40,
      text: def.behaviorType === 'phase_glide' ? 'PHASE GLIDE!' : 'MOUNT SURGE!',
      color: '#FFE600',
      scale: 1.15,
    });
  }

  private updateActiveMount(ctx: CombatContext, dt: number): void {
    const player = ctx.player;
    player.mountActiveTimer -= dt;
    player.isVaulting = true;

    const isPhaseGlide = player.mountId === 'gale_manta';

    // Decay per-slot trample cooldowns sparsely
    this.trampleHitTickTimer -= dt;
    if (this.trampleHitTickTimer <= 0) {
      this.trampleHitTickTimer = 0.05;
      const activeEnemies = ctx.pools.enemies.activeIndices;
      for (let k = 0; k < ctx.pools.enemies.activeCount; k++) {
        const slot = activeEnemies[k]!;
        if (this.trampleCooldownBySlot[slot]! > 0) {
          this.trampleCooldownBySlot[slot] = Math.max(0, this.trampleCooldownBySlot[slot]! - 0.05);
        }
      }
    }

    if (isPhaseGlide) {
      // Gale Manta: phases cleanly through hordes (brief i-frame protection) & fires trailing needles
      player.invulnTimer = Math.max(player.invulnTimer, 0.08);
      this.phaseNeedleTimer -= dt;
      if (this.phaseNeedleTimer <= 0) {
        this.phaseNeedleTimer = 0.2;
        this.firePhaseNeedles(ctx);
      }
    } else {
      // Volt Strider: Bowling-ball contact trample + chain collision splash!
      const liveDmg = this.computeLiveDamage(ctx, 1.35);
      const hitRange = player.visualRadius + 24;
      const count = ctx.spatialHash.queryRadius(player.x, player.y, hitRange + 28, ctx.queryBuf);
      const enemies = ctx.pools.enemies.items;

      for (let i = 0; i < count; i++) {
        const slot = ctx.queryBuf[i]!;
        if (this.trampleCooldownBySlot[slot]! > 0) continue;
        const e = enemies[slot]!;
        if (!e.active || e.hp <= 0) continue;

        const dx = e.x - player.x;
        const dy = e.y - player.y;
        const minR = hitRange + e.radius;
        if (dx * dx + dy * dy <= minR * minR) {
          this.trampleCooldownBySlot[slot] = 0.28;
          applyDamageToEnemy(ctx, e, liveDmg, 'volt_strider', {
            bypassShield: true,
            knockback: 580,
            kbFromX: player.x,
            kbFromY: player.y,
            heavyHitstop: e.isElite,
          });
        }
      }

      // Ramming Explosive Pylons on Mount arms them immediately!
      for (let j = 0; j < ctx.interactables.length; j++) {
        const inter = ctx.interactables[j]!;
        if (inter.kind !== 'EXPLOSIVE_PYLON' || !inter.active || inter.armedTimer > 0) continue;
        const dx = inter.x - player.x;
        const dy = inter.y - player.y;
        const r = player.visualRadius + inter.radius + 18;
        if (dx * dx + dy * dy <= r * r) {
          ctx.onPylonDamaged(inter, 99);
        }
      }
    }

    // Dramatic Mount Dismount Slam / Updraft Burst!
    if (player.mountActiveTimer <= 0) {
      player.mountActiveTimer = 0;
      player.isVaulting = false;
      this.executeMountFinishSlam(ctx, isPhaseGlide);
    }
  }

  private firePhaseNeedles(ctx: CombatContext): void {
    const player = ctx.player;
    const dmg = this.computeLiveDamage(ctx, 0.65);
    const count = 2;
    for (let i = 0; i < count; i++) {
      const p = ctx.pools.projectiles.acquire();
      if (!p) break;
      const offset = i === 0 ? -0.25 : 0.25;
      const ang = player.aimAngle + offset;
      p.friendly = true;
      p.kind = 'bolt';
      p.sourceId = 'gale_manta';
      p.x = player.x;
      p.y = player.y;
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx = Math.cos(ang) * 760;
      p.vy = Math.sin(ang) * 760;
      p.angle = ang;
      p.radius = 7;
      p.damage = dmg;
      p.knockback = 120;
      p.pierceLeft = 2;
      p.bouncesLeft = 0;
      p.life = 0.65;
      p.maxLife = 0.65;
      p.color = '#00F5A0';
      p.accentColor = '#00F0FF';
    }
  }

  private executeMountFinishSlam(ctx: CombatContext, isPhaseGlide: boolean): void {
    const player = ctx.player;
    const radius = (isPhaseGlide ? 165 : 195) * player.areaMult;
    const dmg = this.computeLiveDamage(ctx, isPhaseGlide ? 1.4 : 1.9);

    const count = ctx.spatialHash.queryRadius(player.x, player.y, radius + 30, ctx.queryBuf);
    const enemies = ctx.pools.enemies.items;
    for (let i = 0; i < count; i++) {
      const e = enemies[ctx.queryBuf[i]!]!;
      if (!e.active || e.hp <= 0) continue;
      const dx = e.x - player.x;
      const dy = e.y - player.y;
      const r = radius + e.radius;
      if (dx * dx + dy * dy <= r * r) {
        applyDamageToEnemy(ctx, e, dmg, player.mountId, {
          bypassShield: true,
          knockback: 540,
          kbFromX: player.x,
          kbFromY: player.y,
          heavyHitstop: true,
        });
      }
    }

    ctx.events.emit({
      type: 'spell_cast',
      slot: 'mount',
      spellId: isPhaseGlide ? 'gale_updraft_burst' : 'volt_skid_slam',
      x: player.x,
      y: player.y,
      dirX: Math.cos(player.facingAngle),
      dirY: Math.sin(player.facingAngle),
      radius,
    });
  }
}
