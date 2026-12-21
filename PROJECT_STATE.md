# HEXVAULT — Project State

## Resume Prompt
Continue building **HEXVAULT** (Spider-Verse graphic-novel True 2:1 Isometric Medieval Undead Extraction Survivors-like in TypeScript + Vite + PixiJS v8 WebGL2 + React UI) inside `/Users/arturstitovs/Desktop/antigravity/my game`. Read `PROJECT_STATE.md` first, run `npm run typecheck && npm run test`, and continue with Milestone 5 (M5 / Biome 2 / Native Packaging).

## Current Status — `v0.4.1-horde` (Immortal Splitter Fix & Dense Escalating Undead Waves) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **8/8 files, 30/30 tests passed** (incl. immortal bleed-splitter regression test, `IsoProjection` 2:1 math, schema integrity, 3,600-tick determinism, 1,000-entity spatial hash, Dash/i-frames/graze/spells/vaulting/ricochet, Early/Boss extraction + Emergency Tether + Forge + GemMerger, 6 screen-aligned isometric mobile touch tests, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,508` enemies + `340` projectiles + `478` gems, 600 ticks):** **`~0.65–0.75 ms` mean** (budget `< 4.0 ms`)
  - **Live Browser Verification (Desktop `1600×1000` + Mobile Landscape `844×390?mobile=1`):** **0 console/network errors**, locked **240–241 FPS**, **`10–11` WebGL2 draw calls**.

## Delivered Inventory (`v0.1.0-m1` → `v0.4.1-horde`)
- **Immortal Splitter Fix & Dense Escalating Waves (`v0.4.1-horde`):**
  - **Root-Cause Fix (`MovementSystem.ts`, `ProjectileSystem.ts`, `EnemyAISystem.ts`):** Bleed DoT killing a `splitter` (*Plague Abomination*) now triggers idempotent `enterSplitterFuse()` (locks `fuse` once, zeroes movement/hitstop/bleed, excluded from vortex pulls, counts down unconditionally above `hitstopTimer`, detonates cleanly into `2` `mini_swarmer`s) + universal zero-HP safety net across all non-boss roles + dedicated Vitest regression test (`0` stuck mobs across 4,675 kills).
  - **Dense Bullet-Heaven Escalation (`waves.ts`, `WaveDirector.ts`, `enemies.ts`):** Friendly 8s onboarding then escalating swarms (`60 → 105 → 155 → 210 → 280` active caps, batch sizes `5 → 15`), progressive wave HP/damage scaling (`1.0× → 4.8×` HP, `1.0× → 1.9×` dmg), **4 big formations** (Stampede `36`, Closing Ring `44`, Crypt Pincer `40`, Wave 5 Siege Ring `52`), tougher Elites, `45%` barrel heal orb (`+25 HP`), and **`7,200 HP` FRANKENSTEIN Boss** (keeping readable `1.05–1.30s` telegraphs).
- **True 2:1 Dimetric Isometric World (`v0.4.0-iso`):**
  - `src/engine/IsoProjection.ts` (`ISO_SCALE_X = 0.78`, `ISO_SCALE_Y = 0.39`), 2:1 diamond meadow plateau & extruded cliffs, `isoDepth` sorting across Castle/Cottages/Oaks/Barricades/Well/Barrels, 2:1 elliptical telegraphs/foot-ring/drop shadows, exact inverse `screenToWorld`, and screen-aligned KB/Gamepad/Touch controls.
- **Unified Loadout + Inline Forge Hub, Clarity & Custom 2.5D Atlas (`v0.2.0`–`v0.3.2`):**
  - 3-tab Unified Hub (`LOADOUT` | `RAID` | `SETTINGS`) with inline Forge & gold `↑` alerts; minimal Icon+Title+Desc Level-Up cards + Live Objective Pill; single packed `1264×1396` WebGL2 atlas (`scripts/slice_sheets.py`, 46 frames incl. 16 `#F8F7FF` hit-flash silhouettes); White Paladin + 2-frame Armored Warhorse + 6 Undead + 4-pose Frankenstein + Sheet 6 Skill VFX; two-thumb floating joystick + drag-aim/cancel + installable landscape PWA (`public/sw.js` `hexvault-v0.4.1`).

## Architectural Guardrails
- **Headless Purity:** `src/engine/`, `src/data/`, `src/sim/` MUST NEVER import `pixi.js`, `react`, or DOM globals.
- **Single-Atlas 60+ FPS Discipline:** Keep gameplay sprites on `hexvault_atlas.png` (no per-entity PixiJS filters; `ParticleContainer` stays on procedural atlas source), fixed `1/60` sim, pre-allocated pools + `SpatialHash`.
- **Path Quoting & Safety:** Always quote `"/Users/arturstitovs/Desktop/antigravity/my game"` in shell commands. Never delete files without explicit user approval.

## Build, Slice, Test & Release Commands
```bash
cd "/Users/arturstitovs/Desktop/antigravity/my game"
python3 scripts/slice_sheets.py   # Re-slice assets/sheets/ -> public/assets/ + src/render/atlasFrames.ts
npm run dev                       # Local Vite dev server (?mobile=1&debug=1 for mobile/debug testing)
npm run typecheck                 # Strict TypeScript check
npm run test                      # All 8 Vitest suites (30 tests incl. iso, touch, splitter & 1,500-mob bench)
npm run build                     # Production static PWA bundle -> dist/
./scripts/release.sh v0.5.0 "HEXVAULT Milestone 5"
```

## Next Steps (M5 / Roadmap Options)
1. **Biome 2 & Boss 2:** Second isometric medieval/gothic biome (*Crimson Catacombs* / *Vampire Keep*), new undead enemies, second multi-phase Boss, and Expedition Board Threat/Heat modifiers.
2. **Audio & Combat Feel Polish:** Layered steel/hoof/thunder audio beds, passive `Mask`/`Charm` set-bonus slots, and full Gamepad Hub focus nav for Steam Deck `1280×800`.
3. **Native Store Packaging:** Wrap `dist/` in Electron + `steamworks.js` (Steam/Steam Deck) and Capacitor (iOS/Android App Store).
