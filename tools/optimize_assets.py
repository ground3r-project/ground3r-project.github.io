#!/usr/bin/env python3
"""Optimize Ground3R web assets for fast GitHub Pages loading.

- Preserves 100% of highlighted target points (bits != 0) up to a generous cap
- Uniformly subsamples dense background points on oversized scenes (>240k / >420k / >120k for gallery)
  while preserving frame ordering, recomputing meta.offsets, and compensating point_coverage
- Pre-compresses scene.bin, bodies.bin, body_faces.bin into .bin.gz for browser DecompressionStream('gzip')
- Converts architecture.png -> architecture.webp and optimizes video_poster.jpg
"""
from __future__ import annotations

import gzip
import json
import math
import os
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC_STATIC = ROOT / "backups" / "website_20261211_orig" / "static"
DST_STATIC = ROOT / "website" / "static"


def budget_for(name: str) -> int:
    if name.startswith("g_"):
        return 125_000  # 6-tile gallery: ~400x300 px per tile
    if name.startswith(("app_", "nav_")):
        return 420_000  # long 63-125 frame real-world streams
    return 240_000      # Live Demo, Compare, Method


def optimize_scene(src_dir: Path, dst_dir: Path) -> tuple[int, int, int, int]:
    name = src_dir.name
    meta_path = src_dir / "meta.json"
    bin_path = src_dir / "scene.bin"
    meta = json.loads(meta_path.read_text())
    raw = bin_path.read_bytes()
    n = int(meta["count"])
    has_arr = bool(meta.get("has_arrival", False))
    has_until = bool(meta.get("has_until", False))

    pos = np.frombuffer(raw, dtype=np.uint16, count=n * 3, offset=0).reshape(n, 3)
    col = np.frombuffer(raw, dtype=np.uint8, count=n * 3, offset=n * 6).reshape(n, 3)
    frm = np.frombuffer(raw, dtype=np.uint8, count=n, offset=n * 9)
    bits = np.frombuffer(raw, dtype=np.uint8, count=n, offset=n * 10)
    arr = np.frombuffer(raw, dtype=np.uint8, count=n, offset=n * 11) if has_arr else None
    until_off = n * (12 if has_arr else 11)
    until = np.frombuffer(raw, dtype=np.uint8, count=n, offset=until_off) if has_until else None

    target_n = budget_for(name)
    if n > target_n:
        rng = np.random.default_rng(42)
        tgt_idx = np.flatnonzero(bits != 0)
        bg_idx = np.flatnonzero(bits == 0)

        # Keep up to 40% of budget (at least all targets when reasonable) for highlighted masks
        max_tgt = max(int(target_n * 0.45), 90_000)
        if len(tgt_idx) > max_tgt:
            keep_tgt = np.sort(rng.choice(tgt_idx, size=max_tgt, replace=False))
        else:
            keep_tgt = tgt_idx

        bg_budget = max(target_n - len(keep_tgt), int(target_n * 0.55))
        if len(bg_idx) > bg_budget:
            # Deterministic stride + tiny jitter preserves spatial/temporal density cleanly
            keep_bg = np.sort(rng.choice(bg_idx, size=bg_budget, replace=False))
        else:
            keep_bg = bg_idx

        sel = np.sort(np.concatenate([keep_tgt, keep_bg]))
        pos = np.ascontiguousarray(pos[sel])
        col = np.ascontiguousarray(col[sel])
        frm = np.ascontiguousarray(frm[sel])
        bits = np.ascontiguousarray(bits[sel])
        if arr is not None:
            arr = np.ascontiguousarray(arr[sel])
        if until is not None:
            until = np.ascontiguousarray(until[sel])

        new_n = len(sel)
        T = int(meta["T"])
        counts = np.bincount(frm, minlength=T)
        offsets = [0] + np.cumsum(counts, dtype=np.int64).tolist()
        meta["count"] = new_n
        meta["offsets"] = offsets

        # Gently compensate disc coverage so point cloud stays equally solid
        ratio = n / max(new_n, 1)
        base_cov = float(meta.get("point_coverage", 1.45))
        meta["point_coverage"] = round(base_cov * min(1.38, ratio ** 0.28), 3)
    else:
        new_n = n

    chunks = [pos.tobytes(), col.tobytes(), frm.tobytes(), bits.tobytes()]
    if arr is not None:
        chunks.append(arr.tobytes())
    if until is not None:
        chunks.append(until.tobytes())
    out_bytes = b"".join(chunks)

    gz_bytes = gzip.compress(out_bytes, compresslevel=9)
    (dst_dir / "scene.bin.gz").write_bytes(gz_bytes)
    old_bin = dst_dir / "scene.bin"
    if old_bin.exists():
        old_bin.unlink()

    meta["gzip"] = True
    # Compress bodies if present
    for bname in ("bodies.bin", "body_faces.bin"):
        src_b = src_dir / bname
        dst_b = dst_dir / bname
        if src_b.exists():
            bgz = gzip.compress(src_b.read_bytes(), compresslevel=9)
            (dst_dir / f"{bname}.gz").write_bytes(bgz)
            if dst_b.exists():
                dst_b.unlink()

    (dst_dir / "meta.json").write_text(json.dumps(meta, separators=(",", ":")))
    return n, new_n, len(raw), len(gz_bytes)


def optimize_images() -> None:
    arch_src = SRC_STATIC / "images" / "architecture.png"
    arch_webp = DST_STATIC / "images" / "architecture.webp"
    if arch_src.exists():
        img = Image.open(arch_src)
        # Resize to max 2600px wide (crisp 2x retina for 1260px container, huge savings from 5200px)
        if img.width > 2600:
            ratio = 2600 / img.width
            img = img.resize((2600, int(round(img.height * ratio))), Image.Resampling.LANCZOS)
        img.save(arch_webp, "WEBP", quality=88, method=6)
        print(f"architecture.webp: {arch_src.stat().st_size/1e6:.2f}MB -> {arch_webp.stat().st_size/1e6:.2f}MB")

    poster_src = SRC_STATIC / "images" / "video_poster.jpg"
    poster_dst = DST_STATIC / "images" / "video_poster.jpg"
    if poster_src.exists():
        img = Image.open(poster_src)
        img.save(poster_dst, "JPEG", quality=82, optimize=True, progressive=True)
        print(f"video_poster.jpg: {poster_src.stat().st_size/1e3:.1f}KB -> {poster_dst.stat().st_size/1e3:.1f}KB")


def main() -> None:
    tot_raw = 0
    tot_gz = 0
    for src_dir in sorted((SRC_STATIC / "data").iterdir()):
        if not src_dir.is_dir() or not (src_dir / "scene.bin").exists():
            continue
        dst_dir = DST_STATIC / "data" / src_dir.name
        n0, n1, s0, s1 = optimize_scene(src_dir, dst_dir)
        tot_raw += s0
        tot_gz += s1
        print(f"{src_dir.name:14s} pts: {n0:8d} -> {n1:7d} | bin: {s0/1e6:5.2f}MB -> {s1/1e6:4.2f}MB gz ({s1/s0*100:4.1f}%)")
    print(f"TOTAL scene    bin: {tot_raw/1e6:6.2f}MB -> {tot_gz/1e6:5.2f}MB gz ({tot_gz/tot_raw*100:4.1f}%)")
    optimize_images()


if __name__ == "__main__":
    main()
