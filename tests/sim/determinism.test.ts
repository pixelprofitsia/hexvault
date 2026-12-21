import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '@engine/GameLoop';
import { createEmptyInputFrame, type InputFrame } from '@input/types';
import { createDefaultSave } from '@sim/meta/SaveSchema';
import { SimWorld } from '@sim/SimWorld';

/** FNV-1a 32-bit hash helper for compact byte-identical state verification. */
function hashString(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function buildScriptedInput(tick: number): InputFrame {
  const input = createEmptyInputFrame('kbm');
  const angle = tick * 0.025;
  input.moveX = Math.cos(angle);
  input.moveY = Math.sin(angle);
  input.hasManualAim = true;
  input.aimDirX = Math.cos(angle * 1.7);
  input.aimDirY = Math.sin(angle * 1.7);
  input.dashPressed = tick % 135 === 30;
  input.weaponActivePressed = tick % 390 === 90;
  input.offhandActivePressed = tick % 660 === 180;
  input.mountActivePressed = tick % 1140 === 300;
  return input;
}

function runDeterministicSimulation(seed: number, totalTicks: number): {
  stateHash: string;
  kills: number;
  unbankedShards: number;
  level: number;
  xp: number;
  playerX: number;
  playerY: number;
  activeEnemies: number;
} {
  const world = new SimWorld(createDefaultSave());
  world.debugToggleGodMode(); // Keep both 60-second runs alive through full 3,600 ticks
  world.startRun(seed);

  for (let tick = 0; tick < totalTicks; tick++) {
    if (world.phase === 'level_up') {
      const first = world.draftOptions[0];
      expect(first).toBeDefined();
      world.selectDraftOption(first!.id);
    }

    const input = buildScriptedInput(tick);
    world.step(FIXED_DT, input);
    world.events.drain();
  }

  const p = world.player;
  const activeEnemies = world.enemies
    .filter((e) => e.active)
    .map(
      (e) =>
        `${e.id}:${e.defId}:${e.x.toFixed(4)},${e.y.toFixed(4)}:${e.hp.toFixed(3)}:${e.state}`,
    )
    .join('|');

  const activeProjs = world.projectiles
    .filter((pr) => pr.active)
    .map((pr) => `${pr.id}:${pr.kind}:${pr.x.toFixed(4)},${pr.y.toFixed(4)}`)
    .join('|');

  const activeGems = world.xpGems
    .filter((g) => g.active)
    .map((g) => `${g.id}:${g.x.toFixed(3)},${g.y.toFixed(3)}:${g.value}`)
    .join('|');

  const canonicalState = [
    `phase=${world.phase}`,
    `t=${world.elapsedSec.toFixed(6)}`,
    `wave=${world.waveIndex}`,
    `p=${p.x.toFixed(6)},${p.y.toFixed(6)},${p.vx.toFixed(6)},${p.vy.toFixed(6)}`,
    `hp=${p.hp.toFixed(4)}/${p.maxHp.toFixed(4)}`,
    `lvl=${p.level},xp=${p.xp.toFixed(4)}`,
    `kills=${p.kills},elites=${p.elitesKilled},dmg=${p.damageDealt.toFixed(4)}`,
    `loot=${p.unbankedShards},${p.unbankedBossCores},${p.unbankedBlueprints.join(',')}`,
    `weapons=${p.weapons.map((w) => `${w.weaponId}@${w.level}/${w.evolutionId ?? ''}`).join(',')}`,
    `enemies=${activeEnemies}`,
    `projs=${activeProjs}`,
    `gems=${activeGems}`,
  ].join('\n');

  return {
    stateHash: hashString(canonicalState),
    kills: p.kills,
    unbankedShards: p.unbankedShards,
    level: p.level,
    xp: p.xp,
    playerX: p.x,
    playerY: p.y,
    activeEnemies: world.metrics.activeEnemies,
  };
}

describe('Headless Fixed-Timestep Determinism (3,600 ticks = 60s)', () => {
  it('produces byte-identical entity hashes and loot totals for the same seed and input stream', () => {
    const runA = runDeterministicSimulation(424242, 3600);
    const runB = runDeterministicSimulation(424242, 3600);

    expect(runA.kills).toBeGreaterThan(0);
    expect(runA.level).toBeGreaterThan(1);
    expect(runA.stateHash).toBe(runB.stateHash);
    expect(runA.kills).toBe(runB.kills);
    expect(runA.unbankedShards).toBe(runB.unbankedShards);
    expect(runA.level).toBe(runB.level);
    expect(runA.xp).toBe(runB.xp);
    expect(runA.playerX).toBe(runB.playerX);
    expect(runA.playerY).toBe(runB.playerY);
    expect(runA.activeEnemies).toBe(runB.activeEnemies);
  });

  it('diverges cleanly when given a different seed', () => {
    const runA = runDeterministicSimulation(424242, 600);
    const runC = runDeterministicSimulation(999999, 600);
    expect(runA.stateHash).not.toBe(runC.stateHash);
  });
});
