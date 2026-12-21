import React, { useState } from 'react';
import {
  BOSS_BAILIFF,
  CLASSES,
  DEEDS,
  GEAR_ITEMS,
  LEVEL1_MAP,
  getClassDef,
  getGearBySlot,
  getGearDef,
} from '@data/index';
import type { GearItemDef, GearSlot, GearStatKey } from '@data/schemas';
import type { SaveState, VisualSettings } from '@sim/meta/SaveSchema';
import type { UiBridge, UiSnapshot } from '@ui/UiBridge';

interface HubScreenProps {
  snapshot: UiSnapshot;
  bridge: UiBridge;
}

type HubTab = 'loadout' | 'raid' | 'settings';

const SLOTS: readonly { slot: GearSlot; label: string }[] = [
  { slot: 'weapon', label: 'WEAPON' },
  { slot: 'offhand', label: 'OFFHAND' },
  { slot: 'cape', label: 'CAPE' },
  { slot: 'mount', label: 'MOUNT' },
];

const PREVIEW_ASSETS = {
  knight: './assets/preview_knight.png',
  warhorse: './assets/preview_warhorse.png',
  sword: './assets/preview_sword.png',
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
  const items = getGearBySlot(slot);
  return items.some((item) => canAffordItemAction(item, save) !== null);
}

function GearThumb({ item, size = 32 }: { item: GearItemDef; size?: number }) {
  if (item.id === 'arc_cleaver') {
    return <img src={PREVIEW_ASSETS.sword} alt="" draggable={false} />;
  }
  if (item.id === 'aegis_grimoire') {
    return <img src={PREVIEW_ASSETS.shield} alt="" draggable={false} />;
  }
  if (item.id === 'volt_strider') {
    return <img src={PREVIEW_ASSETS.warhorse} alt="" draggable={false} />;
  }

  // Distinct crisp vector icon for Blueprint & Cape gear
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
        /* Gale Manta */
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
 * Hero Paper-Doll Stage featuring the Nano Banana White Plate Knight & Armored Warhorse
 * plus clickable Sword & Shield relic badges. Responsive across Desktop & 844x390 Mobile!
 */
const ComicPaperDoll: React.FC<{
  classId: string;
  equippedGear: Record<GearSlot, string>;
  selectedSlot: GearSlot;
  onSelectSlot: (slot: GearSlot) => void;
  bounceKey: number;
}> = ({ classId, equippedGear, selectedSlot, onSelectSlot, bounceKey }) => {
  const cls = getClassDef(classId);
  const weapon = getGearDef(equippedGear.weapon);
  const offhand = getGearDef(equippedGear.offhand);
  const mount = getGearDef(equippedGear.mount);

  const isSpectralMount = mount.id === 'gale_manta';
  const knightGlow =
    classId === 'arc_smith'
      ? 'drop-shadow(0 0 12px rgba(255, 230, 0, 0.48)) drop-shadow(6px 7px 0 #0B0A14)'
      : classId === 'hex_broker'
        ? 'drop-shadow(0 0 12px rgba(168, 85, 247, 0.55)) drop-shadow(6px 7px 0 #0B0A14)'
        : 'drop-shadow(0 0 10px rgba(0, 240, 255, 0.42)) drop-shadow(6px 7px 0 #0B0A14)';

  return (
    <div key={bounceKey} className="hv-doll-svg-wrap hv-doll-bounce">
      <svg
        className="hv-doll-burst"
        viewBox="0 0 320 240"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <polygon
          points="160,8 184,56 244,24 222,78 296,94 236,130 286,184 218,176 212,232 160,196 108,232 102,176 34,184 84,130 24,94 98,78 76,24 136,56"
          fill={cls.accentColor}
          stroke="#0B0A14"
          strokeWidth="3"
        />
      </svg>

      <div className="hv-doll-ground" aria-hidden="true" />

      <img
        src={PREVIEW_ASSETS.warhorse}
        alt={mount.name}
        className={`hv-doll-warhorse ${selectedSlot === 'mount' ? 'hv-doll-warhorse--focus' : ''} ${
          isSpectralMount ? 'hv-doll-warhorse--spectral' : ''
        }`}
        draggable={false}
      />

      <img
        src={PREVIEW_ASSETS.knight}
        alt={`${cls.name} — White Plate Knight`}
        className="hv-doll-knight"
        style={{ filter: knightGlow }}
        draggable={false}
      />

      <button
        type="button"
        className={`hv-doll-relic hv-doll-relic--sword ${
          selectedSlot === 'weapon' ? 'hv-doll-relic--active' : ''
        }`}
        title={`Weapon: ${weapon.name}`}
        onClick={() => onSelectSlot('weapon')}
      >
        <img src={PREVIEW_ASSETS.sword} alt={weapon.name} draggable={false} />
      </button>

      <button
        type="button"
        className={`hv-doll-relic hv-doll-relic--shield ${
          selectedSlot === 'offhand' ? 'hv-doll-relic--active' : ''
        }`}
        title={`Offhand: ${offhand.name}`}
        onClick={() => onSelectSlot('offhand')}
      >
        <img src={PREVIEW_ASSETS.shield} alt={offhand.name} draggable={false} />
      </button>
    </div>
  );
};

export const HubScreen: React.FC<HubScreenProps> = ({ snapshot, bridge }) => {
  const { save } = snapshot;
  const [activeTab, setActiveTab] = useState<HubTab>('loadout');
  const [selectedSlot, setSelectedSlot] = useState<GearSlot>('weapon');
  const [dollBounceKey, setDollBounceKey] = useState(0);

  const selectedClass = getClassDef(save.selectedClassId);
  const slotItems = getGearBySlot(selectedSlot);

  const handleSelectClass = (classId: string) => {
    bridge.dispatch({ type: 'select_class', classId });
    setDollBounceKey((k) => k + 1);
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
        {/* ROW 1: IDENTITY (Icon + Bold Name + Level Dots + Status Badge) */}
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

        {/* ROW 2: STRUCTURED INFO GRID (2 crisp labeled lines, zero paragraphs) */}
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

        {/* ROW 3: INLINE FORGE & ACTION BAR */}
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
    <div className="hv-hub" data-ui-interactive="true" aria-label="HEXVAULT Safehouse Hub">
      {/* SINGLE-ROW TOP BAR — 3 CLEAN TABS ONLY */}
      <header className="hv-hub-topbar">
        <div className="hv-hub-brand">
          <div className="hv-logo">
            <span className="hv-unskew" style={{ display: 'inline-block' }}>
              HEXVAULT
            </span>
          </div>
          <nav className="hv-hub-tabs" aria-label="Hub Navigation">
            {(
              [
                ['loadout', 'LOADOUT'],
                ['raid', 'RAID'],
                ['settings', 'SETTINGS'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`hv-btn hv-hub-tab ${activeTab === id ? 'hv-hub-tab--active' : ''}`}
                onClick={() => setActiveTab(id)}
              >
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="hv-currencies hv-tabular">
          <div className="hv-currency-pill" title="Banked Alloy Shards">
            <span className="hv-unskew" style={{ color: '#FFE600' }}>
              ◆ {save.shards}
              <span className="hv-label-full"> SHARDS</span>
            </span>
          </div>
          <div className="hv-currency-pill" title="Banked Boss Cores">
            <span className="hv-unskew" style={{ color: '#FF1E6E' }}>
              ⬡ {save.bossCores}
              <span className="hv-label-full"> CORES</span>
            </span>
          </div>
          <button
            type="button"
            className="hv-btn hv-btn--gold"
            onClick={() => bridge.dispatch({ type: 'deploy_run' })}
          >
            <span>
              <span className="hv-label-full">LAUNCH RAID →</span>
              <span className="hv-label-short">LAUNCH →</span>
            </span>
          </button>
        </div>
      </header>

      {/* TAB CONTENT */}
      <main className="hv-hub-body">
        {/* TAB 1: UNIFIED LOADOUT + INLINE FORGE */}
        {activeTab === 'loadout' && (
          <div className="hv-loadout-grid">
            {/* LEFT PANE: CLASS + WHITE KNIGHT & WARHORSE STAGE + 4 SLOT TILES */}
            <section className="hv-paperdoll-stage hv-halftone-accent">
              <div style={{ position: 'relative', zIndex: 2 }}>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {CLASSES.map((cls) => {
                    const unlocked = save.unlockedClasses.includes(cls.id);
                    const active = save.selectedClassId === cls.id;
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        className={`hv-btn hv-btn--sm ${active ? 'hv-btn--gold' : ''}`}
                        disabled={!unlocked}
                        title={unlocked ? cls.passiveRule.desc : cls.unlockHint ?? 'Locked'}
                        onClick={() => handleSelectClass(cls.id)}
                      >
                        <span>
                          {!unlocked ? '🔒 ' : ''}
                          {cls.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="hv-class-passive-line">
                  <strong style={{ color: selectedClass.accentColor }}>
                    {selectedClass.baseHp} HP • {selectedClass.autoWeaponSlots} Slots:
                  </strong>{' '}
                  {selectedClass.passiveRule.desc}
                </div>
              </div>

              <ComicPaperDoll
                classId={save.selectedClassId}
                equippedGear={save.equippedGear}
                selectedSlot={selectedSlot}
                onSelectSlot={setSelectedSlot}
                bounceKey={dollBounceKey}
              />

              {/* 4 Equipped Gear Slot Tiles with Live Upgrade ↑ Indicators */}
              <div style={{ position: 'relative', zIndex: 2 }}>
                <div className="hv-slot-grid">
                  {SLOTS.map(({ slot, label }) => {
                    const eqId = save.equippedGear[slot];
                    const def = getGearDef(eqId);
                    const lvl = save.ownedGear[eqId]?.level ?? 1;
                    const isSelected = selectedSlot === slot;
                    const hasUpgrade = slotHasActionableUpgrade(slot, save);
                    return (
                      <button
                        key={slot}
                        type="button"
                        className={`hv-slot-card ${isSelected ? 'hv-slot-card--selected' : ''}`}
                        onClick={() => setSelectedSlot(slot)}
                      >
                        {hasUpgrade && (
                          <span
                            className="hv-upgrade-pip"
                            title="Upgrade or Blueprint Craft Ready"
                            aria-label="Upgrade Available"
                          >
                            ↑
                          </span>
                        )}
                        <div className="hv-slot-card-inner">
                          <span className="hv-slot-thumb" aria-hidden="true">
                            <GearThumb item={def} size={22} />
                          </span>
                          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <span
                              className="hv-display"
                              style={{ fontSize: 10, color: isSelected ? '#FFE600' : '#9B99BF' }}
                            >
                              {label} • LV {lvl}/5
                            </span>
                            <span
                              className="hv-display"
                              style={{
                                fontSize: 12.5,
                                color: def.accentColor,
                                lineHeight: 1.1,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {def.name}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* RIGHT PANE: SLOT SELECTOR + INLINE-FORGE ITEM CARDS */}
            <section className="hv-loadout-stash">
              <div className="hv-slot-pills">
                {SLOTS.map(({ slot, label }) => {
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
                        {label}
                        {hasUpgrade && <span className="hv-pill-up">↑</span>}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="hv-gear-list">{slotItems.map(renderStructuredGearCard)}</div>

              <div className="hv-panel-flat hv-loadout-deploy-footer">
                <div>
                  <div className="hv-display" style={{ fontSize: 15, color: '#00F5A0' }}>
                    {LEVEL1_MAP.name}
                  </div>
                  <div style={{ fontSize: 12, color: '#C8C6E8' }}>
                    Boss: {BOSS_BAILIFF.name} • {LEVEL1_MAP.subtitle}
                  </div>
                </div>
                <button
                  type="button"
                  className="hv-btn hv-btn--gold hv-btn--lg"
                  onClick={() => bridge.dispatch({ type: 'deploy_run' })}
                >
                  <span>LAUNCH RAID →</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: RAID (Ashwood Citadel Map & FRANKENSTEIN Preview) */}
        {activeTab === 'raid' && (
          <div className="hv-hub-two-col">
            <section className="hv-item-card hv-halftone-accent" style={{ gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div>
                  <div className="hv-display" style={{ fontSize: 20, color: '#FFE600' }}>
                    {LEVEL1_MAP.name}
                  </div>
                  <div style={{ fontSize: 12, color: '#00F5A0', fontWeight: 700 }}>
                    {LEVEL1_MAP.subtitle}
                  </div>
                </div>
                <span className="hv-tag hv-tag--spark">4.5–5 MIN</span>
              </div>

              <svg
                viewBox="0 0 260 210"
                style={{
                  width: '100%',
                  maxHeight: 165,
                  background: '#132018',
                  border: '3px solid #0B0A14',
                }}
                aria-label={`${LEVEL1_MAP.name} Tactical Map`}
              >
                {LEVEL1_MAP.zones.map((z) => (
                  <rect
                    key={z.id}
                    x={z.x / 10}
                    y={z.y / 10}
                    width={z.width / 10}
                    height={z.height / 10}
                    fill={z.floorTint ?? '#1A2B20'}
                    stroke={z.accentStripeColor ?? '#2E4A38'}
                    strokeWidth="1.4"
                    fillOpacity="0.88"
                  />
                ))}
                {LEVEL1_MAP.obstacles.map((o) => {
                  const sprite = o.propSprite;
                  if (o.shape === 'circle') {
                    const isTree = sprite === 'prop_tree';
                    return (
                      <circle
                        key={o.id}
                        cx={o.x / 10}
                        cy={o.y / 10}
                        r={(o.radius ?? 44) / 10}
                        fill={isTree ? '#1D5E3B' : '#0B0A14'}
                        stroke={isTree ? '#0B120E' : '#3B3A5C'}
                        strokeWidth="1.2"
                      />
                    );
                  }
                  const isCastle = sprite === 'prop_castle';
                  const isCottage = sprite === 'prop_cottage';
                  const fill = o.vaultableByDash
                    ? '#00F0FF'
                    : isCastle
                      ? '#3A3A58'
                      : isCottage
                        ? '#7C5332'
                        : '#0B0A14';
                  const stroke = isCastle ? '#FFE600' : isCottage ? '#FFB703' : '#0B0A14';
                  return (
                    <rect
                      key={o.id}
                      x={(o.x - (o.width ?? 60) / 2) / 10}
                      y={(o.y - (o.height ?? 40) / 2) / 10}
                      width={(o.width ?? 60) / 10}
                      height={(o.height ?? 40) / 10}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isCastle ? '1.8' : '1'}
                      fillOpacity={o.vaultableByDash ? 0.65 : 1}
                    />
                  );
                })}
                {LEVEL1_MAP.interactables.map((inter) => (
                  <circle
                    key={inter.id}
                    cx={inter.x / 10}
                    cy={inter.y / 10}
                    r={inter.kind === 'EXTRACTION_PAD' ? 11 : inter.kind === 'RISK_SHRINE' ? 7 : 3.8}
                    fill={
                      inter.kind === 'EXTRACTION_PAD'
                        ? '#00F5A0'
                        : inter.kind === 'RISK_SHRINE'
                          ? '#FF1E6E'
                          : '#FFE600'
                    }
                    stroke="#0B0A14"
                    strokeWidth="1.5"
                  />
                ))}
              </svg>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11.5 }}>
                <span style={{ color: '#FFE600' }}>■ Castle</span>
                <span style={{ color: '#FFB703' }}>■ Cottages</span>
                <span style={{ color: '#2ECC71' }}>● Forest</span>
                <span style={{ color: '#00F5A0' }}>● Center Rift</span>
                <span style={{ color: '#FF1E6E' }}>● Runic Well</span>
                <span style={{ color: '#00F0FF' }}>▬ Vault Rails</span>
              </div>

              <div style={{ fontSize: 12.5, color: '#DFDDF7', lineHeight: 1.4 }}>
                <strong>2:30 Portal:</strong> Hold 4s to bank <strong>100%</strong> shards.{' '}
                <strong>4:00 Boss:</strong> Defeat for <strong>2× Shards + Boss Core</strong>.
                Equipped gear is never lost.
              </div>
            </section>

            <section className="hv-item-card" style={{ gap: 10 }}>
              <div>
                <div className="hv-display" style={{ fontSize: 12, color: '#FF1E6E' }}>
                  DISTRICT BOSS • 4:00
                </div>
                <div className="hv-display" style={{ fontSize: 22, color: '#FFE600' }}>
                  {BOSS_BAILIFF.name}
                </div>
                <div style={{ fontSize: 12.5, color: '#C8C6E8' }}>{BOSS_BAILIFF.subtitle}</div>
              </div>

              <div className="hv-summary-box">
                <div className="hv-kv-row">
                  <span>Undead Horde</span>
                  <strong style={{ color: '#00F5A0' }}>Zombies, Vampires, Ghouls &amp; Plague</strong>
                </div>
                <div className="hv-kv-row">
                  <span>Boss Vitality</span>
                  <strong style={{ color: '#FF1E6E' }}>{BOSS_BAILIFF.maxHp.toLocaleString()} HP (2 Phases)</strong>
                </div>
                <div className="hv-kv-row">
                  <span>Boss Reward</span>
                  <strong style={{ color: '#FFE600' }}>2× Shards + {BOSS_BAILIFF.bossCoreReward} Core + Hex-Broker</strong>
                </div>
              </div>

              <div className="hv-summary-box hv-tabular">
                <div className="hv-display" style={{ fontSize: 12, color: '#00F0FF' }}>
                  BEST RECORD
                </div>
                <div className="hv-kv-row">
                  <span>Raids / Extracted</span>
                  <strong>
                    {save.bestRunStats.runsPlayed} / {save.bestRunStats.extractionsCompleted}
                  </strong>
                </div>
                <div className="hv-kv-row">
                  <span>Bosses Defeated</span>
                  <strong style={{ color: '#FFE600' }}>{save.bestRunStats.bossesDefeated}</strong>
                </div>
                <div className="hv-kv-row">
                  <span>Best Kills / Shards</span>
                  <strong>
                    {save.bestRunStats.bestKills} / ◆ {save.bestRunStats.bestShardsInRun}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                className="hv-btn hv-btn--gold hv-btn--lg"
                style={{ marginTop: 'auto', width: '100%' }}
                onClick={() => bridge.dispatch({ type: 'deploy_run' })}
              >
                <span>LAUNCH RAID →</span>
              </button>
            </section>
          </div>
        )}

        {/* TAB 3: SETTINGS & DEEDS */}
        {activeTab === 'settings' && (
          <div className="hv-hub-two-col">
            <section className="hv-item-card" style={{ gap: 8 }}>
              <div className="hv-display" style={{ fontSize: 18, color: '#FFE600' }}>
                DEEDS ({save.deedsCompleted.length}/{DEEDS.length})
              </div>
              {DEEDS.map((deed) => {
                const done = save.deedsCompleted.includes(deed.id);
                return (
                  <div
                    key={deed.id}
                    style={{
                      background: '#121120',
                      border: `2.5px solid ${done ? '#00F5A0' : '#0B0A14'}`,
                      padding: '8px 10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div>
                      <div className="hv-display" style={{ fontSize: 13.5, color: done ? '#00F5A0' : '#F8F7FF' }}>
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
                          : 'BLUEPRINT'}
                    </span>
                  </div>
                );
              })}
            </section>

            <section className="hv-item-card" style={{ gap: 10 }}>
              <div className="hv-display" style={{ fontSize: 18, color: '#00F0FF' }}>
                VISUAL &amp; AUDIO SETTINGS
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700 }}>
                  <span>Player VFX Opacity</span>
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

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>Ben-Day Halftone</span>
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

              {(
                [
                  ['reducedFlash', 'Reduced Flash'],
                  ['screenShake', 'Screen Shake'],
                  ['autoCastActives', 'Auto-Cast Skills'],
                  ['muted', 'Mute Audio'],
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

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700 }}>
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

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700 }}>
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
      </main>
    </div>
  );
};
