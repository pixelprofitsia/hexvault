import type { FormationDef, WaveDef } from '@data/schemas';

/**
 * Ashwood Citadel — 5-Minute High-Density Bullet-Heaven Undead Script (`v0.4.1-horde`).
 * Readable enemy speeds paired with huge, relentless escalating swarms!
 * - 0:00-0:50  W1: Graveyard Awakening (8s onboarding -> lively Rot Zombie packs, cap 60)
 * - 0:50-1:40  W2: Vampires & Riders (Thick mixed undead wave, cap 105 + 36-mob Stampede)
 * - 1:40-2:30  W3: Sentinel Phalanx (Heavy siege, cap 155 + 44-mob Closing Ring + Dread Charger)
 * - 2:30-3:15  W4: Plague Harvest (Early Extract 2:30-3:10 + undead flood, cap 210 + 40-mob Pincer)
 * - 3:15-4:00  W5: Citadel Siege (Bullet-heaven climax, cap 280 + 52-mob Siege Ring + Crypt Warden)
 * - 4:00-5:00  W6: FRANKENSTEIN AWAKES (7,200 HP 2-Phase Stitched Titan Boss + add pressure)
 */
export const LEVEL1_WAVES: readonly WaveDef[] = [
  {
    index: 0,
    title: 'Graveyard Awakening',
    startSec: 0,
    endSec: 50,
    spawnIntervalSec: 0.72,
    maxConcurrent: 60,
    weights: [{ enemyId: 'swarmer', weight: 100 }],
  },
  {
    index: 1,
    title: 'Vampires & Riders',
    startSec: 50,
    endSec: 100,
    spawnIntervalSec: 0.58,
    maxConcurrent: 105,
    weights: [
      { enemyId: 'swarmer', weight: 70 },
      { enemyId: 'charger', weight: 16 },
      { enemyId: 'sniper', weight: 14 },
    ],
  },
  {
    index: 2,
    title: 'Sentinel Phalanx',
    startSec: 100,
    endSec: 150,
    spawnIntervalSec: 0.46,
    maxConcurrent: 155,
    weights: [
      { enemyId: 'swarmer', weight: 54 },
      { enemyId: 'charger', weight: 16 },
      { enemyId: 'sniper', weight: 15 },
      { enemyId: 'shielder', weight: 15 },
    ],
    eliteSpawns: [
      {
        atSec: 130,
        enemyId: 'charger',
        name: 'Dread Charger',
        hpMult: 6.5,
        dmgMult: 1.45,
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
    spawnIntervalSec: 0.38,
    maxConcurrent: 210,
    weights: [
      { enemyId: 'swarmer', weight: 48 },
      { enemyId: 'charger', weight: 14 },
      { enemyId: 'sniper', weight: 14 },
      { enemyId: 'shielder', weight: 11 },
      { enemyId: 'splitter', weight: 13 },
    ],
  },
  {
    index: 4,
    title: 'Citadel Siege',
    startSec: 195,
    endSec: 240,
    spawnIntervalSec: 0.3,
    maxConcurrent: 280,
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
        hpMult: 7.5,
        dmgMult: 1.55,
        guaranteedBlueprint: true,
      },
    ],
  },
  {
    index: 5,
    title: 'FRANKENSTEIN AWAKES',
    startSec: 240,
    endSec: 300,
    spawnIntervalSec: 3.2,
    maxConcurrent: 36,
    weights: [
      { enemyId: 'swarmer', weight: 74 },
      { enemyId: 'splitter', weight: 26 },
    ],
    spawnsBossId: 'bailiff_of_clocks',
  },
];

/**
 * 4 Large Choreographed Undead Formations with clear 1.15s telegraphs (zero instant pop-ins).
 */
export const LEVEL1_FORMATIONS: readonly FormationDef[] = [
  {
    id: 'fmt_stampede',
    kind: 'stampede',
    triggerSec: 70,
    warningSec: 1.15,
    calloutText: 'UNDEAD STAMPEDE!',
    enemies: [
      { enemyId: 'swarmer', count: 32 },
      { enemyId: 'charger', count: 4 },
    ],
    params: {
      spawnOffsetDist: 520,
      corridorWidth: 290,
      rushSpeedBonus: 1.25,
    },
  },
  {
    id: 'fmt_closing_ring',
    kind: 'closing_ring',
    triggerSec: 115,
    warningSec: 1.15,
    calloutText: 'CLOSING RING!',
    enemies: [
      { enemyId: 'swarmer', count: 40 },
      { enemyId: 'shielder', count: 4 },
    ],
    params: {
      ringRadius: 430,
    },
  },
  {
    id: 'fmt_ambush_pincer',
    kind: 'ambush_pincer',
    triggerSec: 185,
    warningSec: 1.15,
    calloutText: 'CRYPT PINCER!',
    enemies: [
      { enemyId: 'swarmer', count: 30 },
      { enemyId: 'charger', count: 5 },
      { enemyId: 'splitter', count: 5 },
    ],
    params: {
      leadDistance: 320,
      flankSpread: 250,
    },
  },
  {
    id: 'fmt_siege_ring',
    kind: 'closing_ring',
    triggerSec: 205,
    warningSec: 1.15,
    calloutText: 'SIEGE RING!',
    enemies: [
      { enemyId: 'swarmer', count: 36 },
      { enemyId: 'charger', count: 6 },
      { enemyId: 'shielder', count: 4 },
      { enemyId: 'splitter', count: 6 },
    ],
    params: {
      ringRadius: 450,
    },
  },
];
