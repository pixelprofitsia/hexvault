#!/usr/bin/env python3
"""
Portable Blender Orthographic Turnaround Slicer for HEXVAULT.
Splits 4-view horizontal turnaround sheets (FRONT | LEFT | BACK | RIGHT) into
perfectly height-aligned, baseline-locked, transparent PNGs ready to drop onto
Blender orthographic Image Empties (Numpad 1 / Ctrl+3 / Ctrl+1 / Numpad 3),
and builds a single studio QA contact sheet for visual verification.
"""

from __future__ import annotations

import argparse
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parent.parent
REFS_ROOT = REPO_ROOT / "assets" / "blender-refs"
SHEETS_DIR = REFS_ROOT / "sheets"
VIEWS_DIR = REFS_ROOT / "views"


@dataclass(frozen=True)
class TurnaroundSpec:
    slug: str
    filename: str
    title: str
    height_meters: float
    is_quadruped: bool = False
    is_weapons_sheet: bool = False


TURNAROUNDS: Tuple[TurnaroundSpec, ...] = (
    TurnaroundSpec("01_white_knight", "01_white_knight_turnaround.jpg", "Hornless White Plate Knight", 1.85),
    TurnaroundSpec("02_silver_archer", "02_silver_archer_turnaround.jpg", "Silver Paladin Archer", 1.75),
    TurnaroundSpec("03_white_warhorse", "03_white_warhorse_turnaround.jpg", "White Armored Warhorse", 1.72, is_quadruped=True),
    TurnaroundSpec("04_hero_weapons", "04_hero_weapons_ortho.jpg", "Hero Weapons, Shield, Bow & Quiver", 1.40, is_weapons_sheet=True),
    TurnaroundSpec("05_rot_zombie", "05_rot_zombie_turnaround.jpg", "Rot Zombie", 1.70),
    TurnaroundSpec("06_crypt_ghoul", "06_crypt_ghoul_turnaround.jpg", "Crypt Ghoul", 1.35),
    TurnaroundSpec("07_undead_knight", "07_undead_knight_turnaround.jpg", "Undead Knight Charger", 2.05),
    TurnaroundSpec("08_blood_vampire", "08_blood_vampire_turnaround.jpg", "Blood Vampire", 1.90),
    TurnaroundSpec("09_tomb_sentinel", "09_tomb_sentinel_turnaround.jpg", "Tomb Sentinel", 1.95),
    TurnaroundSpec("10_plague_abomination", "10_plague_abomination_turnaround.jpg", "Plague Abomination", 2.15),
    TurnaroundSpec("11_frankenstein_boss", "11_frankenstein_boss_turnaround.jpg", "Lord Frankenstein Boss", 3.40),
    TurnaroundSpec("12_monster_weapons", "12_monster_weapons_ortho.jpg", "Boss Cleaver, Coffin Shield & Spear", 2.20, is_weapons_sheet=True),
)

VIEW_NAMES = ("01_front", "02_left", "03_back", "04_right")


def sample_border_median(arr: np.ndarray, pad: int = 12) -> np.ndarray:
    h, w, _ = arr.shape
    p = min(pad, max(2, h // 12), max(2, w // 12))
    samples = np.concatenate(
        [
            arr[:p, :p].reshape(-1, 3),
            arr[:p, -p:].reshape(-1, 3),
            arr[-p:, :p].reshape(-1, 3),
            arr[-p:, -p:].reshape(-1, 3),
        ],
        axis=0,
    )
    return np.median(samples, axis=0).astype(np.float32)


def border_bfs(passable: np.ndarray) -> np.ndarray:
    h, w = passable.shape
    visited = np.zeros((h, w), dtype=bool)
    q: deque[Tuple[int, int]] = deque()
    for x in range(w):
        if passable[0, x] and not visited[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if passable[h - 1, x] and not visited[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(1, h - 1):
        if passable[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if passable[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))
    while q:
        y, x = q.popleft()
        if y > 0 and passable[y - 1, x] and not visited[y - 1, x]:
            visited[y - 1, x] = True
            q.append((y - 1, x))
        if y + 1 < h and passable[y + 1, x] and not visited[y + 1, x]:
            visited[y + 1, x] = True
            q.append((y + 1, x))
        if x > 0 and passable[y, x - 1] and not visited[y, x - 1]:
            visited[y, x - 1] = True
            q.append((y, x - 1))
        if x + 1 < w and passable[y, x + 1] and not visited[y, x + 1]:
            visited[y, x + 1] = True
            q.append((y, x + 1))
    return visited


def dilate8(mask: np.ndarray) -> np.ndarray:
    p = np.pad(mask, 1, mode="constant", constant_values=False)
    return (
        p[:-2, :-2] | p[:-2, 1:-1] | p[:-2, 2:]
        | p[1:-1, :-2] | p[1:-1, 1:-1] | p[1:-1, 2:]
        | p[2:, :-2] | p[2:, 1:-1] | p[2:, 2:]
    )


def remove_studio_bg(arr: np.ndarray, bg: np.ndarray) -> np.ndarray:
    """Clean border-seeded matte removal with 2px AA decontamination."""
    h, w, _ = arr.shape
    rgb = arr.astype(np.float32).copy()
    dist = np.linalg.norm(rgb - bg[None, None, :], axis=2)
    t_hard = 24.0
    t_soft = 44.0
    bg_mask = border_bfs(dist <= t_hard)

    alpha = np.ones((h, w), dtype=np.float32)
    alpha[bg_mask] = 0.0

    ring1 = dilate8(bg_mask) & (~bg_mask)
    ring2 = dilate8(bg_mask | ring1) & (~bg_mask) & (~ring1)
    aa_mask = (ring1 & (dist < t_soft)) | (ring2 & (dist < 34.0))
    if np.any(aa_mask):
        a = np.clip((dist[aa_mask] - t_hard) / (t_soft - t_hard), 0.0, 1.0)
        alpha[aa_mask] = a
        safe_a = np.maximum(a[:, None], 0.12)
        rgb[aa_mask] = np.clip((rgb[aa_mask] - (1.0 - a[:, None]) * bg[None, :]) / safe_a, 0.0, 255.0)

    zero_a = alpha <= 0.01
    alpha[zero_a] = 0.0
    rgb[zero_a] = 0.0

    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[:, :, :3] = np.round(rgb).astype(np.uint8)
    out[:, :, 3] = np.round(alpha * 255.0).astype(np.uint8)
    return out


def find_four_view_segments(fg_col: np.ndarray) -> List[Tuple[int, int]]:
    """Finds the 4 main horizontal view bands separated by empty studio gutters."""
    w = len(fg_col)
    active = fg_col > 2
    runs: List[Tuple[int, int]] = []
    i = 0
    while i < w:
        if active[i]:
            j = i
            while j < w and active[j]:
                j += 1
            if j - i >= max(16, w // 45):
                runs.append((i, j))
            i = j
        else:
            i += 1

    # Merge tiny gaps (< 12px) caused by loose fingers/tails within the same view
    merged: List[Tuple[int, int]] = []
    for r in runs:
        if merged and r[0] - merged[-1][1] < 12:
            merged[-1] = (merged[-1][0], r[1])
        else:
            merged.append(r)

    if len(merged) == 4:
        return merged

    # Fallback: pick 3 widest zero/minimum gutters around 25%, 50%, 75% (or proportional)
    splits = [0]
    for k in range(1, 4):
        nom = int(round(w * k / 4.0))
        lo = max(1, nom - int(w * 0.14))
        hi = min(w - 2, nom + int(w * 0.14))
        window = fg_col[lo : hi + 1]
        min_v = int(window.min())
        idxs = np.nonzero(window == min_v)[0]
        splits.append(lo + int(idxs[len(idxs) // 2]))
    splits.append(w)

    boxes: List[Tuple[int, int]] = []
    for k in range(4):
        seg = fg_col[splits[k] : splits[k + 1]]
        nz = np.nonzero(seg > 0)[0]
        if len(nz) > 0:
            boxes.append((splits[k] + int(nz[0]), splits[k] + int(nz[-1]) + 1))
        else:
            boxes.append((splits[k], splits[k + 1]))
    return boxes


def slice_turnaround(spec: TurnaroundSpec) -> int:
    src_path = SHEETS_DIR / spec.filename
    if not src_path.exists():
        print(f"[skip] Missing {src_path}")
        return 0

    arr = np.asarray(Image.open(src_path).convert("RGB"), dtype=np.float32)
    bg = sample_border_median(arr, pad=14)
    rgba = remove_studio_bg(arr, bg)
    fg = rgba[:, :, 3] >= 24

    out_dir = VIEWS_DIR / spec.slug
    out_dir.mkdir(parents=True, exist_ok=True)

    # Save full transparent PNG of the entire sheet for weapons sheets & whole-sheet reference
    ys_all, xs_all = np.nonzero(fg)
    if len(xs_all) == 0 or len(ys_all) == 0:
        raise RuntimeError(f"Empty extraction for {spec.filename}")

    pad = 16
    h, w = fg.shape
    global_y0 = max(0, int(ys_all.min()) - pad)
    global_y1 = min(h, int(ys_all.max()) + 1 + pad)

    if spec.is_weapons_sheet:
        x0 = max(0, int(xs_all.min()) - pad)
        x1 = min(w, int(xs_all.max()) + 1 + pad)
        Image.fromarray(rgba[global_y0:global_y1, x0:x1], mode="RGBA").save(
            out_dir / f"{spec.slug}_transparent.png", format="PNG", optimize=True
        )
        return 1

    # Split into 4 views sharing IDENTICAL vertical crop [global_y0:global_y1] and square-ish centered canvas
    # so dropping all 4 PNGs into Blender at identical Empty size aligns every eye/shoulder/boot line 1:1!
    segments = find_four_view_segments(fg.sum(axis=0))
    crop_h = global_y1 - global_y0
    max_seg_w = max(x1 - x0 for x0, x1 in segments)
    canvas_w = max_seg_w + pad * 2
    canvas_h = crop_h

    for view_name, (x0, x1) in zip(VIEW_NAMES, segments):
        seg_rgba = rgba[global_y0:global_y1, x0:x1]
        canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
        paste_x = (canvas_w - (x1 - x0)) // 2
        canvas.paste(Image.fromarray(seg_rgba, mode="RGBA"), (paste_x, 0))
        canvas.save(out_dir / f"{view_name}.png", format="PNG", optimize=True)

    return 4


def build_contact_sheet(qa_path: Path) -> None:
    cols = 3
    tile_w = 560
    tile_h = 345
    label_h = 28
    pad = 14
    present = [s for s in TURNAROUNDS if (SHEETS_DIR / s.filename).exists()]
    rows = (len(present) + cols - 1) // cols
    canvas_w = pad + cols * (tile_w + pad)
    canvas_h = 40 + pad + rows * (tile_h + pad)

    canvas = Image.new("RGB", (canvas_w, canvas_h), (18, 22, 30))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, canvas_w, 38], fill=(11, 10, 20))
    draw.text(
        (16, 12),
        f"HEXVAULT BLENDER 3D TURNAROUND REFERENCE KIT — {len(present)} ORTHOGRAPHIC SHEETS (4-VIEW FRONT / LEFT / BACK / RIGHT)",
        fill=(255, 230, 0),
    )

    for idx, spec in enumerate(present):
        r, c = divmod(idx, cols)
        tx = pad + c * (tile_w + pad)
        ty = 40 + pad + r * (tile_h + pad)
        draw.rectangle([tx, ty, tx + tile_w, ty + tile_h], outline=(74, 82, 104), width=2)
        img = Image.open(SHEETS_DIR / spec.filename).convert("RGB")
        avail_w = tile_w - 4
        avail_h = tile_h - label_h - 4
        scale = min(avail_w / img.width, avail_h / img.height)
        nw = max(1, int(round(img.width * scale)))
        nh = max(1, int(round(img.height * scale)))
        resized = img.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas.paste(resized, (tx + (tile_w - nw) // 2, ty + (tile_h - label_h - nh) // 2))
        draw.rectangle([tx + 1, ty + tile_h - label_h, tx + tile_w - 1, ty + tile_h - 1], fill=(11, 10, 20))
        draw.text((tx + 10, ty + tile_h - label_h + 7), f"{spec.slug} — {spec.title} ({spec.height_meters:.2f}m)", fill=(248, 247, 255))

    qa_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(qa_path, format="PNG", optimize=True)
    print(f"[slice_blender_refs] Contact sheet -> {qa_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Slice HEXVAULT Blender 4-view orthographic turnarounds.")
    parser.add_argument("--qa-out", type=Path, default=REFS_ROOT / "blender_refs_contact_sheet.png")
    args = parser.parse_args()

    total_views = 0
    for spec in TURNAROUNDS:
        count = slice_turnaround(spec)
        total_views += count
        if count:
            print(f"[slice_blender_refs] {spec.slug}: wrote {count} aligned PNG(s) -> {VIEWS_DIR / spec.slug}")

    build_contact_sheet(args.qa_out)
    print(f"[slice_blender_refs] Done! Wrote {total_views} Blender-ready aligned orthographic PNGs.")


if __name__ == "__main__":
    main()
