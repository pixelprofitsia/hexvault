import React, { useEffect, useRef, useState } from 'react';
import { getAutoWeaponDef, getClassDef } from '@data/index';
import type { TouchActionName, TouchAdapter } from '@input/TouchAdapter';
import type { ActiveSpellSlotState } from '@sim/types';
import type { UiBridge, UiSnapshot } from '@ui/UiBridge';

interface RunHudProps {
  snapshot: UiSnapshot;
  bridge: UiBridge;
  touchAdapter?: TouchAdapter | null;
}

const WEAPON_ABBR: Record<string, string> = {
  arc_cleaver: 'CLV',
  ricochet_repeater: 'RIC',
  saw_orbitals: 'SAW',
  arc_chain_coil: 'ARC',
  acid_ink_pool: 'ACD',
};

function formatTime(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getSpellCooldownRatio(spell: ActiveSpellSlotState): number {
  if (spell.cooldownMax <= 0 || spell.cooldownRemaining <= 0) return 0;
  return Math.max(0, Math.min(1, spell.cooldownRemaining / spell.cooldownMax));
}

function getShortSpellLabel(spell: ActiveSpellSlotState, fallback: string): string {
  if (!spell.name) return fallback;
  const words = spell.name.split(/\s+/);
  return words[0]!.slice(0, 8).toUpperCase();
}

export const RunHud: React.FC<RunHudProps> = ({ snapshot, bridge, touchAdapter }) => {
  const {
    player,
    boss,
    elapsedSec,
    waveNumber,
    totalWaves,
    waveTitle,
    extractionOpen,
    earlyExtractionRemainingSec,
    extractionProgress,
    bossDefeated,
    deviceType,
    phase,
  } = snapshot;

  const classDef = getClassDef(player.classId);
  const maxWeaponSlots = classDef.autoWeaponSlots;

  // Pulse satchel animation whenever unbanked loot rises
  const prevLootTotal = useRef(0);
  const [satchelPulseKey, setSatchelPulseKey] = useState(0);
  const lootTotal =
    player.unbankedShards + player.unbankedBossCores * 50 + player.unbankedBlueprints.length * 25;

  useEffect(() => {
    if (lootTotal > prevLootTotal.current) {
      setSatchelPulseKey((k) => k + 1);
    }
    prevLootTotal.current = lootTotal;
  }, [lootTotal]);

  // Virtual thumbstick local visual state
  const stickZoneRef = useRef<HTMLDivElement | null>(null);
  const activeStickPointerId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const updateStickFromPointer = (clientX: number, clientY: number) => {
    const el = stickZoneRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxRadius = rect.width * 0.36;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(maxRadius, dist);
    const nx = dist > 0.001 ? (dx / dist) * (clampedDist / maxRadius) : 0;
    const ny = dist > 0.001 ? (dy / dist) * (clampedDist / maxRadius) : 0;

    setKnobOffset({ x: nx * maxRadius, y: ny * maxRadius });
    touchAdapter?.setStickVector(nx, ny);
  };

  const handleStickPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    activeStickPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStickFromPointer(e.clientX, e.clientY);
  };

  const handleStickPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeStickPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateStickFromPointer(e.clientX, e.clientY);
  };

  const handleStickPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeStickPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    activeStickPointerId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    touchAdapter?.resetStick();
  };

  const triggerTouchAction = (action: TouchActionName) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    touchAdapter?.triggerAction(action);
  };

  const hpPct = player.maxHp > 0 ? Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100)) : 0;
  const hpClass =
    hpPct > 55 ? 'hv-hp-fill hv-hp-fill--healthy' : hpPct > 28 ? 'hv-hp-fill hv-hp-fill--warn' : 'hv-hp-fill';
  const xpPct =
    player.xpToNext > 0 ? Math.max(0, Math.min(100, (player.xp / player.xpToNext) * 100)) : 0;
  const bossPct = boss.maxHp > 0 ? Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100)) : 0;

  const isGamepad = deviceType === 'gamepad';
  const isTouch = deviceType === 'touch';

  const glyphs = isGamepad
    ? {
        dash: 'LB',
        dashSub: 'A',
        weapon: 'RT',
        weaponSub: 'X',
        offhand: 'LT',
        offhandSub: 'B',
        mount: 'RB',
        mountSub: 'Y',
      }
    : {
        dash: 'SPC',
        dashSub: 'SHF',
        weapon: 'Q',
        weaponSub: 'LMB',
        offhand: 'E',
        offhandSub: 'RMB',
        mount: 'R',
        mountSub: 'F',
      };

  const dashSweptDeg =
    player.dashCharges < player.maxDashCharges
      ? Math.round((1 - player.dashRechargeRatio) * 360)
      : 0;

  const spellList: Array<{
    key: 'weapon' | 'offhand' | 'mount';
    spell: ActiveSpellSlotState;
    glyph: string;
    subGlyph: string;
    fallback: string;
  }> = [
    {
      key: 'weapon',
      spell: player.spells.weapon,
      glyph: glyphs.weapon,
      subGlyph: glyphs.weaponSub,
      fallback: 'WEAPON',
    },
    {
      key: 'offhand',
      spell: player.spells.offhand,
      glyph: glyphs.offhand,
      subGlyph: glyphs.offhandSub,
      fallback: 'OFFHAND',
    },
    {
      key: 'mount',
      spell: player.spells.mount,
      glyph: glyphs.mount,
      subGlyph: glyphs.mountSub,
      fallback: 'MOUNT',
    },
  ];

  return (
    <div className="hv-hud" aria-label="Combat HUD">
      {/* TOP EDGE ROW */}
      <div className="hv-hud-top">
        {/* TOP-LEFT: HP + Shield + Unbanked Loot Satchel + Auto-Weapon Strip */}
        <div className="hv-hud-tl">
          <div className="hv-hp-card">
            <div className="hv-unskew">
              <div className="hv-hp-header hv-tabular">
                <span className="hv-display" style={{ fontSize: 13, color: classDef.accentColor }}>
                  {classDef.name}
                </span>
                <span>
                  {Math.ceil(player.hp)} / {Math.ceil(player.maxHp)} HP
                </span>
              </div>
              <div className="hv-hp-track">
                <div className={hpClass} style={{ width: `${hpPct}%` }} />
                <div className="hv-hp-segments" />
              </div>
              {player.maxShieldPips > 0 && (
                <div className="hv-shield-pips" aria-label="Shield Pips">
                  {Array.from({ length: player.maxShieldPips }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`hv-shield-pip ${idx < player.shieldPips ? 'hv-shield-pip--active' : ''}`}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="hv-satchel-row">
            <div
              key={satchelPulseKey}
              className={`hv-satchel ${satchelPulseKey > 0 ? 'hv-satchel--pulse' : ''}`}
              title="Unbanked Raid Loot — Extract via Portal to keep 100%!"
            >
              <span className="hv-unskew hv-tabular" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11, color: '#C8C6E8' }}>SATCHEL</span>
                <span className="hv-satchel-shard">◆ {player.unbankedShards}</span>
                {player.greedMultiplier > 1.01 && (
                  <span className="hv-satchel-greed">×{player.greedMultiplier.toFixed(2)}</span>
                )}
                {player.unbankedBossCores > 0 && (
                  <span className="hv-satchel-bp" style={{ background: '#FF1E6E', color: '#F8F7FF' }}>
                    ⬡ {player.unbankedBossCores}
                  </span>
                )}
                {player.unbankedBlueprints.length > 0 && (
                  <span className="hv-satchel-bp">BP ×{player.unbankedBlueprints.length}</span>
                )}
              </span>
            </div>
          </div>

          <div className="hv-weapon-strip" aria-label="Auto-Weapons">
            {Array.from({ length: maxWeaponSlots }).map((_, idx) => {
              const slot = player.weapons[idx];
              if (!slot) {
                return (
                  <div key={`empty-${idx}`} className="hv-weapon-slot hv-weapon-slot--empty">
                    <span className="hv-unskew hv-weapon-abbr">—</span>
                    <div className="hv-weapon-pips">
                      <span className="hv-weapon-pip" />
                      <span className="hv-weapon-pip" />
                      <span className="hv-weapon-pip" />
                      <span className="hv-weapon-pip" />
                    </div>
                  </div>
                );
              }
              const def = getAutoWeaponDef(slot.weaponId);
              const isEvo = Boolean(slot.evolutionId);
              return (
                <div
                  key={slot.weaponId}
                  className={`hv-weapon-slot ${isEvo ? 'hv-weapon-slot--evo' : ''}`}
                  style={{ borderTop: `3px solid ${def.accentColor}` }}
                  title={`${def.name} Lv ${slot.level}${isEvo ? ' (EVOLVED)' : ''}`}
                >
                  <span
                    className="hv-unskew hv-weapon-abbr"
                    style={{ color: isEvo ? '#FFE600' : def.accentColor }}
                  >
                    {WEAPON_ABBR[slot.weaponId] ?? def.name.slice(0, 3).toUpperCase()}
                    {isEvo ? '★' : ''}
                  </span>
                  <div className="hv-weapon-pips">
                    {[1, 2, 3, 4].map((lv) => (
                      <span
                        key={lv}
                        className={`hv-weapon-pip ${
                          isEvo
                            ? 'hv-weapon-pip--evo'
                            : slot.level >= lv
                              ? 'hv-weapon-pip--on'
                              : ''
                        }`}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* TOP-CENTER: Thin Comic XP Bar + Wave/Portal Pill -> Morphs into Boss Ink Bar */}
        <div className="hv-hud-tc">
          <div className="hv-xp-wrap">
            <div className="hv-lvl-pill">
              <span className="hv-unskew hv-tabular" style={{ display: 'inline-block' }}>
                LV {player.level}
              </span>
            </div>
            <div className="hv-xp-track" aria-label="XP Progress">
              <div className="hv-xp-fill" style={{ width: `${xpPct}%` }} />
            </div>
          </div>

          {boss.active ? (
            <div className={`hv-boss-bar ${boss.phase === 2 ? 'hv-boss-bar--p2' : ''}`}>
              <div className="hv-unskew">
                <div className="hv-boss-head">
                  <span className="hv-boss-name">{boss.name}</span>
                  <span className="hv-boss-phase">PHASE {boss.phase}</span>
                  <span className="hv-tabular" style={{ fontSize: 12, fontWeight: 800 }}>
                    {Math.ceil(boss.hp)} / {Math.ceil(boss.maxHp)}
                  </span>
                </div>
                <div className="hv-boss-track">
                  <div
                    className={`hv-boss-fill ${boss.phase === 2 ? 'hv-boss-fill--p2' : ''}`}
                    style={{ width: `${bossPct}%` }}
                  />
                  <div className="hv-boss-phase-notch" />
                </div>
              </div>
            </div>
          ) : (
            <div className={`hv-wave-pill ${extractionOpen ? 'hv-wave-pill--portal' : ''}`}>
              <span
                className="hv-unskew hv-tabular"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}
              >
                <span style={{ color: '#00F0FF' }}>{formatTime(elapsedSec)}</span>
                <span>
                  W{waveNumber}/{totalWaves}
                  {waveTitle ? ` • ${waveTitle}` : ''}
                </span>
                {extractionOpen && (
                  <span style={{ color: '#00F5A0' }}>
                    {bossDefeated
                      ? 'VICTORY RIFT!'
                      : `RIFT OPEN (${Math.ceil(earlyExtractionRemainingSec)}s)`}
                  </span>
                )}
                {extractionProgress > 0.01 && (
                  <span className="hv-portal-bar" title="Extracting">
                    <span
                      className="hv-portal-bar-fill"
                      style={{ display: 'block', width: `${Math.round(extractionProgress * 100)}%` }}
                    />
                  </span>
                )}
              </span>
            </div>
          )}
        </div>

        {/* TOP-RIGHT: Kills, Auto-Aim Badge, Pause Button */}
        <div className="hv-hud-tr">
          <div className="hv-hud-tr-row">
            <div className="hv-stat-chip hv-tabular">
              <span className="hv-unskew" style={{ color: '#FFE600' }}>
                KO {player.kills}
              </span>
            </div>
            <div
              className="hv-stat-chip"
              style={{
                borderColor: player.autoAimLocked ? '#00F5A0' : '#0B0A14',
                color: player.autoAimLocked ? '#00F5A0' : '#B5B3D6',
              }}
              title="Press Tab to toggle Auto-Aim Lock"
            >
              <span className="hv-unskew">{player.autoAimLocked ? 'AIM: AUTO' : 'AIM: FREE'}</span>
            </div>
            <button
              type="button"
              className="hv-btn hv-btn--sm hv-interactive"
              data-ui-interactive="true"
              onClick={() => bridge.dispatch({ type: 'toggle_pause' })}
              aria-label="Pause Game"
            >
              <span>❚❚</span>
            </button>
          </div>
        </div>
      </div>

      {/* BOTTOM DOCK: Dash + 3 Active Spells (KB+M & Gamepad) */}
      {!isTouch && (
        <div className="hv-hud-bottom">
          <div className="hv-spell-dock">
            {/* Dash Slot */}
            <div
              className={`hv-spell-slot ${player.dashCharges > 0 ? 'hv-spell-slot--ready' : ''}`}
              style={{ borderTop: '4px solid #00F0FF' }}
            >
              {dashSweptDeg > 0 && (
                <div
                  className="hv-spell-sweep"
                  style={{
                    background: `conic-gradient(rgba(11,10,20,0.68) 0deg ${dashSweptDeg}deg, transparent ${dashSweptDeg}deg 360deg)`,
                  }}
                />
              )}
              <div className="hv-unskew" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <span className="hv-spell-key">{glyphs.dash}</span>
                <span className="hv-spell-subkey">{glyphs.dashSub}</span>
              </div>
              <div className="hv-dash-pips hv-unskew">
                {Array.from({ length: player.maxDashCharges }).map((_, i) => (
                  <span
                    key={i}
                    className={`hv-dash-pip ${i < player.dashCharges ? 'hv-dash-pip--full' : ''}`}
                  />
                ))}
              </div>
              <span className="hv-unskew hv-spell-label" style={{ color: '#00F0FF' }}>
                DASH
              </span>
            </div>

            {/* 3 Active Spell Slots */}
            {spellList.map(({ key, spell, glyph, subGlyph, fallback }) => {
              const cdRatio = getSpellCooldownRatio(spell);
              const cdDeg = Math.round(cdRatio * 360);
              const isActive = spell.activeRemaining > 0.05;
              const isCooling = spell.cooldownRemaining > 0.05 && !isActive;

              return (
                <div
                  key={key}
                  className={`hv-spell-slot ${isActive ? 'hv-spell-slot--active' : 'hv-spell-slot--ready'}`}
                  style={{ borderTop: `4px solid ${spell.accentColor || '#FFE600'}` }}
                >
                  {isCooling && (
                    <div
                      className="hv-spell-sweep"
                      style={{
                        background: `conic-gradient(rgba(11,10,20,0.78) 0deg ${cdDeg}deg, transparent ${cdDeg}deg 360deg)`,
                      }}
                    />
                  )}
                  <div className="hv-unskew" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    <span className="hv-spell-key">{glyph}</span>
                    <span className="hv-spell-subkey">{subGlyph}</span>
                  </div>
                  <span
                    className="hv-unskew hv-spell-label"
                    style={{ color: isActive ? '#FFE600' : spell.accentColor || '#F8F7FF' }}
                  >
                    {isActive
                      ? `${spell.activeRemaining.toFixed(1)}s`
                      : getShortSpellLabel(spell, fallback)}
                  </span>
                  {isCooling && (
                    <div className="hv-spell-cd-num hv-unskew hv-tabular">
                      {spell.cooldownRemaining >= 10
                        ? Math.ceil(spell.cooldownRemaining)
                        : spell.cooldownRemaining.toFixed(1)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* RESPONSIVE MOBILE TOUCH OVERLAY (deviceType === 'touch') */}
      {isTouch && phase === 'running' && (
        <div className="hv-touch-layer" data-ui-interactive="true">
          <div
            ref={stickZoneRef}
            className="hv-touch-stick-zone"
            onPointerDown={handleStickPointerDown}
            onPointerMove={handleStickPointerMove}
            onPointerUp={handleStickPointerUp}
            onPointerCancel={handleStickPointerUp}
            aria-label="Movement Thumbstick"
          >
            <div
              className="hv-touch-stick-knob"
              style={{ transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)` }}
            />
          </div>

          <div className="hv-touch-actions">
            <button
              type="button"
              className="hv-touch-btn hv-touch-btn--dash"
              onPointerDown={triggerTouchAction('dash')}
            >
              <span>DASH</span>
              <span style={{ fontSize: 11 }}>{player.dashCharges}/{player.maxDashCharges}</span>
            </button>

            {spellList.map(({ key, spell, fallback }) => {
              const cdRatio = getSpellCooldownRatio(spell);
              const cdDeg = Math.round(cdRatio * 360);
              const isCooling = spell.cooldownRemaining > 0.05 && spell.activeRemaining <= 0.05;
              return (
                <button
                  key={key}
                  type="button"
                  className={`hv-touch-btn hv-touch-btn--${key}`}
                  onPointerDown={triggerTouchAction(key)}
                >
                  {isCooling && (
                    <span
                      className="hv-spell-sweep"
                      style={{
                        background: `conic-gradient(rgba(11,10,20,0.8) 0deg ${cdDeg}deg, transparent ${cdDeg}deg 360deg)`,
                      }}
                    />
                  )}
                  <span style={{ position: 'relative', zIndex: 2, fontSize: 10 }}>
                    {isCooling
                      ? `${spell.cooldownRemaining.toFixed(1)}s`
                      : getShortSpellLabel(spell, fallback).slice(0, 6)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
