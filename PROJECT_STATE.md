# HEXVAULT — Project State

## Resume Prompt
Read `PROJECT_STATE.md` and `assets/blender-refs/STYLE_BIBLE.md` inside `/Users/arturstitovs/Desktop/antigravity/my game`. All **19 faceted low-poly 3D Blender turnaround sheets** (12 Undead/Hero + 7 Diablo 4/PoE 2 Ground Demons, **51 aligned transparent PNGs** + `blender_load_lowpoly_refs.py`) AND **Biome 2: Brimstone Sanctum** (flat painted obsidian/lava floor, Small/Big/Huge ground Melee & Mage 3D Demons, 10-min Demon waves, and Arch-Demon MALAKOR Boss) are live and verified! Next: upgrade `src/render3d/` shaders/timing with true *Across the Spider-Verse* halftone, cross-hatching, stepped 12/24 FPS animation, smear frames & CMYK misregistration (or import Blender-sculpted GLB rigs).

## Current Status — `v0.8.0-demons` (Biome 2 Brimstone Sanctum, Ground-Only Demon Legion & 19-Sheet Low-Poly Blender Kit) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **11/11 files, 44/44 tests passed** (incl. Biome 2 Brimstone Sanctum & Small/Big/Huge Demon roster tests, 10-min 7-wave HoT schema checks, flat obstacle-free maps, Silver Archer / HoT Controls / Trait Tree, Camp Hub, determinism, spatial hash, Dash/spells/ricochet, extraction/Forge/GemMerger, mobile touch, and 1,500-enemy perf benchmark)
  - `npm run build`: clean production bundle (`dist/`)
  - **Live Browser Verification (`?debug=1`, Biome 2 Brimstone Sanctum):** **0 console/network errors**, `ground_brimstone.jpg` HTTP 200, Camp `⚔ CITADEL` / `🔥 BRIMSTONE` selector aligned cleanly, Arch-Demon **MALAKOR** (`22,000 HP`) + ground Demon horde rendered live at steady high FPS (`0.60 ms` render).

## Delivered Inventory (`v0.1.0-m1` → `v0.8.0-demons`)
- **Complete 19-Sheet Faceted Low-Poly 3D Kit (`assets/blender-refs/STYLE_BIBLE.md`, `assets/blender-refs-lowpoly/`, `scripts/slice_lowpoly_refs.py`):**
  - Locked clean **stylized faceted low-poly 3D** aesthetic (`ref_style_01`–`04`, flat `#E4E8ED`, zero 2D black outlines) paired with planned real-time *Across the Spider-Verse* runtime shaders.
  - **19 orthographic sheets (`1344×756`):** 12 Heroes/Undead (`01`–`12`, incl. matte black visor White Knight) + **7 Diablo 4 / PoE 2 Ground Demons (`13`–`19`, ZERO air units/wings)**: `13_hell_imp` (Small Melee, 1.15m), `14_ember_cultist` (Small Mage, 1.50m), `15_hell_brute` (Big Melee, 2.20m), `16_blood_warlock` (Big Mage, 2.05m), `17_pit_juggernaut` (Huge Melee, 3.30m), `18_infernal_sovereign` (Huge Boss Mage Malakor, 3.60m), and `19_demon_weapons` (Hell-Cleaver, Skull-Brazier Staff, Bone Wand & Chained Grimoire, Molten Rune Scepter).
  - Auto-sliced into **51 baseline-aligned transparent Blender PNGs** (`views/<slug>/01_front..03_back.png` + 3 weapon blueprint PNGs with enclosed pocket cutout), one-click 3-view Blender importer (`blender_load_lowpoly_refs.py`), 4-column master contact sheet (`lowpoly_refs_contact_sheet.png`), and dark-slate baseline QA sheet (`lowpoly_alpha_qa.png`).
- **Biome 2: Brimstone Sanctum & Playable 3D Ground Demons (`v0.8.0-demons`):**
  - **Data & Waves (`src/data/enemies.ts`, `src/data/maps/brimstone_sanctum.ts`, `src/data/waves.ts`, `src/data/biomes.ts`):** 5 playable ground-only Demon enemies (`demon_imp`, `demon_cultist`, `demon_brute`, `demon_warlock`, `demon_juggernaut`), towering 2-phase Final Boss **`BOSS_MALAKOR`** (`22,000 HP`), 100% flat painted volcanic floor (`public/assets/ground_brimstone.jpg`, `public/sw.js` `hexvault-v0.8.0`), 7-wave 10-min Demon curve (500-mob peak + 2 Mid-Bosses + 5 formations), and Camp top-bar Biome selector (`⚔ CITADEL` / `🔥 BRIMSTONE`) preserving Level 1 Undead intact.
  - **3D Demon Models & Boss (`src/render3d/EnemyInstanced3D.ts`, `src/render3d/BossModel3D.ts`, `src/render3d/ThreeRenderer.ts`, `src/render3d/GroundMap3D.ts`):** 5 new instanced vertex-colored 3D Demon meshes (`28u` Small Imp → `37u` Small Cultist → `53u` Big Warlock → `57u` Big Hell-Brute → `76u` Huge Pit Juggernaut) + articulated **`114u` 3D Arch-Demon MALAKOR** (triple-branching horn crown, chest furnace core, crimson war-skirt, Molten Rune Scepter & Phase-2 Cataclysm rings) + warm volcanic rim lighting.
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
