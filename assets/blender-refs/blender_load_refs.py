"""
HEXVAULT — One-Click Blender Orthographic Reference Importer
============================================================
Usage inside Blender (3.6+ / 4.x):
  1. Open Blender -> switch to the "Scripting" workspace.
  2. Click "Open" and select this file: assets/blender-refs/blender_load_refs.py
  3. Change CHARACTER_SLUG below to any character/monster folder name inside views/.
  4. Click "Run Script" (Alt+P).

It automatically spawns 4 aligned Orthographic Reference Image Empties
(FRONT, BACK, LEFT, RIGHT) locked to real-world height with feet resting at Z = 0,
with Back/Side visibility configured so they never block your 3D viewport!
"""

import math
from pathlib import Path

import bpy  # type: ignore

# Pick any character folder from assets/blender-refs/views/:
#   "01_white_knight"      (1.85m)
#   "02_silver_archer"     (1.75m)
#   "03_white_warhorse"    (1.72m)
#   "05_rot_zombie"        (1.70m)
#   "06_crypt_ghoul"       (1.35m)
#   "07_undead_knight"     (2.05m)
#   "08_blood_vampire"     (1.90m)
#   "09_tomb_sentinel"     (1.95m)
#   "10_plague_abomination"(2.15m)
#   "11_frankenstein_boss" (3.40m)
CHARACTER_SLUG = "01_white_knight"

HEIGHTS_METERS = {
    "01_white_knight": 1.85,
    "02_silver_archer": 1.75,
    "03_white_warhorse": 1.72,
    "05_rot_zombie": 1.70,
    "06_crypt_ghoul": 1.35,
    "07_undead_knight": 2.05,
    "08_blood_vampire": 1.90,
    "09_tomb_sentinel": 1.95,
    "10_plague_abomination": 2.15,
    "11_frankenstein_boss": 3.40,
}

# Offset each reference plane slightly behind the model so it never clips your mesh
OFFSET_METERS = 2.2
OPACITY = 0.65


def load_character_references(slug: str) -> None:
    script_dir = Path(__file__).resolve().parent
    view_dir = script_dir / "views" / slug
    if not view_dir.exists():
        raise FileNotFoundError(f"Could not find view folder: {view_dir}")

    height_m = HEIGHTS_METERS.get(slug, 1.85)
    col_name = f"REF_{slug}"
    col = bpy.data.collections.get(col_name) or bpy.data.collections.new(col_name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)

    # (filename, name, location_xyz, euler_rot_xyz)
    # Blender conventions: Front = Numpad 1 (looking +Y), Right = Numpad 3 (looking -X)
    planes = [
        ("01_front.png", f"{slug}_FRONT", (0.0, OFFSET_METERS, height_m * 0.5), (math.pi / 2, 0.0, 0.0)),
        ("03_back.png", f"{slug}_BACK", (0.0, -OFFSET_METERS, height_m * 0.5), (math.pi / 2, 0.0, math.pi)),
        ("02_left.png", f"{slug}_LEFT", (OFFSET_METERS, 0.0, height_m * 0.5), (math.pi / 2, 0.0, -math.pi / 2)),
        ("04_right.png", f"{slug}_RIGHT", (-OFFSET_METERS, 0.0, height_m * 0.5), (math.pi / 2, 0.0, math.pi / 2)),
    ]

    for fname, obj_name, loc, rot in planes:
        img_path = view_dir / fname
        if not img_path.exists():
            print(f"[HEXVAULT] Skipping missing view: {img_path}")
            continue

        img = bpy.data.images.load(str(img_path), check_existing=True)
        empty = bpy.data.objects.new(obj_name, None)
        empty.empty_display_type = "IMAGE"
        empty.data = img
        # Blender Image Empty size = largest dimension; scale so vertical height == height_m
        w, h = img.size[0], img.size[1]
        empty.empty_display_size = height_m * (max(w, h) / max(1, h))
        empty.location = loc
        empty.rotation_euler = rot
        empty.use_empty_image_alpha = True
        empty.color = (1.0, 1.0, 1.0, OPACITY)
        empty.show_empty_image_perspective = False
        empty.show_empty_image_orthographic = True
        empty.empty_image_side = "FRONT"
        empty.hide_select = True
        col.objects.link(empty)

    print(f"[HEXVAULT] Loaded 4 aligned orthographic references for '{slug}' ({height_m:.2f}m).")


if __name__ == "__main__":
    load_character_references(CHARACTER_SLUG)
