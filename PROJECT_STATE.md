# HEXVAULT — Project State

## Resume Prompt
Continue building **HEXVAULT** (Spider-Verse graphic-novel True 2:1 Isometric Medieval Undead Extraction Survivors-like in TypeScript + Vite + PixiJS v8 WebGL2 + React UI) inside `/Users/arturstitovs/Desktop/antigravity/my game`. Read `PROJECT_STATE.md` first, run `npm run typecheck && npm run test`, and continue with Milestone 7 (Biome 2 / Boss 2 / Audio Polish / Native Packaging).

## Current Status — `v0.6.0-archer` (Playable Two-Sided Silver Archer, *Halls of Torment* Controls & Trait Trees) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **10/10 files, 41/41 tests passed** (incl. 6 Silver Archer / HoT Auto-Aim & Auto-Attack / Multistrike / Transfixion / Tier V Capstone tests, 5 Camp Hub & Raid Gate tests, immortal bleed-splitter regression test, `IsoProjection` 2:1 math, schema integrity, 3,600-tick determinism, 1,000-entity spatial hash, Dash/i-frames/graze/spells/vaulting/ricochet, Early/Boss extraction + Forge + GemMerger, 6 screen-aligned mobile touch tests, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,508` enemies + `349` projectiles + `455` gems, 600 ticks):** **`~0.75–0.91 ms` mean** (budget `< 4.0 ms`)
  - **Live Browser Verification (Desktop `1600×1000` + Mobile Landscape `844×390?mobile=1`):** **0 console/network errors**, locked **240 FPS** (`0.30 ms` sim, `1.30 ms` render), **`12–14` WebGL2 draw calls** @ `497` two-sided undead + piercing Silver Arrows.

## Delivered Inventory (`v0.1.0-m1` → `v0.6.0-archer`)
- **Playable Two-Sided Silver Archer, HoT Controls & Trait Trees (`v0.6.0-archer`):**
  - **Silver Archer (`huntress_archer`, unlocked Day 1):** Two-sided Spider-Verse sprites (`sheet_07` & `sheet_07b`), `preview_archer.png`, `preview_warbow.png`, glowing emerald-gold `vfx_silver_arrow` packed into single **`1792×1656`** WebGL2 atlas (**88 frames**: `52` base + `36` flash, `18` right↔left pairs). `115 HP`, `245` speed, **`30%` Base Crit**, **`Keen Hunter`** (`+18%` Multistrike, `+1` Pierce), **`Silver Warbow`** (`Piercing Volley` active) + HoT abilities **`Phantom Needles`** and **`Transfixion`** (`+25%` Fragile mark).
  - **Halls of Torment Controls (All Classes, Desktop + Gamepad + Mobile):** Live clickable & hotkey-bound **`AIM: AUTO / MANUAL`** (`Tab`) + **`ATK: AUTO / HOLD`** (`T`) toggles persisted in `SaveState.settings`, LMB/RT manual hold-fire, Mobile right-half twin-stick Aim Pad when Manual Aim is on, and a crisp **2:1 isometric Aim Cone & Pointer** (`TelegraphRenderer.ts`) that dynamically widens with Tier V `SPREAD`.
  - **Halls of Torment Trait Tree Level-Ups (`src/data/traits.ts`, `ProgressionSystem.ts`, `LevelUpModal.tsx`):** 11 traits across **Weapon Proficiency** (*Pierce* / *Pinpoint* → Tier V **`SPREAD`** vs **`TAKING AIM`**), **Proficient Stance** (*Barrage* staggered `65ms` **Multistrike** volleys / *Quickdraw* → Tier V **`DEADEYE`** vs **`HEAVY DRAW`**), and **Dedication** (*Agility* / *Survival* regen / *Quick Hands*) rendered as bare-minimum cognitive-load cards with color-coded badges & rank pips.
- **Walkable Campfire Hub & Two-Sided Models (`v0.5.0-camp`–`v0.5.1-knight`):**
  - Playable *Paladin Encampment* (`CAMP_MAP`) with crackling Campfire, West Armory & Forge, East Stables (2×2 4-class grid + live Warhorse), Southwest Deeds Well, North Stone Castle Raid Gate (`0.85s` descent into *Ashwood Citadel*), hornless White Plate Knight helmet, and true two-sided left+right facing across all heroes, warhorse, 6 undead roles & Frankenstein.
- **Earlier Milestones (`v0.1.0`–`v0.4.1`):**
  - True 2:1 dimetric isometric projection (`IsoProjection.ts`), screen-aligned controls, dense escalating undead hordes (`60 → 280` caps, `7,200 HP` Frankenstein) + bleed-splitter fix, two-thumb mobile landscape controls + installable PWA (`public/sw.js` `hexvault-v0.6.0`).

## Architectural Guardrails
- **Headless Purity:** `src/engine/`, `src/data/`, `src/sim/` MUST NEVER import `pixi.js`, `react`, or DOM globals.
- **Single-Atlas 60+ FPS Discipline:** Keep gameplay sprites on `hexvault_atlas.png` (`<= 2048×2048`, zero per-entity PixiJS filters; `ParticleContainer` stays on procedural atlas source), fixed `1/60` sim, pre-allocated pools + `SpatialHash`.
- **Path Quoting & Safety:** Always quote `"/Users/arturstitovs/Desktop/antigravity/my game"` in shell commands. Never delete files without explicit user approval.

## Build, Slice, Test & Release Commands
```bash
cd "/Users/arturstitovs/Desktop/antigravity/my game"
python3 scripts/slice_sheets.py   # Re-slice 12 sheets (R+L) -> public/assets/ + src/render/atlasFrames.ts
npm run dev                       # Local Vite dev server (?mobile=1&debug=1 for mobile/debug testing)
npm run typecheck                 # Strict TypeScript check
npm run test                      # All 10 Vitest suites (41 tests incl. Archer/Traits, Camp Hub, iso, touch, splitter & 1,500-mob bench)
npm run build                     # Production static PWA bundle -> dist/
./scripts/release.sh v0.7.0 "HEXVAULT Milestone 7"
```

## Next Steps (M7 / Roadmap Options)
1. **Biome 2 & Boss 2:** Second isometric medieval/gothic biome (*Crimson Catacombs* / *Vampire Keep*), new two-sided undead enemies, second multi-phase Boss, and Raid Gate Realm Selector / Agony Heat modifiers.
2. **Audio & Combat Feel Polish:** Ambient Campfire crackle & medieval lute/warhorn bed, layered steel/bowstring/hoof SFX, passive `Mask`/`Charm` set-bonus slots, and full Gamepad Hub focus nav for Steam Deck `1280×800`.
3. **Native Store Packaging:** Wrap `dist/` in Electron + `steamworks.js` (Steam/Steam Deck) and Capacitor (iOS/Android App Store).
