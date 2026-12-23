# HEXVAULT — Blender 3D Orthographic Reference Kit

Everything you need to model, sculpt, rig, or generate 3D `.glb` characters, mounts, weapons, and monsters in **Blender** so they match HEXVAULT's Three.js stylized cel-shaded world (`v0.7.0-3d+`).

## Folder Structure
- **`sheets/`** — 12 full 16:9 widescreen orthographic turnaround & weapon blueprint sheets (`FRONT | LEFT | BACK | RIGHT`, neutral A-pose, zero perspective distortion, flat studio lighting).
- **`views/<character>/`** — Auto-cropped, baseline-locked, transparent PNGs (`01_front.png`, `02_left.png`, `03_back.png`, `04_right.png`) sharing identical vertical scale across all 4 angles so every eye, shoulder, belt, and boot aligns 1:1 in Blender.
- **`blender_load_refs.py`** — One-click Blender Python script that spawns all 4 aligned Orthographic Image Empties (`Numpad 1`, `Ctrl+1`, `Numpad 3`, `Ctrl+3`) at exact real-world height with feet resting at `Z = 0`.
- **`blender_refs_contact_sheet.png`** — Visual master overview of all 12 sheets.

## Roster & Real-World Heights (for Blender Scale)
| Folder / Slug | Subject | Blender Height (`Z`) | Target Three.js In-Game Scale |
| :--- | :--- | :---: | :---: |
| `01_white_knight` | Hornless White Plate Knight (A-Pose) | `1.85 m` | `~46.5 u` |
| `02_silver_archer` | Silver Paladin Archer (A-Pose) | `1.75 m` | `~45.3 u` |
| `03_white_warhorse` | White Armored Warhorse (Standing) | `1.72 m` | `~46.0 u` shoulder |
| `04_hero_weapons` | Ivory Greatsword, Chevron Shield, Silver Warbow, Arrow & Quiver | `1.40 m` | Equipped / Socketed |
| `05_rot_zombie` | Rot Zombie (A-Pose) | `1.70 m` | `~40.0 u` |
| `06_crypt_ghoul` | Crypt Ghoul (A-Pose) | `1.35 m` | `~24.0 u` crouched |
| `07_undead_knight` | Undead Knight Charger (A-Pose) | `2.05 m` | `~50.0 u` |
| `08_blood_vampire` | Blood Vampire (A-Pose) | `1.90 m` | `~46.0 u` |
| `09_tomb_sentinel` | Tomb Sentinel (A-Pose) | `1.95 m` | `~48.0 u` |
| `10_plague_abomination` | Plague Abomination (A-Pose) | `2.15 m` | `~48.0 u` wide |
| `11_frankenstein_boss` | Lord Frankenstein Boss (A-Pose) | `3.40 m` | `~108.0 u` colossus |
| `12_monster_weapons` | Frankenstein Portcullis Cleaver, Runic Coffin Shield & Iron Spear | `2.20 m` | Equipped / Socketed |

## Quick Start in Blender (3.6+ / 4.x)
1. Open Blender → switch to the **Scripting** tab → click **Open** → select `assets/blender-refs/blender_load_refs.py`.
2. Edit `CHARACTER_SLUG = "01_white_knight"` (or any slug from the table above) and press **`Alt+P`** (Run Script).
3. Press **`Numpad 1`** (Front), **`Numpad 3`** (Right), **`Ctrl+1`** (Back), **`Ctrl+3`** (Left) — all 4 orthographic views align automatically with feet at `Z = 0` and hidden in perspective mode so they never clutter your 3D orbit!

## Exporting `.glb` Models Back into HEXVAULT (`src/render3d/`)
When you finish a character/monster/weapon in Blender and want to load it straight into HEXVAULT's Three.js engine:
- **Forward Axis:** Face character toward **`-Y`** in Blender (= **`+Z`** forward in glTF/Three.js!), with feet resting on **`Z = 0`** at world origin `(0, 0, 0)`.
- **Poly Budget (60 FPS mobile + desktop):** Heroes/Boss `3,000–8,000` tris · Undead Horde mobs `800–2,000` tris (instanced!) · Weapons `300–1,200` tris.
- **Export Format:** `File → Export → glTF 2.0 (.glb)` with **+Y Up** checked, **Apply Modifiers**, **Include Skins & Animations** (`Idle`, `Walk`, `Attack`, `Dash`), and place finished `.glb` files into `public/models/<slug>.glb`!
