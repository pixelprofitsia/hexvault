#!/usr/bin/env python3
"""
Portable 3-View Faceted Low-Poly 3D Blender Turnaround Slicer for HEXVAULT.
Splits 16:9 3-view horizontal orthographic turnaround sheets (FRONT | RIGHT SIDE | BACK)
on a flat #E4E8ED studio background into height-aligned, baseline-locked, transparent PNGs
(01_front.png, 02_right.png, 03_back.png) ready for Blender Image Empties, plus a master
12-sheet contact sheet and a dark-bg alpha QA sheet.
"""

from __future__ import annotations

import argparse
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import List, Tuple

import numpy as np
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parent.parent
REFS_ROOT = REPO_ROOT / "assets" / "blender-refs-lowpoly"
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
    TurnaroundSpec("01_white_knight", "01_white_knight_lowpoly.jpg", "Hornless White Plate Knight", 1.85),
    TurnaroundSpec("02_silver_archer", "02_silver_archer_lowpoly.jpg", "Silver Paladin Archer", 1.75),
    TurnaroundSpec("03_white_warhorse", "03_white_warhorse_lowpoly.jpg", "White Armored Warhorse", 1.72, is_quadruped=True),
    TurnaroundSpec("04_hero_weapons", "04_hero_weapons_lowpoly.jpg", "Hero Weapons, Shield, Bow & Quiver", 1.40, is_weapons_sheet=True),
    TurnaroundSpec("05_rot_zombie", "05_rot_zombie_lowpoly.jpg", "Rot Zombie", 1.70),
    TurnaroundSpec("06_crypt_ghoul", "06_crypt_ghoul_lowpoly.jpg", "Crypt Ghoul", 1.35),
    TurnaroundSpec("07_undead_knight", "07_undead_knight_lowpoly.jpg", "Undead Knight Charger", 2.05),
    TurnaroundSpec("08_blood_vampire", "08_blood_vampire_lowpoly.jpg", "Blood Vampire", 1.90),
    TurnaroundSpec("09_tomb_sentinel", "09_tomb_sentinel_lowpoly.jpg", "Tomb Sentinel", 1.95),
    TurnaroundSpec("10_plague_abomination", "10_plague_abomination_lowpoly.jpg", "Plague Abomination", 2.15),
    TurnaroundSpec("11_frankenstein_boss", "11_frankenstein_boss_lowpoly.jpg", "Lord Frankenstein Boss", 3.40),
    TurnaroundSpec("12_monster_weapons", "12_monster_weapons_lowpoly.jpg", "Boss Cleaver, Coffin Shield & Spear", 2.20, is_weapons_sheet=True),
    TurnaroundSpec("13_hell_imp", "13_hell_imp_lowpoly.jpg", "Brimstone Imp (Small Melee Demon)", 1.15),
    TurnaroundSpec("14_ember_cultist", "14_ember_cultist_lowpoly.jpg", "Ember Cultist (Small Demon Mage)", 1.50),
    TurnaroundSpec("15_hell_brute", "15_hell_brute_lowpoly.jpg", "Obsidian Hell-Brute (Big Melee Demon)", 2.20),
    TurnaroundSpec("16_blood_warlock", "16_blood_warlock_lowpoly.jpg", "Abyssal Warlock (Big Demon Mage)", 2.05),
    TurnaroundSpec("17_pit_juggernaut", "17_pit_juggernaut_lowpoly.jpg", "Abyssal Pit Juggernaut (Huge Melee Demon)", 3.30),
    TurnaroundSpec("18_infernal_sovereign", "18_infernal_sovereign_lowpoly.jpg", "Arch-Demon Malakor (Huge Boss Mage)", 3.60),
    TurnaroundSpec("19_demon_weapons", "19_demon_weapons_lowpoly.jpg", "Demon Cleaver, Staff, Wand/Tome & Scepter", 2.10, is_weapons_sheet=True),
)

VIEW_NAMES = ("01_front", "02_right", "03_back")


def sample_border_median(arr: np.ndarray, pad: int = 16) -> np.ndarray:
    h, w, _ = arr.shape
    p = min(pad, max(4, h // 12), max(4, w // 12))
    samples = np.concatenate(
        [
            arr[:p, :p].reshape(-1, 3),
            arr[:p, -p:].reshape(-1, 3),
            arr[-p:, :p].reshape(-1, 3),
            arr[-p:, -p:].reshape(-1, 3),
            arr[: max(2, p // 2), :].reshape(-1, 3),
            arr[-max(2, p // 2) :, :].reshape(-1, 3),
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


def prune_tiny_components(fg: np.ndarray, min_area: int = 24) -> np.ndarray:
    """Removes tiny isolated background noise speckles without touching real silhouettes."""
    h, w = fg.shape
    visited = np.zeros((h, w), dtype=bool)
    out = np.zeros((h, w), dtype=bool)
    ys, xs = np.nonzero(fg)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if visited[sy, sx]:
            continue
        comp: List[Tuple[int, int]] = []
        q: deque[Tuple[int, int]] = deque([(sy, sx)])
        visited[sy, sx] = True
        while q:
            y, x = q.popleft()
            comp.append((y, x))
            if y > 0 and fg[y - 1, x] and not visited[y - 1, x]:
                visited[y - 1, x] = True
                q.append((y - 1, x))
            if y + 1 < h and fg[y + 1, x] and not visited[y + 1, x]:
                visited[y + 1, x] = True
                q.append((y + 1, x))
            if x > 0 and fg[y, x - 1] and not visited[y, x - 1]:
                visited[y, x - 1] = True
                q.append((y, x - 1))
            if x + 1 < w and fg[y, x + 1] and not visited[y, x + 1]:
                visited[y, x + 1] = True
                q.append((y, x + 1))
        if len(comp) >= min_area:
            for y, x in comp:
                out[y, x] = True
    return out


def find_interior_bg_pockets(
    dist: np.ndarray,
    exterior_bg: np.ndarray,
    t_hard: float = 9.5,
    min_area: int = 36,
    max_median: float = 3.8,
    max_p90: float = 6.8,
) -> np.ndarray:
    """
    Identifies flat enclosed studio-background cutouts (bowstring loops, portcullis grate
    holes, shield handle gaps, strap loops) while rejecting sloped ivory/silver facets.
    """
    h, w = dist.shape
    candidate = (dist <= t_hard) & (~exterior_bg)
    visited = np.zeros((h, w), dtype=bool)
    pockets = np.zeros((h, w), dtype=bool)
    ys, xs = np.nonzero(candidate)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if visited[sy, sx]:
            continue
        comp_y: List[int] = []
        comp_x: List[int] = []
        q: deque[Tuple[int, int]] = deque([(sy, sx)])
        visited[sy, sx] = True
        while q:
            y, x = q.popleft()
            comp_y.append(y)
            comp_x.append(x)
            if y > 0 and candidate[y - 1, x] and not visited[y - 1, x]:
                visited[y - 1, x] = True
                q.append((y - 1, x))
            if y + 1 < h and candidate[y + 1, x] and not visited[y + 1, x]:
                visited[y + 1, x] = True
                q.append((y + 1, x))
            if x > 0 and candidate[y, x - 1] and not visited[y, x - 1]:
                visited[y, x - 1] = True
                q.append((y, x - 1))
            if x + 1 < w and candidate[y, x + 1] and not visited[y, x + 1]:
                visited[y, x + 1] = True
                q.append((y, x + 1))
        if len(comp_y) >= min_area:
            vals = dist[np.asarray(comp_y), np.asarray(comp_x)]
            if float(np.median(vals)) <= max_median and float(np.percentile(vals, 90)) <= max_p90:
                pockets[np.asarray(comp_y), np.asarray(comp_x)] = True
    return pockets


def remove_studio_bg(
    arr: np.ndarray,
    bg: np.ndarray,
    t_hard: float = 10.5,
    t_soft: float = 20.0,
    punch_interior_pockets: bool = False,
) -> np.ndarray:
    """
    Border-seeded studio matte removal tuned for crisp faceted low-poly renders on #E4E8ED
    so light ivory/silver armor highlights stay opaque while studio background & AA fringes
    key out cleanly. For weapons sheets, also punches out flat enclosed holes (bowstrings,
    portcullis grates, handles, strap loops).
    """
    h, w, _ = arr.shape
    rgb = arr.astype(np.float32).copy()
    dist = np.linalg.norm(rgb - bg[None, None, :], axis=2)

    bg_mask = border_bfs(dist <= t_hard)
    if punch_interior_pockets:
        bg_mask = bg_mask | find_interior_bg_pockets(dist, bg_mask)

    alpha = np.ones((h, w), dtype=np.float32)
    alpha[bg_mask] = 0.0

    # Gentle 2-pixel edge antialiasing & background-color decontamination
    ring1 = dilate8(bg_mask) & (~bg_mask)
    ring2 = dilate8(bg_mask | ring1) & (~bg_mask) & (~ring1)
    aa_mask = (ring1 & (dist < t_soft)) | (ring2 & (dist < (t_hard + 4.5)))
    if np.any(aa_mask):
        a = np.clip((dist[aa_mask] - t_hard) / max(1.0, t_soft - t_hard), 0.0, 1.0)
        alpha[aa_mask] = a
        safe_a = np.maximum(a[:, None], 0.16)
        rgb[aa_mask] = np.clip((rgb[aa_mask] - (1.0 - a[:, None]) * bg[None, :]) / safe_a, 0.0, 255.0)

    # Prune tiny isolated speckles (e.g. stray JPEG dust in studio gutters)
    cleaned_fg = prune_tiny_components(alpha >= 0.09, min_area=24)
    zero_a = (alpha <= 0.02) | (~cleaned_fg)
    alpha[zero_a] = 0.0
    rgb[zero_a] = 0.0

    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[:, :, :3] = np.round(rgb).astype(np.uint8)
    out[:, :, 3] = np.round(alpha * 255.0).astype(np.uint8)
    return out


def find_three_view_segments(fg_col: np.ndarray) -> List[Tuple[int, int]]:
    """Finds the 3 main horizontal view bands (FRONT | RIGHT | BACK) separated by empty gutters."""
    w = len(fg_col)
    active = fg_col > 2
    runs: List[Tuple[int, int]] = []
    i = 0
    while i < w:
        if active[i]:
            j = i
            while j < w and active[j]:
                j += 1
            if j - i >= max(24, w // 35):
                runs.append((i, j))
            i = j
        else:
            i += 1

    # Merge tiny internal gaps (< 14px) within a single view (loose fingers, cape tips, horse legs)
    merged: List[Tuple[int, int]] = []
    for r in runs:
        if merged and r[0] - merged[-1][1] < 14:
            merged[-1] = (merged[-1][0], r[1])
        else:
            merged.append(r)

    if len(merged) == 3:
        return merged

    # Fallback: find 2 widest minimum gutters around 1/3 and 2/3 of width
    splits = [0]
    for k in range(1, 3):
        nom = int(round(w * k / 3.0))
        lo = max(1, nom - int(w * 0.16))
        hi = min(w - 2, nom + int(w * 0.16))
        window = fg_col[lo : hi + 1]
        min_v = int(window.min())
        idxs = np.nonzero(window == min_v)[0]
        splits.append(lo + int(idxs[len(idxs) // 2]))
    splits.append(w)

    boxes: List[Tuple[int, int]] = []
    for k in range(3):
        seg = fg_col[splits[k] : splits[k + 1]]
        nz = np.nonzero(seg > 2)[0]
        if len(nz) > 0:
            boxes.append((splits[k] + int(nz[0]), splits[k] + int(nz[-1]) + 1))
        else:
            boxes.append((splits[k], splits[k + 1]))
    return boxes


def slice_turnaround(spec: TurnaroundSpec, t_hard: float, t_soft: float) -> Tuple[int, List[Path]]:
    src_path = SHEETS_DIR / spec.filename
    if not src_path.exists():
        print(f"[skip] Missing {src_path}")
        return 0, []

    arr = np.asarray(Image.open(src_path).convert("RGB"), dtype=np.float32)
    bg = sample_border_median(arr, pad=16)
    rgba = remove_studio_bg(
        arr,
        bg,
        t_hard=t_hard,
        t_soft=t_soft,
        punch_interior_pockets=spec.is_weapons_sheet,
    )
    fg = rgba[:, :, 3] >= 24

    out_dir = VIEWS_DIR / spec.slug
    out_dir.mkdir(parents=True, exist_ok=True)

    ys_all, xs_all = np.nonzero(fg)
    if len(xs_all) == 0 or len(ys_all) == 0:
        raise RuntimeError(f"Empty extraction for {spec.filename}")

    pad = 16
    h, w = fg.shape
    global_y0 = max(0, int(ys_all.min()) - pad)
    global_y1 = min(h, int(ys_all.max()) + 1 + pad)

    written: List[Path] = []
    if spec.is_weapons_sheet:
        x0 = max(0, int(xs_all.min()) - pad)
        x1 = min(w, int(xs_all.max()) + 1 + pad)
        out_path = out_dir / f"{spec.slug}_transparent.png"
        Image.fromarray(rgba[global_y0:global_y1, x0:x1], mode="RGBA").save(
            out_path, format="PNG", optimize=True
        )
        written.append(out_path)
        return 1, written

    # Shared vertical crop [global_y0:global_y1] and identical canvas dimensions across all 3 views
    # guarantee exact crown-to-sole orthographic baseline lock when imported into Blender!
    segments = find_three_view_segments(fg.sum(axis=0))
    crop_h = global_y1 - global_y0
    max_seg_w = max(x1 - x0 for x0, x1 in segments)
    canvas_w = max_seg_w + pad * 2
    canvas_h = crop_h

    for view_name, (x0, x1) in zip(VIEW_NAMES, segments):
        seg_rgba = rgba[global_y0:global_y1, x0:x1]
        canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
        paste_x = (canvas_w - (x1 - x0)) // 2
        canvas.paste(Image.fromarray(seg_rgba, mode="RGBA"), (paste_x, 0))
        out_path = out_dir / f"{view_name}.png"
        canvas.save(out_path, format="PNG", optimize=True)
        written.append(out_path)

    return 3, written


def build_contact_sheet(qa_path: Path) -> None:
    cols = 4
    tile_w = 480
    tile_h = 300
    label_h = 28
    pad = 12
    present = [s for s in TURNAROUNDS if (SHEETS_DIR / s.filename).exists()]
    rows = (len(present) + cols - 1) // cols
    canvas_w = pad + cols * (tile_w + pad)
    canvas_h = 44 + pad + rows * (tile_h + pad)

    canvas = Image.new("RGB", (canvas_w, canvas_h), (18, 22, 30))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, canvas_w, 40], fill=(11, 10, 20))
    draw.text(
        (16, 13),
        f"HEXVAULT LOW-POLY 3D BLENDER TURNAROUND KIT - {len(present)} ORTHOGRAPHIC SHEETS (3-VIEW FRONT / RIGHT / BACK, #E4E8ED STUDIO)",
        fill=(255, 230, 0),
    )

    for idx, spec in enumerate(present):
        r, c = divmod(idx, cols)
        tx = pad + c * (tile_w + pad)
        ty = 44 + pad + r * (tile_h + pad)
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
        tag = "MULTI-VIEW" if spec.is_weapons_sheet else "3-VIEW"
        draw.text(
            (tx + 10, ty + tile_h - label_h + 8),
            f"{spec.slug} - {spec.title} ({spec.height_meters:.2f}m, {tag})",
            fill=(248, 247, 255),
        )

    qa_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(qa_path, format="PNG", optimize=True)
    print(f"[slice_lowpoly_refs] Contact sheet -> {qa_path}")


def build_alpha_qa_sheet(alpha_qa_path: Path) -> None:
    """Composites every sliced transparent PNG onto dark slate so white armor holes or halos jump out."""
    cols = 4
    tile_w = 480
    tile_h = 270
    label_h = 26
    pad = 12
    present = [s for s in TURNAROUNDS if (VIEWS_DIR / s.slug).exists()]
    rows = (len(present) + cols - 1) // cols
    canvas_w = pad + cols * (tile_w + pad)
    canvas_h = 44 + pad + rows * (tile_h + pad)

    canvas = Image.new("RGB", (canvas_w, canvas_h), (28, 34, 48))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, canvas_w, 40], fill=(11, 10, 20))
    draw.text(
        (16, 13),
        "HEXVAULT LOW-POLY TRANSPARENCY & BASELINE QA SHEET (DARK SLATE BG + RED BASELINE CHECK)",
        fill=(94, 242, 214),
    )

    for idx, spec in enumerate(present):
        r, c = divmod(idx, cols)
        tx = pad + c * (tile_w + pad)
        ty = 44 + pad + r * (tile_h + pad)
        draw.rectangle([tx, ty, tx + tile_w, ty + tile_h], fill=(42, 48, 66), outline=(88, 98, 124), width=2)
        view_dir = VIEWS_DIR / spec.slug
        if spec.is_weapons_sheet:
            p = view_dir / f"{spec.slug}_transparent.png"
            if p.exists():
                im = Image.open(p).convert("RGBA")
                scale = min((tile_w - 16) / im.width, (tile_h - label_h - 16) / im.height)
                nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
                res = im.resize((nw, nh), Image.Resampling.LANCZOS)
                canvas.paste(res, (tx + (tile_w - nw) // 2, ty + (tile_h - label_h - nh) // 2), res)
        else:
            slot_w = (tile_w - 24) // 3
            avail_h = tile_h - label_h - 20
            for v_i, vname in enumerate(VIEW_NAMES):
                p = view_dir / f"{vname}.png"
                if not p.exists():
                    continue
                im = Image.open(p).convert("RGBA")
                scale = min(slot_w / im.width, avail_h / im.height)
                nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
                res = im.resize((nw, nh), Image.Resampling.LANCZOS)
                px = tx + 12 + v_i * slot_w + (slot_w - nw) // 2
                py = ty + 8 + (avail_h - nh) // 2
                canvas.paste(res, (px, py), res)
                # Subtle baseline guide
                base_y = py + nh - 1
                draw.line([tx + 12 + v_i * slot_w + 4, base_y, tx + 12 + (v_i + 1) * slot_w - 4, base_y], fill=(255, 90, 120), width=1)

        draw.rectangle([tx + 1, ty + tile_h - label_h, tx + tile_w - 1, ty + tile_h - 1], fill=(11, 10, 20))
        draw.text((tx + 10, ty + tile_h - label_h + 6), f"{spec.slug} ({spec.height_meters:.2f}m)", fill=(248, 247, 255))

    alpha_qa_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(alpha_qa_path, format="PNG", optimize=True)
    print(f"[slice_lowpoly_refs] Alpha QA sheet -> {alpha_qa_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Slice HEXVAULT 3-view low-poly orthographic turnarounds.")
    parser.add_argument("--qa-out", type=Path, default=REFS_ROOT / "lowpoly_refs_contact_sheet.png")
    parser.add_argument("--alpha-qa-out", type=Path, default=REFS_ROOT / "lowpoly_alpha_qa.png")
    parser.add_argument("--t-hard", type=float, default=10.5)
    parser.add_argument("--t-soft", type=float, default=20.0)
    args = parser.parse_args()

    total_views = 0
    for spec in TURNAROUNDS:
        count, _ = slice_turnaround(spec, t_hard=args.t_hard, t_soft=args.t_soft)
        total_views += count
        if count:
            print(f"[slice_lowpoly_refs] {spec.slug}: wrote {count} aligned PNG(s) -> {VIEWS_DIR / spec.slug}")

    build_contact_sheet(args.qa_out)
    build_alpha_qa_sheet(args.alpha_qa_out)
    print(f"[slice_lowpoly_refs] Done! Wrote {total_views} Blender-ready aligned orthographic PNGs.")


if __name__ == "__main__":
    main()
