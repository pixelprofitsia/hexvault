/**
 * Zero-dependency procedural Web Audio synthesizer patches for HEXVAULT.
 * Tuned for punchy Spider-Verse comic impact without muddy low-end accumulation.
 */

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** C-Major Pentatonic ladder across 2+ octaves (C5 → C7) for melodic XP pickups. */
export const XP_PENTATONIC_HZ: readonly number[] = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0, // A5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
  1567.98, // G6
  1760.0, // A6
  2093.0, // C7
];

function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const existing = noiseBufferCache.get(ctx);
  if (existing) return existing;

  const length = Math.floor(ctx.sampleRate * 1.0);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic lightweight noise fill
  let seed = 0x13579bdf;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }
  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

function jitter(amount = 0.08): number {
  return 1 + (Math.random() * 2 - 1) * amount;
}

function createNoiseSource(ctx: BaseAudioContext): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  src.loop = true;
  return src;
}

/** Kinetic melee arc slash (Arc Cleaver / Cleave Wave). */
export function playCleave(
  ctx: AudioContext,
  dest: AudioNode,
  heavy = false,
): number {
  const t = ctx.currentTime;
  const dur = heavy ? 0.24 : 0.14;
  const pitch = jitter(0.06);

  // Filtered noise swipe
  const noise = createNoiseSource(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.setValueAtTime(heavy ? 1.8 : 2.4, t);
  bp.frequency.setValueAtTime((heavy ? 2400 : 2800) * pitch, t);
  bp.frequency.exponentialRampToValueAtTime((heavy ? 280 : 520) * pitch, t + dur);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, t);
  nGain.gain.linearRampToValueAtTime(heavy ? 0.32 : 0.18, t + 0.015);
  nGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  noise.connect(bp);
  bp.connect(nGain);
  nGain.connect(dest);
  noise.start(t, Math.random() * 0.4, dur + 0.02);

  // Punchy triangle body
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime((heavy ? 290 : 380) * pitch, t);
  osc.frequency.exponentialRampToValueAtTime((heavy ? 85 : 130) * pitch, t + dur * 0.85);

  const oGain = ctx.createGain();
  oGain.gain.setValueAtTime(heavy ? 0.28 : 0.14, t);
  oGain.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.9);

  osc.connect(oGain);
  oGain.connect(dest);
  osc.start(t);
  osc.stop(t + dur);

  return dur * 1000;
}

/** Crisp ranged arcane/kinetic bolt. */
export function playBolt(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const dur = 0.095;
  const pitch = jitter(0.07);

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(920 * pitch, t);
  osc.frequency.exponentialRampToValueAtTime(240 * pitch, t + dur);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(2600, t);
  lp.frequency.exponentialRampToValueAtTime(700, t + dur);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.14, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(lp);
  lp.connect(gain);
  gain.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.01);

  return dur * 1000;
}

/** Metallic comic ricochet / fan-burst ping. */
export function playRicochet(ctx: AudioContext, dest: AudioNode, burst = false): number {
  const t = ctx.currentTime;
  const dur = burst ? 0.18 : 0.12;
  const pitch = jitter(0.08);

  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1480 * pitch, t);
  osc.frequency.exponentialRampToValueAtTime(2550 * pitch, t + 0.035);
  osc.frequency.exponentialRampToValueAtTime(860 * pitch, t + dur);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(600, t);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(burst ? 0.22 : 0.14, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(hp);
  hp.connect(gain);
  gain.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.01);

  return dur * 1000;
}

/** Electric chain-arc zap crackle. */
export function playChain(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const dur = 0.13;
  const pitch = jitter(0.08);

  const osc = ctx.createOscillator();
  osc.type = 'square';
  osc.frequency.setValueAtTime(1240 * pitch, t);
  osc.frequency.setValueAtTime(1680 * pitch, t + 0.03);
  osc.frequency.exponentialRampToValueAtTime(520 * pitch, t + dur);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(480, t);

  const oGain = ctx.createGain();
  oGain.gain.setValueAtTime(0.11, t);
  oGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(hp);
  hp.connect(oGain);
  oGain.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.01);

  const noise = createNoiseSource(ctx);
  const nHp = ctx.createBiquadFilter();
  nHp.type = 'highpass';
  nHp.frequency.setValueAtTime(2600, t);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.12, t);
  nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

  noise.connect(nHp);
  nHp.connect(nGain);
  nGain.connect(dest);
  noise.start(t, Math.random() * 0.4, 0.09);

  return dur * 1000;
}

/** Corrosive bubbly ink-acid splat & hiss. */
export function playAcid(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const dur = 0.16;
  const pitch = jitter(0.07);

  const noise = createNoiseSource(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.setValueAtTime(3.2, t);
  bp.frequency.setValueAtTime(850 * pitch, t);
  bp.frequency.exponentialRampToValueAtTime(1900 * pitch, t + dur);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.15, t);
  nGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  noise.connect(bp);
  bp.connect(nGain);
  nGain.connect(dest);
  noise.start(t, Math.random() * 0.4, dur + 0.01);

  // Bubble bloop
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(290 * pitch, t);
  osc.frequency.exponentialRampToValueAtTime(640 * pitch, t + 0.08);

  const oGain = ctx.createGain();
  oGain.gain.setValueAtTime(0.12, t);
  oGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

  osc.connect(oGain);
  oGain.connect(dest);
  osc.start(t);
  osc.stop(t + 0.1);

  return dur * 1000;
}

/** Spider-Verse kinetic Cape Dash whoosh. */
export function playDashWhoosh(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const dur = 0.17;
  const pitch = jitter(0.05);

  const noise = createNoiseSource(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.setValueAtTime(1.6, t);
  bp.frequency.setValueAtTime(380 * pitch, t);
  bp.frequency.exponentialRampToValueAtTime(2300 * pitch, t + 0.05);
  bp.frequency.exponentialRampToValueAtTime(480 * pitch, t + dur);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, t);
  nGain.gain.linearRampToValueAtTime(0.28, t + 0.02);
  nGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  noise.connect(bp);
  bp.connect(nGain);
  nGain.connect(dest);
  noise.start(t, Math.random() * 0.4, dur + 0.02);

  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(210 * pitch, t);
  sub.frequency.exponentialRampToValueAtTime(75 * pitch, t + 0.12);

  const sGain = ctx.createGain();
  sGain.gain.setValueAtTime(0.2, t);
  sGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);

  sub.connect(sGain);
  sGain.connect(dest);
  sub.start(t);
  sub.stop(t + 0.14);

  return dur * 1000;
}

/** Comic Graze near-miss electric spark & harmonic ping. */
export function playGrazeSpark(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const dur = 0.16;

  const freqs = [1318.5, 1975.5]; // E6 + B6 crisp fifth
  for (let i = 0; i < freqs.length; i++) {
    const osc = ctx.createOscillator();
    osc.type = i === 0 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freqs[i]!, t + i * 0.022);
    osc.frequency.exponentialRampToValueAtTime(freqs[i]! * 1.12, t + i * 0.022 + 0.09);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t + i * 0.022);
    gain.gain.linearRampToValueAtTime(0.18, t + i * 0.022 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(t + i * 0.022);
    osc.stop(t + dur + 0.01);
  }

  return dur * 1000;
}

/** Offhand Projectile Erase Nova / Gravity Well pulse. */
export function playProjectileEraseNova(
  ctx: AudioContext,
  dest: AudioNode,
  isGravityWell = false,
): number {
  const t = ctx.currentTime;
  const dur = 0.34;

  // Deep shockwave thump
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(isGravityWell ? 180 : 320, t);
  sub.frequency.exponentialRampToValueAtTime(isGravityWell ? 48 : 65, t + 0.24);

  const subGain = ctx.createGain();
  subGain.gain.setValueAtTime(0.32, t);
  subGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);

  sub.connect(subGain);
  subGain.connect(dest);
  sub.start(t);
  sub.stop(t + 0.28);

  // Crystalline erase shimmer chord
  const notes = isGravityWell ? [392, 523.25, 783.99] : [1046.5, 1318.51, 2093.0];
  for (let i = 0; i < notes.length; i++) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(notes[i]!, t + i * 0.02);
    if (isGravityWell) {
      osc.frequency.exponentialRampToValueAtTime(notes[i]! * 0.72, t + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, t + i * 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(g);
    g.connect(dest);
    osc.start(t + i * 0.02);
    osc.stop(t + dur + 0.01);
  }

  return dur * 1000;
}

/** Electric Mount Surge ignition roar. */
export function playMountSurge(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const dur = 0.38;

  const saw = ctx.createOscillator();
  saw.type = 'sawtooth';
  saw.frequency.setValueAtTime(82, t);
  saw.frequency.exponentialRampToValueAtTime(246, t + 0.16);
  saw.frequency.exponentialRampToValueAtTime(164, t + dur);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.setValueAtTime(3.0, t);
  lp.frequency.setValueAtTime(320, t);
  lp.frequency.exponentialRampToValueAtTime(2400, t + 0.14);
  lp.frequency.exponentialRampToValueAtTime(680, t + dur);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(0.26, t + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  saw.connect(lp);
  lp.connect(gain);
  gain.connect(dest);
  saw.start(t);
  saw.stop(t + dur + 0.02);

  // High turbine sparkle
  const whine = ctx.createOscillator();
  whine.type = 'sine';
  whine.frequency.setValueAtTime(520, t);
  whine.frequency.exponentialRampToValueAtTime(1320, t + 0.22);

  const wGain = ctx.createGain();
  wGain.gain.setValueAtTime(0.1, t);
  wGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);

  whine.connect(wGain);
  wGain.connect(dest);
  whine.start(t);
  whine.stop(t + 0.28);

  return dur * 1000;
}

/** Heavy explosive pylon / comic barrel boom. */
export function playBarrelBoom(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const dur = 0.44;

  // Sub punch
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(150, t);
  sub.frequency.exponentialRampToValueAtTime(34, t + 0.32);

  const sGain = ctx.createGain();
  sGain.gain.setValueAtTime(0.42, t);
  sGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);

  sub.connect(sGain);
  sGain.connect(dest);
  sub.start(t);
  sub.stop(t + 0.38);

  // Filtered noise blast
  const noise = createNoiseSource(ctx);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1400, t);
  lp.frequency.exponentialRampToValueAtTime(120, t + dur);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.36, t);
  nGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  noise.connect(lp);
  lp.connect(nGain);
  nGain.connect(dest);
  noise.start(t, Math.random() * 0.2, dur + 0.02);

  return dur * 1000;
}

/** Dramatic brassy clocktower Boss Horn (Bailiff of Clocks spawn / Phase 2). */
export function playBossHorn(ctx: AudioContext, dest: AudioNode, phase2 = false): number {
  const t = ctx.currentTime;
  const dur = 0.78;
  const root = phase2 ? 82.41 : 73.42; // E2 on phase 2, D2 on spawn
  const ratios = [1, 1.5, 2.01];

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.setValueAtTime(2.5, t);
  lp.frequency.setValueAtTime(260, t);
  lp.frequency.exponentialRampToValueAtTime(1350, t + 0.22);
  lp.frequency.exponentialRampToValueAtTime(420, t + dur);

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, t);
  master.gain.linearRampToValueAtTime(0.34, t + 0.07);
  master.gain.setValueAtTime(0.32, t + 0.42);
  master.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  lp.connect(master);
  master.connect(dest);

  for (let i = 0; i < ratios.length; i++) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(root * ratios[i]!, t);
    osc.connect(lp);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  return dur * 1000;
}

/** Visceral player damage thud or shield crack. */
export function playPlayerHurt(
  ctx: AudioContext,
  dest: AudioNode,
  shieldAbsorbed = false,
  lethal = false,
): number {
  const t = ctx.currentTime;
  const dur = lethal ? 0.55 : shieldAbsorbed ? 0.16 : 0.24;

  if (shieldAbsorbed) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, t);
    osc.frequency.exponentialRampToValueAtTime(340, t + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.26, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.01);
    return dur * 1000;
  }

  const sub = ctx.createOscillator();
  sub.type = 'sawtooth';
  sub.frequency.setValueAtTime(lethal ? 180 : 145, t);
  sub.frequency.exponentialRampToValueAtTime(lethal ? 36 : 52, t + dur);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(950, t);
  lp.frequency.exponentialRampToValueAtTime(180, t + dur);

  const g = ctx.createGain();
  g.gain.setValueAtTime(lethal ? 0.38 : 0.32, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  sub.connect(lp);
  lp.connect(g);
  g.connect(dest);
  sub.start(t);
  sub.stop(t + dur + 0.02);

  return dur * 1000;
}

/**
 * High-pass @ 200Hz fodder hit pop with ±8% pitch jitter.
 * Keeps dense 600-mob combat crisp and readable without low-frequency mud.
 */
export function playFodderHitPop(
  ctx: AudioContext,
  dest: AudioNode,
  isCrit = false,
): number {
  const t = ctx.currentTime;
  const dur = isCrit ? 0.08 : 0.05;
  const pitch = jitter(0.08);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(200, t);

  const osc = ctx.createOscillator();
  osc.type = isCrit ? 'triangle' : 'sine';
  osc.frequency.setValueAtTime((isCrit ? 680 : 440) * pitch, t);
  osc.frequency.exponentialRampToValueAtTime((isCrit ? 240 : 210) * pitch, t + dur);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(isCrit ? 0.19 : 0.11, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(hp);
  hp.connect(gain);
  gain.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.01);

  if (isCrit) {
    const ping = ctx.createOscillator();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(1560 * pitch, t);
    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0.12, t);
    pGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
    ping.connect(pGain);
    pGain.connect(dest);
    ping.start(t);
    ping.stop(t + 0.08);
  }

  return dur * 1000;
}

/** C-Major Pentatonic XP Chime Ladder note. */
export function playXpChime(
  ctx: AudioContext,
  dest: AudioNode,
  stepIndex: number,
  tier: 1 | 2 | 3 = 1,
): number {
  const t = ctx.currentTime;
  const dur = tier === 3 ? 0.16 : 0.11;
  const clampedIdx = Math.max(0, Math.min(XP_PENTATONIC_HZ.length - 1, stepIndex));
  const baseHz = XP_PENTATONIC_HZ[clampedIdx]!;

  const osc = ctx.createOscillator();
  osc.type = tier === 1 ? 'sine' : 'triangle';
  osc.frequency.setValueAtTime(baseHz, t);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(tier === 3 ? 0.16 : 0.11, t + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.01);

  if (tier >= 2) {
    const over = ctx.createOscillator();
    over.type = 'sine';
    over.frequency.setValueAtTime(baseHz * 2, t);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.045, t);
    oGain.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.9);
    over.connect(oGain);
    oGain.connect(dest);
    over.start(t);
    over.stop(t + dur);
  }

  return dur * 1000;
}

/** 3-note Level-Up / Evolution comic fanfare. */
export function playLevelUpFanfare(
  ctx: AudioContext,
  dest: AudioNode,
  isEvolution = false,
): number {
  const t = ctx.currentTime;
  const notes = isEvolution
    ? [523.25, 659.25, 783.99, 1046.5] // C5 → E5 → G5 → C6 triumphant evolution
    : [523.25, 659.25, 1046.5]; // 3-note comic level-up chime C5 → E5 → C6
  const stepSec = isEvolution ? 0.075 : 0.07;
  const tailSec = isEvolution ? 0.42 : 0.28;

  for (let i = 0; i < notes.length; i++) {
    const start = t + i * stepSec;
    const isLast = i === notes.length - 1;
    const noteDur = isLast ? tailSec : 0.15;

    const osc = ctx.createOscillator();
    osc.type = isEvolution ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(notes[i]!, start);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(isEvolution ? 3600 : 2800, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(isLast ? 0.22 : 0.16, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + noteDur);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(dest);
    osc.start(start);
    osc.stop(start + noteDur + 0.02);
  }

  return (notes.length * stepSec + tailSec) * 1000;
}

/** Emerald Extraction Portal open / Victory fanfare. */
export function playPortalOpen(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const dur = 0.56;
  const chord = [392.0, 493.88, 587.33, 783.99]; // G major shimmer

  for (let i = 0; i < chord.length; i++) {
    const start = t + i * 0.045;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(chord[i]!, start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(0.14, start + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(t + dur + 0.02);
  }

  return dur * 1000;
}

/** Extraction success / Boss defeated victory chord. */
export function playExtractSuccess(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
  const step = 0.065;
  const tail = 0.48;

  for (let i = 0; i < notes.length; i++) {
    const start = t + i * step;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(notes[i]!, start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(0.17, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + tail);

    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + tail + 0.02);
  }

  return (notes.length * step + tail) * 1000;
}

/** Loot drop clink (shards, blueprints, boss core). */
export function playLootDrop(
  ctx: AudioContext,
  dest: AudioNode,
  rare = false,
): number {
  const t = ctx.currentTime;
  const dur = rare ? 0.24 : 0.1;
  const notes = rare ? [880, 1318.5, 1760] : [1174.66];

  for (let i = 0; i < notes.length; i++) {
    const start = t + i * 0.04;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(notes[i]! * jitter(0.04), start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + (rare ? 0.16 : dur));

    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + (rare ? 0.18 : dur + 0.01));
  }

  return dur * 1000;
}

/** Shrine trigger dramatic chime. */
export function playShrineTrigger(ctx: AudioContext, dest: AudioNode): number {
  const t = ctx.currentTime;
  const dur = 0.42;
  const notes = [293.66, 440.0, 587.33];

  for (let i = 0; i < notes.length; i++) {
    const start = t + i * 0.055;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(notes[i]!, start);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.15, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);

    osc.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + 0.3);
  }

  return dur * 1000;
}
