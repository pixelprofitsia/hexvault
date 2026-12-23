import type { FormationDef, WaveDef } from '@data/schemas';

/**
 * Ashwood Citadel — 10-Minute Authentic Halls-of-Torment Undead Wave Script (`v0.7.0-3d`).
 * Deliberate, readable undead speeds ramping into massive screen-filling 500-mob hordes:
 * - 0:00–1:30  W0: Haunted Outskirts (Calm sparse opening, cap 32, Rot Zombies + Crypt Ghouls)
 * - 1:30–3:00  W1: Crypt Awakening (Steady ramp, cap 85, + Undead Knights & Vampires, Mid-Boss #1 @ 3:00)
 * - 3:00–5:00  W2: Swarming Catacombs (Dense HoT tide, cap 160, all 5 roles, Early Extraction @ 5:00)
 * - 5:00–6:30  W3: Blood Moon Tide (Heavy hordes, cap 260, Mid-Boss #2 @ 6:30)
 * - 6:30–8:30  W4: Relentless Legion (Massive swarms, cap 380)
 * - 8:30–10:00 W5: The Final Horde (Peak 500-mob Halls-of-Torment onslaught!)
 * - 10:00–12:00 W6: LORD FRANKENSTEIN AWAKES (18,000 HP 2-Phase Lord Boss + add pressure)
 */
export const LEVEL1_WAVES: readonly WaveDef[] = [
  {
    index: 0,
    title: 'Haunted Outskirts',
    startSec: 0,
    endSec: 90,
    spawnIntervalSec: 1.15,
    maxConcurrent: 32,
    weights: [
      { enemyId: 'swarmer', weight: 85 },
      { enemyId: 'mini_swarmer', weight: 15 },
    ],
  },
  {
    index: 1,
    title: 'Crypt Awakening',
    startSec: 90,
    endSec: 180,
    spawnIntervalSec: 0.68,
    maxConcurrent: 85,
    weights: [
      { enemyId: 'swarmer', weight: 50 },
      { enemyId: 'mini_swarmer', weight: 16 },
      { enemyId: 'charger', weight: 18 },
      { enemyId: 'sniper', weight: 16 },
    ],
    eliteSpawns: [
      {
        atSec: 180,
        enemyId: 'shielder',
        name: 'Lord Crypt Warden',
        hpMult: 16,
        dmgMult: 1.4,
        guaranteedBlueprint: true,
      },
    ],
  },
  {
    index: 2,
    title: 'Swarming Catacombs',
    startSec: 180,
    endSec: 300,
    spawnIntervalSec: 0.48,
    maxConcurrent: 160,
    weights: [
      { enemyId: 'swarmer', weight: 46 },
      { enemyId: 'charger', weight: 15 },
      { enemyId: 'sniper', weight: 14 },
      { enemyId: 'shielder', weight: 13 },
      { enemyId: 'splitter', weight: 12 },
    ],
    opensEarlyExtractionAtSec: 300,
  },
  {
    index: 3,
    title: 'Blood Moon Tide',
    startSec: 300,
    endSec: 390,
    spawnIntervalSec: 0.36,
    maxConcurrent: 260,
    weights: [
      { enemyId: 'swarmer', weight: 42 },
      { enemyId: 'charger', weight: 16 },
      { enemyId: 'sniper', weight: 16 },
      { enemyId: 'shielder', weight: 12 },
      { enemyId: 'splitter', weight: 14 },
    ],
    eliteSpawns: [
      {
        atSec: 390,
        enemyId: 'sniper',
        name: 'Dread Vampire Baron',
        hpMult: 22,
        dmgMult: 1.5,
        guaranteedBlueprint: true,
      },
    ],
  },
  {
    index: 4,
    title: 'Relentless Legion',
    startSec: 390,
    endSec: 510,
    spawnIntervalSec: 0.26,
    maxConcurrent: 380,
    weights: [
      { enemyId: 'swarmer', weight: 40 },
      { enemyId: 'charger', weight: 17 },
      { enemyId: 'sniper', weight: 15 },
      { enemyId: 'shielder', weight: 13 },
      { enemyId: 'splitter', weight: 15 },
    ],
  },
  {
    index: 5,
    title: 'The Final Horde',
    startSec: 510,
    endSec: 600,
    spawnIntervalSec: 0.2,
    maxConcurrent: 500,
    weights: [
      { enemyId: 'swarmer', weight: 38 },
      { enemyId: 'charger', weight: 18 },
      { enemyId: 'sniper', weight: 15 },
      { enemyId: 'shielder', weight: 14 },
      { enemyId: 'splitter', weight: 15 },
    ],
  },
  {
    index: 6,
    title: 'LORD FRANKENSTEIN AWAKES',
    startSec: 600,
    endSec: 720,
    spawnIntervalSec: 2.2,
    maxConcurrent: 55,
    weights: [
      { enemyId: 'swarmer', weight: 72 },
      { enemyId: 'splitter', weight: 28 },
    ],
    spawnsBossId: 'bailiff_of_clocks',
  },
];

/**
 * 5 Choreographed Halls-of-Torment Undead Formations with clear 1.15s telegraphs.
 */
export const LEVEL1_FORMATIONS: readonly FormationDef[] = [
  {
    id: 'fmt_undead_march',
    kind: 'stampede',
    triggerSec: 120,
    warningSec: 1.15,
    calloutText: 'UNDEAD MARCH!',
    enemies: [
      { enemyId: 'swarmer', count: 30 },
      { enemyId: 'charger', count: 6 },
    ],
    params: {
      spawnOffsetDist: 520,
      corridorWidth: 300,
      rushSpeedBonus: 1.22,
    },
  },
  {
    id: 'fmt_closing_skeleton_ring',
    kind: 'closing_ring',
    triggerSec: 240,
    warningSec: 1.15,
    calloutText: 'CLOSING SKELETON RING!',
    enemies: [
      { enemyId: 'swarmer', count: 44 },
      { enemyId: 'shielder', count: 8 },
    ],
    params: {
      ringRadius: 440,
    },
  },
  {
    id: 'fmt_crypt_pincer',
    kind: 'ambush_pincer',
    triggerSec: 345,
    warningSec: 1.15,
    calloutText: 'CRYPT PINCER!',
    enemies: [
      { enemyId: 'swarmer', count: 40 },
      { enemyId: 'charger', count: 8 },
      { enemyId: 'splitter', count: 8 },
    ],
    params: {
      leadDistance: 330,
      flankSpread: 260,
    },
  },
  {
    id: 'fmt_grand_encirclement',
    kind: 'closing_ring',
    triggerSec: 450,
    warningSec: 1.15,
    calloutText: 'GRAND ENCIRCLEMENT!',
    enemies: [
      { enemyId: 'swarmer', count: 52 },
      { enemyId: 'charger', count: 8 },
      { enemyId: 'shielder', count: 6 },
      { enemyId: 'splitter', count: 6 },
    ],
    params: {
      ringRadius: 465,
    },
  },
  {
    id: 'fmt_death_march',
    kind: 'stampede',
    triggerSec: 555,
    warningSec: 1.15,
    calloutText: 'DEATH MARCH!',
    enemies: [
      { enemyId: 'swarmer', count: 60 },
      { enemyId: 'charger', count: 12 },
      { enemyId: 'shielder', count: 6 },
      { enemyId: 'splitter', count: 6 },
    ],
    params: {
      spawnOffsetDist: 560,
      corridorWidth: 340,
      rushSpeedBonus: 1.28,
    },
  },
];

/**
 * Biome 2: Brimstone Sanctum — 10-Minute Ground-Only Demon Horde Wave Script.
 * Escalates smoothly from Small Imps & Fire Cultists -> Big Hell-Brutes & Abyssal Warlocks
 * -> Huge Abyssal Pit Juggernauts -> 500-Demon Burning Legion -> Arch-Demon MALAKOR @ 10:00!
 */
export const LEVEL2_WAVES: readonly WaveDef[] = [
  {
    index: 0,
    title: 'Brimstone Approach',
    startSec: 0,
    endSec: 90,
    spawnIntervalSec: 1.05,
    maxConcurrent: 36,
    weights: [
      { enemyId: 'demon_imp', weight: 76 },
      { enemyId: 'demon_cultist', weight: 24 },
    ],
  },
  {
    index: 1,
    title: 'Hellgate Breach',
    startSec: 90,
    endSec: 180,
    spawnIntervalSec: 0.64,
    maxConcurrent: 90,
    weights: [
      { enemyId: 'demon_imp', weight: 46 },
      { enemyId: 'demon_cultist', weight: 22 },
      { enemyId: 'demon_brute', weight: 20 },
      { enemyId: 'demon_warlock', weight: 12 },
    ],
    eliteSpawns: [
      {
        atSec: 180,
        enemyId: 'demon_brute',
        name: 'Hell-Brute Executioner',
        hpMult: 15,
        dmgMult: 1.4,
        guaranteedBlueprint: true,
      },
    ],
  },
  {
    index: 2,
    title: 'Cultist Pyre',
    startSec: 180,
    endSec: 300,
    spawnIntervalSec: 0.45,
    maxConcurrent: 170,
    weights: [
      { enemyId: 'demon_imp', weight: 40 },
      { enemyId: 'demon_cultist', weight: 18 },
      { enemyId: 'demon_brute', weight: 18 },
      { enemyId: 'demon_warlock', weight: 14 },
      { enemyId: 'demon_juggernaut', weight: 10 },
    ],
    opensEarlyExtractionAtSec: 300,
  },
  {
    index: 3,
    title: 'Abyssal Convocation',
    startSec: 300,
    endSec: 390,
    spawnIntervalSec: 0.34,
    maxConcurrent: 270,
    weights: [
      { enemyId: 'demon_imp', weight: 36 },
      { enemyId: 'demon_cultist', weight: 16 },
      { enemyId: 'demon_brute', weight: 18 },
      { enemyId: 'demon_warlock', weight: 16 },
      { enemyId: 'demon_juggernaut', weight: 14 },
    ],
    eliteSpawns: [
      {
        atSec: 390,
        enemyId: 'demon_warlock',
        name: 'Arch-Warlock Azrael',
        hpMult: 20,
        dmgMult: 1.5,
        guaranteedBlueprint: true,
      },
    ],
  },
  {
    index: 4,
    title: 'Juggernaut Siege',
    startSec: 390,
    endSec: 510,
    spawnIntervalSec: 0.25,
    maxConcurrent: 390,
    weights: [
      { enemyId: 'demon_imp', weight: 34 },
      { enemyId: 'demon_cultist', weight: 14 },
      { enemyId: 'demon_brute', weight: 20 },
      { enemyId: 'demon_warlock', weight: 16 },
      { enemyId: 'demon_juggernaut', weight: 16 },
    ],
  },
  {
    index: 5,
    title: 'The Burning Legion',
    startSec: 510,
    endSec: 600,
    spawnIntervalSec: 0.19,
    maxConcurrent: 500,
    weights: [
      { enemyId: 'demon_imp', weight: 32 },
      { enemyId: 'demon_cultist', weight: 14 },
      { enemyId: 'demon_brute', weight: 20 },
      { enemyId: 'demon_warlock', weight: 16 },
      { enemyId: 'demon_juggernaut', weight: 18 },
    ],
  },
  {
    index: 6,
    title: 'ARCH-DEMON MALAKOR AWAKES',
    startSec: 600,
    endSec: 720,
    spawnIntervalSec: 2.1,
    maxConcurrent: 60,
    weights: [
      { enemyId: 'demon_imp', weight: 65 },
      { enemyId: 'demon_cultist', weight: 20 },
      { enemyId: 'demon_brute', weight: 15 },
    ],
    spawnsBossId: 'boss_infernal_sovereign',
  },
];

/**
 * 5 Choreographed Ground-Only Demon Formations for Brimstone Sanctum.
 */
export const LEVEL2_FORMATIONS: readonly FormationDef[] = [
  {
    id: 'fmt_imp_stampede',
    kind: 'stampede',
    triggerSec: 120,
    warningSec: 1.15,
    calloutText: 'BRIMSTONE IMP STAMPEDE!',
    enemies: [
      { enemyId: 'demon_imp', count: 32 },
      { enemyId: 'demon_brute', count: 6 },
    ],
    params: {
      spawnOffsetDist: 520,
      corridorWidth: 300,
      rushSpeedBonus: 1.24,
    },
  },
  {
    id: 'fmt_cultist_pyre_ring',
    kind: 'closing_ring',
    triggerSec: 240,
    warningSec: 1.15,
    calloutText: 'CULTIST RING OF FIRE!',
    enemies: [
      { enemyId: 'demon_imp', count: 36 },
      { enemyId: 'demon_cultist', count: 12 },
      { enemyId: 'demon_juggernaut', count: 4 },
    ],
    params: {
      ringRadius: 445,
    },
  },
  {
    id: 'fmt_hellbrute_pincer',
    kind: 'ambush_pincer',
    triggerSec: 345,
    warningSec: 1.15,
    calloutText: 'HELL-BRUTE PINCER!',
    enemies: [
      { enemyId: 'demon_imp', count: 36 },
      { enemyId: 'demon_brute', count: 10 },
      { enemyId: 'demon_warlock', count: 8 },
    ],
    params: {
      leadDistance: 330,
      flankSpread: 260,
    },
  },
  {
    id: 'fmt_abyssal_encirclement',
    kind: 'closing_ring',
    triggerSec: 450,
    warningSec: 1.15,
    calloutText: 'ABYSSAL ENCIRCLEMENT!',
    enemies: [
      { enemyId: 'demon_imp', count: 44 },
      { enemyId: 'demon_brute', count: 10 },
      { enemyId: 'demon_warlock', count: 8 },
      { enemyId: 'demon_juggernaut', count: 8 },
    ],
    params: {
      ringRadius: 465,
    },
  },
  {
    id: 'fmt_juggernaut_march',
    kind: 'stampede',
    triggerSec: 555,
    warningSec: 1.15,
    calloutText: 'JUGGERNAUT SIEGE MARCH!',
    enemies: [
      { enemyId: 'demon_imp', count: 52 },
      { enemyId: 'demon_brute', count: 12 },
      { enemyId: 'demon_juggernaut', count: 10 },
      { enemyId: 'demon_warlock', count: 8 },
    ],
    params: {
      spawnOffsetDist: 560,
      corridorWidth: 350,
      rushSpeedBonus: 1.26,
    },
  },
];
