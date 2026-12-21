# HEXVAULT — Project State

## Resume Prompt
Continue building **HEXVAULT** (Spider-Verse graphic-novel Extraction Survivors-like in TypeScript + Vite + PixiJS v8 WebGL2 + React UI) inside `/Users/arturstitovs/Desktop/antigravity/my game`. Read `PROJECT_STATE.md` first, run `npm run typecheck && npm run test`, and start Milestone 2 (M2).

## Current Status — Milestone 1 (`v0.1.0-m1`) COMPLETE
- **Live Playable Build (GitHub Pages):** https://pixelprofitsia.github.io/hexvault/
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **6/6 files, 19/19 tests passed** (schema integrity, 3,600-tick determinism, 1,000-entity spatial hash accuracy, Dash/i-frames/graze/spells/vaulting/ricochet, Early/Boss extraction + 35% Emergency Tether + Forge Lv 1..5 + GemMerger, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,507` enemies + `334` projectiles + `717` gems, 600 ticks):** **`< 1.0 ms` mean** (budget `< 4.0 ms`)
  - **Live Browser Verification:** **0 console errors**, locked **240 FPS** at `1,237` active enemies + Final Boss, **15–20 WebGL2 draw calls/frame**.
- **Delivered M1 Inventory:**
  - **Core Engine (`src/engine/`):** `SeededRng` (Mulberry32), zero-alloc double-buffered `EventBus`, fixed `60 Hz` `GameLoop` (`FIXED_DT=1/60`, hitstop, slow-mo, render alpha).
  - **Headless Sim (`src/sim/`):** `SimWorld`, zero-GC `EntityPools` & `SpatialHash` (`Int32Array`), `GemMerger` (`<=250` cap, 100% XP preserved), `MapCollision` (`SOLID_WALL` vs dash-vaultable `LOW_BARRIER` + pillar ricochet), `DashSystem` (2 charges, 220ms i-frames, 120ms buffer, Comic Graze), `ActiveSpellSystem` (Weapon/Offhand/Mount actives + live scaling), `AutoWeaponSystem` (5 weapons × 2 Lv 5 Branching Evolutions = 10 evolutions), 5 enemy roles + 2-phase Final Boss (*The Bailiff of Clocks*), 6-wave Level 1 timeline (*Shattered Clocktower Plaza*), Early (`2:30`) vs Boss (`2×`) Extraction + 35% Death Emergency Tether, Hub Forge `Lv 1..5`, `SaveState` v1.
  - **Spider-Verse Renderer (`src/render/`):** Single 2×-supersampled boot-baked procedural comic atlas (`TextureRegistry`, `ProceduralComicAtlas`), Verlet `CapeRibbonRenderer` + chromatic dash ghosts, `TelegraphRenderer` (fill-to-edge `#FF1E6E` lethal top-layer), `DiegeticHudRenderer` (foot-ring cooldowns, 180ms aggregated damage numbers, compass chevrons), PixiJS v8 `ParticleLayer`, Retina-sharp `ComicPostController` (`resolution: 'inherit'`, 0ms idle cost).
  - **Input, Audio & Comic UI (`src/input/`, `src/audio/`, `src/ui/`, `src/debug/`):** KB+M / Gamepad / Mobile Touch adapters (`150ms` modal grace), 4-bus sidechain-ducked procedural Web Audio synth + C-Major pentatonic XP ladder, throttled `UiBridge`, 4-tab Comic Safehouse Hub, edge `RunHud`, `LevelUpModal`, `ExtractionSummary`, and toggleable `DebugHud` (`` ` `` or `?debug`).

## Architectural Guardrails
- **Headless Purity:** `src/engine/`, `src/data/`, `src/sim/` MUST NEVER import `pixi.js`, `react`, or DOM globals.
- **Locked 60+ FPS:** Fixed `1/60` sim, pre-allocated pools + `SpatialHash`, zero per-entity PixiJS filters, React UI driven strictly by `UiBridge` snapshots (no periodic publishes while in Hub/modals unless Debug HUD is open).
- **Path Quoting & Safety:** Always quote `"/Users/arturstitovs/Desktop/antigravity/my game"` in shell commands. Never delete files without explicit user approval.

## Build, Test & Release Commands
```bash
cd "/Users/arturstitovs/Desktop/antigravity/my game"
npm run dev           # Local Vite dev server
npm run typecheck     # Strict TypeScript check
npm run test          # All 6 Vitest suites (incl. 1,500-enemy perf bench)
npm run build         # Production static bundle -> dist/
./scripts/release.sh v0.2.0 "HEXVAULT Milestone 2"
```

## Next Steps (Milestone 2 — M2)
1. Expand Gear & Class Pool: add additional Weapons, Offhands, Capes, Mounts, plus passive-only `Mask`/`Charm` set-bonus slots without adding active buttons.
2. Full Hub & Level-Up Gamepad spatial focus navigation + Steam Deck 1280×800 HUD ergonomics pass.
3. Biome 2 sculpted district + second multi-phase Final Boss + Threat/Heat modifiers on Expedition Board.
4. Optional bespoke hand-painted sprite atlas swap-in via `TextureRegistry` (`M3/M4`) and Electron/Capacitor packaging (`M5`).
