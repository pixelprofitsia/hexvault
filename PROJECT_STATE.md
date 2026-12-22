# HEXVAULT — Project State

## Resume Prompt
Continue building **HEXVAULT** (Spider-Verse graphic-novel True 2:1 Isometric Medieval Undead Extraction Survivors-like in TypeScript + Vite + PixiJS v8 WebGL2 + React UI) inside `/Users/arturstitovs/Desktop/antigravity/my game`. Read `PROJECT_STATE.md` first, run `npm run typecheck && npm run test`, and continue with Milestone 6 (Biome 2 / Boss 2 / Audio Polish / Native Packaging).

## Current Status — `v0.5.1-knight` (Walkable Camp Hub, Two-Sided Models & Hornless Paladin Helmet) COMPLETE
- **Live Playable Build (GitHub Pages / Installable PWA):** https://pixelprofitsia.github.io/hexvault/
  - Desktop Mobile-Preview Query: `?mobile=1` | Debug HUD: `?debug=1` or `` ` ``
- **GitHub Repository:** https://github.com/pixelprofitsia/hexvault
- **Verified Automated Gates:**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run test` (`vitest run`): **9/9 files, 35/35 tests passed** (incl. 5 walkable Camp Hub & Raid Gate tests, immortal bleed-splitter regression test, `IsoProjection` 2:1 math, schema integrity, 3,600-tick determinism, 1,000-entity spatial hash, Dash/i-frames/graze/spells/vaulting/ricochet, Early/Boss extraction + Emergency Tether + Forge + GemMerger, 6 screen-aligned isometric mobile touch tests, and 1,500-enemy perf benchmark)
  - **Headless Perf Budget (`1,508` enemies + `349` projectiles + `455` gems, 600 ticks):** **`~0.65–0.81 ms` mean** (budget `< 4.0 ms`)
  - **Live Browser Verification (Desktop `1600×1000` + Mobile Landscape `844×390?mobile=1`):** **0 console/network errors**, locked **240 FPS** (`0.20 ms` sim, `1.20 ms` render), **`10–11` WebGL2 draw calls** @ `496` two-sided undead + Frankenstein Boss.

## Delivered Inventory (`v0.1.0-m1` → `v0.5.0-camp`)
- **Walkable *Halls of Torment* Campfire Hub (`v0.5.0-camp`):**
  - **Paladin Encampment (`src/data/maps/camp_hub.ts`, `SimWorld.ts`, `main.ts`):** Boots directly into a live, playable 2:1 isometric medieval campsite (`1400×1200`) with a crackling central Campfire, **West Armory & Forge** cottage + sword/shield rack, **East Stables & Classes** paddock with live breathing White Armored Warhorse, **Southwest Deeds & Settings** Runic Well, and the **North Stone Castle Keep Raid Gate** (`0.85s` glowing channel directly into *Ashwood Citadel*). Cape Dash & Warhorse Mount Surge work live inside Camp; `returnToHub()` lands right back by the fire.
  - **Transparent Camp HUD & Slide-In Drawers (`HubScreen.tsx`, `App.tsx`, `comic.css`):** Zero blocking start modal — minimal top bar (`HEXVAULT`, currencies, quick pills + `⚔ PLAY →`), live bottom `[E]`/tap contextual station prompts, mobile floating joystick + `DASH`/`CHARGE` controls, and compact slide-in `ARMORY` (Unified Loadout + Inline Forge), `STABLES` (Classes & Warhorse), and `DEEDS` (Record & Settings) drawers (`844×390` mobile-landscape safe).
- **True Two-Sided Left & Right Character/Mount/Enemy/Boss Models (`v0.5.0-camp`):**
  - Generated 4 dedicated opposite-side Nano Banana art sheets (`assets/sheets/sheet_01b`..`04b`), sliced losslessly by `scripts/slice_sheets.py` into ONE single **`2020×1368`** WebGL2 atlas (`public/assets/hexvault_atlas.png`: **78 frames** = `46` base right+left sprites + `32` paired `#F8F7FF` hit-flash silhouettes) + auto-generated `LEFT_SPRITE_MAP` in `src/render/atlasFrames.ts`.
  - Zero-GC `TextureRegistry.getMedievalTexture(key, facingLeft)` + `PixiRenderer` per-entity facing hysteresis with pool-slot generation ID tracking (`enemyFacingIds`) and positive `scale.x > 0` across Hero, Armored Warhorse, Dash ghosts, all 6 Undead roles, and all 4 Frankenstein poses — enemies approaching from left show right-facing art and from right show left-facing art with consistent Spider-Verse lighting.
- **Earlier Milestones (`v0.1.0`–`v0.4.1`):**
  - True 2:1 dimetric isometric projection (`IsoProjection.ts`), screen-aligned controls, dense escalating undead hordes (`60 → 280` caps, `7,200 HP` Frankenstein, 4 formations) + bleed-splitter fix, readable pacing & bare-minimum cognitive-load Level-Up cards, two-thumb mobile landscape controls + installable PWA (`public/sw.js` `hexvault-v0.5.1`).
  - **Hornless Paladin Helmet (`v0.5.1-knight`):** Removed helmet horns from both right-facing (`sheet_01`) and left-facing (`sheet_01b`) White Plate Knight sprites, paired `#F8F7FF` flash silhouettes, and `preview_knight.png` to match the sleek rounded steel armet on the mounted Armored Warhorse.

## Architectural Guardrails
- **Headless Purity:** `src/engine/`, `src/data/`, `src/sim/` MUST NEVER import `pixi.js`, `react`, or DOM globals.
- **Single-Atlas 60+ FPS Discipline:** Keep gameplay sprites on `hexvault_atlas.png` (`<= 2048×2048`, no per-entity PixiJS filters; `ParticleContainer` stays on procedural atlas source), fixed `1/60` sim, pre-allocated pools + `SpatialHash`.
- **Path Quoting & Safety:** Always quote `"/Users/arturstitovs/Desktop/antigravity/my game"` in shell commands. Never delete files without explicit user approval.

## Build, Slice, Test & Release Commands
```bash
cd "/Users/arturstitovs/Desktop/antigravity/my game"
python3 scripts/slice_sheets.py   # Re-slice 10 sheets (R+L) -> public/assets/ + src/render/atlasFrames.ts
npm run dev                       # Local Vite dev server (?mobile=1&debug=1 for mobile/debug testing)
npm run typecheck                 # Strict TypeScript check
npm run test                      # All 9 Vitest suites (35 tests incl. Camp Hub, iso, touch, splitter & 1,500-mob bench)
npm run build                     # Production static PWA bundle -> dist/
./scripts/release.sh v0.6.0 "HEXVAULT Milestone 6"
```

## Next Steps (M6 / Roadmap Options)
1. **Biome 2 & Boss 2:** Second isometric medieval/gothic biome (*Crimson Catacombs* / *Vampire Keep*), new two-sided undead enemies, second multi-phase Boss, and Raid Gate Realm Selector / Heat modifiers.
2. **Audio & Combat Feel Polish:** Ambient Campfire crackle & medieval lute/warhorn audio bed, layered steel/hoof/thunder SFX, passive `Mask`/`Charm` set-bonus slots, and full Gamepad Hub focus nav for Steam Deck `1280×800`.
3. **Native Store Packaging:** Wrap `dist/` in Electron + `steamworks.js` (Steam/Steam Deck) and Capacitor (iOS/Android App Store).
