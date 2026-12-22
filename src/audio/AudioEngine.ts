import type { SimEvent } from '@engine/EventBus';
import { createDefaultSettings, type VisualSettings } from '@sim/meta/SaveSchema';
import {
  XP_PENTATONIC_HZ,
  playAcid,
  playBarrelBoom,
  playBolt,
  playBossHorn,
  playChain,
  playCleave,
  playDashWhoosh,
  playExtractSuccess,
  playFodderHitPop,
  playGrazeSpark,
  playLevelUpFanfare,
  playLootDrop,
  playMountSurge,
  playPlayerHurt,
  playPortalOpen,
  playProjectileEraseNova,
  playRicochet,
  playShrineTrigger,
  playXpChime,
} from './SynthPatches';
import { VoiceLimiter } from './VoiceLimiter';

export type AudioBusName = 'critical' | 'rewards' | 'combat' | 'music';

/** -8 dB linear gain ratio for combat sidechain ducking when critical alerts fire. */
const SIDECHAIN_DUCK_GAIN = Math.pow(10, -8 / 20); // ~0.3981
const XP_MAX_PIPS_PER_SEC = 14;
const XP_MIN_INTERVAL_MS = 1000 / XP_MAX_PIPS_PER_SEC;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Procedural Web Audio engine with 4 gain buses (`critical`, `rewards`, `combat`, `music`),
 * master `DynamicsCompressorNode` limiter, -8 dB combat sidechain ducking on critical events,
 * voice-limiting (3/SFX, 50ms retrigger, 16 global), and automatic gesture unlock.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private criticalBus: GainNode | null = null;
  private rewardsBus: GainNode | null = null;
  private combatBus: GainNode | null = null;
  private combatDuckGain: GainNode | null = null;
  private musicBus: GainNode | null = null;

  private readonly limiter = new VoiceLimiter(3, 50, 16);
  private settings: VisualSettings = createDefaultSettings();

  private unlockListenersBound = false;
  private lastXpChimeMs = -Infinity;
  private xpLadderStep = 0;

  constructor(initialSettings?: VisualSettings) {
    if (initialSettings) {
      this.settings = { ...initialSettings };
    }
    this.bindGestureUnlock();
  }

  public isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  public getBusGain(bus: AudioBusName): GainNode | null {
    switch (bus) {
      case 'critical':
        return this.criticalBus;
      case 'rewards':
        return this.rewardsBus;
      case 'combat':
        return this.combatBus;
      case 'music':
        return this.musicBus;
    }
  }

  public async unlock(): Promise<void> {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxCtor) return;
      this.initGraph(new AudioCtxCtor());
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Browser may still require direct gesture; retry on next event
      }
    }
    if (this.ctx && this.ctx.state === 'running') {
      this.unbindGestureUnlock();
    }
  }

  public applySettings(settings: VisualSettings): void {
    this.settings = { ...settings };
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicBus) return;

    const t = this.ctx.currentTime;
    const masterLevel = settings.muted ? 0 : Math.max(0, Math.min(1, settings.masterVolume));
    const sfxLevel = Math.max(0, Math.min(1, settings.sfxVolume));

    this.masterGain.gain.setTargetAtTime(masterLevel, t, 0.015);
    this.sfxGain.gain.setTargetAtTime(sfxLevel, t, 0.015);
    this.musicBus.gain.setTargetAtTime(0.55, t, 0.02);
  }

  public handleEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) return;
    if (this.settings.muted || this.settings.masterVolume <= 0.001) return;
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (!this.criticalBus || !this.rewardsBus || !this.combatBus) return;

    const now = nowMs();

    for (let i = 0; i < events.length; i++) {
      this.dispatchEvent(events[i]!, now);
    }
  }

  public dispose(): void {
    this.unbindGestureUnlock();
    this.limiter.reset();
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.sfxGain = null;
      this.compressor = null;
      this.criticalBus = null;
      this.rewardsBus = null;
      this.combatBus = null;
      this.combatDuckGain = null;
      this.musicBus = null;
      void ctx.close().catch(() => {});
    }
  }

  public destroy(): void {
    this.dispose();
  }

  private initGraph(ctx: AudioContext): void {
    this.ctx = ctx;

    // Master DynamicsCompressorNode limiter
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-10, ctx.currentTime);
    comp.knee.setValueAtTime(12, ctx.currentTime);
    comp.ratio.setValueAtTime(12, ctx.currentTime);
    comp.attack.setValueAtTime(0.003, ctx.currentTime);
    comp.release.setValueAtTime(0.12, ctx.currentTime);
    comp.connect(ctx.destination);
    this.compressor = comp;

    const masterGain = ctx.createGain();
    masterGain.connect(comp);
    this.masterGain = masterGain;

    const sfxGain = ctx.createGain();
    sfxGain.connect(masterGain);
    this.sfxGain = sfxGain;

    // 4 dedicated buses
    const criticalBus = ctx.createGain();
    criticalBus.gain.setValueAtTime(1.0, ctx.currentTime);
    criticalBus.connect(sfxGain);
    this.criticalBus = criticalBus;

    const rewardsBus = ctx.createGain();
    rewardsBus.gain.setValueAtTime(0.9, ctx.currentTime);
    rewardsBus.connect(sfxGain);
    this.rewardsBus = rewardsBus;

    const combatDuckGain = ctx.createGain();
    combatDuckGain.gain.setValueAtTime(1.0, ctx.currentTime);
    combatDuckGain.connect(sfxGain);
    this.combatDuckGain = combatDuckGain;

    const combatBus = ctx.createGain();
    combatBus.gain.setValueAtTime(0.82, ctx.currentTime);
    combatBus.connect(combatDuckGain);
    this.combatBus = combatBus;

    const musicBus = ctx.createGain();
    musicBus.gain.setValueAtTime(0.55, ctx.currentTime);
    musicBus.connect(masterGain);
    this.musicBus = musicBus;

    this.applySettings(this.settings);
  }

  /** Ducks the `combat` bus by -8 dB whenever a `critical` alert fires. */
  private triggerSidechainDuck(holdSec = 0.22, releaseSec = 0.28): void {
    if (!this.ctx || !this.combatDuckGain) return;
    const t = this.ctx.currentTime;
    const g = this.combatDuckGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(SIDECHAIN_DUCK_GAIN, t + 0.015);
    g.setValueAtTime(SIDECHAIN_DUCK_GAIN, t + 0.015 + holdSec);
    g.linearRampToValueAtTime(1.0, t + 0.015 + holdSec + releaseSec);
  }

  private dispatchEvent(ev: SimEvent, now: number): void {
    const ctx = this.ctx!;
    const critical = this.criticalBus!;
    const rewards = this.rewardsBus!;
    const combat = this.combatBus!;

    switch (ev.type) {
      case 'hit': {
        const key = ev.isCrit ? 'hit_crit' : 'hit_fodder';
        if (this.limiter.tryAcquire(key, 65, now, { priority: 'low' })) {
          playFodderHitPop(ctx, combat, ev.isCrit);
        }
        break;
      }

      case 'crit': {
        if (this.limiter.tryAcquire('hit_crit', 80, now, { priority: 'low', minRetriggerMs: 65 })) {
          playFodderHitPop(ctx, combat, true);
        }
        break;
      }

      case 'kill': {
        if (ev.isBoss) {
          if (this.limiter.tryAcquire('boss_kill', 450, now, { priority: 'high' })) {
            this.triggerSidechainDuck(0.35, 0.4);
            playBarrelBoom(ctx, critical);
          }
        } else if (ev.isElite) {
          if (this.limiter.tryAcquire('elite_kill', 260, now, { priority: 'normal' })) {
            playBarrelBoom(ctx, combat);
          }
        }
        break;
      }

      case 'dash': {
        if (this.limiter.tryAcquire('dash', 170, now, { priority: 'normal', minRetriggerMs: 70 })) {
          playDashWhoosh(ctx, combat);
        }
        break;
      }

      case 'graze': {
        if (this.limiter.tryAcquire('graze', 160, now, { priority: 'high', minRetriggerMs: 75 })) {
          playGrazeSpark(ctx, rewards);
        }
        break;
      }

      case 'weapon_fire': {
        switch (ev.weaponId) {
          case 'arc_cleaver':
            if (this.limiter.tryAcquire('w_cleave', 140, now, { priority: 'low' })) {
              playCleave(ctx, combat, false);
            }
            break;
          case 'silver_warbow':
            if (this.limiter.tryAcquire('w_bow', 85, now, { priority: 'low' })) {
              playBolt(ctx, combat);
            }
            break;
          case 'phantom_needles':
            if (this.limiter.tryAcquire('w_needles', 80, now, { priority: 'low' })) {
              playRicochet(ctx, combat, false);
            }
            break;
          case 'transfixion':
            if (this.limiter.tryAcquire('w_transfix', 110, now, { priority: 'low' })) {
              playChain(ctx, combat);
            }
            break;
          case 'ricochet_repeater':
            if (this.limiter.tryAcquire('w_bolt', 95, now, { priority: 'low' })) {
              if (ev.evolved) {
                playRicochet(ctx, combat, false);
              } else {
                playBolt(ctx, combat);
              }
            }
            break;
          case 'saw_orbitals':
            if (this.limiter.tryAcquire('w_orbital', 120, now, { priority: 'low', minRetriggerMs: 140 })) {
              playRicochet(ctx, combat, false);
            }
            break;
          case 'arc_chain_coil':
            if (this.limiter.tryAcquire('w_chain', 130, now, { priority: 'low' })) {
              playChain(ctx, combat);
            }
            break;
          case 'acid_ink_pool':
            if (this.limiter.tryAcquire('w_acid', 160, now, { priority: 'low', minRetriggerMs: 120 })) {
              playAcid(ctx, combat);
            }
            break;
          default:
            if (this.limiter.tryAcquire('w_generic', 100, now, { priority: 'low' })) {
              playBolt(ctx, combat);
            }
            break;
        }
        break;
      }

      case 'spell_cast': {
        if (!this.limiter.tryAcquire(`spell_${ev.spellId}`, 260, now, { priority: 'normal' })) {
          break;
        }
        switch (ev.spellId) {
          case 'cleave_wave':
          case 'flash_cleave':
            playCleave(ctx, combat, true);
            break;
          case 'fan_burst':
          case 'fan_the_hammer':
          case 'piercing_volley':
            playRicochet(ctx, combat, true);
            break;
          case 'projectile_erase_nova':
          case 'aegis_nova':
            playProjectileEraseNova(ctx, combat, false);
            break;
          case 'gravity_well':
          case 'ink_singularity':
            playProjectileEraseNova(ctx, combat, true);
            break;
          case 'trample_surge':
          case 'trample_overdrive':
          case 'phase_glide':
            playMountSurge(ctx, combat);
            break;
          case 'static_trail':
          case 'decoy_burst':
            playChain(ctx, combat);
            break;
          default:
            playCleave(ctx, combat, true);
            break;
        }
        break;
      }

      case 'projectile_erased': {
        if (this.limiter.tryAcquire('proj_erase', 240, now, { priority: 'normal', minRetriggerMs: 140 })) {
          playProjectileEraseNova(ctx, combat, false);
        }
        break;
      }

      case 'xp_pickup': {
        // Strictly rate-limited to 14 pips/sec (~71.4ms spacing)
        if (now - this.lastXpChimeMs < XP_MIN_INTERVAL_MS) {
          break;
        }
        if (now - this.lastXpChimeMs > 650) {
          this.xpLadderStep = 0;
        } else {
          this.xpLadderStep = Math.min(XP_PENTATONIC_HZ.length - 1, this.xpLadderStep + 1);
        }
        const step = ev.comboStep > 0 ? Math.max(this.xpLadderStep, ev.comboStep % XP_PENTATONIC_HZ.length) : this.xpLadderStep;
        if (this.limiter.tryAcquire('xp_chime', 110, now, { priority: 'low', minRetriggerMs: XP_MIN_INTERVAL_MS })) {
          this.lastXpChimeMs = now;
          playXpChime(ctx, rewards, step, ev.tier);
        }
        break;
      }

      case 'level_up': {
        if (this.limiter.tryAcquire('level_up', 480, now, { priority: 'high', minRetriggerMs: 120 })) {
          playLevelUpFanfare(ctx, rewards, false);
        }
        break;
      }

      case 'evolution': {
        if (this.limiter.tryAcquire('evolution', 680, now, { priority: 'high', minRetriggerMs: 120 })) {
          this.triggerSidechainDuck(0.32, 0.35);
          playLevelUpFanfare(ctx, rewards, true);
        }
        break;
      }

      case 'loot_drop': {
        const rare = ev.kind === 'blueprint' || ev.kind === 'boss_core' || ev.kind === 'chest';
        if (this.limiter.tryAcquire(rare ? 'loot_rare' : 'loot_shard', 140, now, { priority: rare ? 'high' : 'low' })) {
          playLootDrop(ctx, rewards, rare);
        }
        break;
      }

      case 'barrel_explode': {
        if (this.limiter.tryAcquire('barrel_boom', 380, now, { priority: 'normal', minRetriggerMs: 65 })) {
          playBarrelBoom(ctx, combat);
        }
        break;
      }

      case 'boss_spawn': {
        if (this.limiter.tryAcquire('boss_horn', 780, now, { priority: 'high', minRetriggerMs: 250 })) {
          this.triggerSidechainDuck(0.45, 0.4);
          playBossHorn(ctx, critical, false);
        }
        break;
      }

      case 'boss_phase': {
        if (this.limiter.tryAcquire('boss_horn', 780, now, { priority: 'high', minRetriggerMs: 250 })) {
          this.triggerSidechainDuck(0.45, 0.4);
          playBossHorn(ctx, critical, ev.phase === 2);
        }
        break;
      }

      case 'boss_defeated': {
        if (this.limiter.tryAcquire('boss_defeated', 700, now, { priority: 'high' })) {
          this.triggerSidechainDuck(0.4, 0.4);
          playExtractSuccess(ctx, rewards);
        }
        break;
      }

      case 'portal_open': {
        if (this.limiter.tryAcquire('portal_open', 560, now, { priority: 'high' })) {
          this.triggerSidechainDuck(0.25, 0.3);
          playPortalOpen(ctx, critical);
        }
        break;
      }

      case 'shrine_trigger': {
        if (this.limiter.tryAcquire('shrine', 420, now, { priority: 'high' })) {
          this.triggerSidechainDuck(0.22, 0.25);
          playShrineTrigger(ctx, critical);
        }
        break;
      }

      case 'extract_success': {
        if (this.limiter.tryAcquire('extract_success', 750, now, { priority: 'high' })) {
          this.triggerSidechainDuck(0.3, 0.35);
          playExtractSuccess(ctx, rewards);
        }
        break;
      }

      case 'player_hurt': {
        if (this.limiter.tryAcquire('player_hurt', 220, now, { priority: 'high', minRetriggerMs: 80 })) {
          this.triggerSidechainDuck(0.2, 0.26);
          playPlayerHurt(ctx, critical, ev.shieldAbsorbed, false);
        }
        break;
      }

      case 'player_death': {
        if (this.limiter.tryAcquire('player_death', 550, now, { priority: 'high' })) {
          this.triggerSidechainDuck(0.45, 0.4);
          playPlayerHurt(ctx, critical, false, true);
        }
        break;
      }

      case 'wave_start':
      case 'callout':
        break;
    }
  }

  private readonly handleUserGesture = (): void => {
    void this.unlock();
  };

  private bindGestureUnlock(): void {
    if (this.unlockListenersBound || typeof window === 'undefined') return;
    this.unlockListenersBound = true;
    window.addEventListener('pointerdown', this.handleUserGesture, { passive: true, capture: true });
    window.addEventListener('keydown', this.handleUserGesture, { passive: true, capture: true });
    window.addEventListener('touchstart', this.handleUserGesture, { passive: true, capture: true });
  }

  private unbindGestureUnlock(): void {
    if (!this.unlockListenersBound || typeof window === 'undefined') return;
    this.unlockListenersBound = false;
    window.removeEventListener('pointerdown', this.handleUserGesture, true);
    window.removeEventListener('keydown', this.handleUserGesture, true);
    window.removeEventListener('touchstart', this.handleUserGesture, true);
  }
}
