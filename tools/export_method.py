"""Method-section assets from the model's own internals (scene0549, expression o9a3, 8 frames).

website/static/data/fig1/
  method.json        anchors, and per frame: objectness, relevance scores, NULL score, visibility p_t,
                     proposal groups, 3D centroids, inheritance matches
  props/NNN.png      10 x 10 sprite of the 100 language-independent proposal masks (alpha = mask)
  groups/NNN.png     proposals coloured by group (queries whose masks overlap share a colour)
  topk/NNN.png       union of the 5 most relevant queries' proposals

Run export_web.py first (it writes the fig1 point cloud, frames and final masks).
"""

import json
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "media/promo/raw/fig1_0549"
PROMO = ROOT / "media/promo/public/data/fig1_0549"
DST = ROOT / "website/static/data/fig1"
TILE = (128, 92)  # w, h of one proposal in the sprite


def sig(x):
    return 1 / (1 + np.exp(-x))


I = np.load(RAW / "internals_o9a3.npz")
E = np.load(RAW / "expr_o9a3.npz")
S = json.loads((PROMO / "sqlr.json").read_text())
for d in ("props", "groups", "topk"):
    (DST / d).mkdir(parents=True, exist_ok=True)

frames = []
for t in range(len(I["frames"])):
    masks = sig(I["region_masks"][t].astype(np.float32))  # (100, 184, 256)
    sprite = np.zeros((TILE[1] * 10, TILE[0] * 10, 2), np.uint8)
    sprite[..., 0] = 255
    for q in range(100):
        m = Image.fromarray((masks[q] * 255).astype(np.uint8)).resize(TILE, Image.BILINEAR)
        r, c = divmod(q, 10)
        sprite[r * TILE[1] : (r + 1) * TILE[1], c * TILE[0] : (c + 1) * TILE[0], 1] = (np.array(m) > 127) * 255
    Image.fromarray(sprite, "LA").save(DST / "props" / f"{t:03d}.png", optimize=True)
    for src, dst in ((f"f{t}_props.png", "groups"), (f"f{t}_topk.png", "topk")):
        Image.open(PROMO / "sqlr" / src).resize((448, 322), Image.NEAREST).save(DST / dst / f"{t:03d}.png", optimize=True)

    s = E["target_logits"][t]
    allv = np.concatenate([s, [E["null_logit"][t]]])
    p = np.exp(allv - allv.max())
    p /= p.sum()
    f = S["frames"][str(t)]
    frames.append(
        {
            "obj": sig(E["obj_logits"][t]).round(3).tolist(),
            "area": [int((masks[q] > 0.5).sum()) for q in range(100)],
            "score": s.round(3).tolist(),
            "rel": p[:100].round(4).tolist(),
            "null": {"score": round(float(E["null_logit"][t]), 3), "p": round(float(p[-1]), 4)},
            "presence": round(float(sig(E["presence_logit"][t])), 4),
            "selected": int(E["selected"][t]),
            "groups": f["groups"],
            "centroids": np.round(f["centroids"], 4).tolist(),
            "accept": [bool(a) for a in E["inherit_accept"][t]],
            "dist": [round(float(x), 3) if np.isfinite(x) else None for x in E["inherit_dist"][t]],
            "match": f.get("match"),
        }
    )

out = {"anchors": S["anchors"], "W": S["W"], "H": S["H"], "tile": TILE, "chain": [[0, 21], [1, 22], [2, 44], [3, 76]], "rho": 0.35, "frames": frames}
(DST / "method.json").write_text(json.dumps(out, separators=(",", ":")))
size = sum(p.stat().st_size for d in ("props", "groups", "topk") for p in (DST / d).glob("*.png")) + (DST / "method.json").stat().st_size
print(f"method assets {size / 1e6:.2f} MB")
