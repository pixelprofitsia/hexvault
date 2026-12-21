# HEXVAULT — Project State

## Resume Prompt
Continue building **HEXVAULT** (Spider-Verse graphic-novel True 2:1 Isometric Medieval Undead Extraction Survivors-like in TypeScript + Vite + PixiJS v8 WebGL2 + React UI) inside `/Users/arturstitovs/Desktop/antigravity/my game`. Read `PROJECT_STATE.md` first, run `npm run typecheck && npm run test`, and continue with Milestone 5 (M5 / Biome 2 / Native Packaging).

## Current Status — `v0.4.0-iso` (True 2:1 Dimetric Isometric Medieval Roguelike) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **8/8 files, 29/29 tests passed** (`IsoProjection` 2:1 math & round-trip, schema integrity, 3,600-tick determinism, 1,000-entity spatial hash, Dash/i-frames/graze/spells/vaulting/ricochet, Early/Boss extraction + 35% Emergency Tether + Forge Lv 1..5 + GemMerger, 6 screen-aligned isometric mobile touch & SimWorld drag-aim tests, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,504` enemies + `340` projectiles + `478` gems, 600 ticks):** **`< 1.0–1.8 ms` mean** (budget `< 4.0 ms`)
  - **Live Browser Verification (Desktop `1600×1000` + Mobile Landscape `844×390?mobile=1`):** **0 console/network errors**, locked **240–241 FPS**, **`10–11` WebGL2 draw calls** under `509–517` active zombies + Frankenstein Boss!

## Delivered Inventory (`v0.1.0-m1` → `v0.4.0-iso`)
- **True 2:1 Dimetric Isometric Architecture (`v0.4.0-iso`):**
  - `src/engine/IsoProjection.ts`: Pure zero-DOM 2:1 projection (`ISO_SCALE_X = 0.78`, `ISO_SCALE_Y = 0.39`, `ISO_ELLIPSE_RX/RY`, `worldToIso`, `isoToWorld`, `screenDirToWorldDir`, `worldDirToIsoDir`, `worldAngleToIsoAngle`, `isoDepth = wx + wy`). Headless `src/sim/` stays pure orthogonal world space for fair 360° circular hitboxes.
  - **Diamond Medieval Plateau (`PixiRenderer.ts`, `TelegraphRenderer.ts`, `CapeRibbonRenderer.ts`, `ParticleLayer.ts`, `DiegeticHudRenderer.ts`):** 2:1 diamond meadow plateau with `+38px` extruded sunlit/shaded rocky cliffs, diamond cobblestone castle roads, central elliptical Rift Plaza, `isoDepth`-sorted 2.5D Castle Keep/Cottages/Oaks/Barricades/Well/Barrels, isometric L/R sprite facing, exact inverse `screenToWorld`, exact 2:1 elliptical telegraphs/foot-ring/drop shadows, and ground-plane-flattened shockwaves & orbitals.
  - **Screen-Aligned Isometric Controls (`InputManager.ts`):** WASD/Arrows, Gamepad L/R sticks, and Mobile floating joystick + drag-aim map cleanly through `screenDirToWorldDir` so pushing UP/RIGHT always travels straight UP/RIGHT on screen.
- **Unified Hub, Calibrated Pacing & Minimal Level-Up (`v0.3.1`–`v0.3.2`):**
  - 3-tab Unified Loadout + Inline Forge Hub (`LOADOUT` | `RAID` | `SETTINGS`) with gold `↑` upgrade badges & 4–7 word gear copy; calm deliberate combat pacing (`225 u/s`, `150 HP`, `1.0s` i-frames, Barrel/Elite `+30 HP` orbs, `1.15–1.30s` telegraphs); zero-clutter Icon+Title+Desc Level-Up cards; Live Objective Pill + 5s fading control tip.
- **Custom 2.5D Medieval Undead Atlas & Mobile PWA (`v0.2.0`–`v0.3.0`):**
  - `scripts/slice_sheets.py` packs 6 Nano Banana sheets into `public/assets/hexvault_atlas.png` (`1264×1396`, 46 frames incl. 16 `#F8F7FF` hit-flash silhouettes) + 4 Hub previews; White Paladin + 2-frame Armored Warhorse, 6 Undead roles, 4-pose Frankenstein Boss, blazing Sheet 6 Skill VFX; two-thumb floating joystick + tap/drag-aim/cancel buttons; 4-bus sidechain-ducked procedural Web Audio; installable fullscreen landscape PWA (`public/sw.js` `hexvault-v0.4.0`).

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
npm run test                      # All 8 Vitest suites (29 tests incl. iso, touch & 1,500-enemy bench)
npm run build                     # Production static PWA bundle -> dist/
./scripts/release.sh v0.5.0 "HEXVAULT Milestone 5"
```

## Next Steps (M5 / Roadmap Options)
1. **Biome 2 & Boss 2:** Second isometric medieval/gothic biome (*Crimson Catacombs* / *Vampire Keep*), new undead enemies, second multi-phase Boss, and Expedition Board Threat/Heat modifiers.
2. **Audio & Combat Feel Polish:** Layered steel/hoof/thunder audio beds, passive `Mask`/`Charm` set-bonus slots, and full Gamepad Hub focus nav for Steam Deck `1280×800`.
3. **Native Store Packaging:** Wrap `dist/` in Electron + `steamworks.js` (Steam/Steam Deck) and Capacitor (iOS/Android App Store).
