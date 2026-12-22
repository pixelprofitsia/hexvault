#!/usr/bin/env python3
"""
Portable lossless sprite slicer & single-atlas packer for HEXVAULT v0.3.0.
Uses Python 3 + Pillow + NumPy with relative paths from repo root.

Outputs:
  - public/assets/hexvault_atlas.png   (single <= 2048x2048 packed RGBA atlas + paired #F8F7FF flash frames)
  - src/render/atlasFrames.ts          (typed TypeScript UV/anchor/flash manifest)
  - public/assets/preview_{knight,warhorse,sword,shield}.png (Hub Paper-Doll transparent PNGs)
  - optional QA contact sheet (--qa-out <path>)
"""

from __future__ import annotations

import argparse
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parent.parent
SHEETS_DIR = REPO_ROOT / "assets" / "sheets"
OUT_ASSETS_DIR = REPO_ROOT / "public" / "assets"
OUT_TS_PATH = REPO_ROOT / "src" / "render" / "atlasFrames.ts"
DEFAULT_QA_PATH = Path(
    "/Users/arturstitovs/.gemini/antigravity/brain/"
    "12e948de-6c86-4709-b0e5-c6f551a78ec0/scratch/atlas_qa_preview.png"
)

PADDING = 2
MAX_ATLAS_DIM = 2048


@dataclass(frozen=True)
class CellSpec:
    key: str
    col: int
    row: int
    max_dim: int
    anchor_x: float = 0.5
    anchor_y: float = 0.5
    bake_flash: bool = False
    interior_white_knockout: bool = False
    interior_bg_min_area: int = 0
    soft_glow_halo: bool = False
    preview_name: Optional[str] = None
    preview_max_dim: int = 280


@dataclass(frozen=True)
class SheetSpec:
    filename: str
    cols: int
    rows: int
    mode: str  # "standard" | "vfx_dark"
    cells: Tuple[CellSpec, ...]


SHEET_SPECS: Tuple[SheetSpec, ...] = (
    SheetSpec(
        filename="sheet_01_white_knight.jpg",
        cols=2,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("hero_knight_idle", 0, 0, 148, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24, preview_name="preview_knight.png", preview_max_dim=300),
            CellSpec("hero_knight_dash", 1, 0, 148, 0.5, 0.56, bake_flash=True, interior_bg_min_area=24),
            CellSpec("weapon_greatsword", 0, 1, 136, 0.22, 0.5, preview_name="preview_sword.png", preview_max_dim=260),
            CellSpec("offhand_shield", 1, 1, 136, 0.5, 0.5, preview_name="preview_shield.png", preview_max_dim=260),
        ),
    ),
    SheetSpec(
        filename="sheet_01b_white_knight_left.jpg",
        cols=2,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("hero_knight_idle_left", 0, 0, 148, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("hero_knight_dash_left", 1, 0, 148, 0.5, 0.56, bake_flash=True, interior_bg_min_area=24),
        ),
    ),
    SheetSpec(
        filename="sheet_02_white_warhorse.jpg",
        cols=2,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("mount_horse_1", 0, 0, 186, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24, preview_name="preview_warhorse.png", preview_max_dim=320),
            CellSpec("mount_horse_2", 1, 0, 186, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("mount_mounted_1", 0, 1, 194, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("mount_mounted_2", 1, 1, 194, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
        ),
    ),
    SheetSpec(
        filename="sheet_02b_white_warhorse_left.jpg",
        cols=2,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("mount_horse_1_left", 0, 0, 186, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("mount_horse_2_left", 1, 0, 186, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("mount_mounted_1_left", 0, 1, 194, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("mount_mounted_2_left", 1, 1, 194, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
        ),
    ),
    SheetSpec(
        filename="sheet_03_undead_horde.jpg",
        cols=3,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("enemy_zombie", 0, 0, 148, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
            CellSpec("enemy_ghoul", 1, 0, 148, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
            CellSpec("enemy_charger", 2, 0, 156, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
            CellSpec("enemy_vampire", 0, 1, 152, 0.5, 0.56, bake_flash=True, interior_bg_min_area=20),
            # Sheet 03 (1,1) Sentinel faces LEFT; Sheet 03b (1,1) Sentinel faces RIGHT
            CellSpec("enemy_sentinel_left", 1, 1, 156, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
            CellSpec("enemy_plague", 2, 1, 152, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
        ),
    ),
    SheetSpec(
        filename="sheet_03b_undead_horde_left.jpg",
        cols=3,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("enemy_zombie_left", 0, 0, 148, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
            CellSpec("enemy_ghoul_left", 1, 0, 148, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
            CellSpec("enemy_charger_left", 2, 0, 156, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
            CellSpec("enemy_vampire_left", 0, 1, 152, 0.5, 0.56, bake_flash=True, interior_bg_min_area=20),
            CellSpec("enemy_sentinel", 1, 1, 156, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
            CellSpec("enemy_plague_left", 2, 1, 152, 0.5, 0.58, bake_flash=True, interior_bg_min_area=20),
        ),
    ),
    SheetSpec(
        filename="sheet_04_frankenstein_boss.jpg",
        cols=2,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("boss_frank_idle", 0, 0, 232, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("boss_frank_windup", 1, 0, 232, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("boss_frank_slam", 0, 1, 232, 0.5, 0.58, bake_flash=True, interior_bg_min_area=32),
            CellSpec("boss_frank_rage", 1, 1, 232, 0.5, 0.58, bake_flash=True, interior_bg_min_area=32),
        ),
    ),
    SheetSpec(
        filename="sheet_04b_frankenstein_boss_left.jpg",
        cols=2,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("boss_frank_idle_left", 0, 0, 232, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("boss_frank_windup_left", 1, 0, 232, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24),
            CellSpec("boss_frank_slam_left", 0, 1, 232, 0.5, 0.58, bake_flash=True, interior_bg_min_area=32),
            CellSpec("boss_frank_rage_left", 1, 1, 232, 0.5, 0.58, bake_flash=True, interior_bg_min_area=32),
        ),
    ),
    SheetSpec(
        filename="sheet_05_medieval_world.jpg",
        cols=3,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("prop_tree", 0, 0, 220, 0.5, 0.78, interior_white_knockout=True),
            CellSpec("prop_cottage", 1, 0, 220, 0.5, 0.76),
            CellSpec("prop_castle", 2, 0, 340, 0.5, 0.74, interior_white_knockout=True),
            CellSpec("prop_barricade", 0, 1, 150, 0.5, 0.62, interior_white_knockout=True),
            CellSpec("prop_well", 1, 1, 150, 0.5, 0.72, interior_white_knockout=True),
            CellSpec("prop_barrel", 2, 1, 150, 0.5, 0.72),
        ),
    ),
    SheetSpec(
        filename="sheet_06_crisp_skills_vfx.jpg",
        cols=3,
        rows=2,
        mode="vfx_dark",
        cells=(
            CellSpec("vfx_cleave", 0, 0, 210, 0.45, 0.5),
            CellSpec("vfx_shockwave", 1, 0, 210, 0.5, 0.5, interior_bg_min_area=40),
            CellSpec("vfx_lightning_burst", 2, 0, 210, 0.5, 0.5, interior_bg_min_area=40),
            CellSpec("vfx_orbitals", 0, 1, 210, 0.5, 0.5, interior_bg_min_area=40),
            CellSpec("vfx_ram_cone", 1, 1, 210, 0.42, 0.5),
            CellSpec("vfx_danger_orb", 2, 1, 210, 0.5, 0.5, interior_bg_min_area=40),
        ),
    ),
    SheetSpec(
        filename="sheet_07_white_archer.jpg",
        cols=2,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("hero_archer_idle", 0, 0, 148, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24, soft_glow_halo=True, preview_name="preview_archer.png", preview_max_dim=300),
            CellSpec("hero_archer_dash", 1, 0, 148, 0.5, 0.56, bake_flash=True, interior_bg_min_area=24, soft_glow_halo=True),
            CellSpec("weapon_warbow", 0, 1, 136, 0.5, 0.5, interior_bg_min_area=24, preview_name="preview_warbow.png", preview_max_dim=260),
            CellSpec("vfx_silver_arrow", 1, 1, 110, 0.65, 0.5, soft_glow_halo=True),
        ),
    ),
    SheetSpec(
        filename="sheet_07b_white_archer_left.jpg",
        cols=2,
        rows=2,
        mode="standard",
        cells=(
            CellSpec("hero_archer_idle_left", 0, 0, 148, 0.5, 0.58, bake_flash=True, interior_bg_min_area=24, soft_glow_halo=True),
            CellSpec("hero_archer_dash_left", 1, 0, 148, 0.5, 0.56, bake_flash=True, interior_bg_min_area=24, soft_glow_halo=True),
        ),
    ),
)


def sample_corners_median(arr: np.ndarray, patch: int = 10) -> np.ndarray:
    h, w, _ = arr.shape
    p = min(patch, max(2, h // 10), max(2, w // 10))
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


def find_best_split(profile: np.ndarray, nominal: int, search_half: int) -> int:
    """Finds center of the widest zero-hit gutter near nominal, or minimum-hit line."""
    n = len(profile)
    lo = max(1, nominal - search_half)
    hi = min(n - 2, nominal + search_half)
    window = profile[lo : hi + 1]
    min_val = int(window.min())

    # Find widest contiguous run at min_val closest to nominal
    best_center = nominal
    best_score = (-1, -10**9)
    i = 0
    wlen = len(window)
    while i < wlen:
        if window[i] == min_val:
            j = i
            while j < wlen and window[j] == min_val:
                j += 1
            run_len = j - i
            center = lo + (i + j - 1) // 2
            score = (run_len, -abs(center - nominal))
            if score > best_score:
                best_score = score
                best_center = center
            i = j
        else:
            i += 1
    return best_center


def compute_grid_bounds(
    arr: np.ndarray, bg: np.ndarray, cols: int, rows: int, bg_thresh: float
) -> List[List[Tuple[int, int, int, int]]]:
    """Computes adaptive (x0, y0, x1, y1) cell boxes avoiding any foreground clipping."""
    h, w, _ = arr.shape
    dist = np.linalg.norm(arr - bg, axis=2)
    fg = dist > bg_thresh

    row_profile = fg.sum(axis=1)
    y_splits = [0]
    for r in range(1, rows):
        nom = int(round(h * r / rows))
        y_splits.append(find_best_split(row_profile, nom, int(h * 0.10)))
    y_splits.append(h)

    bounds: List[List[Tuple[int, int, int, int]]] = []
    for r in range(rows):
        y0, y1 = y_splits[r], y_splits[r + 1]
        band_col_profile = fg[y0:y1, :].sum(axis=0)
        x_splits = [0]
        for c in range(1, cols):
            nom = int(round(w * c / cols))
            x_splits.append(find_best_split(band_col_profile, nom, int(w * 0.12)))
        x_splits.append(w)
        row_boxes = [(x_splits[c], y0, x_splits[c + 1], y1) for c in range(cols)]
        bounds.append(row_boxes)
    return bounds


def border_bfs(passable: np.ndarray) -> np.ndarray:
    """Fast 4-connected border-seeded BFS returning boolean mask of reachable pixels."""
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
    """1-pixel 8-connected morphological dilation via NumPy slicing."""
    padded = np.pad(mask, 1, mode="constant", constant_values=False)
    return (
        padded[:-2, :-2]
        | padded[:-2, 1:-1]
        | padded[:-2, 2:]
        | padded[1:-1, :-2]
        | padded[1:-1, 1:-1]
        | padded[1:-1, 2:]
        | padded[2:, :-2]
        | padded[2:, 1:-1]
        | padded[2:, 2:]
    )


def seed_bfs_from_mask(seed_mask: np.ndarray, passable: np.ndarray) -> np.ndarray:
    """4-connected BFS starting from seed_mask through passable pixels."""
    h, w = passable.shape
    visited = seed_mask.copy()
    ys, xs = np.nonzero(seed_mask)
    q: deque[Tuple[int, int]] = deque(zip(ys.tolist(), xs.tolist()))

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


def decontaminate_pixels(
    rgb: np.ndarray, alpha: np.ndarray, mask: np.ndarray, bg: np.ndarray
) -> None:
    """Removes matte background color spill from semi-transparent AA/glow pixels in-place."""
    if not np.any(mask):
        return
    a = alpha[mask][:, None]
    safe_a = np.maximum(a, 0.12)
    orig = rgb[mask]
    clean = (orig - (1.0 - a) * bg[None, :]) / safe_a
    rgb[mask] = np.clip(clean, 0.0, 255.0)


def filter_components_min_area(mask: np.ndarray, min_area: int) -> np.ndarray:
    """Keeps only 4-connected components in `mask` having pixel count >= min_area."""
    if min_area <= 1 or not np.any(mask):
        return mask
    h, w = mask.shape
    visited = np.zeros((h, w), dtype=bool)
    out = np.zeros((h, w), dtype=bool)
    ys, xs = np.nonzero(mask)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if visited[sy, sx]:
            continue
        comp: List[Tuple[int, int]] = []
        q: deque[Tuple[int, int]] = deque([(sy, sx)])
        visited[sy, sx] = True
        while q:
            y, x = q.popleft()
            comp.append((y, x))
            if y > 0 and mask[y - 1, x] and not visited[y - 1, x]:
                visited[y - 1, x] = True
                q.append((y - 1, x))
            if y + 1 < h and mask[y + 1, x] and not visited[y + 1, x]:
                visited[y + 1, x] = True
                q.append((y + 1, x))
            if x > 0 and mask[y, x - 1] and not visited[y, x - 1]:
                visited[y, x - 1] = True
                q.append((y, x - 1))
            if x + 1 < w and mask[y, x + 1] and not visited[y, x + 1]:
                visited[y, x + 1] = True
                q.append((y, x + 1))
        if len(comp) >= min_area:
            for cy, cx in comp:
                out[cy, cx] = True
    return out


def extract_cell_rgba(
    cell_rgb: np.ndarray,
    sheet_bg: np.ndarray,
    mode: str,
    interior_white_knockout: bool,
    interior_bg_min_area: int = 0,
    soft_glow_halo: bool = False,
) -> Image.Image:
    h, w, _ = cell_rgb.shape
    cell_bg = sample_corners_median(cell_rgb, patch=8)
    # Guard against a sprite touching a cell corner
    if float(np.linalg.norm(cell_bg - sheet_bg)) > 20.0:
        cell_bg = sheet_bg

    rgb = cell_rgb.astype(np.float32).copy()
    dist = np.linalg.norm(rgb - cell_bg[None, None, :], axis=2)
    alpha = np.ones((h, w), dtype=np.float32)

    if mode == "vfx_dark":
        # Border-seeded BFS on #141C1A (dist <= 18 transparent), smooth outer glow feather 18..54
        # preserving enclosed dark #0B0A14 comic ink strokes (luma < 22) 100% opaque!
        t_hard = 18.0
        t_soft = 54.0
        bg_mask = border_bfs(dist <= t_hard)

        # Knock out enclosed dark-matte holes (e.g. hollow center of vfx_shockwave / vfx_orbitals)
        if interior_bg_min_area > 0:
            interior_bg = filter_components_min_area((~bg_mask) & (dist <= 16.0), interior_bg_min_area)
            bg_mask = bg_mask | interior_bg

        alpha[bg_mask] = 0.0

        luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
        # Glow halo pixels reachable from bg_mask that are not dark comic ink outlines
        glow_passable = (~bg_mask) & (dist <= t_soft) & (luma >= 22.0)
        glow_region = seed_bfs_from_mask(bg_mask, glow_passable) & (~bg_mask)

        # Also include immediate 1px AA border adjacent to bg_mask even on ink edges
        ink_aa_ring = dilate8(bg_mask) & (~bg_mask) & (~glow_region) & (dist <= 34.0)

        if np.any(glow_region):
            a_glow = np.clip((dist[glow_region] - t_hard) / (t_soft - t_hard), 0.0, 1.0)
            # Smooth quadratic ease for crisp luminous falloff
            alpha[glow_region] = a_glow * (0.4 + 0.6 * a_glow)
            decontaminate_pixels(rgb, alpha, glow_region, cell_bg)

        if np.any(ink_aa_ring):
            alpha[ink_aa_ring] = np.clip((dist[ink_aa_ring] - t_hard) / (34.0 - t_hard), 0.0, 1.0)
            decontaminate_pixels(rgb, alpha, ink_aa_ring, cell_bg)
    else:
        # Standard sheets: #3D4666 slate (S1/S2) or #FFFFFF white (S3/S4/S5)
        t_hard = 28.0
        t_soft = 48.0
        bg_mask = border_bfs(dist <= t_hard)

        # Knock out enclosed interior matte pockets trapped between limbs, weapons, horse legs, etc.
        if interior_bg_min_area > 0:
            if float(cell_bg.min()) > 235.0:
                max_ch = rgb.max(axis=2)
                min_ch = rgb.min(axis=2)
                cand = (~bg_mask) & (min_ch > 244.0) & ((max_ch - min_ch) < 10.0)
            else:
                cand = (~bg_mask) & (dist <= 16.0)
            interior_pockets = filter_components_min_area(cand, interior_bg_min_area)
            bg_mask = bg_mask | interior_pockets

        alpha[bg_mask] = 0.0

        # 2-pixel smooth AA feather & color decontamination around bg_mask
        ring1 = dilate8(bg_mask) & (~bg_mask)
        ring2 = dilate8(bg_mask | ring1) & (~bg_mask) & (~ring1)
        aa_mask = (ring1 & (dist < t_soft)) | (ring2 & (dist < 38.0))
        if np.any(aa_mask):
            alpha[aa_mask] = np.clip((dist[aa_mask] - t_hard) / (t_soft - t_hard), 0.0, 1.0)
            decontaminate_pixels(rgb, alpha, aa_mask, cell_bg)

        # Soft outer glow decontamination on slate/colored matte (e.g. glowing emerald arrow fletching/tips)
        if soft_glow_halo and float(cell_bg.min()) <= 235.0:
            luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
            # Only feather luminous green/gold glow fading into matte bg — dark ink & white armor stay 100% opaque
            green_lift = rgb[:, :, 1] - np.maximum(rgb[:, :, 0], rgb[:, :, 2]) * 0.72
            glow_passable = (~bg_mask) & (dist <= 78.0) & (luma >= 45.0) & (green_lift > 12.0)
            glow_halo = seed_bfs_from_mask(bg_mask, glow_passable) & (~bg_mask)
            if np.any(glow_halo):
                a_glow = np.clip((dist[glow_halo] - 22.0) / (78.0 - 22.0), 0.0, 1.0)
                alpha[glow_halo] = np.minimum(alpha[glow_halo], a_glow * (0.45 + 0.55 * a_glow))
                decontaminate_pixels(rgb, alpha, glow_halo, cell_bg)

        # Soft outer glow decontamination on white sheets (e.g. vampire fire orb, lightning tips)
        if float(cell_bg.min()) > 235.0:
            glow_ring = dilate8(bg_mask | aa_mask) & (~bg_mask) & (~aa_mask) & (dist < 76.0)
            # Only feather bright colored haze (not dark ink lines!)
            min_ch = rgb.min(axis=2)
            bright_haze = glow_ring & (min_ch > 185.0)
            if np.any(bright_haze):
                alpha[bright_haze] = np.clip((dist[bright_haze] - 24.0) / (76.0 - 24.0), 0.15, 1.0)
                decontaminate_pixels(rgb, alpha, bright_haze, cell_bg)

        # Interior pure-white knockout strictly for architectural/foliage props (castle, well, tree, barricade)
        if interior_white_knockout:
            max_ch = rgb.max(axis=2)
            min_ch = rgb.min(axis=2)
            pure_white = (~bg_mask) & (min_ch > 238.0) & ((max_ch - min_ch) < 16.0)
            if np.any(pure_white):
                alpha[pure_white] = 0.0
                white_ring = dilate8(pure_white) & (~pure_white) & (~bg_mask)
                dist_white = np.linalg.norm(rgb - 255.0, axis=2)
                white_aa = white_ring & (dist_white < 56.0)
                if np.any(white_aa):
                    alpha[white_aa] = np.minimum(
                        alpha[white_aa], np.clip((dist_white[white_aa] - 20.0) / 36.0, 0.0, 1.0)
                    )
                    decontaminate_pixels(
                        rgb, alpha, white_aa, np.array([255.0, 255.0, 255.0], dtype=np.float32)
                    )

    # Suppress isolated 1-pixel JPEG noise speckles while keeping all genuine small sparks/smoke
    solid = alpha >= 0.08
    neighbor_count = (
        np.pad(solid, 1, mode="constant", constant_values=False)[:-2, :-2].astype(np.int8)
        + np.pad(solid, 1, mode="constant", constant_values=False)[:-2, 1:-1].astype(np.int8)
        + np.pad(solid, 1, mode="constant", constant_values=False)[:-2, 2:].astype(np.int8)
        + np.pad(solid, 1, mode="constant", constant_values=False)[1:-1, :-2].astype(np.int8)
        + np.pad(solid, 1, mode="constant", constant_values=False)[1:-1, 2:].astype(np.int8)
        + np.pad(solid, 1, mode="constant", constant_values=False)[2:, :-2].astype(np.int8)
        + np.pad(solid, 1, mode="constant", constant_values=False)[2:, 1:-1].astype(np.int8)
        + np.pad(solid, 1, mode="constant", constant_values=False)[2:, 2:].astype(np.int8)
    )
    speckles = solid & (neighbor_count <= 1)
    alpha[speckles] = 0.0

    # Zero RGB on fully transparent pixels so PNG compresses smaller & WebGL mip/linear filtering is spotless
    zero_a = alpha <= 0.005
    alpha[zero_a] = 0.0
    rgb[zero_a] = 0.0

    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[:, :, :3] = np.round(np.clip(rgb, 0.0, 255.0)).astype(np.uint8)
    rgba[:, :, 3] = np.round(np.clip(alpha * 255.0, 0.0, 255.0)).astype(np.uint8)

    # Cell-level bounding box across ALL non-transparent pixels (preserves smoke, sparks, slam lines)
    ys, xs = np.nonzero(rgba[:, :, 3] >= 12)
    if len(xs) == 0 or len(ys) == 0:
        raise RuntimeError("Extracted sprite is completely empty!")

    pad_crop = 2
    x0 = max(0, int(xs.min()) - pad_crop)
    y0 = max(0, int(ys.min()) - pad_crop)
    x1 = min(w, int(xs.max()) + 1 + pad_crop)
    y1 = min(h, int(ys.max()) + 1 + pad_crop)

    return Image.fromarray(rgba[y0:y1, x0:x1], mode="RGBA")


def resize_max_dim(img: Image.Image, max_dim: int) -> Image.Image:
    w, h = img.size
    longest = max(w, h)
    if longest <= max_dim:
        return img.copy()
    scale = max_dim / float(longest)
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    return img.resize((nw, nh), Image.Resampling.LANCZOS)


def make_flash_silhouette(img: Image.Image) -> Image.Image:
    arr = np.asarray(img, dtype=np.uint8).copy()
    mask = arr[:, :, 3] > 0
    arr[mask, 0] = 0xF8
    arr[mask, 1] = 0xF7
    arr[mask, 2] = 0xFF
    return Image.fromarray(arr, mode="RGBA")


def pack_frames(
    items: List[Tuple[str, Image.Image]], padding: int = PADDING
) -> Tuple[int, int, Dict[str, Tuple[int, int, int, int]]]:
    """Shelf-packs RGBA sprites sorted by descending height into compact <= 2048x2048 atlas."""
    sorted_items = sorted(items, key=lambda kv: (-kv[1].height, -kv[1].width, kv[0]))

    def try_pack(max_width: int) -> Optional[Tuple[int, int, Dict[str, Tuple[int, int, int, int]]]]:
        x = padding
        y = padding
        row_h = 0
        used_w = 0
        placements: Dict[str, Tuple[int, int, int, int]] = {}
        for key, img in sorted_items:
            w, h = img.size
            if x + w + padding > max_width:
                x = padding
                y += row_h + padding
                row_h = 0
            if y + h + padding > MAX_ATLAS_DIM:
                return None
            placements[key] = (x, y, w, h)
            x += w + padding
            if x > used_w:
                used_w = x
            if h > row_h:
                row_h = h
        total_h = y + row_h + padding
        if total_h > MAX_ATLAS_DIM:
            return None
        return used_w, total_h, placements

    best: Optional[Tuple[int, int, Dict[str, Tuple[int, int, int, int]]]] = None
    best_area = 10**18
    for candidate_w in (1024, 1280, 1536, 1792, 2048):
        res = try_pack(candidate_w)
        if res is not None:
            aw, ah, _ = res
            # Round to clean multiple of 4 for GPU texture alignment
            aw = ((aw + 3) // 4) * 4
            ah = ((ah + 3) // 4) * 4
            area = aw * ah
            if area < best_area:
                best_area = area
                best = (aw, ah, res[2])

    if best is None:
        raise RuntimeError(f"Failed to pack {len(items)} frames within {MAX_ATLAS_DIM}x{MAX_ATLAS_DIM}")
    return best


def write_typescript_manifest(
    atlas_w: int,
    atlas_h: int,
    cell_specs: List[CellSpec],
    placements: Dict[str, Tuple[int, int, int, int]],
) -> None:
    lines: List[str] = [
        "/**",
        " * AUTO-GENERATED by scripts/slice_sheets.py — DO NOT EDIT BY HAND.",
        " * Single packed 2x HiDPI Medieval Undead WebGL2 texture atlas manifest.",
        " */",
        "",
        "export const ATLAS_URL = './assets/hexvault_atlas.png';",
        f"export const ATLAS_WIDTH = {atlas_w};",
        f"export const ATLAS_HEIGHT = {atlas_h};",
        "",
        "export interface AtlasFrameRect {",
        "  readonly x: number;",
        "  readonly y: number;",
        "  readonly w: number;",
        "  readonly h: number;",
        "}",
        "",
        "export interface MedievalAtlasFrameDef extends AtlasFrameRect {",
        "  readonly anchorX: number;",
        "  readonly anchorY: number;",
        "  readonly flash?: AtlasFrameRect;",
        "}",
        "",
        "export type MedievalSpriteKey =",
    ]
    for idx, spec in enumerate(cell_specs):
        suffix = ";" if idx == len(cell_specs) - 1 else ""
        lines.append(f"  | '{spec.key}'{suffix}")

    lines.extend(
        [
            "",
            "export const ATLAS_FRAMES: Readonly<Record<MedievalSpriteKey, MedievalAtlasFrameDef>> = {",
        ]
    )

    for spec in cell_specs:
        x, y, w, h = placements[spec.key]
        flash_key = f"{spec.key}_flash"
        if flash_key in placements:
            fx, fy, fw, fh = placements[flash_key]
            lines.append(
                f"  {spec.key}: {{ x: {x}, y: {y}, w: {w}, h: {h}, anchorX: {spec.anchor_x}, anchorY: {spec.anchor_y}, "
                f"flash: {{ x: {fx}, y: {fy}, w: {fw}, h: {fh} }} }},"
            )
        else:
            lines.append(
                f"  {spec.key}: {{ x: {x}, y: {y}, w: {w}, h: {h}, anchorX: {spec.anchor_x}, anchorY: {spec.anchor_y} }},"
            )

    lines.append("};")
    lines.append("")
    lines.append("/** Canonical right-facing base sprite key -> authentic left-facing sprite key (zero mirror hacks). */")
    lines.append("export const LEFT_SPRITE_MAP: Readonly<Partial<Record<MedievalSpriteKey, MedievalSpriteKey>>> = {")
    all_keys = {spec.key for spec in cell_specs}
    for spec in cell_specs:
        left_key = f"{spec.key}_left"
        if not spec.key.endswith("_left") and left_key in all_keys:
            lines.append(f"  {spec.key}: '{left_key}',")
    lines.append("};")
    lines.append("")

    OUT_TS_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_TS_PATH.write_text("\n".join(lines), encoding="utf-8")


def write_qa_contact_sheet(
    qa_path: Path,
    cell_specs: List[CellSpec],
    base_images: Dict[str, Image.Image],
    flash_images: Dict[str, Image.Image],
) -> None:
    """Renders all sliced base sprites (R + L pairs) + sample flash frames over dark meadow #1A2820."""
    cols = 8
    tile_w = 200
    tile_h = 196
    label_h = 24
    pad = 10
    sample_flash_keys = [
        "hero_knight_idle_flash",
        "hero_archer_idle_flash",
        "hero_archer_idle_left_flash",
        "mount_mounted_1_left_flash",
        "enemy_sentinel_flash",
        "boss_frank_rage_left_flash",
    ]
    tiles: List[Tuple[str, Image.Image]] = [(s.key, base_images[s.key]) for s in cell_specs]
    for fk in sample_flash_keys:
        if fk in flash_images:
            tiles.append((fk, flash_images[fk]))

    rows = (len(tiles) + cols - 1) // cols
    canvas_w = pad + cols * (tile_w + pad)
    canvas_h = pad + rows * (tile_h + pad) + 34

    # Build dark moonlit meadow #1A2820 checkerboard background
    bg_arr = np.zeros((canvas_h, canvas_w, 4), dtype=np.uint8)
    ys, xs = np.indices((canvas_h, canvas_w))
    checker = ((xs // 16) + (ys // 16)) % 2 == 0
    bg_arr[checker] = (26, 40, 32, 255)      # #1A2820
    bg_arr[~checker] = (21, 33, 26, 255)     # #15211A
    canvas = Image.fromarray(bg_arr, mode="RGBA")
    draw = ImageDraw.Draw(canvas)

    draw.rectangle([0, 0, canvas_w, 30], fill=(11, 10, 20, 255))
    draw.text(
        (14, 9),
        f"HEXVAULT v0.5.0 ATLAS QA CONTACT SHEET — {len(cell_specs)} BASE SPRITES (R+L) + {len(flash_images)} FLASH SILHOUETTES (BG #1A2820)",
        fill=(255, 230, 0, 255),
    )

    for idx, (label, img) in enumerate(tiles):
        r = idx // cols
        c = idx % cols
        tx = pad + c * (tile_w + pad)
        ty = 34 + pad + r * (tile_h + pad)

        draw.rectangle([tx, ty, tx + tile_w, ty + tile_h], outline=(59, 58, 92, 255), width=2)
        draw.rectangle([tx + 1, ty + tile_h - label_h, tx + tile_w - 1, ty + tile_h - 1], fill=(11, 10, 20, 235))

        avail_w = tile_w - 16
        avail_h = tile_h - label_h - 16
        scale = min(1.0, avail_w / img.width, avail_h / img.height)
        disp = (
            img
            if scale >= 0.999
            else img.resize(
                (max(1, int(round(img.width * scale))), max(1, int(round(img.height * scale)))),
                Image.Resampling.LANCZOS,
            )
        )
        px = tx + (tile_w - disp.width) // 2
        py = ty + (tile_h - label_h - disp.height) // 2
        canvas.alpha_composite(disp, (px, py))

        draw.text((tx + 8, ty + tile_h - label_h + 7), f"{label} ({img.width}x{img.height})", fill=(248, 247, 255, 255))

    qa_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(qa_path, format="PNG", optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Slice HEXVAULT Nano Banana sheets and pack WebGL2 atlas.")
    parser.add_argument("--qa-out", type=Path, default=DEFAULT_QA_PATH, help="Output path for visual QA contact sheet.")
    parser.add_argument("--no-qa", action="store_true", help="Skip generating visual QA contact sheet.")
    args = parser.parse_args()

    OUT_ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    all_specs: List[CellSpec] = []
    base_images: Dict[str, Image.Image] = {}
    flash_images: Dict[str, Image.Image] = {}
    pack_input: List[Tuple[str, Image.Image]] = []

    for sheet in SHEET_SPECS:
        sheet_path = SHEETS_DIR / sheet.filename
        if not sheet_path.exists():
            raise FileNotFoundError(f"Missing staged sheet: {sheet_path}")

        arr = np.asarray(Image.open(sheet_path).convert("RGB"), dtype=np.float32)
        sheet_bg = sample_corners_median(arr, patch=12)
        thresh = 18.0 if sheet.mode == "vfx_dark" else 28.0
        grid = compute_grid_bounds(arr, sheet_bg, sheet.cols, sheet.rows, bg_thresh=thresh)

        for cell in sheet.cells:
            x0, y0, x1, y1 = grid[cell.row][cell.col]
            raw_cell = arr[y0:y1, x0:x1]
            extracted = extract_cell_rgba(
                raw_cell,
                sheet_bg=sheet_bg,
                mode=sheet.mode,
                interior_white_knockout=cell.interior_white_knockout,
                interior_bg_min_area=cell.interior_bg_min_area,
                soft_glow_halo=cell.soft_glow_halo,
            )

            # Save high-res standalone Hub Paper-Doll preview PNG if requested
            if cell.preview_name:
                preview_img = resize_max_dim(extracted, cell.preview_max_dim)
                preview_img.save(OUT_ASSETS_DIR / cell.preview_name, format="PNG", optimize=True)

            scaled = resize_max_dim(extracted, cell.max_dim)
            all_specs.append(cell)
            base_images[cell.key] = scaled
            pack_input.append((cell.key, scaled))

            if cell.bake_flash:
                flash_img = make_flash_silhouette(scaled)
                flash_key = f"{cell.key}_flash"
                flash_images[flash_key] = flash_img
                pack_input.append((flash_key, flash_img))

    atlas_w, atlas_h, placements = pack_frames(pack_input, padding=PADDING)
    atlas = Image.new("RGBA", (atlas_w, atlas_h), (0, 0, 0, 0))
    for key, img in pack_input:
        x, y, _, _ = placements[key]
        atlas.paste(img, (x, y))

    atlas_path = OUT_ASSETS_DIR / "hexvault_atlas.png"
    atlas.save(atlas_path, format="PNG", optimize=True)
    write_typescript_manifest(atlas_w, atlas_h, all_specs, placements)

    if not args.no_qa and args.qa_out:
        write_qa_contact_sheet(args.qa_out, all_specs, base_images, flash_images)

    size_kb = atlas_path.stat().st_size / 1024.0
    print(
        f"[slice_sheets] Packed {len(all_specs)} base frames + {len(flash_images)} flash frames "
        f"= {len(pack_input)} total frames into {atlas_w}x{atlas_h} ({size_kb:.1f} KB) -> {atlas_path}"
    )
    print(f"[slice_sheets] Wrote manifest -> {OUT_TS_PATH}")
    if not args.no_qa and args.qa_out:
        print(f"[slice_sheets] Wrote QA contact sheet -> {args.qa_out}")


if __name__ == "__main__":
    main()
