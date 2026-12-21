# HEXVAULT — Project State

## Resume Prompt
Continue building **HEXVAULT** (Spider-Verse graphic-novel Medieval Undead Extraction Survivors-like in TypeScript + Vite + PixiJS v8 WebGL2 + React UI) inside `/Users/arturstitovs/Desktop/antigravity/my game`. Read `PROJECT_STATE.md` first, run `npm run typecheck && npm run test`, and continue with Milestone 4 (M4).

## Current Status — `v0.3.0-medieval` (Medieval Undead 2.5D Sprites, Ashwood Citadel & Crisp Comic Skills) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **7/7 files, 25/25 tests passed** (schema integrity, 3,600-tick determinism, 1,000-entity spatial hash, Dash/i-frames/graze/spells/vaulting/ricochet, Early/Boss extraction + 35% Emergency Tether + Forge Lv 1..5 + GemMerger, 6 mobile touch-control & SimWorld drag-aim tests, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,507` enemies + `336` projectiles + `490` gems, 600 ticks):** **`~0.73 ms` mean** (budget `< 4.0 ms`)
  - **Live Browser Verification (Desktop + Mobile Landscape `844×390`):** **0 console/network errors**, locked **240 FPS**, **`12–14` WebGL2 draw calls/frame** under `468` mobs + Big Frankenstein Boss + Castle/Village/Forest props!

## Delivered Inventory (`v0.1.0-m1` → `v0.3.0-medieval`)
- **Custom Nano Banana 2.5D Sprite Pipeline (`assets/sheets/`, `scripts/slice_sheets.py`, `public/assets/`, `src/render/atlasFrames.ts`):**
  - 6 staged source sheets sliced via portable Python 3 + Pillow + NumPy lossless BFS flood-fill + interior pocket knockouts + AA decontamination into a **single packed `1264 × 1396` WebGL2 RGBA atlas** (`public/assets/hexvault_atlas.png`, `1.8 MB`) with **`46` packed frames** (`30` 2× HiDPI base sprites + `16` paired `#F8F7FF` hit-flash silhouettes) + 4 transparent Hub Paper-Doll PNGs (`preview_knight`, `preview_warhorse`, `preview_sword`, `preview_shield`).
- **Medieval Undead World & Cast (`src/data/`, `src/render/`):**
  - **Hero & Gear:** **White Paladin** (white fluted plate knight `hero_knight_idle` / `hero_knight_dash` + foot-aligned chromatic dash echoes, Ivory Greatsword, Ivory Tower Shield, Verlet Paladin War-Cloak) + **2-frame galloping Mounted Armored Warhorse** (`mount_mounted_1/2` + chest-mounted Solar-Gold `vfx_ram_cone`).
  - **Undead Horde & Boss:** 6 creepy undead (`Rot Zombie`, `Crypt Ghoul`, `Undead Knight`, `Blood Vampire`, `Tomb Sentinel`, `Plague Abomination`) + towering 4-pose **FRANKENSTEIN** (`boss_frank_idle/windup/slam/rage` + Phase-2 lightning storm).
  - **Ashwood Citadel (`LEVEL1_MAP`):** Moonlit meadow field (`#16241B`/`#1D2F23`) + cobblestone castle roads + 2.5D Y-sorted North Stone Castle Keep, 3 West Hamlet Cottages, 10 Darkwood Forest Oaks, 3 dash-vaultable wooden barricades, NW Runic Wishing Well (`RISK_SHRINE`), 6 respawning Explosive Pitch Barrels, and Central Citadel Rift Circle (`EXTRACTION_PAD`).
  - **Crisp Comic Skill VFX:** Sheet 6 `vfx_cleave`, `vfx_shockwave`, `vfx_lightning_burst`, `vfx_orbitals`, `vfx_ram_cone`, and Layer-7 TOP `#FF1E6E` `vfx_danger_orb`.
- **Core Engine, Headless Sim, Mobile Landscape & Installable PWA:** Fixed 60 Hz deterministic sim (`src/engine/`, `src/sim/`), two-thumb floating dynamic joystick + tap/drag-aim/cancel buttons (`src/input/`), 4-bus sidechain-ducked procedural Web Audio (`src/audio/`), responsive `100dvh` Comic Hub/HUD/Draft/Summary (`src/ui/`), and update-safe `public/sw.js` (`hexvault-v0.3.0`, Network-First for HTML + `/assets/*.png`, Cache-First for Vite hashed JS/CSS + `/icons/*`).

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
1. **Biome 2 & Boss 2 (M4):** Second sculpted medieval/gothic biome (e.g., *Crimson Catacombs* or *Vampire Keep*), new enemy variants, second multi-phase Boss, and Expedition Board Threat/Heat modifiers.
2. **Audio & Combat Feel Polish:** Optional layered medieval steel/hoof/thunder audio beds, deeper Hub Forge gear variety (`Mask`/`Charm` passive set-bonus slots), and full Gamepad Hub focus nav for Steam Deck `1280×800`.
3. **Native Store Packaging (M5):** Wrap `dist/` in Electron + `steamworks.js` (Steam/Steam Deck) and Capacitor (iOS/Android App Store).
