# HEXVAULT — Project State

## Resume Prompt
Continue building **HEXVAULT** (Spider-Verse graphic-novel Extraction Survivors-like in TypeScript + Vite + PixiJS v8 WebGL2 + React UI) inside `/Users/arturstitovs/Desktop/antigravity/my game`. Read `PROJECT_STATE.md` first, run `npm run typecheck && npm run test`, and continue from Milestone 3 (M3).

## Current Status — `v0.2.0-mobile` (Mobile-First Landscape Action & Installable PWA) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` (forces floating joystick + touch buttons) | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **7/7 files, 25/25 tests passed** (schema integrity, 3,600-tick determinism, 1,000-entity spatial hash, Dash/i-frames/graze/spells/vaulting/ricochet, Early/Boss extraction + 35% Emergency Tether + Forge Lv 1..5 + GemMerger, 6 mobile touch-control & SimWorld drag-aim tests, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,507` enemies + `336` projectiles + `490` gems, 600 ticks):** **`~0.75 ms` mean** (budget `< 4.0 ms`)
  - **Live Browser Verification:**
    - Desktop: **0 console errors**, locked **240 FPS**, `15–20` WebGL2 draw calls at `1,237` enemies + Final Boss.
    - Mobile Landscape (`844×390`, `?mobile=1`): **0 console errors**, **241 FPS**, `17` WebGL2 draw calls under `472` mobs + Final Boss.

## Delivered Inventory (`v0.1.0-m1` + `v0.2.0-mobile`)
- **Core Engine (`src/engine/`):** Deterministic `SeededRng` (Mulberry32), zero-alloc double-buffered `EventBus`, fixed `60 Hz` `GameLoop` (`FIXED_DT=1/60`, selective hitstop, slow-mo, render alpha).
- **Headless Sim (`src/sim/`):** `SimWorld`, zero-GC `EntityPools` & `SpatialHash` (`Int32Array`), `GemMerger` (`<=250` cap, 100% XP preserved), `MapCollision` (`SOLID_WALL` vs dash-vaultable `LOW_BARRIER` + pillar ricochet), `DashSystem` (2 charges, 220ms i-frames, 120ms buffer, independent directional drag-dash, Comic Graze), `ActiveSpellSystem` (Weapon/Offhand/Mount actives + per-slot buffered drag-aim override + live scaling), `AutoWeaponSystem` (5 weapons × 2 Lv 5 Branching Evolutions = 10 evolutions), 5 enemy roles + 2-phase Final Boss (*The Bailiff of Clocks*), 6-wave Level 1 (*Shattered Clocktower Plaza*), Early (`2:30`) vs Boss (`2×`) Extraction + 35% Emergency Tether, Hub Forge `Lv 1..5`, `SaveState` v1.
- **Spider-Verse Renderer (`src/render/`):** Single 2×-supersampled procedural atlas (`TextureRegistry`, `ProceduralComicAtlas`), Verlet `CapeRibbonRenderer` + chromatic dash ghosts, `TelegraphRenderer` (fill-to-edge `#FF1E6E` lethal top-layer + Layer-5 world-space touch drag-aim previews & cancel ring), `DiegeticHudRenderer` (foot-ring arcs, 180ms damage aggregation, notch-safe compass chevrons), PixiJS v8 `ParticleLayer`, Retina-sharp `ComicPostController` (`resolution: 'inherit'`, 0ms idle cost), responsive `computeWorldZoom` & adaptive mobile thermal DPR (`1.75 → 1.35 → 1.0`, atomic `renderer.resize(w, h, dpr)`).
- **Mobile-First Controls, Audio, UI & PWA (`src/input/`, `src/audio/`, `src/ui/`, `public/`):**
  - Two-thumb landscape `TouchAdapter` + `InputManager`: floating dynamic left joystick (`56px` radius, `0.15` deadzone, pointer-ID isolated), Tap-to-Auto-Cast (`<14px`) / Hold-Drag-to-Aim (`>=14px`) + visible `✕ CANCEL` badge, `onLostPointerCapture` safety, `150ms` modal grace, background auto-pause on `visibilitychange`/`pagehide`, `?mobile=1` forced touch mode.
  - Responsive `100dvh` + `visualViewport` + `env(safe-area-inset-*)` mobile landscape Hub, `<=42px` slim `RunHud`, side-by-side 3-card `LevelUpModal`, 2-col `ExtractionSummary`, and dismissible Portrait Rotate Nudge.
  - Installable PWA: `public/manifest.webmanifest` (`fullscreen`, `landscape`), Spider-Verse PNG icons (`192`, `512`, `apple-touch-icon` `180`), and update-safe `public/sw.js` (`hexvault-v0.2.0`, network-first HTML, cache-first `/assets/*` & `/icons/*`).
  - 4-bus sidechain-ducked procedural Web Audio synth (`AudioEngine`) + C-Major pentatonic XP ladder.

## Architectural Guardrails
- **Headless Purity:** `src/engine/`, `src/data/`, `src/sim/` MUST NEVER import `pixi.js`, `react`, or DOM globals.
- **Locked 60+ FPS:** Fixed `1/60` sim, pre-allocated pools + `SpatialHash`, zero per-entity PixiJS filters, React UI driven strictly by `UiBridge` snapshots.
- **Path Quoting & Safety:** Always quote `"/Users/arturstitovs/Desktop/antigravity/my game"` in shell commands. Never delete files without explicit user approval.

## Build, Test & Release Commands
```bash
cd "/Users/arturstitovs/Desktop/antigravity/my game"
npm run dev           # Local Vite dev server (add ?mobile=1&debug=1 for mobile testing)
npm run typecheck     # Strict TypeScript check
npm run test          # All 7 Vitest suites (incl. touch controls + 1,500-enemy perf bench)
npm run build         # Production static PWA bundle -> dist/
./scripts/release.sh v0.3.0 "HEXVAULT Milestone 3"
```

## Next Steps (M3 / Roadmap Options)
1. **Content Expansion (M3):** Biome 2 sculpted district + second multi-phase Final Boss, expanded Gear & Auto-Weapon catalog, Threat/Heat modifiers on Expedition Board, and passive `Mask`/`Charm` set-bonus slots.
2. **Steam / Gamepad Polish:** Full Hub & Level-Up spatial Gamepad focus navigation + Steam Deck `1280×800` ergonomic pass + bespoke hand-painted atlas swap via `TextureRegistry`.
3. **Native Store Packaging (M5):** Wrap `dist/` in Electron + `steamworks.js` (Steam/Steam Deck) and Capacitor (iOS/Android App Store).
