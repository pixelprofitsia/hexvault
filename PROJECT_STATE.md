# HEXVAULT — Project State

## Resume Prompt
Continue building **HEXVAULT** (Spider-Verse graphic-novel Medieval Undead Extraction Survivors-like in TypeScript + Vite + PixiJS v8 WebGL2 + React UI) inside `/Users/arturstitovs/Desktop/antigravity/my game`. Read `PROJECT_STATE.md` first, run `npm run typecheck && npm run test`, and continue with Milestone 4 (M4).

## Current Status — `v0.3.1-pacing` (Readable Combat Pacing, Live Objective Guide & Minimal Level-Up Cards) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **7/7 files, 25/25 tests passed** (schema integrity, 3,600-tick determinism, 1,000-entity spatial hash, Dash/i-frames/graze/spells/vaulting/ricochet, Early/Boss extraction + 35% Emergency Tether + Forge Lv 1..5 + GemMerger, 6 mobile touch-control & SimWorld drag-aim tests, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,504` enemies + `340` projectiles + `478` gems, 600 ticks):** **`~0.74 ms` mean** (budget `< 4.0 ms`)
  - **Live Browser Verification (`844×390?mobile=1` + Desktop):** **0 console/network errors**, locked **240 FPS**, **`12–14` WebGL2 draw calls**, calm readable `150/150 HP` Wave 1 flow, crisp Live Objective Pill + 5s fading control tip, and instant-glance minimal Level-Up/Evolution cards.

## Delivered Inventory (`v0.1.0-m1` → `v0.3.1-pacing`)
- **Readable Pacing & Radical Clarity (`v0.3.1-pacing`):**
  - **Calibrated Combat Pace:** Deliberate player speed (`225 u/s` White Paladin, `150 HP`, `1.0s` post-hit i-frames + `160u` safety pushback), guaranteed `+30 HP` health orbs from Explosive Pitch Barrels & Elites, slower readable undead (`78 u/s` Rot Zombies, `1.15s` Charger/Vampire/Plague telegraphs, `195 u/s` Vampire orbs), slower readable 2-phase **FRANKENSTEIN** (`1.05–1.30s` telegraphs, `150 u/s` shockwave), and welcoming early waves + brisk Lv 1 (`30 XP`) / Lv 2 (`55 XP`) drafts.
  - **Minimal Level-Up / Evolution Cards:** Zero-clutter 3-card screen showing ONLY Big Icon (`60–82px`), Bold Title, and 4–7 word plain description + single `↻ Reroll` button.
  - **Live Objective Pill + 5s Fading Control Tip:** Always-clear next step below Wave bar (`SLAY ZOMBIES & GRAB XP` → `LEVEL UP • PORTAL IN M:SS` → `EXTRACT AT CENTER • OR STAY FOR BOSS` → `DEFEAT FRANKENSTEIN!` → `ENTER CENTER PORTAL TO WIN!`).
- **Custom Nano Banana 2.5D Sprite Pipeline (`assets/sheets/`, `scripts/slice_sheets.py`, `public/assets/`, `src/render/atlasFrames.ts`):**
  - 6 staged sheets sliced via portable Python 3 + Pillow + NumPy lossless BFS flood-fill into a **single packed `1264 × 1396` WebGL2 RGBA atlas** (`public/assets/hexvault_atlas.png`, `46` packed frames: `30` 2× HiDPI base sprites + `16` paired `#F8F7FF` hit-flash silhouettes) + 4 transparent Hub Paper-Doll PNGs (`preview_knight`, `preview_warhorse`, `preview_sword`, `preview_shield`).
  - White Plate Paladin + 2-frame Armored Warhorse (`vfx_ram_cone`), 6 Undead enemies, 4-pose Big Frankenstein Boss, Ashwood Citadel moonlit field/forest/cottages/stone castle, and blazing Sheet 6 Spider-Verse Skill VFX.
- **Core Engine, Headless Sim, Mobile Landscape & Installable PWA:** Fixed 60 Hz deterministic sim (`src/engine/`, `src/sim/`), two-thumb floating dynamic joystick + tap/drag-aim/cancel buttons (`src/input/`), 4-bus sidechain-ducked procedural Web Audio (`src/audio/`), responsive `100dvh` Comic Hub/HUD (`src/ui/`), and `public/sw.js` (`hexvault-v0.3.1`, Network-First for HTML + `/assets/*.png`, Cache-First for Vite hashed JS/CSS + `/icons/*`).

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
2. **Audio & Combat Feel Polish:** Layered medieval steel/hoof/thunder audio beds, deeper Hub Forge gear variety (`Mask`/`Charm` passive set-bonus slots), and full Gamepad Hub focus nav for Steam Deck `1280×800`.
3. **Native Store Packaging (M5):** Wrap `dist/` in Electron + `steamworks.js` (Steam/Steam Deck) and Capacitor (iOS/Android App Store).
