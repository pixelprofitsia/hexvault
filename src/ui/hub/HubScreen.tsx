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

/**
 * Stylized Animated SVG/CSS Spider-Verse Comic Paper-Doll Preview.
 * Reacts immediately to Class, Cape, Weapon, Offhand, and Mount swaps!
 */
const ComicPaperDoll: React.FC<{
  classId: string;
  equippedGear: Record<GearSlot, string>;
  bounceKey: number;
}> = ({ classId, equippedGear, bounceKey }) => {
  const cls = getClassDef(classId);
  const weapon = getGearDef(equippedGear.weapon);
  const offhand = getGearDef(equippedGear.offhand);
  const cape = getGearDef(equippedGear.cape);
  const mount = getGearDef(equippedGear.mount);

  const capePrimary = cape.accentColor || cls.capeColor;
  const isManta = mount.id === 'gale_manta';
  const isRepeater = weapon.id === 'ricochet_repeater';
  const isLantern = offhand.id === 'vortex_lantern';

  return (
    <div key={bounceKey} className="hv-doll-svg-wrap hv-doll-bounce">
      <svg
        width="280"
        height="250"
        viewBox="0 0 280 250"
        role="img"
        aria-label={`${cls.name} Paper Doll Preview`}
      >
        {/* Background comic halftone burst */}
        <polygon
          points="140,12 162,48 214,26 196,74 256,88 206,120 248,166 192,164 188,214 140,186 92,214 88,164 32,166 74,120 24,88 84,74 66,26 118,48"
          fill={cls.accentColor}
          fillOpacity="0.16"
          stroke="#0B0A14"
          strokeWidth="2.5"
        />

        {/* Ground Shadow */}
        <ellipse cx="140" cy="224" rx="84" ry="15" fill="#07060F" fillOpacity="0.72" />

        {/* MOUNT SILHOUETTE behind / beneath hero */}
        {isManta ? (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            <path
              d="M36 194 Q92 152 140 170 Q188 152 244 194 Q192 214 140 202 Q88 214 36 194 Z"
              fill={mount.accentColor}
              fillOpacity="0.88"
            />
            <path d="M140 198 L140 232" stroke="#00F5A0" strokeWidth="5" />
            <circle cx="94" cy="186" r="5" fill="#F8F7FF" />
            <circle cx="186" cy="186" r="5" fill="#F8F7FF" />
          </g>
        ) : (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            {/* Volt Strider Kinetic Hover-Hound Chassis */}
            <path
              d="M52 204 L76 174 L204 174 L228 204 L196 214 L84 214 Z"
              fill={mount.accentColor}
            />
            <rect x="64" y="198" width="42" height="14" rx="5" fill="#00F0FF" />
            <rect x="174" y="198" width="42" height="14" rx="5" fill="#00F0FF" />
            <polygon points="212,174 242,164 234,188" fill="#FFE600" />
          </g>
        )}

        {/* FLOWING ANIMATED CAPE (Verlet-style flutter via CSS) */}
        <g className="hv-cape-flutter">
          <path
            d="M118 96 Q70 116 44 178 Q86 186 116 168 L138 150 Z"
            fill={capePrimary}
            stroke="#0B0A14"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <path
            d="M116 106 Q86 126 68 168 Q94 172 114 158 Z"
            fill="#FFE600"
            fillOpacity="0.85"
            stroke="#0B0A14"
            strokeWidth="2.5"
          />
        </g>

        {/* HERO LEGS */}
        <g stroke="#0B0A14" strokeWidth="4" strokeLinejoin="round">
          <polygon points="122,154 136,154 128,204 112,204" fill="#24233D" />
          <polygon points="144,154 158,154 168,204 152,204" fill="#24233D" />
          <rect x="108" y="198" width="24" height="10" rx="3" fill={cls.accentColor} />
          <rect x="148" y="198" width="24" height="10" rx="3" fill={cls.accentColor} />
        </g>

        {/* HERO TORSO & CLASS SILHOUETTE */}
        <g stroke="#0B0A14" strokeWidth="4" strokeLinejoin="round">
          <polygon points="114,96 166,96 158,158 122,158" fill="#1B1A2E" />
          <polygon points="124,104 156,104 148,144 132,144" fill={cls.accentColor} />
          {/* Distinct Class Pauldrons & Headgear */}
          {classId === 'arc_smith' ? (
            <>
              <polygon points="98,94 122,86 120,114 102,114" fill="#FFE600" />
              <polygon points="182,94 158,86 160,114 178,114" fill="#FFE600" />
              <rect x="120" y="54" width="40" height="36" rx="8" fill="#24233D" />
              <rect x="124" y="64" width="32" height="12" rx="4" fill="#00F0FF" />
              <line x1="140" y1="54" x2="140" y2="38" stroke="#FFE600" strokeWidth="4" />
              <circle cx="140" cy="36" r="5" fill="#00F0FF" />
            </>
          ) : classId === 'hex_broker' ? (
            <>
              <polygon points="104,96 124,84 126,112" fill="#A855F7" />
              <polygon points="176,96 156,84 154,112" fill="#A855F7" />
              {/* Sleek high-collar masked hood */}
              <polygon points="118,88 140,44 162,88" fill="#24233D" />
              <polygon points="126,72 154,72 140,82" fill="#FFE600" />
            </>
          ) : (
            <>
              {/* Vanguard Kinetic Duelist */}
              <polygon points="102,96 124,90 120,112" fill="#00F0FF" />
              <polygon points="178,96 156,90 160,112" fill="#00F0FF" />
              <circle cx="140" cy="70" r="20" fill="#24233D" />
              <path d="M124 68 L156 64 L152 76 L126 74 Z" fill="#00F0FF" />
              <polygon points="126,52 140,42 154,52" fill="#FF4D3D" />
            </>
          )}
        </g>

        {/* EQUIPPED WEAPON (Hero Right Hand) */}
        {isRepeater ? (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            <rect x="168" y="114" width="54" height="16" rx="4" fill={weapon.accentColor} />
            <rect x="172" y="128" width="14" height="18" rx="3" fill="#24233D" />
            <circle cx="228" cy="122" r="7" fill="#FFE600" />
          </g>
        ) : (
          <g stroke="#0B0A14" strokeWidth="3.5" strokeLinejoin="round">
            {/* Arc Cleaver glowing comic crescent blade */}
            <path
              d="M174 134 Q212 68 242 84 Q224 128 184 148 Z"
              fill={weapon.accentColor}
            />
            <rect x="164" y="132" width="18" height="9" rx="2" fill="#F8F7FF" transform="rotate(-28 173 136)" />
          </g>
        )}

        {/* EQUIPPED OFFHAND (Floating Hero Left Side) */}
        {isLantern ? (
          <g stroke="#0B0A14" strokeWidth="3">
            <polygon points="78,108 98,108 104,134 72,134" fill={offhand.accentColor} />
            <circle cx="88" cy="122" r="7" fill="#F8F7FF" />
            <path d="M80 108 Q88 96 96 108" fill="none" stroke="#FFE600" strokeWidth="3" />
          </g>
        ) : (
          <g stroke="#0B0A14" strokeWidth="3" strokeLinejoin="round">
            {/* Aegis Grimoire orbiting comic spellbook */}
            <rect
              x="68"
              y="102"
              width="34"
              height="40"
              rx="4"
              fill={offhand.accentColor}
              transform="rotate(-12 85 122)"
            />
            <circle cx="85" cy="122" r="9" fill="#FFE600" />
          </g>
        )}
      </svg>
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
            <div className="hv-display" style={{ fontSize: 18, color: item.accentColor }}>
              {item.name}
              {owned && (
                <span style={{ fontSize: 13, color: '#FFE600', marginLeft: 8 }}>
                  LV {owned.level}/5
                </span>
              )}
            </div>
            <div style={{ fontSize: 12.5, color: '#C8C6E8' }}>{item.tagline}</div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {item.tags.map((t) => (
              <span key={t} className={`hv-tag hv-tag--${t}`}>
                {formatTag(t)}
              </span>
            ))}
          </div>
        </div>

        {/* Clean 2-Second Comprehension Split: [AUTO / PASSIVE] vs [ACTIVE SPELL / DASH HOOK] */}
        <div className="hv-item-split">
          <div>
            <div className="hv-display" style={{ fontSize: 11, color: '#00F5A0', marginBottom: 4 }}>
              AUTO / PASSIVE STATS
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {Object.entries(item.baseStats).map(([k, v]) => (
                <span key={k} style={{ color: '#F8F7FF', fontWeight: 700 }}>
                  {formatStatDelta(k as GearStatKey, v as number)}
                </span>
              ))}
              {item.autoWeaponId && (
                <span style={{ color: '#FFE600', fontSize: 11.5 }}>
                  Occupies In-Run Auto-Weapon Slot #1
                </span>
              )}
            </div>
          </div>

          <div>
            {item.activeSpell ? (
              <>
                <div className="hv-display" style={{ fontSize: 11, color: '#00F0FF', marginBottom: 4 }}>
                  ACTIVE SPELL • {item.activeSpell.cooldownSec}s CD
                </div>
                <strong style={{ color: '#FFE600' }}>{item.activeSpell.name}: </strong>
                <span style={{ color: '#D8D6F2' }}>{item.activeSpell.description}</span>
              </>
            ) : item.dashHook ? (
              <>
                <div className="hv-display" style={{ fontSize: 11, color: '#FF4D3D', marginBottom: 4 }}>
                  CAPE DASH HOOK (NO EXTRA BUTTON)
                </div>
                <strong style={{ color: '#FFE600' }}>{item.dashHook.name}: </strong>
                <span style={{ color: '#D8D6F2' }}>{item.dashHook.description}</span>
              </>
            ) : null}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, color: '#A5A3C8' }}>
            {owned
              ? owned.level >= 5
                ? 'MAX FORGE MASTERY'
                : 'Upgradeable in Forge (Lv 1→5)'
              : hasBlueprint
                ? `Blueprint ready — Craft for ${item.craftCost?.shards ?? 60} Shards`
                : 'Blueprint drops from Elites, Shrines, or Deeds'}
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
      {/* TOP BAR */}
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
                ['forge', 'FORGE'],
                ['expedition', 'EXPEDITION'],
                ['settings', 'DEEDS & SETTINGS'],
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
              ◆ {save.shards} SHARDS
            </span>
          </div>
          <div className="hv-currency-pill" title="Banked Boss Cores">
            <span className="hv-unskew" style={{ color: '#FF1E6E' }}>
              ⬡ {save.bossCores} CORES
            </span>
          </div>
          <button
            type="button"
            className="hv-btn hv-btn--gold"
            onClick={() => bridge.dispatch({ type: 'deploy_run' })}
          >
            <span>LAUNCH RAID →</span>
          </button>
        </div>
      </header>

      {/* TAB CONTENT */}
      <main className="hv-hub-body">
        {/* TAB 1: LOADOUT + LIVE PAPER-DOLL */}
        {activeTab === 'loadout' && (
          <div className="hv-loadout-grid">
            {/* LEFT: PAPER-DOLL STAGE + 4 SLOT FRAMES */}
            <section className="hv-paperdoll-stage hv-halftone-accent">
              <div style={{ position: 'relative', zIndex: 2 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div className="hv-display" style={{ fontSize: 22, color: selectedClass.accentColor }}>
                      {selectedClass.name}
                    </div>
                    <div style={{ fontSize: 12, color: '#C8C6E8', fontWeight: 700 }}>
                      {selectedClass.title} • {selectedClass.autoWeaponSlots} Auto-Slots • {selectedClass.baseHp} HP
                    </div>
                  </div>
                  <span className="hv-tag hv-tag--kinetic">{selectedClass.passiveRule.name}</span>
                </div>

                {/* Class Switcher */}
                <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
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
                bounceKey={dollBounceKey}
              />

              <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div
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

                {/* 4 Anchored Comic Gear Slot Frames */}
                <div className="hv-slot-grid">
                  {SLOTS.map(({ slot, label }) => {
                    const eqId = save.equippedGear[slot];
                    const def = getGearDef(eqId);
                    const lvl = save.ownedGear[eqId]?.level ?? 1;
                    const isSelected = selectedSlot === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        className={`hv-slot-card ${isSelected ? 'hv-slot-card--selected' : ''}`}
                        onClick={() => setSelectedSlot(slot)}
                      >
                        <span
                          className="hv-display"
                          style={{ fontSize: 11, color: isSelected ? '#FFE600' : '#9B99BF' }}
                        >
                          {label} • LV {lvl}
                        </span>
                        <span
                          className="hv-display"
                          style={{ fontSize: 14, color: def.accentColor }}
                        >
                          {def.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* RIGHT: SLOT INVENTORY & DEPLOY */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div className="hv-display" style={{ fontSize: 20, color: '#FFE600' }}>
                  {selectedSlot.toUpperCase()} STASH
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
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

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {slotItems.map(renderGearCard)}
              </div>

              <div
                className="hv-panel-flat"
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
                    Controls: WASD Move • Space/LB Dash • Q/LMB Weapon • E/RMB Offhand • R/RB Mount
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <div className="hv-display" style={{ fontSize: 20, color: '#FFE600', marginBottom: 10 }}>
                GEAR FORGE • UPGRADE OWNED ITEMS (LV 1 → 5)
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                  gap: 12,
                }}
              >
                {ownedItems.map((item) => {
                  const curLv = save.ownedGear[item.id]?.level ?? 1;
                  const nextTier = item.upgradeTiers.find((t) => t.level === curLv + 1);
                  const shardCost = nextTier?.shardCost ?? 0;
                  const coreCost = nextTier?.bossCoreCost ?? 0;
                  const canAfford =
                    Boolean(nextTier) && save.shards >= shardCost && save.bossCores >= coreCost;

                  return (
                    <div key={item.id} className="hv-item-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="hv-display" style={{ fontSize: 17, color: item.accentColor }}>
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
                              height: 8,
                              border: '2px solid #0B0A14',
                              background: lv <= curLv ? '#FFE600' : '#121120',
                            }}
                          />
                        ))}
                      </div>

                      {nextTier ? (
                        <div style={{ fontSize: 13, color: '#DFDDF7', display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={{ color: '#00F5A0', fontWeight: 700 }}>
                            Next (Lv {nextTier.level}):{' '}
                            {Object.entries(nextTier.statDelta)
                              .map(([k, v]) => formatStatDelta(k as GearStatKey, v as number))
                              .join(', ')}
                            {nextTier.cdReductionPct
                              ? `, -${Math.round(nextTier.cdReductionPct * 100)}% Active CD`
                              : ''}
                          </div>
                          {nextTier.perkText && (
                            <div style={{ color: '#FFE600', fontSize: 12 }}>★ {nextTier.perkText}</div>
                          )}
                        </div>
                      ) : (
                        <div className="hv-display" style={{ fontSize: 13, color: '#00F5A0' }}>
                          ★ MAX MASTERY REACHED
                        </div>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto' }}>
                        <span className="hv-tabular" style={{ fontSize: 13, fontWeight: 800, color: '#FFE600' }}>
                          {nextTier
                            ? `Cost: ◆ ${shardCost}${coreCost > 0 ? ` + ⬡ ${coreCost} Core` : ''}`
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
              <div className="hv-display" style={{ fontSize: 20, color: '#00F0FF', marginBottom: 10 }}>
                BLUEPRINT FABRICATOR
              </div>
              {unownedItems.length === 0 ? (
                <div className="hv-panel-flat" style={{ padding: 14, color: '#00F5A0', fontWeight: 700 }}>
                  All M1 blueprints crafted! Your entire 8-piece Vault arsenal is ready.
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                    gap: 12,
                  }}
                >
                  {unownedItems.map((item) => {
                    const bpId = item.craftCost?.blueprintId ?? '';
                    const hasBp = save.unlockedBlueprints.includes(bpId);
                    const costShards = item.craftCost?.shards ?? 60;
                    const costCores = item.craftCost?.bossCores ?? 0;
                    const canCraft = hasBp && save.shards >= costShards && save.bossCores >= costCores;

                    return (
                      <div key={item.id} className="hv-item-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="hv-display" style={{ fontSize: 17, color: item.accentColor }}>
                            {item.name}
                          </span>
                          <span className={`hv-tag ${hasBp ? 'hv-tag--spark' : 'hv-tag--void'}`}>
                            {hasBp ? 'BLUEPRINT OWNED' : 'LOCKED BP'}
                          </span>
                        </div>
                        <div style={{ fontSize: 12.5, color: '#C8C6E8' }}>{item.description}</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto' }}>
                          <span className="hv-tabular" style={{ fontSize: 13, fontWeight: 800, color: '#00F0FF' }}>
                            Cost: ◆ {costShards}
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

        {/* TAB 3: EXPEDITION (Level 1 District & Boss Preview) */}
        {activeTab === 'expedition' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
            <section className="hv-item-card hv-halftone-accent" style={{ gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div className="hv-display" style={{ fontSize: 24, color: '#FFE600' }}>
                    {LEVEL1_MAP.name}
                  </div>
                  <div style={{ fontSize: 13, color: '#00F0FF', fontWeight: 700 }}>
                    {LEVEL1_MAP.subtitle} • {LEVEL1_MAP.width}×{LEVEL1_MAP.height}
                  </div>
                </div>
                <span className="hv-tag hv-tag--spark">4.5–5 MIN SLICE</span>
              </div>

              {/* Stylized SVG Tactical Map Preview */}
              <svg
                viewBox="0 0 260 210"
                style={{
                  width: '100%',
                  maxHeight: 200,
                  background: '#121120',
                  border: '3px solid #0B0A14',
                }}
                aria-label="Shattered Clocktower Plaza Tactical Map"
              >
                {LEVEL1_MAP.zones.map((z) => (
                  <rect
                    key={z.id}
                    x={z.x / 10}
                    y={z.y / 10}
                    width={z.width / 10}
                    height={z.height / 10}
                    fill={z.floorTint ?? '#1B1A2E'}
                    stroke={z.accentStripeColor ?? '#3B3A5C'}
                    strokeWidth="1.5"
                    fillOpacity="0.85"
                  />
                ))}
                {LEVEL1_MAP.obstacles.map((o) =>
                  o.shape === 'circle' ? (
                    <circle
                      key={o.id}
                      cx={o.x / 10}
                      cy={o.y / 10}
                      r={(o.radius ?? 40) / 10}
                      fill="#0B0A14"
                      stroke="#3B3A5C"
                      strokeWidth="1"
                    />
                  ) : (
                    <rect
                      key={o.id}
                      x={(o.x - (o.width ?? 60) / 2) / 10}
                      y={(o.y - (o.height ?? 40) / 2) / 10}
                      width={(o.width ?? 60) / 10}
                      height={(o.height ?? 40) / 10}
                      fill={o.vaultableByDash ? '#00F0FF' : '#0B0A14'}
                      fillOpacity={o.vaultableByDash ? 0.55 : 1}
                    />
                  ),
                )}
                {LEVEL1_MAP.interactables.map((inter) => (
                  <circle
                    key={inter.id}
                    cx={inter.x / 10}
                    cy={inter.y / 10}
                    r={inter.kind === 'EXTRACTION_PAD' ? 11 : inter.kind === 'RISK_SHRINE' ? 7 : 3.5}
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

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
                <span style={{ color: '#00F5A0' }}>● Central Extraction Rift</span>
                <span style={{ color: '#FF1E6E' }}>● NW Risk Shrine (Elite)</span>
                <span style={{ color: '#FFE600' }}>● 6 Explosive Pylons</span>
                <span style={{ color: '#00F0FF' }}>▬ Dash-Vault Rails</span>
              </div>

              <div style={{ fontSize: 13, color: '#DFDDF7', lineHeight: 1.45 }}>
                <strong>Extraction Stakes:</strong> Hold the Central Rift for <strong>4.0s</strong> during
                the <strong>2:30–3:10</strong> Early Window to bank <strong>100%</strong> shards, or
                stay to defeat the Boss at <strong>4:00</strong> for <strong>2× Shards + Boss Core</strong>.
                Emergency Tether saves <strong>35% shards + 1 blueprint</strong> on defeat; gear is never lost.
              </div>

              <div className="hv-summary-box" style={{ gap: 6 }}>
                <div className="hv-display" style={{ fontSize: 13, color: '#FFE600' }}>
                  IN-RUN ARSENAL ({AUTO_WEAPONS.length} WEAPONS • {PASSIVES.length} PASSIVES • 2-PC TAGS)
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
                <div style={{ fontSize: 12, color: '#B8B6DA' }}>
                  Weapons: {AUTO_WEAPONS.map((w) => w.name).join(' • ')}
                </div>
              </div>
            </section>

            <section className="hv-item-card" style={{ gap: 12 }}>
              <div>
                <div className="hv-display" style={{ fontSize: 13, color: '#FF1E6E' }}>
                  DISTRICT FINAL BOSS • 4:00
                </div>
                <div className="hv-display" style={{ fontSize: 24, color: '#FFE600' }}>
                  {BOSS_BAILIFF.name}
                </div>
                <div style={{ fontSize: 13, color: '#C8C6E8' }}>{BOSS_BAILIFF.subtitle}</div>
              </div>

              <div className="hv-summary-box">
                <div className="hv-kv-row">
                  <span>Boss Vitality</span>
                  <strong style={{ color: '#FF1E6E' }}>{BOSS_BAILIFF.maxHp.toLocaleString()} HP (2 Phases)</strong>
                </div>
                <div className="hv-kv-row">
                  <span>Containment Arena</span>
                  <strong>{BOSS_BAILIFF.containmentRadius}u Soft Rift Ring</strong>
                </div>
                <div className="hv-kv-row">
                  <span>Victory Bounty</span>
                  <strong style={{ color: '#FFE600' }}>2× Satchel + {BOSS_BAILIFF.bossCoreReward} Boss Core</strong>
                </div>
                <div className="hv-kv-row">
                  <span>First-Kill Unlock</span>
                  <strong style={{ color: '#A855F7' }}>Hex-Broker Class</strong>
                </div>
              </div>

              <div className="hv-summary-box hv-tabular">
                <div className="hv-display" style={{ fontSize: 13, color: '#00F0FF' }}>
                  VAULT RECORD
                </div>
                <div className="hv-kv-row">
                  <span>Raids Played / Extracted</span>
                  <strong>
                    {save.bestRunStats.runsPlayed} / {save.bestRunStats.extractionsCompleted}
                  </strong>
                </div>
                <div className="hv-kv-row">
                  <span>Bosses Defeated</span>
                  <strong style={{ color: '#FFE600' }}>{save.bestRunStats.bossesDefeated}</strong>
                </div>
                <div className="hv-kv-row">
                  <span>Best Kills / Best Shards</span>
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
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
            {/* DEEDS */}
            <section className="hv-item-card" style={{ gap: 10 }}>
              <div className="hv-display" style={{ fontSize: 20, color: '#FFE600' }}>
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
                      padding: '9px 11px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div>
                      <div className="hv-display" style={{ fontSize: 14, color: done ? '#00F5A0' : '#F8F7FF' }}>
                        {done ? '✓ ' : ''}
                        {deed.name}
                      </div>
                      <div style={{ fontSize: 12, color: '#B8B6DA' }}>{deed.description}</div>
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

            {/* COMFORT, VISUAL & AUDIO SETTINGS */}
            <section className="hv-item-card" style={{ gap: 12 }}>
              <div className="hv-display" style={{ fontSize: 20, color: '#00F0FF' }}>
                COMFORT, VISUAL &amp; AUDIO SETTINGS
              </div>

              {/* Player VFX Opacity */}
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

              {/* Damage Numbers */}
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

              {/* Halftone Intensity */}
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

              {/* Boolean Comfort Toggles */}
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

              {/* Audio Volume Sliders */}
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
