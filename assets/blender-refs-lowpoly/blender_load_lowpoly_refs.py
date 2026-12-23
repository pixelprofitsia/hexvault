"""
HEXVAULT — One-Click Blender 3-View Low-Poly Orthographic Reference Importer
=============================================================================
Usage inside Blender (3.6+ / 4.x):
  1. Open Blender -> switch to the "Scripting" workspace.
  2. Click "Open" and select this file:
       assets/blender-refs-lowpoly/blender_load_lowpoly_refs.py
  3. Set CHARACTER_SLUG below to any character/mount folder inside views/.
  4. Click "Run Script" (Alt+P).

It automatically spawns 3 baseline-locked, height-scaled Orthographic Reference
Image Empties aligned to real-world meters with feet/hooves resting on Z = 0:
  - 01_front.png  -> Front View      (Numpad 1, character faces -Y)
  - 02_right.png  -> Right Profile   (Ctrl+Numpad 3, character's right side facing right)
  - 03_back.png   -> Back View       (Ctrl+Numpad 1, looking toward -Y)

Weapons sheets (04_hero_weapons, 12_monster_weapons) can also be spawned flat
in Front View by setting CHARACTER_SLUG to their slug.
"""

import math
from pathlib import Path

import bpy  # type: ignore

# Pick any folder from assets/blender-refs-lowpoly/views/:
#   "01_white_knight"       (1.85m)
#   "02_silver_archer"      (1.75m)
#   "03_white_warhorse"     (1.72m)
#   "04_hero_weapons"       (1.40m - multi-view weapon blueprint)
#   "05_rot_zombie"         (1.70m)
#   "06_crypt_ghoul"        (1.35m)
#   "07_undead_knight"      (2.05m)
#   "08_blood_vampire"      (1.90m)
#   "09_tomb_sentinel"      (1.95m)
#   "10_plague_abomination" (2.15m)
#   "11_frankenstein_boss"  (3.40m)
#   "12_monster_weapons"    (2.20m - multi-view weapon blueprint)
#   "13_hell_imp"           (1.15m - Small Melee Demon)
#   "14_ember_cultist"      (1.50m - Small Demon Mage)
#   "15_hell_brute"         (2.20m - Big Melee Demon)
#   "16_blood_warlock"      (2.05m - Big Demon Mage)
#   "17_pit_juggernaut"     (3.30m - Huge Melee Demon)
#   "18_infernal_sovereign" (3.60m - Huge Demon Boss Mage)
#   "19_demon_weapons"      (2.10m - multi-view demon weapons & staves)
CHARACTER_SLUG = "01_white_knight"

HEIGHTS_METERS = {
    "01_white_knight": 1.85,
    "02_silver_archer": 1.75,
    "03_white_warhorse": 1.72,
    "04_hero_weapons": 1.40,
    "05_rot_zombie": 1.70,
    "06_crypt_ghoul": 1.35,
    "07_undead_knight": 2.05,
    "08_blood_vampire": 1.90,
    "09_tomb_sentinel": 1.95,
    "10_plague_abomination": 2.15,
    "11_frankenstein_boss": 3.40,
    "12_monster_weapons": 2.20,
    "13_hell_imp": 1.15,
    "14_ember_cultist": 1.50,
    "15_hell_brute": 2.20,
    "16_blood_warlock": 2.05,
    "17_pit_juggernaut": 3.30,
    "18_infernal_sovereign": 3.60,
    "19_demon_weapons": 2.10,
}

# Offset each reference plane behind the origin so it never clips your mesh
OFFSET_METERS = 2.4
OPACITY = 0.70


def _spawn_empty(
    col: "bpy.types.Collection",
    img_path: Path,
    obj_name: str,
    loc: tuple[float, float, float],
    rot: tuple[float, float, float],
    height_m: float,
) -> None:
    img = bpy.data.images.load(str(img_path), check_existing=True)
    empty = bpy.data.objects.new(obj_name, None)
    empty.empty_display_type = "IMAGE"
    empty.data = img
    # Blender Image Empty display_size maps to the image's largest dimension.
    # Scaling by max(w, h) / h guarantees vertical height equals height_m.
    w, h = max(1, img.size[0]), max(1, img.size[1])
    empty.empty_display_size = height_m * (max(w, h) / h)
    empty.location = loc
    empty.rotation_euler = rot
    empty.use_empty_image_alpha = True
    empty.color = (1.0, 1.0, 1.0, OPACITY)
    empty.show_empty_image_perspective = False
    empty.show_empty_image_orthographic = True
    empty.empty_image_side = "FRONT"
    empty.hide_select = True
    col.objects.link(empty)


def load_lowpoly_references(slug: str) -> None:
    script_dir = Path(__file__).resolve().parent
    view_dir = script_dir / "views" / slug
    if not view_dir.exists():
        raise FileNotFoundError(f"Could not find view folder: {view_dir}")

    height_m = HEIGHTS_METERS.get(slug, 1.85)
    col_name = f"REF_LOWPOLY_{slug}"
    col = bpy.data.collections.get(col_name) or bpy.data.collections.new(col_name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)

    weapons_png = view_dir / f"{slug}_transparent.png"
    if weapons_png.exists():
        _spawn_empty(
            col,
            weapons_png,
            f"{slug}_ORTHO_SHEET",
            (0.0, OFFSET_METERS, height_m * 0.5),
            (math.pi / 2, 0.0, 0.0),
            height_m,
        )
        print(f"[HEXVAULT] Loaded multi-view weapons sheet '{slug}' ({height_m:.2f}m).")
        return

    # Blender conventions (model faces -Y, feet at Z = 0):
    # - 01_front.png at +Y, normal -Y -> visible from Numpad 1 (Front Ortho).
    # - 02_right.png at +X, normal -X, local +X -> -Y -> visible from Ctrl+Numpad 3
    #   (character's right profile facing right, nose aligned toward -Y!).
    # - 03_back.png  at -Y, normal +Y -> visible from Ctrl+Numpad 1 (Back Ortho).
    planes = [
        ("01_front.png", f"{slug}_FRONT", (0.0, OFFSET_METERS, height_m * 0.5), (math.pi / 2, 0.0, 0.0)),
        ("02_right.png", f"{slug}_RIGHT", (OFFSET_METERS, 0.0, height_m * 0.5), (math.pi / 2, 0.0, -math.pi / 2)),
        ("03_back.png", f"{slug}_BACK", (0.0, -OFFSET_METERS, height_m * 0.5), (math.pi / 2, 0.0, math.pi)),
    ]

    loaded = 0
    for fname, obj_name, loc, rot in planes:
        img_path = view_dir / fname
        if not img_path.exists():
            print(f"[HEXVAULT] Skipping missing view: {img_path}")
            continue
        _spawn_empty(col, img_path, obj_name, loc, rot, height_m)
        loaded += 1

    print(f"[HEXVAULT] Loaded {loaded} aligned low-poly orthographic references for '{slug}' ({height_m:.2f}m).")


if __name__ == "__main__":
    load_lowpoly_references(CHARACTER_SLUG)
