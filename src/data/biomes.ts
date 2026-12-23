import { BOSS_BAILIFF, BOSS_MALAKOR } from '@data/enemies';
import { LEVEL2_BRIMSTONE_MAP } from '@data/maps/brimstone_sanctum';
import { LEVEL1_MAP } from '@data/maps/level1_district';
import type { RaidBiomeDef, RaidBiomeId } from '@data/schemas';
import {
  LEVEL1_FORMATIONS,
  LEVEL1_WAVES,
  LEVEL2_FORMATIONS,
  LEVEL2_WAVES,
} from '@data/waves';

export const RAID_BIOMES: readonly RaidBiomeDef[] = [
  {
    id: 'ashwood_citadel',
    name: 'Ashwood Citadel',
    shortName: 'CITADEL',
    subtitle: 'Undead Horde • Lord Frankenstein',
    factionLabel: 'UNDEAD',
    accentColor: '#00F5A0',
    map: LEVEL1_MAP,
    waves: LEVEL1_WAVES,
    formations: LEVEL1_FORMATIONS,
    boss: BOSS_BAILIFF,
    openingEnemyId: 'swarmer',
    openingPackCount: 6,
    shrineEliteId: 'charger',
    shrineEliteName: 'Shrine Enforcer',
    shrineSwarmerId: 'swarmer',
    bossAddEnemyId: 'swarmer',
    debugRoleMap: {
      swarmer: 'swarmer',
      charger: 'charger',
      sniper: 'sniper',
      shielder: 'shielder',
      splitter: 'splitter',
      boss: 'charger',
    },
  },
  {
    id: 'brimstone_sanctum',
    name: 'Brimstone Sanctum',
    shortName: 'BRIMSTONE',
    subtitle: 'Demon Legion • Arch-Demon Malakor',
    factionLabel: 'DEMONS',
    accentColor: '#FF5E00',
    map: LEVEL2_BRIMSTONE_MAP,
    waves: LEVEL2_WAVES,
    formations: LEVEL2_FORMATIONS,
    boss: BOSS_MALAKOR,
    openingEnemyId: 'demon_imp',
    openingPackCount: 7,
    shrineEliteId: 'demon_juggernaut',
    shrineEliteName: 'Pit Siege-Lord',
    shrineSwarmerId: 'demon_imp',
    bossAddEnemyId: 'demon_imp',
    debugRoleMap: {
      swarmer: 'demon_imp',
      charger: 'demon_brute',
      sniper: 'demon_warlock',
      shielder: 'demon_juggernaut',
      splitter: 'demon_cultist',
      boss: 'demon_juggernaut',
    },
  },
];

const BIOME_MAP = new Map<string, RaidBiomeDef>(RAID_BIOMES.map((b) => [b.id, b]));

export function getRaidBiome(id?: string): RaidBiomeDef {
  return (id && BIOME_MAP.get(id)) || RAID_BIOMES[0]!;
}

export function isValidBiomeId(id: string): id is RaidBiomeId {
  return BIOME_MAP.has(id);
}
