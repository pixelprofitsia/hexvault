# HEXVAULT — Project State

## Resume Prompt
Read `PROJECT_STATE.md` and `assets/blender-refs/STYLE_BIBLE.md` inside `/Users/arturstitovs/Desktop/antigravity/my game`. All 12 faceted low-poly 3D Blender turnaround sheets (`assets/blender-refs-lowpoly/`, 32 aligned transparent PNGs + `blender_load_lowpoly_refs.py`) are complete! Next: upgrade `src/render3d/` shaders/timing with true *Across the Spider-Verse* halftone, cross-hatching, stepped 12/24 FPS animation, smear frames & CMYK misregistration (and/or import Blender-sculpted low-poly GLB rigs).

## Current Status — `v0.7.0-3d` (Real-Time Three.js 3D Cel-Shaded Engine, Flat Painted Ground Maps & 10-Min HoT Pacing) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **10/10 files, 41/41 tests passed** (incl. 10-min 7-wave HoT schema checks, flat obstacle-free maps, 6 Silver Archer / HoT Controls / Trait Tree tests, 5 Camp Hub tests, immortal bleed-splitter regression, `IsoProjection`, determinism, spatial hash, Dash/spells/ricochet, extraction/Forge/GemMerger, 6 mobile touch tests, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,504` enemies + `341` projectiles + `491` gems, 600 ticks):** **`0.489 ms` mean / `0.928 ms` p95** (budget `< 4.0 ms`)
  - **Live Browser Verification (Desktop `1600×1000` + Mobile Landscape `844×390?mobile=1`):** **0 console/network errors**, steady **`60 FPS` (`0.50 ms` sim, `1.90 ms` render)** @ **`457` 3D undead + towering 3D Lord Frankenstein**.

## Delivered Inventory (`v0.1.0-m1` → `v0.7.0-3d`)
- **New Visual Art Direction & Complete Faceted Low-Poly 3D Kit (`assets/blender-refs/STYLE_BIBLE.md`, `assets/blender-refs-lowpoly/`, `scripts/slice_lowpoly_refs.py`):**
  - Locked clean **stylized faceted low-poly 3D** character aesthetic (`ref_style_01`–`04` in `assets/blender-refs/style-references/`) paired with real-time ***Across the Spider-Verse*** Three.js runtime shaders.
  - **COMPLETE 12-sheet faceted low-poly 3D turnaround kit (`assets/blender-refs-lowpoly/sheets/`):** 10 clean 3-view Front | Right Side | Back Neutral A-Pose sheets (`01` White Knight w/ matte black visor slit & no glowing eyes, `02` Silver Archer, `03` White Armored Warhorse, `05` Rot Zombie, `06` Crypt Ghoul, `07` Undead Knight Charger, `08` Blood Vampire, `09` Tomb Sentinel, `10` Plague Abomination, `11` Lord Frankenstein Boss) + 2 flat multi-view weapon sheets (`04` Hero Weapons, `12` Monster Weapons) — all `1344×756`, zero 2D black outlines, flat `#E4E8ED` studio background.
  - Auto-sliced into **32 baseline-aligned transparent Blender PNGs** (`views/<slug>/01_front..03_back.png` + `04_hero_weapons_transparent.png` & `12_monster_weapons_transparent.png` with enclosed bowstring/portcullis/handle pocket cutout), one-click 3-view Blender importer (`blender_load_lowpoly_refs.py`), master overview (`lowpoly_refs_contact_sheet.png`), and dark-slate baseline QA sheet (`lowpoly_alpha_qa.png`).
- **Legacy 2D Comic Ink Turnaround Kit (`assets/blender-refs/`, `scripts/slice_blender_refs.py`, Preserved):**
  - 12 crisp 16:9 orthographic 4-view turnaround & weapon blueprint sheets (`sheets/01`..`12`), auto-sliced into **42 baseline-aligned transparent PNGs** (`views/<slug>/01_front..04_right.png`), one-click Blender importer (`blender_load_refs.py`), setup/GLB export guide (`README_BLENDER.md`), and master overview (`blender_refs_contact_sheet.png`).
- **Real-Time 3D Three.js Cel-Shaded Engine (`src/render3d/`, `v0.7.0-3d`):**
  - **`ThreeRenderer.ts`** (active engine in `src/main.ts`, `@render3d/*` alias): Exact 2:1 dimetric `OrthographicCamera` (`D = 1200`, `(+0.612372D, +0.5D, +0.612372D)` aligned `0.00°` to `IsoProjection`), Raycaster `y = 0` `screenToWorld`, Spider-Verse 3-point cel lighting, adaptive mobile thermal DPR, and live 360° yaw (`atan2(dx, dz)`).
  - **`ToonMaterials.ts`, `HeroModels3D.ts`, `BossModel3D.ts`**: 3-step `NearestFilter` cel ramp, `#0B0A14` inverted-hull ink outlines, `#F8F7FF` hit-flash (respecting `reducedFlash` accessibility!), `mergeColoredParts` single-mesh merger, **3D Hornless White Plate Knight** (~46.5u), **3D Silver Archer** (~45.3u hooded + warbow), **3D White Armored Warhorse** (+ mounted Knight/Archer rigs), and towering **108u 3D Lord Frankenstein** (neck bolts, chains, Phase-2 lightning crystal & animated portcullis cleaver).
  - **`EnemyInstanced3D.ts`**: 6 distinct instanced vertex-colored 3D Undead roles (`swarmer`, `mini_swarmer`, `charger`, `sniper`, `shielder`, `splitter`, up to 600/role) with `#0B0A14` outlines, ground contact shadows, Elite/Fragile/Fuse visual tells, smooth 360° yaw, and zero-GC pooled yaw pruning.
  - **`GroundMap3D.ts` & Flat Open Maps (`camp_hub.ts`, `level1_district.ts`)**: `obstacles: []` on both maps — 100% flat top-down painted stonework (`public/assets/ground_camp.jpg` & `public/assets/ground_citadel.jpg`, served Network-First by `public/sw.js` `hexvault-v0.7.0`) with **zero protruding trees/walls/buildings/barrels**, aligned Campfire hearth glow + lifted compact station labels + live East Stables 3D Warhorse, and flat Combat Extraction Rift / Runic Shrine / Powder Sigils.
  - **`Vfx3D.ts`**: Instanced 3D Silver Arrows, Phantom Needles, Transfixion Spears, spinning XP Gems/Shards, 3D Cleave crescent arcs, Chain Lightning ribbons, Dash ghosts, Warhorse golden ram cone, Boss/Enemy ground telegraphs, the 2:1 **Halls of Torment Aim Cone**, and pooled comic damage/`CRIT!` CanvasTexture sprites.
- **10-Minute *Halls of Torment* Pacing (`waves.ts`, `enemies.ts`, `WaveDirector.ts`, `RunHud.tsx`):**
  - 7-wave deliberate HoT pacing (`W0 0–90s cap 32` → `W1 90–180s cap 85 + Lord Crypt Warden @ 3:00` → `W2 180–300s cap 160 + Early Extract @ 5:00` → `W3 300–390s cap 260 + Dread Vampire Baron @ 6:30` → `W4 390–510s cap 380` → `W5 510–600s cap 500` → `W6 Lord Frankenstein @ 10:00, 18,000 HP`) + 5 telegraphed formations (36–84 mobs).
- **Earlier Milestones (`v0.1.0`–`v0.6.0-archer`):**
  - Silver Archer (`30%` crit, *Silver Warbow*, *Phantom Needles*, *Transfixion*, staggered Multistrike), HoT **`AIM: AUTO/MANUAL` (`Tab`) + `ATK: AUTO/HOLD` (`T`)** controls & mobile twin-stick Aim Pad, 11-node Trait Tree + Tier V Capstones, walkable Camp Hub & Unified Loadout+Forge drawers, and legacy 2D PixiJS `src/render/` preserved intact.

## Architectural Guardrails
- **Headless Purity:** `src/engine/`, `src/data/`, `src/sim/` MUST NEVER import `three`, `pixi.js`, `react`, or DOM globals.
- **Zero-GC 60 FPS 3D Discipline:** Never allocate `new THREE.*` inside per-frame `render`/`update` loops; dispose owned buffers/textures on map swap/destroy without disposing shared singletons.
- **Path Quoting & Safety:** Always quote `"/Users/arturstitovs/Desktop/antigravity/my game"` in shell commands. Never delete files without explicit user approval.

## Build, Test & Release Commands
```bash
cd "/Users/arturstitovs/Desktop/antigravity/my game"
npm run dev                       # Local Vite dev server (?mobile=1&debug=1 for mobile/debug testing)
npm run typecheck                 # Strict TypeScript check
npm run test                      # All 10 Vitest suites (41 tests incl. 10-min HoT, flat maps, Archer & 1,500-mob bench)
npm run build                     # Production static PWA bundle -> dist/
./scripts/release.sh v0.8.0 "HEXVAULT Milestone 8"
```

## Next Steps (M8 / Roadmap Options)
1. **3D Animation & Visual Polish:** Upgrade hero/enemy silhouettes to skeletal GLB models or add weapon-trail ribbons & baked floor ambient occlusion.
2. **Biome 2 & Boss 2:** Second flat painted isometric floor map (*Crimson Catacombs* / *Vampire Keep*), new 3D undead roles, second 3D Boss, and Raid Gate Heat modifiers.
3. **Audio & Native Packaging:** Ambient Campfire crackle & medieval lute/warhorn bed, layered SFX, Gamepad Hub focus nav, and Electron/Capacitor packaging.
