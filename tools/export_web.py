"""Pack Ground3R streaming outputs (media/promo/public/data/<seq>) into compact web assets.

website/static/data/<name>/
  scene.bin   positions uint16x3 (quantised to bounds) | colors uint8x3 | frame uint8 | bits uint8
              points sorted by the frame in which they were first observed, so a streaming prefix is a draw range
  meta.json   bounds, per-frame point offsets, cameras, expressions (text, per-frame mask present), labels
  rgb/NNN.jpg           input frames (model crop)
  mask/<k>/NNN.png      Ground3R's 2D mask for expression k (transparent PNG)

All geometry and masks are the model's own streaming outputs (see media/promo/PROVENANCE.md).
"""

import json
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

SRC = Path(__file__).resolve().parents[2] / "media/promo/public/data"
RAW = Path(__file__).resolve().parents[2] / "media/promo/raw"
DST = Path(__file__).resolve().parents[1] / "static/data"

# name -> (promo sequence, expression keys to keep, label per expression, room label)
SCENES = {
    "lounge": ("s0549", ["o0a0"], ["blue couch"], "Lounge"),
    "bedroom": ("s0277", ["o12a0", "o1a1", "o13a0", "o4a0", "o14a0", "o2a1"], ["radiator", "bed", "recycling bin", "chair", "gray trash can", "desk"], "Bedroom"),
    "bathroom": ("s0406", ["o8a0", "o7a0", "o6a1", "o3a0", "o5a0", "o0a0", "o4a1"], ["picture", "trash can", "sink", "toilet", "bathtub", "shower curtain", "counter"], "Bathroom"),
    "kitchen": ("s0651", ["o2a0", "o25a0", "o4a0", "o6a0"], ["fridge", "recycling bin", "cabinets", "stove"], "Kitchen"),
    "hotel": ("s0389", ["o13a0", "o5a0", "o9a0", "o6a0", "o25a0"], ["picture", "bed", "tv", "cabinet", "curtain"], "Hotel room"),
    "classroom": ("s0599", ["o5a1", "o3a0", "o2a0", "o6a0"], ["long table", "trash can", "tv", "brown door"], "Classroom"),
    "dorm": ("s0356", ["o10a0"], ["dark bed"], "Dorm room"),
    "office": ("s0494", ["o4a0", "o10a0", "o12a0"], ["wooden table", "whiteboard", "trash can"], "Meeting room"),
}
# lounge look-alikes for the challenge illustration: bit 1 = other blue couches / armchairs, bit 2 = the referred couch (GT)
LOUNGE_EXTRA = {1: ([2, 10, 11, 12, 22], True), 2: ([1], True)}
# Gallery uses finer sampling with smaller, screen-bounded discs (not sparse large blobs).
GALLERY_RENDER = {"point_size": 0.014, "point_coverage": 1.1, "point_min_px": 0.85, "point_max_px": 3.0}
GALLERY = {
    "g_living": ("s0518", "o9a0", "coffee table", "Living room"),
    "g_meeting": ("s0354", "o13a0", "table", "Meeting room"),
    "g_copier": ("copier0593", "o21a3", "copier", "Office"),
    "g_lounge": ("s0474", "o3a0", "black couch", "Lounge"),
    "g_hotel": ("s0435", "o11a0", "white bed", "Hotel room"),
    "g_bedroom": ("s0697", "o9a0", "bed", "Bedroom"),
}
# applications (media/apps/tools/prep_app.py): Aria Gen 2 glasses with tracked people, Mobile ALOHA head camera
APPS = {
    "app_walk": (["m0"], ["round coffee table"], "Living room", 0.015, {"clip": 0.55, "crop": 2.8, "tgt_window": 1.25, "point_size": 0.022}),
    "app_multi": (["m0", "m1", "m2"], ["television", "round coffee table", "brown armchair"], "Living room", 0.015, {"clip": 0.6, "crop": 2.9, "tgt_window": 1.25, "point_size": 0.022}),
    "nav_living": (["m0"], ["small round table"], "Apartment · living room", 0.012, {"clip": 0.75, "tgt_window": 5, "point_size": 0.011, "point_coverage": 1.05, "point_min_px": 0.8, "point_max_px": 2.8, "model_hz": 5}),
    "nav_store": (["m0"], ["table with bar stools"], "Convenience store", 0.018, {"clip": 0.55, "tgt_window": 2, "point_size": 0.014, "point_coverage": 1.05, "point_min_px": 0.8, "point_max_px": 2.8, "model_hz": 3}),
}
# Robot runs (Galaxea Open-World, media/apps_nav_v3_20261002) are packed from the promo caches as they are.
APP_SOURCES = {}
# comparison cases: bits 1 ours, 2 MVGGT-causal, 4 2D-Lift (OnlineRefer), 8 GT, 16 reference (GT label)
CMP = {
    "cmp_stool": ("cmp_short_02_stool", "orange stool"),
    "cmp_tvset": ("cmp_short_00_cabinet", "tv set"),
    "cmp_cabinet": ("cmp_short_01_cabinet", "white cabinet"),
    "cmp_curtain": ("cmp_memory_13_curtain", "curtains"),
}


def voxel_first(P, keep_mask, voxel):
    """Keep the first point (in stream order) of every voxel; points in keep_mask use their own voxel grid."""
    out = np.zeros(len(P), bool)
    for sel, vs in ((~keep_mask, voxel), (keep_mask, voxel * 0.75)):
        idx = np.flatnonzero(sel)
        if not len(idx):
            continue
        v = np.floor(P[idx] / vs).astype(np.int64)
        key = (v[:, 0] * 73856093) ^ (v[:, 1] * 19349663) ^ (v[:, 2] * 83492791)
        _, first = np.unique(key, return_index=True)
        out[idx[first]] = True
    return out


def sig(x):
    return 1 / (1 + np.exp(-x))


def pack_bodies(src, dst, meta, stride=2):
    """Tracked body meshes, stored only where present, every `stride` frames (the viewer interpolates)."""
    b = meta["bodies"]
    T, K, V = meta["T"], b["K"], b["V"]
    q = np.fromfile(src / "bodies.bin", np.int16).reshape(T, K, V, 3)
    index, chunks = [], []
    for t in range(0, T, stride):
        row = []
        for k in range(K):
            if b["present"][t][k]:
                row.append(len(chunks))
                chunks.append(q[t, k])
            else:
                row.append(-1)
        index.append(row)
    np.stack(chunks).tofile(dst / "bodies.bin")
    shutil.copy(src / "body_faces.bin", dst / "body_faces.bin")
    return {"K": K, "V": V, "F": b["F"], "lo": b["lo"], "hi": b["hi"], "stride": stride, "index": index}


def pack(name, seq, keys=None, labels=None, room=None, cmp_label=None, voxel=0.022, frame_w=448, extra_bits=None, extra_meta=None):
    src = SRC / seq
    meta = json.loads((src / "meta.json").read_text())
    P = np.fromfile(src / "points.bin", np.float32).reshape(-1, 3)
    C = np.fromfile(src / "colors.bin", np.uint8).reshape(-1, 3)
    F = np.fromfile(src / "frame.bin", np.uint16)
    B = np.fromfile(src / "bits.bin", np.uint16)
    order = np.argsort(F, kind="stable")
    P, C, F, B = P[order], C[order], F[order], B[order]
    A = np.fromfile(src / "arrival.bin", np.uint16)[order] if meta.get("has_arrival") else F.copy()
    # retirement frame (prep_app.py --retire); 65535 = never
    U = np.fromfile(src / "until.bin", np.uint16)[order] if meta.get("has_until") else np.full(len(F), 65535, np.uint16)
    if keys is not None:
        allkeys = [e["key"] for e in meta["exprs"]]
        idx = [allkeys.index(k) for k in keys]
        nb = np.zeros(len(B), np.uint8)
        for j, i in enumerate(idx):
            nb |= (((B >> i) & 1) << j).astype(np.uint8)
        B = nb
        exprs = [meta["exprs"][i] for i in idx]
    else:
        B = B.astype(np.uint8)
        exprs = meta["exprs"]
    # extra highlight bits from ScanNet GT instance labels (illustrations only), e.g. look-alike objects
    extra = {}
    if extra_bits:
        I = np.fromfile(src / "inst.bin", np.uint8)[order]
        for bit, (labels_, _) in extra_bits.items():
            B = B | (np.isin(I, labels_).astype(np.uint8) << bit)
    live = meta.get("live_from")
    if meta.get("display_filter", {}).get("target_per_frame"):
        keep = np.zeros(len(P), bool)
        mapped = (F < live) if live is not None else np.ones(len(F), bool)
        static = mapped & (B == 0)
        # thin each retirement group on its own: a point retired at frame u is replaced by later points in the same
        # voxels, which a joint first-come thinning would drop (holes after the retirement)
        for u in np.unique(U[static]):
            idx = np.flatnonzero(static & (U == u))
            keep[idx] = voxel_first(P[idx], np.zeros(len(idx), bool), voxel)
        for f in range(meta["T"]):
            # Live geometry and rolling targets retain observations per frame.
            # Preserve different expression bits even when their voxels overlap.
            for bits in np.unique(B[F == f]):
                if bits == 0 and (live is None or f < live):
                    continue
                idx = np.flatnonzero((F == f) & (B == bits))
                vs = voxel
                selected = voxel_first(P[idx], B[idx] > 0, vs)
                if live is not None and f >= live:
                    # Bounded web bandwidth without a random per-frame subset.
                    budget = (extra_meta or {}).get("live_budget", 8000 if bits == 0 else 5000)
                    while selected.sum() > budget:
                        vs *= max(1.1, np.sqrt(selected.sum() / budget))
                        selected = voxel_first(P[idx], B[idx] > 0, vs)
                keep[idx] = selected
    elif live is not None:
        # frames >= live_from are drawn only while current (moving arms / objects): thin each of them on its own
        mapped = F < live
        keep = np.zeros(len(P), bool)
        keep[mapped] = voxel_first(P[mapped], B[mapped] > 0, voxel)
        rng = np.random.default_rng(0)
        for f in range(live, meta["T"]):
            idx = np.flatnonzero(F == f)
            budget = (extra_meta or {}).get("live_budget", 5000)
            if len(idx) > budget:
                idx = rng.choice(idx, budget, replace=False)
            keep[idx] = True
    else:
        keep = voxel_first(P, B > 0, voxel)
    P, C, F, B, A, U = P[keep], C[keep], F[keep], B[keep], A[keep], U[keep]
    if extra_bits:
        I = I[keep]
        for bit, (labels_, per) in extra_bits.items():
            extra[bit] = [P[I == l].mean(0).round(4).tolist() for l in labels_] if per else None
    lo = P.min(0)
    hi = P.max(0)
    q = np.round((P - lo) / np.maximum(hi - lo, 1e-6) * 65535).astype(np.uint16)
    T = meta["T"]
    offsets = [0] + np.cumsum(np.bincount(F, minlength=T)).tolist()
    dst = DST / name
    if dst.exists():
        shutil.rmtree(dst)
    (dst / "rgb").mkdir(parents=True)
    with open(dst / "scene.bin", "wb") as fh:
        fh.write(q.tobytes())
        fh.write(C.astype(np.uint8).tobytes())
        fh.write(F.astype(np.uint8).tobytes())
        fh.write(B.astype(np.uint8).tobytes())
        if meta.get("has_arrival"):
            fh.write(A.astype(np.uint8).tobytes())
        if meta.get("has_until"):
            fh.write(np.minimum(U, 255).astype(np.uint8).tobytes())
    H = int(round(meta["H"] * frame_w / meta["W"]))
    for i in range(T):
        Image.open(src / "rgb" / f"{i:03d}.jpg").convert("RGB").resize((frame_w, H), Image.LANCZOS).save(dst / "rgb" / f"{i:03d}.jpg", quality=82)
    mask_keys = keys if keys is not None else ["ours"]
    for k, key in enumerate(mask_keys):
        md = dst / "mask" / str(k)
        md.mkdir(parents=True)
        for i in range(T):
            p = src / "mask" / key / f"{i:03d}.png"
            if p.exists():
                Image.open(p).resize((frame_w, H), Image.NEAREST).save(md / f"{i:03d}.png", optimize=True)
    out = {
        "name": name,
        "room": room,
        "scene": meta["scene"],
        "T": T,
        "count": int(len(P)),
        "lo": lo.tolist(),
        "hi": hi.tolist(),
        "rlo": np.percentile(P, 3, axis=0).round(4).tolist(),
        "rhi": np.percentile(P, 97, axis=0).round(4).tolist(),
        "offsets": offsets,
        "frame_w": frame_w,
        "frame_h": H,
        "cams": [{"R": c["R"], "t": c["t"], "intr": c["intr"]} for c in meta["cams"]],
        "img_w": meta["W"],
        "img_h": meta["H"],
    }
    if keys is not None:
        out["exprs"] = []
        for j, e in enumerate(exprs):
            x = {"text": e["text"], "label": labels[j], "visible": [int(v > 0) for v in e["mask_px"]]}
            r = RAW / seq / f"expr_{e['key']}.npz"
            if r.exists():
                R = np.load(r)
                x["p"] = sig(R["presence_logit"]).round(3).tolist()
                x["gt"] = [int(v > 0.002) for v in R["gt_frac"]]
            out["exprs"].append(x)
    if extra:
        out["extra"] = {str(k): v for k, v in extra.items()}
    if extra_meta:
        out.update(extra_meta)
    if meta.get("live_from") is not None:
        out["live_from"] = meta["live_from"]
    if meta.get("has_until"):
        out["has_until"] = True
    if meta.get("has_arrival"):
        out["has_arrival"] = True
        out["display_filter"] = meta["display_filter"]
    if "bodies" in meta:
        out["bodies"] = pack_bodies(src, dst, meta)
    else:
        out["text"] = exprs[0]["text"]
        out["label"] = cmp_label
        out["methods"] = {e["key"]: [int(x > 0) for x in e["mask_px"]] for e in exprs}
    (dst / "meta.json").write_text(json.dumps(out, separators=(",", ":")))
    size = sum(p.stat().st_size for p in dst.rglob("*") if p.is_file())
    print(f"{name:12s} {seq:24s} T={T:3d} points={len(P):7,d} total={size / 1e6:5.2f} MB")


if __name__ == "__main__":
    for name, (seq, keys, labels, room) in SCENES.items():
        pack(name, seq, keys, labels, room, extra_bits=LOUNGE_EXTRA if name == "lounge" else None)
    pack("fig1", "fig1_0549", ["o9a3"], ["blue armchair"], "Lounge")
    for name, (seq, key, label, room) in GALLERY.items():
        pack(name, seq, [key], [label], room, voxel=0.015, frame_w=256, extra_meta=GALLERY_RENDER)
    for name, (keys, labels, room, vox, extra_meta) in APPS.items():
        pack(name, APP_SOURCES.get(name, name), keys, labels, room, voxel=vox, extra_meta=extra_meta)
    for name, (seq, label) in CMP.items():
        pack(name, seq, cmp_label=label, voxel=0.018)
