import React, { useState } from 'react';
import {
  AUTO_WEAPONS,
  BOSS_BAILIFF,
  CLASSES,
  DEEDS,
  GEAR_ITEMS,
  LEVEL1_MAP,
  PASSIVES,
  TAG_PERKS,
  getClassDef,
  getGearBySlot,
  getGearDef,
} from '@data/index';
import type { BuildTag, GearItemDef, GearSlot, GearStatKey } from '@data/schemas';
import type { VisualSettings } from '@sim/meta/SaveSchema';
import type { UiBridge, UiSnapshot } from '@ui/UiBridge';

interface HubScreenProps {
  snapshot: UiSnapshot;
  bridge: UiBridge;
}

type HubTab = 'loadout' | 'forge' | 'expedition' | 'settings';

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
  moveSpeedPct: 'Move Speed',
  areaPct: 'Area',
  dashCdPct: 'Dash CDR',
  satchelBonusPct: 'Satchel Yield',
  pickupRadiusPct: 'Magnet',
  damagePct: 'Damage',
  maxHpFlat: 'Max HP',
  critChancePct: 'Crit Chance',
  hazardSlowResistPct: 'Slow Resist',
  shieldRegenSec: 'Shield Regen',
};

function formatStatDelta(key: GearStatKey, value: number): string {
  if (key === 'maxHpFlat') return `${value >= 0 ? '+' : ''}${value} ${STAT_LABELS[key]}`;
  if (key === 'shieldRegenSec') return `${value}s ${STAT_LABELS[key]}`;
  const pct = Math.round(value * 100);
  return `${pct >= 0 ? '+' : ''}${pct}% ${STAT_LABELS[key]}`;
}

function formatTag(tag: BuildTag): string {
  return tag.toUpperCase();
}

function getSlotThumbnail(slot: GearSlot): string | null {
  switch (slot) {
    case 'weapon':
      return PREVIEW_ASSETS.sword;
    case 'offhand':
      return PREVIEW_ASSETS.shield;
    case 'mount':
      return PREVIEW_ASSETS.warhorse;
    default:
      return null;
  }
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
      {/* Graphic-novel starburst backdrop tinted by selected class */}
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

      {/* Grounded comic shadow */}
      <div className="hv-doll-ground" aria-hidden="true" />

      {/* Rear Heroic Armored Warhorse */}
      <img
        src={PREVIEW_ASSETS.warhorse}
        alt={mount.name}
        className={`hv-doll-warhorse ${selectedSlot === 'mount' ? 'hv-doll-warhorse--focus' : ''} ${
          isSpectralMount ? 'hv-doll-warhorse--spectral' : ''
        }`}
        draggable={false}
      />

      {/* Foreground Heroic White Plate Knight */}
      <img
        src={PREVIEW_ASSETS.knight}
        alt={`${cls.name} — White Plate Knight`}
        className="hv-doll-knight"
        style={{ filter: knightGlow }}
        draggable={false}
      />

      {/* Desktop Floating Weapon & Offhand Relic Emblems */}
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
  const ownedItems = GEAR_ITEMS.filter((g) => Boolean(save.ownedGear[g.id]));
  const unownedItems = GEAR_ITEMS.filter((g) => !save.ownedGear[g.id]);

  const handleSelectClass = (classId: string) => {
    bridge.dispatch({ type: 'select_class', classId });
    setDollBounceKey((k) => k + 1);
  };

  const handleEquipGear = (gearId: string) => {
    bridge.dispatch({ type: 'equip_gear', gearId });
    setDollBounceKey((k) => k + 1);
  };

  const patchSettings = (patch: Partial<VisualSettings>) => {
    bridge.dispatch({ type: 'update_settings', patch });
  };

  const renderGearCard = (item: GearItemDef) => {
    const owned = save.ownedGear[item.id];
    const isEquipped = save.equippedGear[item.slot] === item.id;
    const hasBlueprint = item.craftCost
      ? save.unlockedBlueprints.includes(item.craftCost.blueprintId)
      : true;

    return (
      <div
        key={item.id}
        className={`hv-item-card ${isEquipped ? 'hv-item-card--equipped' : ''}`}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <div className="hv-display" style={{ fontSize: 17, color: item.accentColor }}>
              {item.name}
              {owned && (
                <span style={{ fontSize: 12, color: '#FFE600', marginLeft: 8 }}>
                  LV {owned.level}/5
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: '#C8C6E8' }}>{item.tagline}</div>
          </div>

          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {item.tags.map((t) => (
              <span key={t} className={`hv-tag hv-tag--${t}`}>
                {formatTag(t)}
              </span>
            ))}
          </div>
        </div>

        <div className="hv-item-split">
          <div>
            <div className="hv-display" style={{ fontSize: 11, color: '#00F5A0', marginBottom: 3 }}>
              AUTO / PASSIVE
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {Object.entries(item.baseStats).map(([k, v]) => (
                <span key={k} style={{ color: '#F8F7FF', fontWeight: 700 }}>
                  {formatStatDelta(k as GearStatKey, v as number)}
                </span>
              ))}
              {item.autoWeaponId && (
                <span style={{ color: '#FFE600', fontSize: 11 }}>Auto-Weapon Slot #1</span>
              )}
            </div>
          </div>

          <div>
            {item.activeSpell ? (
              <>
                <div className="hv-display" style={{ fontSize: 11, color: '#00F0FF', marginBottom: 3 }}>
                  ACTIVE • {item.activeSpell.cooldownSec}s CD
                </div>
                <strong style={{ color: '#FFE600' }}>{item.activeSpell.name}: </strong>
                <span style={{ color: '#D8D6F2' }}>{item.activeSpell.description}</span>
              </>
            ) : item.dashHook ? (
              <>
                <div className="hv-display" style={{ fontSize: 11, color: '#FF4D3D', marginBottom: 3 }}>
                  CAPE DASH HOOK
                </div>
                <strong style={{ color: '#FFE600' }}>{item.dashHook.name}: </strong>
                <span style={{ color: '#D8D6F2' }}>{item.dashHook.description}</span>
              </>
            ) : null}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11.5, color: '#A5A3C8' }}>
            {owned
              ? owned.level >= 5
                ? 'MAX FORGE MASTERY'
                : 'Upgradeable in Forge (Lv 1→5)'
              : hasBlueprint
                ? `Ready to craft (${item.craftCost?.shards ?? 60} Shards)`
                : 'Drops from Elites, Runic Well, or Deeds'}
          </span>

          {owned ? (
            <button
              type="button"
              className={`hv-btn hv-btn--sm ${isEquipped ? 'hv-btn--emerald' : 'hv-btn--cyan'}`}
              disabled={isEquipped}
              onClick={() => handleEquipGear(item.id)}
            >
              <span>{isEquipped ? 'EQUIPPED ✓' : 'EQUIP'}</span>
            </button>
          ) : (
            <button
              type="button"
              className="hv-btn hv-btn--sm hv-btn--gold"
              onClick={() => setActiveTab('forge')}
            >
              <span>{hasBlueprint ? 'CRAFT IN FORGE →' : 'VIEW IN FORGE'}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="hv-hub" data-ui-interactive="true" aria-label="HEXVAULT Safehouse Hub">
      {/* SINGLE-ROW TOP BAR */}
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
                ['loadout', 'LOADOUT', 'LOADOUT'],
                ['forge', 'FORGE', 'FORGE'],
                ['expedition', 'EXPEDITION', 'RAID'],
                ['settings', 'DEEDS & SETTINGS', 'DEEDS'],
              ] as const
            ).map(([id, fullLabel, shortLabel]) => (
              <button
                key={id}
                type="button"
                className={`hv-btn hv-hub-tab ${activeTab === id ? 'hv-hub-tab--active' : ''}`}
                onClick={() => setActiveTab(id)}
              >
                <span>
                  <span className="hv-label-full">{fullLabel}</span>
                  <span className="hv-label-short">{shortLabel}</span>
                </span>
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
        {/* TAB 1: LOADOUT + LIVE WHITE KNIGHT & WARHORSE PAPER-DOLL */}
        {activeTab === 'loadout' && (
          <div className="hv-loadout-grid">
            {/* LEFT: PAPER-DOLL STAGE + 4 SLOT FRAMES */}
            <section className="hv-paperdoll-stage hv-halftone-accent">
              <div style={{ position: 'relative', zIndex: 2 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <div>
                    <div className="hv-display" style={{ fontSize: 18, color: selectedClass.accentColor }}>
                      {selectedClass.name}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#C8C6E8', fontWeight: 700 }}>
                      {selectedClass.title} • {selectedClass.autoWeaponSlots} Slots • {selectedClass.baseHp} HP
                    </div>
                  </div>
                  <span className="hv-tag hv-tag--kinetic">{selectedClass.passiveRule.name}</span>
                </div>

                {/* Class Switcher */}
                <div style={{ display: 'flex', gap: 5, marginTop: 6, flexWrap: 'wrap' }}>
                  {CLASSES.map((cls) => {
                    const unlocked = save.unlockedClasses.includes(cls.id);
                    const active = save.selectedClassId === cls.id;
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        className={`hv-btn hv-btn--sm ${active ? 'hv-btn--gold' : ''}`}
                        disabled={!unlocked}
                        title={unlocked ? cls.tagline : cls.unlockHint ?? 'Locked'}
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
              </div>

              <ComicPaperDoll
                classId={save.selectedClassId}
                equippedGear={save.equippedGear}
                selectedSlot={selectedSlot}
                onSelectSlot={setSelectedSlot}
                bounceKey={dollBounceKey}
              />

              <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div
                  className="hv-doll-passive-box"
                  style={{
                    background: 'rgba(11,10,20,0.72)',
                    border: '2px solid #0B0A14',
                    padding: '6px 9px',
                    fontSize: 12,
                    color: '#DFDDF7',
                  }}
                >
                  <strong style={{ color: '#FFE600' }}>{selectedClass.passiveRule.name}: </strong>
                  {selectedClass.passiveRule.desc}
                </div>

                {/* 4 Anchored Comic Gear Slot Frames with Relic Thumbnails */}
                <div className="hv-slot-grid">
                  {SLOTS.map(({ slot, label }) => {
                    const eqId = save.equippedGear[slot];
                    const def = getGearDef(eqId);
                    const lvl = save.ownedGear[eqId]?.level ?? 1;
                    const isSelected = selectedSlot === slot;
                    const thumb = getSlotThumbnail(slot);
                    return (
                      <button
                        key={slot}
                        type="button"
                        className={`hv-slot-card ${isSelected ? 'hv-slot-card--selected' : ''}`}
                        onClick={() => setSelectedSlot(slot)}
                      >
                        <div className="hv-slot-card-inner">
                          <span className="hv-slot-thumb" aria-hidden="true">
                            {thumb ? (
                              <img src={thumb} alt="" draggable={false} />
                            ) : (
                              <svg width="18" height="18" viewBox="0 0 20 20">
                                <path
                                  d="M10 2 L16 6 L15 18 L10 15 L5 18 L4 6 Z"
                                  fill={def.accentColor}
                                  stroke="#0B0A14"
                                  strokeWidth="2"
                                />
                              </svg>
                            )}
                          </span>
                          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <span
                              className="hv-display"
                              style={{ fontSize: 10, color: isSelected ? '#FFE600' : '#9B99BF' }}
                            >
                              {label} • LV {lvl}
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

            {/* RIGHT: SLOT INVENTORY & DEPLOY */}
            <section className="hv-loadout-stash">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <div className="hv-display" style={{ fontSize: 18, color: '#FFE600' }}>
                  {selectedSlot.toUpperCase()} STASH
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {SLOTS.map(({ slot, label }) => (
                    <button
                      key={slot}
                      type="button"
                      className={`hv-btn hv-btn--sm ${selectedSlot === slot ? 'hv-btn--cyan' : ''}`}
                      onClick={() => setSelectedSlot(slot)}
                    >
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {slotItems.map(renderGearCard)}
              </div>

              <div
                className="hv-panel-flat hv-loadout-deploy-footer"
                style={{
                  marginTop: 'auto',
                  padding: '12px 16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div>
                  <div className="hv-display" style={{ fontSize: 15, color: '#00F5A0' }}>
                    NEXT RAID: {LEVEL1_MAP.name}
                  </div>
                  <div style={{ fontSize: 12.5, color: '#C8C6E8' }}>
                    {LEVEL1_MAP.subtitle} • Boss: {BOSS_BAILIFF.name} ({BOSS_BAILIFF.subtitle})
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

        {/* TAB 2: FORGE (Lv 1→5 Upgrades + Blueprint Crafting) */}
        {activeTab === 'forge' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <div className="hv-display" style={{ fontSize: 18, color: '#FFE600', marginBottom: 8 }}>
                ARMORY FORGE • UPGRADE OWNED GEAR (LV 1 → 5)
              </div>
              <div className="hv-hub-cards-grid">
                {ownedItems.map((item) => {
                  const curLv = save.ownedGear[item.id]?.level ?? 1;
                  const nextTier = item.upgradeTiers.find((t) => t.level === curLv + 1);
                  const shardCost = nextTier?.shardCost ?? 0;
                  const coreCost = nextTier?.bossCoreCost ?? 0;
                  const canAfford =
                    Boolean(nextTier) && save.shards >= shardCost && save.bossCores >= coreCost;

                  return (
                    <div key={item.id} className="hv-item-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span className="hv-display" style={{ fontSize: 16, color: item.accentColor }}>
                          {item.name}
                        </span>
                        <span className="hv-tag hv-tag--kinetic">
                          {item.slot.toUpperCase()} • LV {curLv}/5
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: 4 }}>
                        {[1, 2, 3, 4, 5].map((lv) => (
                          <div
                            key={lv}
                            style={{
                              flex: 1,
                              height: 7,
                              border: '2px solid #0B0A14',
                              background: lv <= curLv ? '#FFE600' : '#121120',
                            }}
                          />
                        ))}
                      </div>

                      {nextTier ? (
                        <div style={{ fontSize: 12.5, color: '#DFDDF7', display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <div style={{ color: '#00F5A0', fontWeight: 700 }}>
                            Next (Lv {nextTier.level}):{' '}
                            {Object.entries(nextTier.statDelta)
                              .map(([k, v]) => formatStatDelta(k as GearStatKey, v as number))
                              .join(', ')}
                            {nextTier.cdReductionPct
                              ? `, -${Math.round(nextTier.cdReductionPct * 100)}% CD`
                              : ''}
                          </div>
                          {nextTier.perkText && (
                            <div style={{ color: '#FFE600', fontSize: 11.5 }}>★ {nextTier.perkText}</div>
                          )}
                        </div>
                      ) : (
                        <div className="hv-display" style={{ fontSize: 13, color: '#00F5A0' }}>
                          ★ MAX MASTERY REACHED
                        </div>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto' }}>
                        <span className="hv-tabular" style={{ fontSize: 12.5, fontWeight: 800, color: '#FFE600' }}>
                          {nextTier
                            ? `◆ ${shardCost}${coreCost > 0 ? ` + ⬡ ${coreCost}` : ''}`
                            : 'Complete'}
                        </span>
                        <button
                          type="button"
                          className="hv-btn hv-btn--sm hv-btn--gold"
                          disabled={!canAfford}
                          onClick={() => bridge.dispatch({ type: 'upgrade_gear', gearId: item.id })}
                        >
                          <span>{nextTier ? `FORGE LV ${nextTier.level}` : 'MAXED'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="hv-display" style={{ fontSize: 18, color: '#00F0FF', marginBottom: 8 }}>
                BLUEPRINT FABRICATOR
              </div>
              {unownedItems.length === 0 ? (
                <div className="hv-panel-flat" style={{ padding: 12, color: '#00F5A0', fontWeight: 700 }}>
                  All blueprints crafted! Your entire 8-piece Armory is ready for Ashwood Citadel.
                </div>
              ) : (
                <div className="hv-hub-cards-grid">
                  {unownedItems.map((item) => {
                    const bpId = item.craftCost?.blueprintId ?? '';
                    const hasBp = save.unlockedBlueprints.includes(bpId);
                    const costShards = item.craftCost?.shards ?? 60;
                    const costCores = item.craftCost?.bossCores ?? 0;
                    const canCraft = hasBp && save.shards >= costShards && save.bossCores >= costCores;

                    return (
                      <div key={item.id} className="hv-item-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="hv-display" style={{ fontSize: 16, color: item.accentColor }}>
                            {item.name}
                          </span>
                          <span className={`hv-tag ${hasBp ? 'hv-tag--spark' : 'hv-tag--void'}`}>
                            {hasBp ? 'BLUEPRINT OWNED' : 'LOCKED BP'}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: '#C8C6E8' }}>{item.description}</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto' }}>
                          <span className="hv-tabular" style={{ fontSize: 12.5, fontWeight: 800, color: '#00F0FF' }}>
                            ◆ {costShards}
                            {costCores > 0 ? ` + ⬡ ${costCores}` : ''}
                          </span>
                          <button
                            type="button"
                            className="hv-btn hv-btn--sm hv-btn--cyan"
                            disabled={!canCraft}
                            onClick={() => bridge.dispatch({ type: 'craft_blueprint', gearId: item.id })}
                          >
                            <span>{hasBp ? 'CRAFT ITEM' : 'FIND BLUEPRINT'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: EXPEDITION (Ashwood Citadel & FRANKENSTEIN Boss Preview) */}
        {activeTab === 'expedition' && (
          <div className="hv-hub-two-col">
            <section className="hv-item-card hv-halftone-accent" style={{ gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div>
                  <div className="hv-display" style={{ fontSize: 20, color: '#FFE600' }}>
                    {LEVEL1_MAP.name}
                  </div>
                  <div style={{ fontSize: 12, color: '#00F5A0', fontWeight: 700 }}>
                    {LEVEL1_MAP.subtitle} • {LEVEL1_MAP.width}×{LEVEL1_MAP.height}
                  </div>
                </div>
                <span className="hv-tag hv-tag--spark">MEDIEVAL UNDEAD</span>
              </div>

              {/* Stylized Medieval Field, Castle, Cottages & Darkwood Tactical Map */}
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
                <span style={{ color: '#FFE600' }}>■ Stone Castle</span>
                <span style={{ color: '#FFB703' }}>■ Cottages</span>
                <span style={{ color: '#2ECC71' }}>● Darkwood Oaks</span>
                <span style={{ color: '#00F5A0' }}>● Citadel Rift</span>
                <span style={{ color: '#FF1E6E' }}>● Runic Well</span>
                <span style={{ color: '#00F0FF' }}>▬ Vault Barricades</span>
              </div>

              <div style={{ fontSize: 12, color: '#DFDDF7', lineHeight: 1.4 }}>
                <strong>Citadel Siege Stakes:</strong> Hold the Central Rift <strong>4.0s</strong> (
                <strong>2:30–3:10</strong>) for <strong>100%</strong> shards, or confront{' '}
                <strong>{BOSS_BAILIFF.name}</strong> at <strong>4:00</strong> for{' '}
                <strong>2× Shards + Boss Core</strong>. Death Tether saves <strong>35% + 1 BP</strong>; gear stays safe.
              </div>

              <div className="hv-summary-box" style={{ gap: 5 }}>
                <div className="hv-display" style={{ fontSize: 12, color: '#FFE600' }}>
                  ARSENAL ({AUTO_WEAPONS.length} WEAPONS • {PASSIVES.length} PASSIVES)
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {TAG_PERKS.map((perk) => (
                    <span
                      key={perk.id}
                      className={`hv-tag hv-tag--${perk.tag}`}
                      title={perk.description}
                    >
                      {perk.name}
                    </span>
                  ))}
                </div>
              </div>
            </section>

            <section className="hv-item-card" style={{ gap: 10 }}>
              <div>
                <div className="hv-display" style={{ fontSize: 12, color: '#FF1E6E' }}>
                  CITADEL TITAN BOSS • 4:00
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
                  <span>Titan Vitality</span>
                  <strong style={{ color: '#FF1E6E' }}>{BOSS_BAILIFF.maxHp.toLocaleString()} HP (2 Phases)</strong>
                </div>
                <div className="hv-kv-row">
                  <span>Victory Bounty</span>
                  <strong style={{ color: '#FFE600' }}>2× Satchel + {BOSS_BAILIFF.bossCoreReward} Core</strong>
                </div>
                <div className="hv-kv-row">
                  <span>First-Kill Unlock</span>
                  <strong style={{ color: '#A855F7' }}>Hex-Broker Class</strong>
                </div>
              </div>

              <div className="hv-summary-box hv-tabular">
                <div className="hv-display" style={{ fontSize: 12, color: '#00F0FF' }}>
                  VAULT RECORD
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

        {/* TAB 4: DEEDS & SETTINGS */}
        {activeTab === 'settings' && (
          <div className="hv-hub-two-col">
            <section className="hv-item-card" style={{ gap: 8 }}>
              <div className="hv-display" style={{ fontSize: 18, color: '#FFE600' }}>
                VAULT DEEDS ({save.deedsCompleted.length}/{DEEDS.length})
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
                COMFORT, VISUAL &amp; AUDIO SETTINGS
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
                  ['reducedFlash', 'Reduced Flash / No Chromatic Split'],
                  ['screenShake', 'Screen Shake'],
                  ['autoCastActives', 'Auto-Cast Actives (Chill / Mobile Assist)'],
                  ['muted', 'Mute All Audio'],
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
