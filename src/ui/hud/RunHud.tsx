import React, { useEffect, useRef, useState } from 'react';
import { getAutoWeaponDef, getClassDef } from '@data/index';
import type { TouchAdapter } from '@input/TouchAdapter';
import type { TouchAimSlot } from '@input/types';
import type { ActiveSpellSlotState } from '@sim/types';
import type { UiBridge, UiSnapshot } from '@ui/UiBridge';

interface RunHudProps {
  snapshot: UiSnapshot;
  bridge: UiBridge;
  touchAdapter?: TouchAdapter | null;
}

const WEAPON_ABBR: Record<string, string> = {
  arc_cleaver: 'SWD',
  silver_warbow: 'BOW',
  phantom_needles: 'NDL',
  transfixion: 'TRN',
  ricochet_repeater: 'RIC',
  saw_orbitals: 'ORB',
  arc_chain_coil: 'ARC',
  acid_ink_pool: 'ACD',
};

/** Crisp 1-glance action labels for 60px mobile touch buttons & compact HUD dock. */
const SPELL_SHORT_LABELS: Record<string, string> = {
  flash_cleave: 'CLEAVE',
  cleave_wave: 'CLEAVE',
  piercing_volley: 'VOLLEY',
  fan_the_hammer: 'VOLLEY',
  fan_burst: 'VOLLEY',
  aegis_nova: 'SHIELD',
  projectile_erase_nova: 'SHIELD',
  ink_singularity: 'VORTEX',
  gravity_well: 'VORTEX',
  trample_overdrive: 'CHARGE',
  trample_surge: 'CHARGE',
  phase_glide: 'GLIDE',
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

const EARLY_PORTAL_SEC = 300;
const BOSS_SPAWN_SEC = 600;

type ObjectiveTone = 'slay' | 'prep' | 'extract' | 'boss' | 'win';

function computeLiveObjective(snapshot: UiSnapshot): { text: string; tone: ObjectiveTone } {
  const { bossDefeated, boss, extractionOpen, elapsedSec, player, biomeId } = snapshot;
  const isBrimstone = biomeId === 'brimstone_sanctum';
  const bossTitle = (boss.name || (isBrimstone ? 'MALAKOR' : 'FRANKENSTEIN')).toUpperCase();

  if (bossDefeated) {
    return { text: '👑 ENTER CENTER PORTAL TO WIN!', tone: 'win' };
  }
  if (boss.active) {
    return { text: `💀 DEFEAT ${bossTitle}!`, tone: 'boss' };
  }
  if (extractionOpen) {
    return { text: '🟢 EXTRACT AT CENTER • OR STAY FOR BOSS', tone: 'extract' };
  }
  if (elapsedSec < 20 && player.level <= 1) {
    return {
      text: isBrimstone ? '🔥 SLAY DEMONS & GRAB XP' : '⚔ SLAY ZOMBIES & GRAB XP',
      tone: 'slay',
    };
  }
  if (elapsedSec < EARLY_PORTAL_SEC) {
    const rem = Math.max(1, Math.ceil(EARLY_PORTAL_SEC - elapsedSec));
    return { text: `✦ LEVEL UP • PORTAL IN ${formatTime(rem)}`, tone: 'prep' };
  }
  const bossRem = Math.max(1, Math.ceil(BOSS_SPAWN_SEC - elapsedSec));
  return { text: `⚔ SURVIVE • ${bossTitle} IN ${formatTime(bossRem)}`, tone: 'prep' };
}

function getShortSpellLabel(
  spell: ActiveSpellSlotState,
  fallback: string,
  maxLen = 7,
): string {
  const mapped = SPELL_SHORT_LABELS[spell.spellId];
  if (mapped) return mapped.slice(0, maxLen);
  if (!spell.name) return fallback;
  const firstToken = spell.name.split(/[\s-]+/)[0] ?? fallback;
  const cleaned = firstToken
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, maxLen)
    .toUpperCase();
  return cleaned || fallback;
}

interface TouchControlsOverlayProps {
  snapshot: UiSnapshot;
  touchAdapter: TouchAdapter | null;
  spellList: Array<{
    key: 'weapon' | 'offhand' | 'mount';
    spell: ActiveSpellSlotState;
    fallback: string;
  }>;
}

/**
 * Isolated Two-Thumb Touch Controls Overlay:
 * Subscribes directly to `touchAdapter.subscribeVisual` so 60 FPS thumb drags never
 * trigger full HUD re-renders.
 */
const TouchControlsOverlay: React.FC<TouchControlsOverlayProps> = ({
  snapshot,
  touchAdapter,
  spellList,
}) => {
  const { player } = snapshot;
  const cancelZoneRef = useRef<HTMLDivElement | null>(null);
  const [, setVisualTick] = useState(0);

  useEffect(() => {
    if (!touchAdapter) return;
    return touchAdapter.subscribeVisual(() => {
      setVisualTick((t) => (t + 1) & 0x7fffffff);
    });
  }, [touchAdapter]);

  const joy = touchAdapter?.getJoystickVisual();
  const aimPad = touchAdapter?.getAimPadVisual();
  const drag = touchAdapter?.getActionDragVisual();
  const showManualAimPad = !player.autoAimLocked || !player.autoAttackEnabled;

  useEffect(() => {
    if (!showManualAimPad) {
      touchAdapter?.resetAimPad();
    }
  }, [showManualAimPad, touchAdapter]);

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events may not have an active native pointer ID
    }
    touchAdapter?.onJoystickPointerDown(e.pointerId, e.clientX, e.clientY);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    touchAdapter?.onJoystickPointerMove(e.pointerId, e.clientX, e.clientY);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    touchAdapter?.onJoystickPointerUp(e.pointerId);
  };

  const handleAimPadDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events may not have an active native pointer ID
    }
    touchAdapter?.onAimPadPointerDown(e.pointerId, e.clientX, e.clientY);
  };

  const handleAimPadMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    touchAdapter?.onAimPadPointerMove(e.pointerId, e.clientX, e.clientY);
  };

  const handleAimPadUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    touchAdapter?.onAimPadPointerUp(e.pointerId);
  };

  const handleActionDown = (slot: TouchAimSlot) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events may not have an active native pointer ID
    }
    touchAdapter?.onActionPointerDown(slot, e.pointerId, e.clientX, e.clientY);
  };

  const handleActionMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const cancelRect = cancelZoneRef.current?.getBoundingClientRect() ?? null;
    touchAdapter?.onActionPointerMove(e.pointerId, e.clientX, e.clientY, cancelRect);
  };

  const handleActionUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    touchAdapter?.onActionPointerUp(e.pointerId);
  };

  const handleActionCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    touchAdapter?.onActionPointerCancel(e.pointerId);
  };

  const isDashDragging = drag?.slot === 'dash' && drag.dragging;
  const isDashCancelled = isDashDragging && drag.cancelled;
  const dashCharge1Fill = player.dashCharges >= 1 ? 1 : player.dashRechargeRatio;
  const dashCharge2Fill =
    player.maxDashCharges < 2
      ? 0
      : player.dashCharges >= 2
        ? 1
        : player.dashCharges === 1
          ? player.dashRechargeRatio
          : 0;

  return (
    <div className="hv-touch-layer" data-ui-interactive="true">
      {/* LEFT 48% FLOATING DYNAMIC JOYSTICK SURFACE */}
      <div
        className="hv-touch-joy-surface"
        onPointerDown={handleJoyDown}
        onPointerMove={handleJoyMove}
        onPointerUp={handleJoyUp}
        onPointerCancel={handleJoyUp}
        onLostPointerCapture={handleJoyUp}
        aria-label="Floating Movement Joystick"
      >
        {!joy?.active && (
          <div className="hv-touch-joy-hint" aria-hidden="true">
            MOVE
          </div>
        )}
      </div>

      {joy?.active && (
        <>
          <div
            className="hv-touch-joy-ring"
            style={{ left: joy.originX, top: joy.originY }}
            aria-hidden="true"
          />
          <div
            className="hv-touch-joy-knob"
            style={{ left: joy.knobX, top: joy.knobY }}
            aria-hidden="true"
          />
        </>
      )}

      {/* RIGHT 52% TWIN-STICK MANUAL AIM / HOLD-FIRE PAD (strictly below right-thumb skill fan) */}
      {showManualAimPad && (
        <div
          className="hv-touch-aim-surface"
          onPointerDown={handleAimPadDown}
          onPointerMove={handleAimPadMove}
          onPointerUp={handleAimPadUp}
          onPointerCancel={handleAimPadUp}
          onLostPointerCapture={handleAimPadUp}
          aria-label={!player.autoAimLocked ? 'Manual Aim Pad' : 'Hold to Fire Pad'}
        >
          {!aimPad?.active && (
            <div className="hv-touch-aim-hint" aria-hidden="true">
              {!player.autoAimLocked ? 'AIM' : 'FIRE'}
            </div>
          )}
        </div>
      )}

      {showManualAimPad && aimPad?.active && (
        <>
          <div
            className="hv-touch-aim-ring"
            style={{ left: aimPad.originX, top: aimPad.originY }}
            aria-hidden="true"
          />
          <div
            className="hv-touch-aim-knob"
            style={{ left: aimPad.knobX, top: aimPad.knobY }}
            aria-hidden="true"
          />
        </>
      )}

      {/* RIGHT-THUMB ERGONOMIC ACTION FAN */}
      <div className="hv-touch-actions">
        {/* Popping Cancel Zone Badge (visible ONLY while dragging an aimable slot) */}
        {drag?.dragging && (
          <div
            ref={cancelZoneRef}
            className={`hv-touch-cancel-zone ${drag.cancelled ? 'hv-touch-cancel-zone--hot' : ''}`}
            aria-label="Cancel Cast Zone"
          >
            <span className="hv-unskew">{drag.cancelled ? '✕ RELEASE' : '✕ CANCEL'}</span>
          </div>
        )}

        {/* Giant 76px DASH Anchor with 2-Charge Arc Ring */}
        <button
          type="button"
          className={`hv-touch-btn hv-touch-btn--dash ${
            isDashCancelled
              ? 'hv-touch-btn--cancelled'
              : isDashDragging
                ? 'hv-touch-btn--dragging'
                : ''
          }`}
          onPointerDown={handleActionDown('dash')}
          onPointerMove={handleActionMove}
          onPointerUp={handleActionUp}
          onPointerCancel={handleActionCancel}
          onLostPointerCapture={handleActionCancel}
          aria-label="Dash — Tap or Drag to Aim"
        >
          <svg
            width="84"
            height="84"
            viewBox="0 0 84 84"
            style={{ position: 'absolute', inset: -7.5, pointerEvents: 'none' }}
            aria-hidden="true"
          >
            {/* Left charge arc */}
            <circle
              cx="42"
              cy="42"
              r="39"
              fill="none"
              stroke="rgba(11,10,20,0.65)"
              strokeWidth="4.5"
              strokeDasharray="114 132"
              strokeDashoffset="-6"
              transform="rotate(90 42 42)"
            />
            <circle
              cx="42"
              cy="42"
              r="39"
              fill="none"
              stroke="#FFE600"
              strokeWidth="4.5"
              strokeDasharray={`${Math.round(114 * dashCharge1Fill)} 246`}
              strokeDashoffset="-6"
              transform="rotate(90 42 42)"
            />
            {/* Right charge arc */}
            {player.maxDashCharges >= 2 && (
              <>
                <circle
                  cx="42"
                  cy="42"
                  r="39"
                  fill="none"
                  stroke="rgba(11,10,20,0.65)"
                  strokeWidth="4.5"
                  strokeDasharray="114 132"
                  strokeDashoffset="-128"
                  transform="rotate(90 42 42)"
                />
                <circle
                  cx="42"
                  cy="42"
                  r="39"
                  fill="none"
                  stroke="#F8F7FF"
                  strokeWidth="4.5"
                  strokeDasharray={`${Math.round(114 * dashCharge2Fill)} 246`}
                  strokeDashoffset="-128"
                  transform="rotate(90 42 42)"
                />
              </>
            )}
          </svg>
          <div className="hv-touch-btn-inner">
            <span style={{ fontSize: 14, lineHeight: 1 }}>DASH</span>
            <span style={{ fontSize: 11, opacity: 0.88 }}>
              {player.dashCharges}/{player.maxDashCharges}
            </span>
          </div>
          {isDashDragging && drag && (
            <span
              className={`hv-touch-aim-nub ${drag.cancelled ? 'hv-touch-aim-nub--cancel' : ''}`}
              style={{ transform: `translate(${drag.dragX}px, ${drag.dragY}px)` }}
            />
          )}
        </button>

        {/* 3 Ergonomic 60px Spell Arc Buttons (Tap = Auto-Aim, Hold-Drag = Aim Preview) */}
        {spellList.map(({ key, spell, fallback }) => {
          const cdRatio = getSpellCooldownRatio(spell);
          const cdDeg = Math.round(cdRatio * 360);
          const isActive = spell.activeRemaining > 0.05;
          const isCooling = spell.cooldownRemaining > 0.05 && !isActive;
          const isDragging = drag?.slot === key && drag.dragging;
          const isCancelled = isDragging && drag.cancelled;

          return (
            <button
              key={key}
              type="button"
              className={`hv-touch-btn hv-touch-btn--${key} ${
                isCancelled
                  ? 'hv-touch-btn--cancelled'
                  : isDragging
                    ? 'hv-touch-btn--dragging'
                    : isActive
                      ? 'hv-touch-btn--active-buff'
                      : ''
              }`}
              onPointerDown={handleActionDown(key)}
              onPointerMove={handleActionMove}
              onPointerUp={handleActionUp}
              onPointerCancel={handleActionCancel}
              onLostPointerCapture={handleActionCancel}
              aria-label={`${spell.name || fallback} — Tap or Drag to Aim`}
            >
              <div className="hv-touch-btn-inner">
                {isCooling && (
                  <span
                    className="hv-spell-sweep"
                    style={{
                      background: `conic-gradient(rgba(11,10,20,0.82) 0deg ${cdDeg}deg, transparent ${cdDeg}deg 360deg)`,
                    }}
                  />
                )}
                <span
                  style={{
                    position: 'relative',
                    zIndex: 2,
                    fontSize: isCooling ? 14 : 10,
                    color: isCooling
                      ? '#F8F7FF'
                      : isActive
                        ? '#FFE600'
                        : spell.accentColor || '#F8F7FF',
                    textShadow: '1.5px 1.5px 0 #0B0A14',
                    lineHeight: 1.05,
                  }}
                >
                  {isCooling
                    ? spell.cooldownRemaining >= 10
                      ? Math.ceil(spell.cooldownRemaining)
                      : spell.cooldownRemaining.toFixed(1)
                    : isActive
                      ? `${spell.activeRemaining.toFixed(1)}s`
                      : getShortSpellLabel(spell, fallback, 6)}
                </span>
              </div>
              {isDragging && drag && (
                <span
                  className={`hv-touch-aim-nub ${drag.cancelled ? 'hv-touch-aim-nub--cancel' : ''}`}
                  style={{ transform: `translate(${drag.dragX}px, ${drag.dragY}px)` }}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const RunHud: React.FC<RunHudProps> = ({ snapshot, bridge, touchAdapter = null }) => {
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
    save,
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

  const hpPct = player.maxHp > 0 ? Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100)) : 0;
  const hpClass =
    hpPct > 55
      ? 'hv-hp-fill hv-hp-fill--healthy'
      : hpPct > 28
        ? 'hv-hp-fill hv-hp-fill--warn'
        : 'hv-hp-fill';
  const xpPct =
    player.xpToNext > 0 ? Math.max(0, Math.min(100, (player.xp / player.xpToNext) * 100)) : 0;
  const bossPct = boss.maxHp > 0 ? Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100)) : 0;

  const isGamepad = deviceType === 'gamepad';
  const isTouch = deviceType === 'touch';

  const glyphs = isGamepad
    ? {
        dash: 'LB',
        dashSub: 'A',
        weapon: player.autoAttackEnabled ? 'RT' : 'X',
        weaponSub: player.autoAttackEnabled ? 'X' : '',
        offhand: 'LT',
        offhandSub: 'B',
        mount: 'RB',
        mountSub: 'Y',
      }
    : {
        dash: 'SPC',
        dashSub: 'SHF',
        weapon: 'Q',
        weaponSub: player.autoAttackEnabled ? 'LMB' : '',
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

  const autoCastOn = save.settings.autoCastActives;
  const objective = computeLiveObjective(snapshot);
  const showControlTip = phase === 'running' && elapsedSec < 6;
  const controlTipOpacity =
    elapsedSec <= 4.5 ? 1 : Math.max(0, Math.min(1, (6 - elapsedSec) / 1.5));

  return (
    <div className="hv-hud" aria-label="Combat HUD">
      {isTouch ? (
        /* ULTRA-SLIM MOBILE LANDSCAPE TOP STRIP (<= 42px tall) + LIVE OBJECTIVE */
        <div className="hv-mobile-hud-stack">
          <div className="hv-mobile-hud-top">
          <div className="hv-m-vitals">
            <div className="hv-m-hp-box">
              <div className="hv-unskew">
                <div className="hv-m-hp-track">
                  <div className={hpClass} style={{ width: `${hpPct}%` }} />
                  <div className="hv-m-hp-text hv-tabular">
                    {Math.ceil(player.hp)}/{Math.ceil(player.maxHp)}
                  </div>
                </div>
                {player.maxShieldPips > 0 && (
                  <div className="hv-shield-pips" style={{ marginTop: 2, gap: 2 }}>
                    {Array.from({ length: player.maxShieldPips }).map((_, idx) => (
                      <div
                        key={idx}
                        className={`hv-shield-pip ${idx < player.shieldPips ? 'hv-shield-pip--active' : ''}`}
                        style={{ height: 4 }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div
              key={satchelPulseKey}
              className={`hv-m-satchel hv-tabular ${satchelPulseKey > 0 ? 'hv-satchel--pulse' : ''}`}
            >
              <span className="hv-unskew">
                ◆ {player.unbankedShards}
                {player.unbankedBlueprints.length > 0 ? ` • BP×${player.unbankedBlueprints.length}` : ''}
              </span>
            </div>

            <div className="hv-m-weapons" aria-label="Equipped Auto-Weapons">
              {Array.from({ length: maxWeaponSlots }).map((_, idx) => {
                const slot = player.weapons[idx];
                const def = slot ? getAutoWeaponDef(slot.weaponId) : null;
                return (
                  <span
                    key={idx}
                    className="hv-m-wdot"
                    style={{
                      background: slot
                        ? slot.evolutionId
                          ? '#FFE600'
                          : def?.accentColor ?? '#00F0FF'
                        : '#121120',
                      opacity: slot ? 1 : 0.38,
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="hv-m-center">
            <div className="hv-m-xp-row">
              <span className="hv-m-lvl hv-tabular">LV {player.level}</span>
              <div className="hv-m-xp-track">
                <div className="hv-xp-fill" style={{ width: `${xpPct}%` }} />
              </div>
            </div>

            {boss.active ? (
              <div className="hv-m-boss-strip">
                <span className="hv-unskew hv-display" style={{ fontSize: 11, color: '#FFE600', whiteSpace: 'nowrap' }}>
                  P{boss.phase}
                </span>
                <div className="hv-boss-track" style={{ flex: 1, height: 10 }}>
                  <div
                    className={`hv-boss-fill ${boss.phase === 2 ? 'hv-boss-fill--p2' : ''}`}
                    style={{ width: `${bossPct}%` }}
                  />
                  <div className="hv-boss-phase-notch" />
                </div>
                <span className="hv-unskew hv-tabular" style={{ fontSize: 10, fontWeight: 800 }}>
                  {Math.ceil(boss.hp)}
                </span>
              </div>
            ) : (
              <div
                className={`hv-m-wave-strip hv-tabular ${extractionOpen ? 'hv-wave-pill--portal' : ''}`}
              >
                <span className="hv-unskew" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ color: '#00F0FF' }}>{formatTime(elapsedSec)}</span>
                  <span>
                    W{waveNumber}/{totalWaves}
                  </span>
                  <span style={{ color: '#FFE600' }}>KO {player.kills}</span>
                  {extractionOpen && (
                    <span style={{ color: '#00F5A0' }}>
                      {bossDefeated ? 'RIFT!' : `RIFT ${Math.ceil(earlyExtractionRemainingSec)}s`}
                    </span>
                  )}
                  {extractionProgress > 0.01 && (
                    <span className="hv-portal-bar" style={{ width: 46, height: 6 }}>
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

          <div className="hv-m-controls">
            <button
              type="button"
              className={`hv-btn hv-btn--sm hv-m-top-btn hv-interactive ${
                player.autoAimLocked ? 'hv-hot-toggle--auto' : 'hv-hot-toggle--manual'
              }`}
              data-ui-interactive="true"
              onClick={() => bridge.dispatch({ type: 'toggle_auto_aim' })}
              aria-label="Toggle Auto-Aim or Manual Aim"
              aria-pressed={player.autoAimLocked}
            >
              <span>{player.autoAimLocked ? 'AIM:AUTO' : 'AIM:MAN'}</span>
            </button>
            <button
              type="button"
              className={`hv-btn hv-btn--sm hv-m-top-btn hv-interactive ${
                player.autoAttackEnabled ? 'hv-hot-toggle--atk-auto' : 'hv-hot-toggle--atk-hold'
              }`}
              data-ui-interactive="true"
              onClick={() => bridge.dispatch({ type: 'toggle_auto_attack' })}
              aria-label="Toggle Auto-Attack or Hold to Fire"
              aria-pressed={player.autoAttackEnabled}
            >
              <span>{player.autoAttackEnabled ? 'ATK:AUTO' : 'ATK:HOLD'}</span>
            </button>
            <button
              type="button"
              className={`hv-btn hv-btn--sm hv-m-top-btn hv-interactive ${autoCastOn ? 'hv-btn--emerald' : ''}`}
              data-ui-interactive="true"
              onClick={() =>
                bridge.dispatch({
                  type: 'update_settings',
                  patch: { autoCastActives: !autoCastOn },
                })
              }
              aria-label="Toggle Auto-Cast Active Skills"
              aria-pressed={autoCastOn}
            >
              <span>SKL</span>
            </button>
            <button
              type="button"
              className="hv-btn hv-btn--sm hv-m-top-btn hv-interactive"
              data-ui-interactive="true"
              onClick={() => bridge.dispatch({ type: 'toggle_pause' })}
              aria-label="Pause Game"
            >
              <span>❚❚</span>
            </button>
          </div>
          </div>

          <div className={`hv-objective-pill hv-objective-pill--mobile hv-objective-pill--${objective.tone}`}>
            <span className="hv-unskew hv-tabular">{objective.text}</span>
          </div>
        </div>
      ) : (
        /* DESKTOP & STEAM DECK TOP EDGE ROW */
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

            <div className={`hv-objective-pill hv-objective-pill--${objective.tone}`}>
              <span className="hv-unskew hv-tabular">{objective.text}</span>
            </div>
          </div>

          {/* TOP-RIGHT: Kills, HoT Aim/Attack Mode Toggles, Pause Button */}
          <div className="hv-hud-tr">
            <div className="hv-hud-tr-row">
              <div className="hv-stat-chip hv-tabular">
                <span className="hv-unskew" style={{ color: '#FFE600' }}>
                  KO {player.kills}
                </span>
              </div>
              <button
                type="button"
                className={`hv-btn hv-btn--sm hv-hot-toggle hv-interactive ${
                  player.autoAimLocked ? 'hv-hot-toggle--auto' : 'hv-hot-toggle--manual'
                }`}
                data-ui-interactive="true"
                onClick={() => bridge.dispatch({ type: 'toggle_auto_aim' })}
                title="Toggle Auto-Aim / Cursor Aim (Tab)"
                aria-label="Toggle Auto-Aim"
                aria-pressed={player.autoAimLocked}
              >
                <span>{player.autoAimLocked ? 'AIM: AUTO' : 'AIM: MANUAL'}</span>
              </button>
              <button
                type="button"
                className={`hv-btn hv-btn--sm hv-hot-toggle hv-interactive ${
                  player.autoAttackEnabled ? 'hv-hot-toggle--atk-auto' : 'hv-hot-toggle--atk-hold'
                }`}
                data-ui-interactive="true"
                onClick={() => bridge.dispatch({ type: 'toggle_auto_attack' })}
                title="Toggle Auto-Attack / Hold LMB to Fire (T)"
                aria-label="Toggle Auto-Attack"
                aria-pressed={player.autoAttackEnabled}
              >
                <span>{player.autoAttackEnabled ? 'ATK: AUTO' : 'ATK: HOLD'}</span>
              </button>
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
      )}

      {/* BOTTOM DOCK: Dash + 3 Active Spells (KB+M & Gamepad ONLY) */}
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
                    {subGlyph && <span className="hv-spell-subkey">{subGlyph}</span>}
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

      {/* GENTLE 5-SECOND FADING CONTROL TIP (non-blocking) */}
      {showControlTip && (
        <div
          className={`hv-control-tip ${isTouch ? 'hv-control-tip--touch' : ''}`}
          style={{ opacity: controlTipOpacity }}
          aria-live="polite"
        >
          <span className="hv-unskew">
            {isTouch
              ? !player.autoAimLocked
                ? 'Left Thumb: Move  •  Drag Right Half: Aim  •  Tap Buttons for Skills'
                : 'Left Thumb: Move  •  Tap AIM/ATK to Toggle  •  Tap Right Buttons for Skills'
              : 'WASD: Move  •  Tab: Auto/Manual Aim  •  T: Auto/Hold Attack  •  Space: Dash  •  Q/E/R: Skills'}
          </span>
        </div>
      )}

      {/* BRAWL STARS / HADES MOBILE FLOATING JOYSTICK + DRAG-TO-AIM FAN */}
      {isTouch && phase === 'running' && (
        <TouchControlsOverlay
          snapshot={snapshot}
          touchAdapter={touchAdapter}
          spellList={spellList}
        />
      )}
    </div>
  );
};
