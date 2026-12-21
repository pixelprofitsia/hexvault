import type { FormationDef, WaveDef } from '@data/schemas';

/**
 * Ashwood Citadel — 5-Minute Readable Undead Wave Script (`v0.3.1-pacing`).
 * - 0:00-0:50  W1: Graveyard Awakening (Welcoming Rot Zombies + Explosive Pitch Barrels)
 * - 0:50-1:40  W2: Vampires & Riders (Undead Knights + Blood Vampires + Stampede @ 1:10)
 * - 1:40-2:30  W3: Sentinel Phalanx (Tomb Sentinels + Closing Ring @ 1:55 + Elite #1 @ 2:10)
 * - 2:30-3:15  W4: Plague Harvest (Early Extraction 2:30-3:10 + Plague Abominations + Pincer @ 3:05)
 * - 3:15-4:00  W5: Citadel Siege + Elite #2 @ 3:35 (Lv 5 Evolutions online!)
 * - 4:00-5:00  W6: FRANKENSTEIN AWAKES (2-Phase Stitched Titan Boss)
 */
export const LEVEL1_WAVES: readonly WaveDef[] = [
  {
    index: 0,
    title: 'Graveyard Awakening',
    startSec: 0,
    endSec: 50,
    spawnIntervalSec: 1.35,
    maxConcurrent: 24,
    weights: [{ enemyId: 'swarmer', weight: 100 }],
  },
  {
    index: 1,
    title: 'Vampires & Riders',
    startSec: 50,
    endSec: 100,
    spawnIntervalSec: 1.1,
    maxConcurrent: 42,
    weights: [
      { enemyId: 'swarmer', weight: 74 },
      { enemyId: 'charger', weight: 14 },
      { enemyId: 'sniper', weight: 12 },
    ],
  },
  {
    index: 2,
    title: 'Sentinel Phalanx',
    startSec: 100,
    endSec: 150,
    spawnIntervalSec: 1.05,
    maxConcurrent: 64,
    weights: [
      { enemyId: 'swarmer', weight: 58 },
      { enemyId: 'charger', weight: 14 },
      { enemyId: 'sniper', weight: 14 },
      { enemyId: 'shielder', weight: 14 },
    ],
    eliteSpawns: [
      {
        atSec: 130,
        enemyId: 'charger',
        name: 'Dread Charger',
        hpMult: 4.5,
        dmgMult: 1.2,
        guaranteedBlueprint: true,
      },
    ],
    opensEarlyExtractionAtSec: 150,
  },
  {
    index: 3,
    title: 'Plague Harvest',
    startSec: 150,
    endSec: 195,
    spawnIntervalSec: 0.95,
    maxConcurrent: 85,
    weights: [
      { enemyId: 'swarmer', weight: 50 },
      { enemyId: 'charger', weight: 13 },
      { enemyId: 'sniper', weight: 13 },
      { enemyId: 'shielder', weight: 11 },
      { enemyId: 'splitter', weight: 13 },
    ],
  },
  {
    index: 4,
    title: 'Citadel Siege',
    startSec: 195,
    endSec: 240,
    spawnIntervalSec: 0.8,
    maxConcurrent: 115,
    weights: [
      { enemyId: 'swarmer', weight: 46 },
      { enemyId: 'charger', weight: 15 },
      { enemyId: 'sniper', weight: 13 },
      { enemyId: 'shielder', weight: 12 },
      { enemyId: 'splitter', weight: 14 },
    ],
    eliteSpawns: [
      {
        atSec: 215,
        enemyId: 'shielder',
        name: 'Crypt Warden',
        hpMult: 5.0,
        dmgMult: 1.25,
        guaranteedBlueprint: true,
      },
    ],
  },
  {
    index: 5,
    title: 'FRANKENSTEIN AWAKES',
    startSec: 240,
    endSec: 300,
    spawnIntervalSec: 5.0,
    maxConcurrent: 18,
    weights: [
      { enemyId: 'swarmer', weight: 78 },
      { enemyId: 'splitter', weight: 22 },
    ],
    spawnsBossId: 'bailiff_of_clocks',
  },
];

/**
 * 3 Choreographed Undead Formations with generous 1.15s telegraphs (zero instant pop-ins).
 */
export const LEVEL1_FORMATIONS: readonly FormationDef[] = [
  {
    id: 'fmt_stampede',
    kind: 'stampede',
    triggerSec: 70,
    warningSec: 1.15,
    calloutText: 'UNDEAD STAMPEDE!',
    enemies: [
      { enemyId: 'swarmer', count: 12 },
      { enemyId: 'charger', count: 1 },
    ],
    params: {
      spawnOffsetDist: 520,
      corridorWidth: 260,
      rushSpeedBonus: 1.25,
    },
  },
  {
    id: 'fmt_closing_ring',
    kind: 'closing_ring',
    triggerSec: 115,
    warningSec: 1.15,
    calloutText: 'CLOSING RING!',
    enemies: [{ enemyId: 'swarmer', count: 18 }],
    params: {
      ringRadius: 420,
    },
  },
  {
    id: 'fmt_ambush_pincer',
    kind: 'ambush_pincer',
    triggerSec: 185,
    warningSec: 1.15,
    calloutText: 'CRYPT PINCER!',
    enemies: [
      { enemyId: 'swarmer', count: 10 },
      { enemyId: 'charger', count: 1 },
      { enemyId: 'splitter', count: 2 },
    ],
    params: {
      leadDistance: 320,
      flankSpread: 240,
    },
  },
];
