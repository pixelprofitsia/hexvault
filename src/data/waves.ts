import type { FormationDef, WaveDef } from '@data/schemas';

/**
 * Ashwood Citadel — 5-Minute Choreographed Undead Wave Script.
 * - 0:00-0:45  W1: Graveyard Awakening (Rot Zombies + Explosive Pitch Barrels)
 * - 0:45-1:30  W2: Vampires & Riders (Undead Knights + Blood Vampires + Stampede @ 1:05)
 * - 1:30-2:30  W3: Sentinel Phalanx (Tomb Sentinels + Closing Ring @ 1:50 + Elite #1 @ 2:10)
 * - 2:30-3:15  W4: Plague Harvest (Early Extraction 2:30-3:10 + Plague Abominations + Pincer @ 3:05)
 * - 3:15-4:00  W5: Citadel Siege + Elite #2 @ 3:35 (Lv 5 Evolutions online!)
 * - 4:00-5:00  W6: FRANKENSTEIN AWAKES (2-Phase Stitched Titan Boss)
 */
export const LEVEL1_WAVES: readonly WaveDef[] = [
  {
    index: 0,
    title: 'Graveyard Awakening',
    startSec: 0,
    endSec: 45,
    spawnIntervalSec: 1.35,
    maxConcurrent: 55,
    weights: [{ enemyId: 'swarmer', weight: 100 }],
  },
  {
    index: 1,
    title: 'Vampires & Riders',
    startSec: 45,
    endSec: 90,
    spawnIntervalSec: 1.15,
    maxConcurrent: 85,
    weights: [
      { enemyId: 'swarmer', weight: 68 },
      { enemyId: 'charger', weight: 18 },
      { enemyId: 'sniper', weight: 14 },
    ],
  },
  {
    index: 2,
    title: 'Sentinel Phalanx',
    startSec: 90,
    endSec: 150,
    spawnIntervalSec: 1.0,
    maxConcurrent: 115,
    weights: [
      { enemyId: 'swarmer', weight: 52 },
      { enemyId: 'charger', weight: 16 },
      { enemyId: 'sniper', weight: 16 },
      { enemyId: 'shielder', weight: 16 },
    ],
    eliteSpawns: [
      {
        atSec: 130,
        enemyId: 'charger',
        name: 'Dread Charger',
        hpMult: 5.5,
        dmgMult: 1.35,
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
    spawnIntervalSec: 0.88,
    maxConcurrent: 135,
    weights: [
      { enemyId: 'swarmer', weight: 46 },
      { enemyId: 'charger', weight: 14 },
      { enemyId: 'sniper', weight: 14 },
      { enemyId: 'shielder', weight: 12 },
      { enemyId: 'splitter', weight: 14 },
    ],
  },
  {
    index: 4,
    title: 'Citadel Siege',
    startSec: 195,
    endSec: 240,
    spawnIntervalSec: 0.68,
    maxConcurrent: 175,
    weights: [
      { enemyId: 'swarmer', weight: 44 },
      { enemyId: 'charger', weight: 16 },
      { enemyId: 'sniper', weight: 14 },
      { enemyId: 'shielder', weight: 12 },
      { enemyId: 'splitter', weight: 14 },
    ],
    eliteSpawns: [
      {
        atSec: 215,
        enemyId: 'shielder',
        name: 'Crypt Warden',
        hpMult: 6.0,
        dmgMult: 1.4,
        guaranteedBlueprint: true,
      },
    ],
  },
  {
    index: 5,
    title: 'FRANKENSTEIN AWAKES',
    startSec: 240,
    endSec: 300,
    spawnIntervalSec: 4.5,
    maxConcurrent: 28,
    weights: [
      { enemyId: 'swarmer', weight: 75 },
      { enemyId: 'splitter', weight: 25 },
    ],
    spawnsBossId: 'bailiff_of_clocks',
  },
];

/**
 * 3 Choreographed Undead Formations with mandatory 0.9s telegraphs (zero instant pop-ins).
 */
export const LEVEL1_FORMATIONS: readonly FormationDef[] = [
  {
    id: 'fmt_stampede',
    kind: 'stampede',
    triggerSec: 65,
    warningSec: 0.9,
    calloutText: 'UNDEAD STAMPEDE!',
    enemies: [
      { enemyId: 'swarmer', count: 18 },
      { enemyId: 'charger', count: 2 },
    ],
    params: {
      spawnOffsetDist: 520,
      corridorWidth: 260,
      rushSpeedBonus: 1.35,
    },
  },
  {
    id: 'fmt_closing_ring',
    kind: 'closing_ring',
    triggerSec: 110,
    warningSec: 0.9,
    calloutText: 'CLOSING RING!',
    enemies: [{ enemyId: 'swarmer', count: 24 }],
    params: {
      ringRadius: 420,
    },
  },
  {
    id: 'fmt_ambush_pincer',
    kind: 'ambush_pincer',
    triggerSec: 185,
    warningSec: 0.9,
    calloutText: 'CRYPT PINCER!',
    enemies: [
      { enemyId: 'swarmer', count: 12 },
      { enemyId: 'charger', count: 2 },
      { enemyId: 'splitter', count: 2 },
    ],
    params: {
      leadDistance: 320,
      flankSpread: 240,
    },
  },
];
