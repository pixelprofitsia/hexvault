# HEXVAULT — Project State

## Resume Prompt
Continue building **HEXVAULT** (Spider-Verse graphic-novel Medieval Undead Extraction Survivors-like in TypeScript + Vite + PixiJS v8 WebGL2 + React UI) inside `/Users/arturstitovs/Desktop/antigravity/my game`. Read `PROJECT_STATE.md` first, run `npm run typecheck && npm run test`, and continue with Milestone 4 (M4).

## Current Status — `v0.3.2-hub` (Unified Loadout + Inline Item Forge) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **7/7 files, 25/25 tests passed** (schema integrity, 3,600-tick determinism, 1,000-entity spatial hash, Dash/i-frames/graze/spells/vaulting/ricochet, Early/Boss extraction + 35% Emergency Tether + Forge Lv 1..5 + GemMerger, 6 mobile touch-control & SimWorld drag-aim tests, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,504` enemies + `340` projectiles + `478` gems, 600 ticks):** **`< 1.2 ms` mean** (budget `< 4.0 ms`)
  - **Live Browser Verification (Desktop `1600×1000` + Mobile Landscape `844×390?mobile=1`):** **0 console/network errors**, locked **240 FPS**, **`12–14` WebGL2 draw calls**, zero-clipping 3-tab Unified Loadout + Inline Forge Hub (`LOADOUT` | `RAID` | `SETTINGS`).

## Delivered Inventory (`v0.1.0-m1` → `v0.3.2-hub`)
- **Unified Loadout + Inline Forge Hub (`v0.3.2-hub`):**
  - Merged standalone `FORGE` tab directly into every Loadout item card — 3 clean top tabs (`LOADOUT`, `RAID`, `SETTINGS`).
  - Left pane: Class switcher + 1-line passive, White Plate Knight & Armored Warhorse Hero Stage, and 4 Slot Tiles (`WEAPON`, `OFFHAND`, `CAPE`, `MOUNT`) with pulsing gold `↑` upgrade/craft alerts.
  - Right pane: Structured zero-prose gear cards (`SKILL`/`DASH` line + live `STATS` pill chips + inline `NEXT LV` delta + `EQUIP` / `↑ UPGRADE` / `🔨 CRAFT` buttons) with 4–7 word gear & class copy.
- **Readable Pacing & Radical Clarity (`v0.3.1-pacing`):**
  - Calm deliberate Vampire Survivors pacing (`225 u/s` White Paladin, `150 HP`, `1.0s` post-hit i-frames + `160u` pushback, `+30 HP` health orbs from Pitch Barrels & Elites, `78 u/s` Rot Zombies, `1.15s–1.30s` telegraphs), minimal Icon+Title+Desc Level-Up/Evolution cards, and Live Objective Pill + 5s fading Control Tip.
- **Custom Nano Banana 2.5D Sprite Pipeline (`v0.3.0-medieval`, `assets/sheets/`, `scripts/slice_sheets.py`, `public/assets/`, `src/render/atlasFrames.ts`):**
  - Single packed `1264 × 1396` WebGL2 RGBA atlas (`public/assets/hexvault_atlas.png`, `46` packed frames: `30` 2× HiDPI base sprites + `16` paired `#F8F7FF` hit-flash silhouettes) + 4 transparent Hub Paper-Doll PNGs.
  - White Plate Paladin + 2-frame Armored Warhorse (`vfx_ram_cone`), 6 Undead enemies, 4-pose Big Frankenstein Boss, Ashwood Citadel moonlit field/forest/cottages/stone castle, and Sheet 6 Spider-Verse Skill VFX.
- **Core Engine, Headless Sim, Mobile Landscape & Installable PWA (`v0.1.0`–`v0.2.0`):** Fixed 60 Hz deterministic sim (`src/engine/`, `src/sim/`), two-thumb floating dynamic joystick + tap/drag-aim/cancel buttons (`src/input/`), 4-bus sidechain-ducked procedural Web Audio (`src/audio/`), responsive `100dvh` Comic Hub/HUD (`src/ui/`), and `public/sw.js` (`hexvault-v0.3.2`).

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
npm run test                      # All 7 Vitest suites (25 tests incl. touch + 1,500-enemy perf bench)
npm run build                     # Production static PWA bundle -> dist/
./scripts/release.sh v0.4.0 "HEXVAULT Milestone 4"
```

## Next Steps (M4 / Roadmap Options)
1. **Biome 2 & Boss 2 (M4):** Second sculpted medieval/gothic biome (e.g., *Crimson Catacombs* or *Vampire Keep*), new undead variants, second multi-phase Boss, and Expedition Board Threat/Heat modifiers.
2. **Audio & Combat Feel Polish:** Layered medieval steel/hoof/thunder audio beds, deeper Hub gear variety (`Mask`/`Charm` passive set-bonus slots), and full Gamepad Hub focus nav for Steam Deck `1280×800`.
3. **Native Store Packaging (M5):** Wrap `dist/` in Electron + `steamworks.js` (Steam/Steam Deck) and Capacitor (iOS/Android App Store).
