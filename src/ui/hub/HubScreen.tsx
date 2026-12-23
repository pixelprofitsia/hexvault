import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CLASSES,
  DEEDS,
  GEAR_ITEMS,
  getClassDef,
  getGearBySlot,
  getGearDef,
  getRaidBiome,
  RAID_BIOMES,
} from '@data/index';
import type { CampStationKind, GearItemDef, GearSlot, GearStatKey, RaidBiomeId } from '@data/schemas';
import type { TouchAdapter } from '@input/TouchAdapter';
import type { TouchAimSlot } from '@input/types';
import type { SaveState, VisualSettings } from '@sim/meta/SaveSchema';
import type { UiBridge, UiSnapshot } from '@ui/UiBridge';

export interface HubScreenProps {
  snapshot: UiSnapshot;
  bridge: UiBridge;
  touchAdapter?: TouchAdapter | null;
  onDrawerOpenChange?: (open: boolean) => void;
}

type CampDrawerKind = 'armory' | 'stables' | 'deeds';

const SLOTS: readonly { slot: GearSlot; label: string }[] = [
  { slot: 'weapon', label: 'WEAPON' },
  { slot: 'offhand', label: 'OFFHAND' },
  { slot: 'cape', label: 'CAPE' },
  { slot: 'mount', label: 'MOUNT' },
];

const PREVIEW_ASSETS = {
  knight: './assets/preview_knight.png',
  archer: './assets/preview_archer.png',
  warhorse: './assets/preview_warhorse.png',
  sword: './assets/preview_sword.png',
  warbow: './assets/preview_warbow.png',
  shield: './assets/preview_shield.png',
} as const;

const STAT_LABELS: Record<GearStatKey, string> = {
  moveSpeedPct: 'Speed',
  areaPct: 'Size',
  dashCdPct: 'Dash CD',
  satchelBonusPct: 'Shards',
  pickupRadiusPct: 'Magnet',
  damagePct: 'Damage',
  maxHpFlat: 'Max HP',
  critChancePct: 'Crit',
  hazardSlowResistPct: 'Slow Res',
  shieldRegenSec: 'Shield CD',
};

function formatStatChip(key: GearStatKey, value: number): string {
  if (key === 'maxHpFlat') return `${value >= 0 ? '+' : ''}${Math.round(value)} ${STAT_LABELS[key]}`;
  if (key === 'shieldRegenSec') return `${value}s ${STAT_LABELS[key]}`;
  if (key === 'dashCdPct') {
    const pct = Math.round(value * 100);
    return `-${Math.abs(pct)}% ${STAT_LABELS[key]}`;
  }
  const pct = Math.round(value * 100);
  return `${pct >= 0 ? '+' : ''}${pct}% ${STAT_LABELS[key]}`;
}

function getActiveStatChips(item: GearItemDef, level: number): string[] {
  const totals: Partial<Record<GearStatKey, number>> = { ...item.baseStats };
  let totalCdRed = 0;

  for (const tier of item.upgradeTiers) {
    if (tier.level > level) break;
    if (tier.cdReductionPct) {
      totalCdRed += tier.cdReductionPct;
    }
    for (const [k, v] of Object.entries(tier.statDelta)) {
      const statKey = k as GearStatKey;
      totals[statKey] = (totals[statKey] ?? 0) + (v as number);
    }
  }

  const chips: string[] = [];
  for (const [k, v] of Object.entries(totals)) {
    if (typeof v === 'number' && Math.abs(v) > 0.0001) {
      chips.push(formatStatChip(k as GearStatKey, v));
    }
  }
  if (totalCdRed > 0.001) {
    chips.push(`-${Math.round(totalCdRed * 100)}% Skill CD`);
  }
  return chips;
}

function canAffordItemAction(item: GearItemDef, save: Readonly<SaveState>): 'upgrade' | 'craft' | null {
  const owned = save.ownedGear[item.id];
  if (owned) {
    if (owned.level >= 5) return null;
    const nextTier = item.upgradeTiers.find((t) => t.level === owned.level + 1);
    if (!nextTier) return null;
    const shardCost = nextTier.shardCost;
    const coreCost = nextTier.bossCoreCost ?? 0;
    return save.shards >= shardCost && save.bossCores >= coreCost ? 'upgrade' : null;
  }
  if (!item.craftCost) return null;
  const hasBp = save.unlockedBlueprints.includes(item.craftCost.blueprintId);
  if (!hasBp) return null;
  const shardCost = item.craftCost.shards;
  const coreCost = item.craftCost.bossCores ?? 0;
  return save.shards >= shardCost && save.bossCores >= coreCost ? 'craft' : null;
}

function slotHasActionableUpgrade(slot: GearSlot, save: Readonly<SaveState>): boolean {
  return getGearBySlot(slot).some((item) => canAffordItemAction(item, save) !== null);
}

function anyGearUpgradeAvailable(save: Readonly<SaveState>): boolean {
  return GEAR_ITEMS.some((item) => canAffordItemAction(item, save) !== null);
}

function GearThumb({ item, size = 30 }: { item: GearItemDef; size?: number }) {
  if (item.id === 'arc_cleaver') {
    return <img src={PREVIEW_ASSETS.sword} alt="" draggable={false} />;
  }
  if (item.id === 'silver_warbow') {
    return <img src={PREVIEW_ASSETS.warbow} alt="" draggable={false} />;
  }
  if (item.id === 'aegis_grimoire') {
    return <img src={PREVIEW_ASSETS.shield} alt="" draggable={false} />;
  }
  if (item.id === 'volt_strider') {
    return <img src={PREVIEW_ASSETS.warhorse} alt="" draggable={false} />;
  }

  const c = item.accentColor || '#00F0FF';
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      {item.slot === 'cape' ? (
        <path
          d="M16 4 L25 9 L23 28 L16 23 L9 28 L7 9 Z"
          fill={c}
          stroke="#0B0A14"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      ) : item.id === 'ricochet_repeater' ? (
        <g stroke="#0B0A14" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="5,24 14,10 19,20 27,8" fill="none" stroke={c} strokeWidth="3.5" />
          <circle cx="27" cy="8" r="3.5" fill="#FFE600" />
        </g>
      ) : item.id === 'vortex_lantern' ? (
        <g stroke="#0B0A14" strokeWidth="2.2">
          <polygon points="10,10 22,10 25,25 7,25" fill={c} />
          <circle cx="16" cy="18" r="4" fill="#F8F7FF" />
          <path d="M11 10 Q16 4 21 10" fill="none" stroke="#FFE600" strokeWidth="2.4" />
        </g>
      ) : (
        <path
          d="M4 18 Q11 8 16 12 Q21 8 28 18 Q21 24 16 20 Q11 24 4 18 Z"
          fill={c}
          stroke="#0B0A14"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

/**
 * Lightweight Mobile Touch Controls for Live Walkable Camp:
 * Floating left joystick + right DASH & CHARGE buttons so mobile players can
 * explore Camp, vault the paddock fence, and summon their Warhorse smoothly!
 */
const CampTouchControls: React.FC<{
  snapshot: UiSnapshot;
  touchAdapter: TouchAdapter | null;
  onPlayerMove: () => void;
}> = ({ snapshot, touchAdapter, onPlayerMove }) => {
  const { player } = snapshot;
  const [, setVisualTick] = useState(0);

  useEffect(() => {
    if (!touchAdapter) return;
    return touchAdapter.subscribeVisual(() => {
      setVisualTick((t) => (t + 1) & 0x7fffffff);
      if (touchAdapter.getJoystickVisual().active) {
        onPlayerMove();
      }
    });
  }, [touchAdapter, onPlayerMove]);

  const joy = touchAdapter?.getJoystickVisual();
  const mountSpell = player.spells.mount;
  const mountCooling = mountSpell.cooldownRemaining > 0.05 && mountSpell.activeRemaining <= 0.05;

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events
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

  const handleTapAction = (slot: TouchAimSlot) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events
    }
    touchAdapter?.onActionPointerDown(slot, e.pointerId, e.clientX, e.clientY);
  };

  const handleTapUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    touchAdapter?.onActionPointerUp(e.pointerId);
  };

  const handleTapCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    touchAdapter?.onActionPointerCancel(e.pointerId);
  };

  return (
    <div className="hv-touch-layer" data-ui-interactive="true">
      <div
        className="hv-touch-joy-surface"
        onPointerDown={handleJoyDown}
        onPointerMove={handleJoyMove}
        onPointerUp={handleJoyUp}
        onPointerCancel={handleJoyUp}
        onLostPointerCapture={handleJoyUp}
        aria-label="Camp Movement Joystick"
      >
        {!joy?.active && (
          <div className="hv-touch-joy-hint" aria-hidden="true">
            WALK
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

      <div className="hv-touch-actions hv-touch-actions--camp">
        <button
          type="button"
          className="hv-touch-btn hv-touch-btn--dash"
          onPointerDown={handleTapAction('dash')}
          onPointerUp={handleTapUp}
          onPointerCancel={handleTapCancel}
          onLostPointerCapture={handleTapCancel}
          aria-label="Dash in Camp"
        >
          <div className="hv-touch-btn-inner">
            <span style={{ fontSize: 14, lineHeight: 1 }}>DASH</span>
            <span style={{ fontSize: 11, opacity: 0.88 }}>
              {player.dashCharges}/{player.maxDashCharges}
            </span>
          </div>
        </button>

        <button
          type="button"
          className={`hv-touch-btn hv-touch-btn--mount ${
            mountSpell.activeRemaining > 0.05 ? 'hv-touch-btn--active-buff' : ''
          }`}
          onPointerDown={handleTapAction('mount')}
          onPointerUp={handleTapUp}
          onPointerCancel={handleTapCancel}
          onLostPointerCapture={handleTapCancel}
          aria-label="Summon Warhorse in Camp"
        >
          <div className="hv-touch-btn-inner">
            <span style={{ fontSize: 10.5, color: '#FFE600', textShadow: '1.5px 1.5px 0 #0B0A14' }}>
              {mountCooling ? `${mountSpell.cooldownRemaining.toFixed(0)}s` : 'CHARGE'}
            </span>
          </div>
        </button>
      </div>
    </div>
  );
};

export const HubScreen: React.FC<HubScreenProps> = ({
  snapshot,
  bridge,
  touchAdapter = null,
  onDrawerOpenChange,
}) => {
  const { save, activeCampStation, campGateProgress, deviceType } = snapshot;
  const [activeDrawer, setActiveDrawer] = useState<CampDrawerKind | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<GearSlot>('weapon');
  const [dollBounceKey, setDollBounceKey] = useState(0);
  const [walkHintVisible, setWalkHintVisible] = useState(true);
  const moveTimerStartedRef = useRef(false);
  const hintTimerRef = useRef<number | null>(null);

  const isTouch = deviceType === 'touch';
  const hasAnyUpgrade = anyGearUpgradeAvailable(save);
  const selectedClass = getClassDef(save.selectedClassId);
  const selectedBiome = getRaidBiome(save.selectedBiomeId);
  const equippedMount = getGearDef(save.equippedGear.mount);
  const slotItems = getGearBySlot(selectedSlot);
  const mountItems = getGearBySlot('mount');

  // Notify controller (main.ts) whenever drawer opens/closes + reset on unmount
  useEffect(() => {
    onDrawerOpenChange?.(activeDrawer !== null);
  }, [activeDrawer, onDrawerOpenChange]);

  useEffect(() => {
    return () => {
      onDrawerOpenChange?.(false);
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
        hintTimerRef.current = null;
      }
    };
  }, [onDrawerOpenChange]);

  const startHintFadeCountdown = useCallback(() => {
    if (moveTimerStartedRef.current) return;
    moveTimerStartedRef.current = true;
    hintTimerRef.current = window.setTimeout(() => {
      hintTimerRef.current = null;
      setWalkHintVisible(false);
    }, 6000);
  }, []);

  // Keep latest state in refs for stable keyboard handler
  const drawerRef = useRef(activeDrawer);
  drawerRef.current = activeDrawer;
  const stationRef = useRef<CampStationKind | null>(activeCampStation);
  stationRef.current = activeCampStation;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        startHintFadeCountdown();
      }

      if (drawerRef.current !== null) {
        if (e.code === 'Escape') {
          e.preventDefault();
          setActiveDrawer(null);
        }
        return;
      }

      const st = stationRef.current;
      if (!st) return;

      if (e.code === 'KeyE' || e.code === 'Enter') {
        e.preventDefault();
        if (st === 'raid_gate') {
          bridge.dispatch({ type: 'deploy_run' });
        } else {
          setActiveDrawer(st);
          setWalkHintVisible(false);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bridge, startHintFadeCountdown]);

  const openDrawer = (drawer: CampDrawerKind) => {
    setActiveDrawer(drawer);
    setWalkHintVisible(false);
  };

  const closeDrawer = () => {
    setActiveDrawer(null);
  };

  const handleSelectClass = (classId: string) => {
    bridge.dispatch({ type: 'select_class', classId });
    setDollBounceKey((k) => k + 1);
  };

  const handleSelectBiome = (biomeId: RaidBiomeId) => {
    bridge.dispatch({ type: 'select_biome', biomeId });
  };

  const handleEquipGear = (gearId: string) => {
    bridge.dispatch({ type: 'equip_gear', gearId });
    setDollBounceKey((k) => k + 1);
  };

  const handleUpgradeGear = (gearId: string) => {
    bridge.dispatch({ type: 'upgrade_gear', gearId });
    setDollBounceKey((k) => k + 1);
  };

  const handleCraftBlueprint = (gearId: string) => {
    bridge.dispatch({ type: 'craft_blueprint', gearId });
    setDollBounceKey((k) => k + 1);
  };

  const patchSettings = (patch: Partial<VisualSettings>) => {
    bridge.dispatch({ type: 'update_settings', patch });
  };

  const renderStructuredGearCard = (item: GearItemDef) => {
    const owned = save.ownedGear[item.id];
    const curLv = owned?.level ?? 1;
    const isEquipped = save.equippedGear[item.slot] === item.id;
    const hasBlueprint = item.craftCost
      ? save.unlockedBlueprints.includes(item.craftCost.blueprintId)
      : true;

    const nextTier = owned ? item.upgradeTiers.find((t) => t.level === curLv + 1) : undefined;
    const upgradeShardCost = nextTier?.shardCost ?? 0;
    const upgradeCoreCost = nextTier?.bossCoreCost ?? 0;
    const canUpgrade =
      Boolean(owned && nextTier) &&
      save.shards >= upgradeShardCost &&
      save.bossCores >= upgradeCoreCost;

    const craftShardCost = item.craftCost?.shards ?? 60;
    const craftCoreCost = item.craftCost?.bossCores ?? 0;
    const canCraft =
      !owned && hasBlueprint && save.shards >= craftShardCost && save.bossCores >= craftCoreCost;

    const statChips = getActiveStatChips(item, owned ? curLv : 1);

    const nextDeltaParts: string[] = [];
    if (nextTier) {
      for (const [k, v] of Object.entries(nextTier.statDelta)) {
        nextDeltaParts.push(formatStatChip(k as GearStatKey, v as number));
      }
      if (nextTier.cdReductionPct) {
        nextDeltaParts.push(`-${Math.round(nextTier.cdReductionPct * 100)}% CD`);
      }
    }

    return (
      <div
        key={item.id}
        className={`hv-gear-card ${isEquipped ? 'hv-gear-card--equipped' : ''} ${
          !owned && !hasBlueprint ? 'hv-gear-card--locked' : ''
        }`}
      >
        <div className="hv-gear-head">
          <div className="hv-gear-identity">
            <span className="hv-gear-icon" aria-hidden="true">
              <GearThumb item={item} size={28} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="hv-display hv-gear-name" style={{ color: item.accentColor }}>
                {item.name}
              </div>
              {owned ? (
                <div className="hv-gear-level-row">
                  <div className="hv-gear-dots" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((lv) => (
                      <span
                        key={lv}
                        className={`hv-gear-dot ${lv <= curLv ? 'hv-gear-dot--on' : ''}`}
                      />
                    ))}
                  </div>
                  <span className="hv-gear-lv-label hv-tabular">LV {curLv}/5</span>
                </div>
              ) : (
                <div className="hv-gear-tagline">{item.tagline}</div>
              )}
            </div>
          </div>

          {isEquipped ? (
            <span className="hv-status-pill hv-status-pill--equipped">EQUIPPED</span>
          ) : !owned && hasBlueprint ? (
            <span className="hv-status-pill hv-status-pill--craft">READY TO CRAFT</span>
          ) : !owned ? (
            <span className="hv-status-pill hv-status-pill--locked">LOCKED</span>
          ) : null}
        </div>

        <div className="hv-gear-info">
          {item.activeSpell ? (
            <div className="hv-gear-row">
              <span className="hv-gear-key hv-gear-key--skill">SKILL</span>
              <span className="hv-gear-val">
                <strong style={{ color: '#FFE600' }}>{item.activeSpell.name}</strong>
                <span className="hv-gear-cd hv-tabular"> ({item.activeSpell.cooldownSec}s)</span>
                {' — '}
                {item.activeSpell.description}
              </span>
            </div>
          ) : item.dashHook ? (
            <div className="hv-gear-row">
              <span className="hv-gear-key hv-gear-key--dash">DASH</span>
              <span className="hv-gear-val">
                <strong style={{ color: '#FFE600' }}>{item.dashHook.name}</strong>
                {' — '}
                {item.dashHook.description}
              </span>
            </div>
          ) : null}

          {statChips.length > 0 && (
            <div className="hv-gear-row">
              <span className="hv-gear-key hv-gear-key--stats">STATS</span>
              <div className="hv-stat-chips">
                {statChips.map((chip) => (
                  <span key={chip} className="hv-stat-pill">
                    {chip}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="hv-gear-forge-bar">
          {owned ? (
            <>
              <div className="hv-gear-next">
                {nextTier ? (
                  <>
                    <span className="hv-gear-next-label">NEXT LV {nextTier.level}:</span>
                    <span className="hv-gear-next-val">
                      {nextDeltaParts.join(' • ')}
                      {nextTier.perkText ? ` • ★ ${nextTier.perkText}` : ''}
                    </span>
                  </>
                ) : (
                  <span className="hv-gear-maxed">★ MAXED</span>
                )}
              </div>

              <div className="hv-gear-actions">
                <button
                  type="button"
                  className={`hv-btn hv-gear-btn ${isEquipped ? 'hv-btn--emerald' : 'hv-btn--cyan'}`}
                  disabled={isEquipped}
                  onClick={() => handleEquipGear(item.id)}
                >
                  <span>{isEquipped ? '✓ EQUIPPED' : 'EQUIP'}</span>
                </button>

                {nextTier && (
                  <button
                    type="button"
                    className={`hv-btn hv-gear-btn ${canUpgrade ? 'hv-btn--gold' : ''}`}
                    disabled={!canUpgrade}
                    onClick={() => handleUpgradeGear(item.id)}
                  >
                    <span className="hv-tabular">
                      ↑ UPGRADE • ◆ {upgradeShardCost}
                      {upgradeCoreCost > 0 ? ` ⬡ ${upgradeCoreCost}` : ''}
                    </span>
                  </button>
                )}
              </div>
            </>
          ) : hasBlueprint ? (
            <>
              <div className="hv-gear-next">
                <span className="hv-gear-next-label" style={{ color: '#00F0FF' }}>
                  BLUEPRINT UNLOCKED
                </span>
              </div>
              <div className="hv-gear-actions">
                <button
                  type="button"
                  className={`hv-btn hv-gear-btn ${canCraft ? 'hv-btn--gold' : 'hv-btn--cyan'}`}
                  disabled={!canCraft}
                  onClick={() => handleCraftBlueprint(item.id)}
                >
                  <span className="hv-tabular">
                    🔨 CRAFT • ◆ {craftShardCost}
                    {craftCoreCost > 0 ? ` ⬡ ${craftCoreCost}` : ''}
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div className="hv-gear-locked-note">🔒 Unlock from Elites or Shrine</div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="hv-camp-root" aria-label="HEXVAULT Paladin Encampment">
      {/* ===================================================================
          LIVE WALKABLE CAMP HUD OVERLAY (activeDrawer === null)
          Transparent pointer-events: none wrapper over the live 2:1 Iso Camp!
          =================================================================== */}
      {activeDrawer === null && (
        <>
          <header className="hv-camp-topbar">
            <div className="hv-camp-cluster" data-ui-interactive="true">
              <div className="hv-camp-logo">
                <span className="hv-unskew" style={{ display: 'inline-block' }}>
                  HEXVAULT
                </span>
              </div>
              <div className="hv-currency-pill hv-camp-pill" title="Banked Alloy Shards">
                <span className="hv-unskew hv-tabular" style={{ color: '#FFE600' }}>
                  ◆ {save.shards}
                </span>
              </div>
              <div className="hv-currency-pill hv-camp-pill" title="Banked Boss Cores">
                <span className="hv-unskew hv-tabular" style={{ color: '#FF1E6E' }}>
                  ⬡ {save.bossCores}
                </span>
              </div>
            </div>

            <div className="hv-camp-cluster" data-ui-interactive="true">
              <div
                style={{
                  display: 'inline-flex',
                  gap: 4,
                  alignItems: 'center',
                  background: 'rgba(11, 10, 20, 0.82)',
                  border: '2px solid #0B0A14',
                  padding: '2px 4px',
                }}
                aria-label="Select Raid Biome"
              >
                {RAID_BIOMES.map((biome) => {
                  const active = save.selectedBiomeId === biome.id;
                  return (
                    <button
                      key={biome.id}
                      type="button"
                      className={`hv-btn hv-btn--sm ${
                        active
                          ? biome.id === 'brimstone_sanctum'
                            ? 'hv-btn--magenta'
                            : 'hv-btn--emerald'
                          : ''
                      }`}
                      style={
                        active && biome.id === 'brimstone_sanctum'
                          ? { background: '#FF5E00', color: '#0B0A14' }
                          : undefined
                      }
                      title={`${biome.name} — ${biome.subtitle}`}
                      onClick={() => handleSelectBiome(biome.id)}
                    >
                      <span>
                        {biome.id === 'brimstone_sanctum' ? '🔥 ' : '⚔ '}
                        {biome.shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="hv-btn hv-btn--sm hv-camp-quick-btn"
                onClick={() => openDrawer('armory')}
              >
                <span>
                  ⚒ ARMORY
                  {hasAnyUpgrade && <span className="hv-pill-up">↑</span>}
                </span>
              </button>
              <button
                type="button"
                className="hv-btn hv-btn--sm hv-camp-quick-btn"
                onClick={() => openDrawer('stables')}
              >
                <span>🐴 STABLES</span>
              </button>
              <button
                type="button"
                className="hv-btn hv-btn--sm hv-camp-quick-btn"
                onClick={() => openDrawer('deeds')}
              >
                <span>⚙ DEEDS</span>
              </button>
              <button
                type="button"
                className="hv-btn hv-btn--sm hv-btn--gold hv-camp-play-btn"
                onClick={() => bridge.dispatch({ type: 'deploy_run' })}
              >
                <span>⚔ PLAY →</span>
              </button>
            </div>
          </header>

          {/* Subtle Walk Hint (auto-fades 6s after first movement) */}
          {walkHintVisible && (
            <div className="hv-camp-hint" aria-live="polite">
              <span className="hv-unskew">
                {isTouch
                  ? 'Drag left to walk • Approach landmarks to open'
                  : 'WASD move • SPACE dash • Walk to landmarks or press [E]'}
              </span>
            </div>
          )}

          {/* Contextual Bottom-Center Station Prompt */}
          {activeCampStation !== null && (
            <div className="hv-camp-prompt-wrap" data-ui-interactive="true">
              {activeCampStation === 'raid_gate' ? (
                <div className="hv-camp-gate-card">
                  <div className="hv-unskew hv-camp-gate-inner">
                    <div
                      className="hv-display"
                      style={{ fontSize: 15, color: selectedBiome.accentColor }}
                    >
                      {selectedBiome.id === 'brimstone_sanctum' ? '🔥' : '⚔'} ENTERING{' '}
                      {selectedBiome.name.toUpperCase()}...
                    </div>
                    <div className="hv-camp-gate-track" aria-label="Raid Gate Progress">
                      <div
                        className="hv-camp-gate-fill"
                        style={{
                          width: `${Math.round(Math.max(0.06, campGateProgress) * 100)}%`,
                          background: selectedBiome.accentColor,
                        }}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="hv-btn hv-btn--sm hv-btn--gold"
                    onClick={() => bridge.dispatch({ type: 'deploy_run' })}
                  >
                    <span>ENTER NOW →</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={`hv-camp-prompt hv-camp-prompt--${activeCampStation}`}
                  onClick={() => openDrawer(activeCampStation)}
                >
                  <span className="hv-unskew hv-camp-prompt-inner">
                    {!isTouch && <span className="hv-camp-key">E</span>}
                    <span className="hv-display" style={{ fontSize: 16 }}>
                      {activeCampStation === 'armory'
                        ? 'ARMORY & FORGE'
                        : activeCampStation === 'stables'
                          ? 'STABLES & CLASSES'
                          : 'DEEDS & SETTINGS'}
                    </span>
                    {activeCampStation === 'armory' && hasAnyUpgrade && (
                      <span className="hv-camp-upgrade-tag">↑ UPGRADE READY</span>
                    )}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Lightweight Touch Controls in Live Camp */}
          {isTouch && (
            <CampTouchControls
              snapshot={snapshot}
              touchAdapter={touchAdapter}
              onPlayerMove={startHintFadeCountdown}
            />
          )}
        </>
      )}

      {/* ===================================================================
          SLEEK COMIC STATION DRAWER MODAL (activeDrawer !== null)
          =================================================================== */}
      {activeDrawer !== null && (
        <div
          className="hv-modal-backdrop hv-camp-drawer-backdrop"
          data-ui-interactive="true"
          role="dialog"
          aria-modal="true"
          aria-label="Camp Station Drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDrawer();
          }}
        >
          <div className="hv-camp-drawer">
            {/* Drawer Header: Station Switch Tabs + Currencies + Back to Camp */}
            <header className="hv-camp-drawer-head">
              <div className="hv-camp-drawer-tabs">
                <button
                  type="button"
                  className={`hv-btn hv-btn--sm ${activeDrawer === 'armory' ? 'hv-btn--gold' : ''}`}
                  onClick={() => setActiveDrawer('armory')}
                >
                  <span>
                    ⚒ ARMORY
                    {hasAnyUpgrade && <span className="hv-pill-up">↑</span>}
                  </span>
                </button>
                <button
                  type="button"
                  className={`hv-btn hv-btn--sm ${activeDrawer === 'stables' ? 'hv-btn--cyan' : ''}`}
                  onClick={() => setActiveDrawer('stables')}
                >
                  <span>🐴 STABLES</span>
                </button>
                <button
                  type="button"
                  className={`hv-btn hv-btn--sm ${activeDrawer === 'deeds' ? 'hv-btn--violet' : ''}`}
                  onClick={() => setActiveDrawer('deeds')}
                >
                  <span>⚙ DEEDS</span>
                </button>
              </div>

              <div className="hv-camp-drawer-right">
                <span className="hv-currency-pill hv-camp-pill hv-tabular">
                  <span className="hv-unskew" style={{ color: '#FFE600' }}>
                    ◆ {save.shards}
                  </span>
                </span>
                <span className="hv-currency-pill hv-camp-pill hv-tabular">
                  <span className="hv-unskew" style={{ color: '#FF1E6E' }}>
                    ⬡ {save.bossCores}
                  </span>
                </span>
                <button
                  type="button"
                  className="hv-btn hv-btn--sm hv-btn--magenta"
                  onClick={closeDrawer}
                >
                  <span>
                    <span className="hv-label-full">✕ BACK TO CAMP [ESC]</span>
                    <span className="hv-label-short">✕ CAMP</span>
                  </span>
                </button>
              </div>
            </header>

            {/* Drawer Body */}
            <div className="hv-camp-drawer-body">
              {/* DRAWER 1: ARMORY & INLINE FORGE */}
              {activeDrawer === 'armory' && (
                <div className="hv-armory-wrap">
                  <div className="hv-slot-pills">
                    {SLOTS.map(({ slot, label }) => {
                      const eqDef = getGearDef(save.equippedGear[slot]);
                      const eqLv = save.ownedGear[eqDef.id]?.level ?? 1;
                      const hasUpgrade = slotHasActionableUpgrade(slot, save);
                      return (
                        <button
                          key={slot}
                          type="button"
                          className={`hv-btn hv-btn--sm hv-slot-pill-btn ${
                            selectedSlot === slot ? 'hv-btn--cyan' : ''
                          }`}
                          onClick={() => setSelectedSlot(slot)}
                        >
                          <span>
                            {label} <small style={{ opacity: 0.78 }}>L{eqLv}</small>
                            {hasUpgrade && <span className="hv-pill-up">↑</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="hv-armory-cards">
                    {slotItems.map(renderStructuredGearCard)}
                  </div>
                </div>
              )}

              {/* DRAWER 2: STABLES & CLASSES */}
              {activeDrawer === 'stables' && (
                <div className="hv-stables-grid">
                  {/* Left: Hero Knight + Armored Warhorse Showcase */}
                  <section className="hv-stables-stage hv-halftone-accent">
                    <div key={dollBounceKey} className="hv-doll-svg-wrap hv-doll-bounce">
                      <svg
                        className="hv-doll-burst"
                        viewBox="0 0 320 240"
                        preserveAspectRatio="xMidYMid slice"
                        aria-hidden="true"
                      >
                        <polygon
                          points="160,8 184,56 244,24 222,78 296,94 236,130 286,184 218,176 212,232 160,196 108,232 102,176 34,184 84,130 24,94 98,78 76,24 136,56"
                          fill={selectedClass.accentColor}
                          stroke="#0B0A14"
                          strokeWidth="3"
                        />
                      </svg>
                      <div className="hv-doll-ground" aria-hidden="true" />
                      <img
                        src={PREVIEW_ASSETS.warhorse}
                        alt={equippedMount.name}
                        className={`hv-doll-warhorse hv-doll-warhorse--focus ${
                          equippedMount.id === 'gale_manta' ? 'hv-doll-warhorse--spectral' : ''
                        }`}
                        draggable={false}
                      />
                      <img
                        src={
                          save.selectedClassId === 'huntress_archer'
                            ? PREVIEW_ASSETS.archer
                            : PREVIEW_ASSETS.knight
                        }
                        alt={selectedClass.name}
                        className="hv-doll-knight"
                        draggable={false}
                      />
                    </div>
                    <div className="hv-class-passive-line" style={{ marginTop: 8 }}>
                      <strong style={{ color: selectedClass.accentColor }}>
                        {selectedClass.name} ({selectedClass.baseHp} HP • {selectedClass.autoWeaponSlots} Slots):
                      </strong>{' '}
                      {selectedClass.passiveRule.desc}
                    </div>
                  </section>

                  {/* Right: Hero Class Cards + Warhorse Mount Switcher */}
                  <section className="hv-stables-list">
                    <div className="hv-display" style={{ fontSize: 15, color: '#00F0FF' }}>
                      HERO CLASSES
                    </div>
                    <div className="hv-class-cards">
                      {CLASSES.map((cls) => {
                        const unlocked = save.unlockedClasses.includes(cls.id);
                        const active = save.selectedClassId === cls.id;
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            className={`hv-class-card ${active ? 'hv-class-card--active' : ''} ${
                              !unlocked ? 'hv-class-card--locked' : ''
                            }`}
                            disabled={!unlocked}
                            onClick={() => handleSelectClass(cls.id)}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                              <span className="hv-display" style={{ fontSize: 16, color: cls.accentColor }}>
                                {!unlocked ? '🔒 ' : ''}
                                {cls.name}
                              </span>
                              <span className="hv-stat-pill hv-tabular">
                                {cls.baseHp} HP • {cls.autoWeaponSlots} Slots
                              </span>
                            </div>
                            <div style={{ fontSize: 12, color: '#DFDDF7', marginTop: 3 }}>
                              {unlocked ? cls.passiveRule.desc : cls.unlockHint ?? 'Locked'}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="hv-display" style={{ fontSize: 15, color: '#FFE600', marginTop: 4 }}>
                      WARHORSE MOUNT
                    </div>
                    <div className="hv-gear-list">
                      {mountItems.map(renderStructuredGearCard)}
                    </div>
                  </section>
                </div>
              )}

              {/* DRAWER 3: DEEDS, RAID RECORD & SETTINGS */}
              {activeDrawer === 'deeds' && (
                <div className="hv-hub-two-col">
                  <section className="hv-item-card" style={{ gap: 8 }}>
                    <div className="hv-display" style={{ fontSize: 16, color: '#FFE600' }}>
                      RAID RECORD
                    </div>
                    <div className="hv-record-strip hv-tabular">
                      <div className="hv-record-cell">
                        <span>RUNS</span>
                        <strong>{save.bestRunStats.runsPlayed}</strong>
                      </div>
                      <div className="hv-record-cell">
                        <span>EXTRACTED</span>
                        <strong style={{ color: '#00F5A0' }}>
                          {save.bestRunStats.extractionsCompleted}
                        </strong>
                      </div>
                      <div className="hv-record-cell">
                        <span>BEST KILLS</span>
                        <strong style={{ color: '#00F0FF' }}>{save.bestRunStats.bestKills}</strong>
                      </div>
                      <div className="hv-record-cell">
                        <span>BOSS KILLS</span>
                        <strong style={{ color: '#FFE600' }}>{save.bestRunStats.bossesDefeated}</strong>
                      </div>
                    </div>

                    <div className="hv-display" style={{ fontSize: 15, color: '#A855F7', marginTop: 4 }}>
                      DEEDS ({save.deedsCompleted.length}/{DEEDS.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {DEEDS.map((deed) => {
                        const done = save.deedsCompleted.includes(deed.id);
                        return (
                          <div
                            key={deed.id}
                            style={{
                              background: '#121120',
                              border: `2px solid ${done ? '#00F5A0' : '#0B0A14'}`,
                              padding: '6px 9px',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                            }}
                          >
                            <div>
                              <div
                                className="hv-display"
                                style={{ fontSize: 13, color: done ? '#00F5A0' : '#F8F7FF' }}
                              >
                                {done ? '✓ ' : ''}
                                {deed.name}
                              </div>
                              <div style={{ fontSize: 11.5, color: '#B8B6DA' }}>{deed.description}</div>
                            </div>
                            <span className={`hv-tag ${done ? 'hv-tag--spark' : 'hv-tag--kinetic'}`}>
                              {deed.rewardType === 'shards'
                                ? `+${deed.rewardAmount ?? 0} ◆`
                                : deed.rewardType === 'class'
                                  ? 'CLASS'
                                  : 'BP'}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      className="hv-btn hv-btn--gold"
                      style={{ marginTop: 'auto', width: '100%' }}
                      onClick={() => bridge.dispatch({ type: 'deploy_run' })}
                    >
                      <span>⚔ LAUNCH RAID →</span>
                    </button>
                  </section>

                  <section className="hv-item-card" style={{ gap: 9 }}>
                    <div className="hv-display" style={{ fontSize: 16, color: '#00F0FF' }}>
                      SETTINGS
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 700 }}>Auto-Aim [TAB]</span>
                      <button
                        type="button"
                        className={`hv-btn hv-btn--sm ${save.settings.autoAim ? 'hv-btn--cyan' : 'hv-btn--gold'}`}
                        onClick={() => bridge.dispatch({ type: 'toggle_auto_aim' })}
                      >
                        <span>{save.settings.autoAim ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 700 }}>Auto-Attack [T]</span>
                      <button
                        type="button"
                        className={`hv-btn hv-btn--sm ${save.settings.autoAttack ? 'hv-btn--emerald' : 'hv-btn--gold'}`}
                        onClick={() => bridge.dispatch({ type: 'toggle_auto_attack' })}
                      >
                        <span>{save.settings.autoAttack ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>

                    {(
                      [
                        ['autoCastActives', 'Auto-Cast Actives'],
                        ['muted', 'Mute Audio'],
                        ['reducedFlash', 'Reduced Flash'],
                        ['screenShake', 'Screen Shake'],
                      ] as const
                    ).map(([key, label]) => {
                      const active = save.settings[key];
                      return (
                        <div
                          key={key}
                          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                        >
                          <span style={{ fontSize: 13, fontWeight: 700 }}>{label}</span>
                          <button
                            type="button"
                            className={`hv-btn hv-btn--sm ${active ? 'hv-btn--emerald' : ''}`}
                            onClick={() => patchSettings({ [key]: !active })}
                          >
                            <span>{active ? 'ON' : 'OFF'}</span>
                          </button>
                        </div>
                      );
                    })}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 700 }}>Halftone</span>
                      <div style={{ display: 'flex', gap: 5 }}>
                        {(['full', 'subtle', 'off'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            className={`hv-btn hv-btn--sm ${save.settings.halftoneIntensity === mode ? 'hv-btn--cyan' : ''}`}
                            onClick={() => patchSettings({ halftoneIntensity: mode })}
                          >
                            <span>{mode}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 700 }}>Damage Numbers</span>
                      <div style={{ display: 'flex', gap: 5 }}>
                        {(['all', 'crits', 'off'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            className={`hv-btn hv-btn--sm ${save.settings.damageNumbers === mode ? 'hv-btn--cyan' : ''}`}
                            onClick={() => patchSettings({ damageNumbers: mode })}
                          >
                            <span>{mode}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700 }}>
                        <span>Skill VFX Opacity</span>
                        <span style={{ color: '#00F0FF' }}>
                          {Math.round(save.settings.playerVfxOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={save.settings.playerVfxOpacity}
                        onChange={(e) => patchSettings({ playerVfxOpacity: Number(e.target.value) })}
                      />
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700 }}>
                        <span>Master Volume</span>
                        <span style={{ color: '#FFE600' }}>
                          {Math.round(save.settings.masterVolume * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={save.settings.masterVolume}
                        onChange={(e) => patchSettings({ masterVolume: Number(e.target.value) })}
                      />
                    </label>

                    <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700 }}>
                        <span>SFX Volume</span>
                        <span style={{ color: '#FFE600' }}>
                          {Math.round(save.settings.sfxVolume * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={save.settings.sfxVolume}
                        onChange={(e) => patchSettings({ sfxVolume: Number(e.target.value) })}
                      />
                    </label>
                  </section>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
