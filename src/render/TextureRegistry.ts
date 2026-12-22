import type { EnemyRole } from '@data/schemas';
import { Rectangle, Texture, type TextureSource } from 'pixi.js';
import { ATLAS_FRAMES, LEFT_SPRITE_MAP, type MedievalSpriteKey } from './atlasFrames';

export type SpriteKey =
  // Playable classes
  | 'hero_vanguard'
  | 'hero_arc_smith'
  | 'hero_hex_broker'
  // Equipped visible gear
  | 'gear_arc_cleaver'
  | 'gear_ricochet_repeater'
  | 'gear_aegis_grimoire'
  | 'gear_vortex_lantern'
  // Mount silhouettes
  | 'mount_volt_strider'
  | 'mount_gale_manta'
  // Enemy roles + Boss
  | 'enemy_swarmer'
  | 'enemy_mini_swarmer'
  | 'enemy_charger'
  | 'enemy_sniper'
  | 'enemy_shielder'
  | 'enemy_splitter'
  | 'boss_bailiff'
  // Projectiles
  | 'proj_bolt'
  | 'proj_orbital'
  | 'proj_boomerang'
  | 'proj_drone'
  | 'proj_wave_slash'
  | 'proj_spark'
  | 'proj_enemy_orb'
  // XP gems & Loot
  | 'xp_tier_1'
  | 'xp_tier_2'
  | 'xp_tier_3'
  | 'loot_shard'
  | 'loot_blueprint'
  | 'loot_boss_core'
  | 'loot_health'
  | 'loot_chest'
  // Arena interactables & decoys
  | 'pylon_idle'
  | 'pylon_armed'
  | 'fx_decoy'
  // Shared atlas FX & particles (single-batch ParticleContainer compatible)
  | 'fx_starburst'
  | 'fx_spark'
  | 'fx_debris'
  | 'fx_scorch'
  | 'fx_skid'
  | 'fx_ring'
  | 'fx_smear_slash'
  | 'fx_halftone_dot'
  | 'fx_shadow';

export interface AtlasFrameEntry {
  frame: Rectangle;
  flashFrame?: Rectangle;
  anchor?: { x: number; y: number };
}

/**
 * Abstract sprite registry decoupling gameplay rendering from art source.
 * Supports both the boot-time procedural comic atlas (particles/XP/fallback) and the
 * single packed 2x HiDPI Medieval Undead PNG atlas (`./assets/hexvault_atlas.png`).
 */
export class TextureRegistry {
  private atlasSource: TextureSource | null = null;
  private readonly textures = new Map<SpriteKey, Texture>();
  private readonly flashTextures = new Map<SpriteKey, Texture>();

  private medievalSource: TextureSource | null = null;
  private readonly medievalTextures = new Map<MedievalSpriteKey, Texture>();
  private readonly medievalFlashTextures = new Map<MedievalSpriteKey, Texture>();

  setAtlasSource(source: TextureSource): void {
    this.atlasSource = source;
  }

  getAtlasSource(): TextureSource | null {
    return this.atlasSource;
  }

  register(key: SpriteKey, texture: Texture, flashTexture?: Texture): void {
    this.textures.set(key, texture);
    if (flashTexture) {
      this.flashTextures.set(key, flashTexture);
    }
  }

  /**
   * Registers a batch of frames from a single packed TextureSource (procedural atlas).
   */
  registerAtlas(
    source: TextureSource,
    entries: Partial<Record<SpriteKey, AtlasFrameEntry>>,
  ): void {
    this.atlasSource = source;
    for (const [rawKey, entry] of Object.entries(entries) as [
      SpriteKey,
      AtlasFrameEntry | undefined,
    ][]) {
      if (!entry) continue;
      const defaultAnchor = entry.anchor ?? { x: 0.5, y: 0.5 };
      const tex = new Texture({
        source,
        frame: entry.frame,
        defaultAnchor,
        label: rawKey,
      });
      this.textures.set(rawKey, tex);

      if (entry.flashFrame) {
        const flashTex = new Texture({
          source,
          frame: entry.flashFrame,
          defaultAnchor,
          label: `${rawKey}_flash`,
        });
        this.flashTextures.set(rawKey, flashTex);
      }
    }
  }

  /**
   * Slices all 30 base 2.5D Medieval Undead sprites + 16 paired `#F8F7FF` hit-flash silhouettes
   * from the single packed WebGL2 PNG TextureSource (`./assets/hexvault_atlas.png`).
   */
  registerMedievalAtlas(source: TextureSource): void {
    this.medievalSource = source;
    for (const [key, def] of Object.entries(ATLAS_FRAMES) as [
      MedievalSpriteKey,
      (typeof ATLAS_FRAMES)[MedievalSpriteKey],
    ][]) {
      const defaultAnchor = { x: def.anchorX, y: def.anchorY };
      const tex = new Texture({
        source,
        frame: new Rectangle(def.x, def.y, def.w, def.h),
        defaultAnchor,
        label: `medieval_${key}`,
      });
      this.medievalTextures.set(key, tex);

      if (def.flash) {
        const flashTex = new Texture({
          source,
          frame: new Rectangle(def.flash.x, def.flash.y, def.flash.w, def.flash.h),
          defaultAnchor,
          label: `medieval_${key}_flash`,
        });
        this.medievalFlashTextures.set(key, flashTex);
      }
    }
  }

  hasMedievalAtlas(): boolean {
    return this.medievalSource !== null && this.medievalTextures.size > 0;
  }

  getMedievalAtlasSource(): TextureSource | null {
    return this.medievalSource;
  }

  getMedievalTexture(key: MedievalSpriteKey, facingLeft = false): Texture | null {
    const resolved = facingLeft ? (LEFT_SPRITE_MAP[key] ?? key) : key;
    return this.medievalTextures.get(resolved) ?? this.medievalTextures.get(key) ?? null;
  }

  getMedievalFlashTexture(key: MedievalSpriteKey, facingLeft = false): Texture | null {
    const resolved = facingLeft ? (LEFT_SPRITE_MAP[key] ?? key) : key;
    return (
      this.medievalFlashTextures.get(resolved) ??
      this.medievalTextures.get(resolved) ??
      this.medievalFlashTextures.get(key) ??
      this.medievalTextures.get(key) ??
      null
    );
  }

  isMedievalSpriteKey(key: string): key is MedievalSpriteKey {
    return key in ATLAS_FRAMES;
  }

  getMedievalEnemyKey(role: EnemyRole, defId?: string): MedievalSpriteKey {
    if (defId === 'mini_swarmer') return 'enemy_ghoul';
    switch (role) {
      case 'boss':
        return 'boss_frank_idle';
      case 'charger':
        return 'enemy_charger';
      case 'sniper':
        return 'enemy_vampire';
      case 'shielder':
        return 'enemy_sentinel';
      case 'splitter':
        return 'enemy_plague';
      case 'swarmer':
      default:
        return 'enemy_zombie';
    }
  }

  has(key: SpriteKey): boolean {
    return this.textures.has(key);
  }

  getTexture(key: SpriteKey): Texture {
    return this.textures.get(key) ?? Texture.WHITE;
  }

  /**
   * Returns the paired pure-white (#F8F7FF) comic hit-flash silhouette frame living in the
   * exact same packed atlas for zero-shader, zero-batch-break 45ms impact flashes.
   */
  getFlashTexture(key: SpriteKey): Texture {
    return this.flashTextures.get(key) ?? this.getTexture(key);
  }

  getHeroKey(classId: string): SpriteKey {
    if (classId === 'arc_smith') return 'hero_arc_smith';
    if (classId === 'hex_broker') return 'hero_hex_broker';
    return 'hero_vanguard';
  }

  getGearKey(gearId: string): SpriteKey | null {
    switch (gearId) {
      case 'arc_cleaver':
        return 'gear_arc_cleaver';
      case 'ricochet_repeater':
        return 'gear_ricochet_repeater';
      case 'aegis_grimoire':
      case 'vortex_grimoire':
        return 'gear_aegis_grimoire';
      case 'vortex_lantern':
        return 'gear_vortex_lantern';
      case 'volt_strider':
      case 'bolt_strider':
        return 'mount_volt_strider';
      case 'gale_manta':
        return 'mount_gale_manta';
      default:
        return null;
    }
  }

  getEnemyKey(role: EnemyRole, defId?: string): SpriteKey {
    if (defId === 'mini_swarmer') return 'enemy_mini_swarmer';
    switch (role) {
      case 'boss':
        return 'boss_bailiff';
      case 'charger':
        return 'enemy_charger';
      case 'sniper':
        return 'enemy_sniper';
      case 'shielder':
        return 'enemy_shielder';
      case 'splitter':
        return 'enemy_splitter';
      case 'swarmer':
      default:
        return 'enemy_swarmer';
    }
  }

  destroy(): void {
    for (const tex of this.textures.values()) {
      tex.destroy(false);
    }
    for (const tex of this.flashTextures.values()) {
      tex.destroy(false);
    }
    this.textures.clear();
    this.flashTextures.clear();
    if (this.atlasSource) {
      this.atlasSource.destroy();
      this.atlasSource = null;
    }

    for (const tex of this.medievalTextures.values()) {
      tex.destroy(false);
    }
    for (const tex of this.medievalFlashTextures.values()) {
      tex.destroy(false);
    }
    this.medievalTextures.clear();
    this.medievalFlashTextures.clear();
    // Note: medievalSource is managed by PixiJS Assets cache; release reference cleanly without corrupting cache.
    this.medievalSource = null;
  }
}
