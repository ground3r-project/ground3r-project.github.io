// Method section: architecture tour, module diagrams (ported from the promo video) and interactive examples
// built from the model's own internals (tools/export_method.py).
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {buildDiagram, D, stepPlayer} from './diagram.js?v=20261211';
import {icon} from './icons.js?v=20261211';
import {applyHighlights, Frustum, loadScene, makeMaterial, orbitPose, pad, setBoxLoading, StreamViewer, THREE, unproject} from './viewer.js?v=20261211';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const OURS = '#0071e3';
const REF = '#d98200';
const FIG1 = 'static/data/fig1';
let methodData = null;
const getMethod = () => (methodData ??= fetch(`${FIG1}/method.json`).then((r) => r.json()));
const onVisible = (el, fn, margin = '300px') => {
  const io = new IntersectionObserver((es) => {
    if (es[0].isIntersecting) {
      io.disconnect();
      fn();
    }
  }, {rootMargin: margin});
  io.observe(el);
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const hash = (n) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
// proposal-group colours (same palette as the promo's proposal figure)
const groupColor = (k) => {
  const h = (k * 0.618034) % 1;
  const s = 0.55;
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = 1 - s;
  const q = 1 - f * s;
  const t = 1 - (1 - f) * s;
  const [r, g, b] = [[1, t, p], [q, 1, p], [p, 1, t], [p, q, 1], [t, p, 1], [1, p, q]][i % 6];
  return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
};
const darker = (c) => c.replace(/rgb\((\d+),(\d+),(\d+)\)/, (_, r, g, b) => `rgb(${Math.round(r * 0.72)},${Math.round(g * 0.72)},${Math.round(b * 0.72)})`);

/* ================================================================== architecture tour */
// regions of the paper figure (normalised x, y, w, h), as in the video's overview
const R = {
  full: [0, 0, 1, 1],
  backbone: [0.004, 0.0, 0.29, 0.478],
  mmb: [0.004, 0.49, 0.29, 0.51],
  sqlr: [0.296, 0.1, 0.512, 0.9],
  out: [0.814, 0.1, 0.184, 0.9],
};
const STOPS = [
  {tab: 'Overview', r: R.full, spot: null, text: 'Ground3R at a glance', sub: 'One RGB view at a time: reconstruct, remember, ground.'},
  {tab: 'Streaming backbone', r: R.backbone, spot: R.backbone, text: 'Frozen streaming geometry backbone (CUT3R)', sub: 'Reconstructs every incoming view in a shared 3D frame.'},
  {tab: 'Module 1 · MMB', r: R.mmb, spot: R.mmb, text: 'Module 1 · Multimodal Memory Branch', sub: 'Language-conditioned recurrent memory.', link: '#mod-mmb'},
  {tab: 'Module 2 · SQLR', r: R.sqlr, spot: R.sqlr, text: 'Module 2 · Spatial Query Localization and Refinement', sub: 'Object proposals, 3D query inheritance, language-guided refinement.', link: '#mod-sqlr'},
  {tab: 'Output', r: R.out, spot: R.out, text: 'Mask and visibility → 3D segmentation', sub: 'The selected mask is lifted onto the reconstruction; empty when the target is not visible.'},
];

function setupArch() {
  const root = $('#arch-tour');
  if (!root) return;
  const canvas = $('#arch-canvas');
  const spot = $('#arch-spot');
  const cap = $('#arch-cap');
  const tabs = $('#arch-tabs');
  tabs.innerHTML = STOPS.map((s, i) => `<button class="chip" data-i="${i}">${s.tab}</button>`).join('');
  let cur = -1;
  let auto = true;
  let timer = null;
  let visible = false;
  const go = (i) => {
    cur = i;
    const st = STOPS[i];
    const [x, y, w, h] = st.r;
    const s = Math.min(1 / w, 1 / h) * (st.spot ? 0.92 : 1);
    // centre the region, but never pan past the figure's edges
    const tx = Math.min(0, Math.max(1 - s, 0.5 - (x + w / 2) * s));
    const ty = Math.min(0, Math.max(1 - s, 0.5 - (y + h / 2) * s));
    canvas.style.transform = `translate(${tx * 100}%, ${ty * 100}%) scale(${s})`;
    const sp = st.spot || [0, 0, 1, 1];
    Object.assign(spot.style, {left: `${sp[0] * 100}%`, top: `${sp[1] * 100}%`, width: `${sp[2] * 100}%`, height: `${sp[3] * 100}%`, opacity: st.spot ? 1 : 0, borderWidth: `${3 / s}px`, borderRadius: `${12 / s}px`});
    cap.innerHTML = `<b>${st.text}</b><span>${st.sub}</span>${st.link ? `<a href="${st.link}" class="cap-link">Details ${icon('arrowDown')}</a>` : ''}`;
    $$('.chip', tabs).forEach((c, j) => c.classList.toggle('active', j === i));
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!auto || !visible) return;
    timer = setTimeout(() => {
      go((cur + 1) % STOPS.length);
      schedule();
    }, cur === 0 ? 3200 : 3800);
  };
  $$('.chip', tabs).forEach((c) =>
    c.addEventListener('click', () => {
      auto = false;
      clearTimeout(timer);
      go(+c.dataset.i);
    }),
  );
  // click a module on the overview to zoom into it
  $('#arch-view').addEventListener('click', (e) => {
    if (cur !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width;
    const v = (e.clientY - r.top) / r.height;
    const k = STOPS.findIndex((s, i) => i > 0 && u >= s.r[0] && u <= s.r[0] + s.r[2] && v >= s.r[1] && v <= s.r[1] + s.r[3]);
    if (k > 0) {
      auto = false;
      clearTimeout(timer);
      go(k);
    }
  });
  go(0);
  new IntersectionObserver((es) => {
    visible = es[0].isIntersecting;
    if (visible) schedule();
    else clearTimeout(timer);
  }, {threshold: 0.5}).observe(root);
}

/* ================================================================== module 1: multimodal memory branch */
const MMB_ITEMS = [
  // state row
  {type: 'tokens', x: 120, y: 140, n: 4, size: 26, color: D.geo, fill: D.geoSoft, s: 1, label: 'state H<sub>t−1</sub>', hl: [1]},
  {type: 'block', x: 420, y: 108, w: 300, h: 90, title: 'State update W<sub>ℓ</sub>', color: D.geo, fill: D.geoSoft, s: 1, act: 1},
  {type: 'tokens', x: 900, y: 140, n: 4, size: 26, color: D.text, fill: D.textSoft, s: 1, d: 660, label: 'state H<sub>t</sub>', hl: [0, 2, 3]},
  {type: 'arrow', pts: [[252, 153], [416, 153]], color: D.geo, s: 1, d: 200},
  {type: 'arrow', pts: [[724, 153], [896, 153]], color: D.geo, s: 1, d: 530},
  // image and language rows
  {type: 'tokens', x: 40, y: 367, n: 5, size: 26, color: D.geo, fill: D.geoSoft, s: 0, label: 'decoder features F<sub>t,0</sub> ❄'},
  {type: 'tokens', x: 190, y: 520, n: 7, size: 22, color: D.text, fill: D.textSoft, s: 0, d: 200, label: 'word features F<sup>lang</sup> ❄', hl: [3, 4]},
  {type: 'arrow', pts: [[204, 380], [282, 380]], color: D.geo, s: 0, d: 530},
  {type: 'arrow', pts: [[300, 516], [300, 398]], color: D.text, s: 0, d: 730},
  {type: 'plus', x: 300, y: 380, s: 0, d: 400, color: D.text},
  {type: 'label', x: 430, y: 436, w: 270, size: 21, color: D.text, s: 0, d: 860, html: 'text attention, scaled by α<sub>ℓ</sub>'},
  {type: 'block', x: 420, y: 335, w: 300, h: 90, title: 'State readout R<sub>ℓ</sub>', color: D.vis, fill: D.visSoft, s: 2, act: 2},
  {type: 'arrow', pts: [[318, 380], [416, 380]], color: D.text, s: 2, d: 130},
  {type: 'arrow', pts: [[368, 380], [368, 262], [520, 262], [520, 202]], color: D.text, s: 1, d: 330},
  {type: 'label', x: 444, y: 226, w: 120, size: 21, color: D.text, s: 1, d: 460, html: 'write'},
  {type: 'arrow', pts: [[650, 202], [650, 331]], color: D.geo, s: 2, d: 330},
  {type: 'label', x: 690, y: 248, w: 120, size: 21, color: D.geo, s: 2, d: 460, html: 'read'},
  {type: 'arrow', pts: [[724, 380], [796, 380]], color: D.vis, s: 2, d: 600},
  {type: 'tokens', x: 800, y: 367, n: 5, size: 26, color: D.vis, fill: D.visSoft, s: 2, d: 800, label: 'multimodal features F<sub>t,ℓ</sub>', hl: [1, 3]},
  // four stages + carry
  {type: 'group', x: 258, y: 88, w: 486, h: 390, s: 3, tag: '× 4 stages'},
  {type: 'arrow', pts: [[964, 136], [964, 58], [184, 58], [184, 136]], color: D.geo, s: 3, d: 330, dashed: true, pulseDur: 2.6},
  {type: 'label', x: 574, y: 20, w: 440, size: 21, color: D.geo, s: 3, d: 460, html: 'carry the state to the next frame'},
  // decoder
  {type: 'arrow', pts: [[964, 380], [1036, 380]], color: D.vis, s: 4},
  {type: 'block', x: 1040, y: 335, w: 270, h: 90, title: 'Feature decoder', sub: 'D<sub>mm</sub>', color: D.vis, fill: '#fff', s: 4, d: 200, act: 4},
  {type: 'arrow', pts: [[1314, 380], [1400, 380]], color: D.vis, s: 4, d: 530},
  {type: 'label', x: 1410, y: 362, w: 340, size: 24, align: 'left', color: D.ink, s: 4, d: 730, html: 'F<sup>mm,pix</sup><sub>t</sub> → SQLR'},
  // equations
  {type: 'label', x: 1190, y: 40, w: 580, size: 26, align: 'left', color: D.ink, s: 0, d: 1000, html: '<i class="tl">F</i> = F + α<sub>ℓ</sub> Attn(F, F<sup>lang</sup>)'},
  {type: 'label', x: 1190, y: 88, w: 580, size: 26, align: 'left', color: D.ink, s: 1, d: 660, html: 'H<sup>ℓ</sup> = W<sub>ℓ</sub>(H<sup>ℓ−1</sup>, <i class="tl">F</i>)'},
  {type: 'label', x: 1190, y: 136, w: 580, size: 26, align: 'left', color: D.ink, s: 2, d: 660, html: 'F<sub>ℓ</sub> = R<sub>ℓ</sub>(<i class="tl">F</i>, H<sup>ℓ−1</sup>)'},
  {type: 'label', x: 1190, y: 184, w: 580, size: 26, align: 'left', color: D.ink, s: 3, d: 660, html: 'H<sub>t</sub> = (1 − γ<sub>t</sub>) H<sub>t−1</sub> + γ<sub>t</sub> LN(H<sup>L</sup>)'},
];
const MMB_CARDS = [
  {title: 'Language in every stage', sub: 'Image tokens attend to the words; a learned α<sub>ℓ</sub> scales the update.'},
  {title: 'Write', sub: 'Language-conditioned tokens update the recurrent state.'},
  {title: 'Read', sub: 'The current view retrieves context gathered from earlier views.'},
  {title: 'Carry forward', sub: 'An adaptive weight γ<sub>t</sub> blends the new state into memory.'},
  {title: 'Decode for SQLR', sub: 'A feature decoder turns the multimodal features into per-pixel features.'},
];

function setupMMB() {
  const host = $('#mmb-dg');
  if (!host) return;
  const dg = buildDiagram(host, {w: 1776, h: 590, items: MMB_ITEMS});
  stepPlayer($('#mmb-cards'), {cards: MMB_CARDS, onStep: (k, prev) => dg.setStep(k, k < prev), toggle: $('#mmb-auto')});
  setupMemoryExample();
}

/** Curtain case: the small cabinet named in the expression is seen first and remembered. */
function setupMemoryExample() {
  const box = $('#mmb-canvas');
  if (!box) return;
  const slider = $('#mmb-slider');
  const counter = $('#mmb-counter');
  const playBtn = $('#mmb-play');
  const cards = $$('#mmb-frames .fcard');
  let sc = null;
  const viewer = new StreamViewer(box, {
    onFrame: (i, s) => {
      if (!sc) return;
      slider.value = s;
      counter.textContent = `frame ${i + 1} / ${sc.meta.T}`;
      cards.forEach((c) => c.classList.toggle('current', +c.dataset.i === i));
    },
  });
  viewer.speed = 2;
  viewer.setHighlights([
    {bit: 0, color: OURS},
    {bit: 4, color: REF},
  ]);
  playBtn.innerHTML = icon('play');
  viewer.onEnd = () => (playBtn.innerHTML = icon('redo'));
  const setPlay = (on) => {
    if (on) viewer.play();
    else viewer.pause();
    playBtn.innerHTML = on ? icon('pause') : icon('play');
  };
  playBtn.addEventListener('click', () => setPlay(!viewer.playing));
  slider.addEventListener('input', () => {
    setPlay(false);
    viewer.setStream(+slider.value);
  });
  cards.forEach((c) =>
    c.addEventListener('click', () => {
      setPlay(false);
      viewer.setStream(+c.dataset.i + 0.999);
    }),
  );
  onVisible(box, async () => {
    sc = await viewer.load('cmp_curtain', {az: 140, el: 38, r: 0.78});
    // look between the remembered cabinet and the curtains
    const mid = sc.bitCentroid[0].clone().lerp(sc.bitCentroid[4], 0.5);
    viewer.homePose = orbitPose(sc, {az: 145, el: 36, r: 0.62, target: mid});
    viewer.setPose(viewer.homePose);
    slider.max = sc.meta.T - 1 + 0.999;
    setPlay(true);
  });
}

/* ================================================================== module 2a: proposals from spatial queries */
const PROP_ITEMS = [
  {type: 'img', x: 20, y: 24, w: 190, h: 137, src: `${FIG1}/rgb/002.jpg`, grid: 10, s: 0},
  {type: 'label', x: 115, y: 168, w: 260, size: 21, s: 0, html: 'image features F<sup>vis</sup> ❄'},
  {type: 'arrow', pts: [[214, 92], [276, 92]], color: D.vis, s: 0, d: 260},
  {type: 'block', x: 280, y: 47, w: 220, h: 90, title: 'Grid pooling', sub: '10 × 10 cells', color: D.vis, fill: D.visSoft, s: 0, d: 330, act: 0},
  {type: 'arrow', pts: [[504, 92], [566, 92]], color: D.query, s: 0, d: 660},
  {type: 'tokens', x: 570, y: 80, n: 8, size: 24, gap: 7, color: D.query, fill: D.querySoft, s: 0, d: 860, label: '100 spatial queries q<sup>ROI</sup>'},
  {type: 'arrow', pts: [[690, 146], [690, 202]], color: D.query, s: 1},
  {type: 'plus', x: 690, y: 220, s: 1, d: 130},
  {type: 'arrow', pts: [[900, 220], [712, 220]], color: D.text, s: 1, d: 260, dashed: true},
  {type: 'label', x: 820, y: 232, w: 210, size: 18, color: D.text, s: 1, d: 400, html: 'inherited from t − 1<br>(3D matching, below)'},
  {type: 'arrow', pts: [[690, 238], [690, 286]], color: D.query, s: 1, d: 500},
  {type: 'block', x: 540, y: 290, w: 300, h: 100, title: 'Object decoder', sub: '× 4 layers · masked attention to image features', color: D.query, fill: D.querySoft, s: 1, d: 630, act: 1},
  {type: 'arrow', pts: [[690, 394], [690, 440]], color: D.query, s: 1, d: 960},
  {type: 'tokens', x: 570, y: 444, n: 8, size: 24, gap: 7, color: D.query, fill: '#fff', s: 1, d: 1160, label: 'object queries q<sup>obj</sup>', hl: [2, 5]},
  {type: 'arrow', pts: [[115, 200], [115, 290]], color: D.vis, s: 2},
  {type: 'block', x: 20, y: 294, w: 200, h: 96, title: 'Pixel decoder', sub: 'text-free · F<sup>obj</sup>', color: D.vis, fill: '#fff', s: 2, d: 130, act: 2},
  {type: 'arrow', pts: [[115, 394], [115, 560], [392, 560]], color: D.vis, s: 2, d: 330},
  {type: 'arrow', pts: [[690, 504], [690, 560], [428, 560]], color: D.query, s: 2, d: 330},
  {type: 'dot', x: 410, y: 560, s: 2, d: 660},
  {type: 'label', x: 410, y: 588, w: 640, size: 22, color: D.ink, s: 2, d: 860, html: 'proposal masks a<sub>t,i</sub> = φ(q<sub>i</sub>)<sup>⊤</sup>F<sup>obj</sup> + objectness o<sub>t,i</sub>'},
];
const PROP_CARDS = [
  {title: 'Spatial queries', sub: 'Image features pooled on a 10 × 10 grid give 100 queries, each with its anchor.'},
  {title: 'Object decoder', sub: 'Four layers; intermediate masks limit where each query looks.'},
  {title: 'Proposals before language', sub: 'Every query predicts an object mask and an objectness score, without the expression.'},
];

function setupProposals() {
  const host = $('#prop-dg');
  if (!host) return;
  const dg = buildDiagram(host, {w: 930, h: 630, items: PROP_ITEMS, minScale: 0.4});
  const qx = new QueryExplorer($('#qx'));
  stepPlayer($('#prop-cards'), {
    cards: PROP_CARDS,
    toggle: $('#prop-auto'),
    onStep: (k, prev) => {
      dg.setStep(k, k < prev);
      qx.fromStep(k);
    },
  });
}

/** Hover any of the 100 spatial queries to see its language-independent proposal. */
class QueryExplorer {
  constructor(root) {
    this.root = root;
    this.t = 2;
    this.mode = 'anchors';
    this.hover = -1;
    this.pinned = false;
    this.user = false;
    this.view = $('.qx-view', root);
    this.rgb = $('.qx-rgb', root);
    this.groups = $('.qx-groups', root);
    this.mask = $('.qx-mask', root);
    this.svg = $('.qx-anchors', root);
    this.info = $('.qx-info', root);
    this.frames = $('.qx-frames', root);
    this.modes = $('.qx-modes', root);
    onVisible(root, () => this.init());
  }
  async init() {
    this.d = await getMethod();
    const {anchors, W, H} = this.d;
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.svg.innerHTML = anchors
      .map(([x, y], i) => `<g class="anc" data-q="${i}"><circle class="hit" cx="${x * W}" cy="${y * H}" r="19"/><circle class="pt" cx="${x * W}" cy="${y * H}" r="5.5"/></g>`)
      .join('');
    this.dots = $$('.anc', this.svg);
    this.dots.forEach((g) => {
      const q = +g.dataset.q;
      g.addEventListener('pointerenter', () => {
        if (this.pinned) return;
        this.user = true;
        this.show(q);
      });
      g.addEventListener('click', () => {
        this.user = true;
        this.pinned = !(this.pinned && this.hover === q);
        this.show(q);
      });
    });
    this.svg.addEventListener('pointerleave', () => {
      if (!this.pinned) this.show(-1);
    });
    this.frames.innerHTML = this.d.frames.map((_, t) => `<button class="chip" data-t="${t}">t = ${t + 1}</button>`).join('');
    $$('.chip', this.frames).forEach((c) =>
      c.addEventListener('click', () => {
        this.user = true;
        this.setFrame(+c.dataset.t);
      }),
    );
    this.modes.innerHTML = `<button class="chip" data-m="anchors">Query anchors</button><button class="chip" data-m="props">All proposals</button>`;
    $$('.chip', this.modes).forEach((c) =>
      c.addEventListener('click', () => {
        this.user = true;
        this.setMode(c.dataset.m);
      }),
    );
    this.setFrame(this.t);
    this.setMode(this.mode);
    // demo hovering until the visitor takes over
    this.auto = setInterval(() => this.autoStep(), 1500);
  }
  fromStep(k) {
    if (!this.d || this.user) {
      this.stepMode = k === 2 ? 'props' : 'anchors';
      return;
    }
    this.setMode(k === 2 ? 'props' : 'anchors');
  }
  showcase() {
    // one query per proposal group, highest objectness first
    const f = this.d.frames[this.t];
    const seen = new Set();
    const qs = [...f.obj.keys()].sort((a, b) => f.obj[b] - f.obj[a]).filter((q) => f.groups[q] >= 0 && !seen.has(f.groups[q]) && seen.add(f.groups[q]));
    return qs.slice(0, 7);
  }
  autoStep() {
    if (this.user || !this.d) {
      clearInterval(this.auto);
      return;
    }
    const list = this.showcase();
    this.ai = ((this.ai ?? -1) + 1) % (list.length + 1);
    this.show(this.ai < list.length ? list[this.ai] : -1);
  }
  setFrame(t) {
    this.t = t;
    this.rgb.src = `${FIG1}/rgb/${pad(t)}.jpg`;
    this.groups.src = `${FIG1}/groups/${pad(t)}.png`;
    const url = `url(${FIG1}/props/${pad(t)}.png)`;
    this.mask.style.webkitMaskImage = url;
    this.mask.style.maskImage = url;
    $$('.chip', this.frames).forEach((c) => c.classList.toggle('active', +c.dataset.t === t));
    const f = this.d.frames[t];
    this.dots.forEach((g) => {
      const q = +g.dataset.q;
      g.style.setProperty('--gc', f.groups[q] >= 0 ? darker(groupColor(f.groups[q])) : '#9aa0a6');
      g.classList.toggle('empty', f.groups[q] < 0);
    });
    this.show(this.pinned ? this.hover : -1);
  }
  setMode(m) {
    this.mode = m;
    this.root.classList.toggle('mode-props', m === 'props');
    $$('.chip', this.modes).forEach((c) => c.classList.toggle('active', c.dataset.m === m));
    this.show(this.hover);
  }
  show(q) {
    this.hover = q;
    const f = this.d.frames[this.t];
    this.dots.forEach((g) => g.classList.toggle('on', +g.dataset.q === q));
    if (q < 0) {
      this.mask.style.opacity = 0;
      this.info.innerHTML =
        this.mode === 'props'
          ? `All 100 proposals of view t = ${this.t + 1}, grouped by overlap (${new Set(f.groups.filter((g) => g >= 0)).size} objects). None of them has read the expression yet.`
          : `<span class="hint">${icon('pointer')} Hover or tap an anchor to see that query's proposal.</span>`;
      return;
    }
    const [r, c] = [Math.floor(q / 10), q % 10];
    this.mask.style.webkitMaskPosition = `${(c / 9) * 100}% ${(r / 9) * 100}%`;
    this.mask.style.maskPosition = `${(c / 9) * 100}% ${(r / 9) * 100}%`;
    const g = f.groups[q];
    this.mask.style.backgroundColor = g >= 0 ? darker(groupColor(g)) : '#9aa0a6';
    this.mask.style.opacity = g >= 0 ? 0.78 : 0;
    const area = (f.area[q] / (184 * 256)) * 100;
    this.info.innerHTML =
      g >= 0
        ? `<b>query ${q}</b> · objectness <b>${f.obj[q].toFixed(2)}</b> · covers ${area.toFixed(1)}% of the view${this.sameGroup(q)}`
        : `<b>query ${q}</b> · no object here (empty proposal, objectness ${f.obj[q].toFixed(2)})`;
  }
  sameGroup(q) {
    const f = this.d.frames[this.t];
    const n = f.groups.filter((g) => g === f.groups[q]).length - 1;
    return n > 0 ? ` · ${n} other ${n === 1 ? 'query covers' : 'queries cover'} the same object` : '';
  }
}

/* ================================================================== module 2b: 3D query inheritance */
const INH_STEPS = [
  {title: 'Lift each query to 3D', sub: 'c<sub>t,i</sub> = median of the reconstructed points around anchor i'},
  {title: 'Same for the incoming view', sub: 'Both views share one 3D coordinate frame.'},
  {title: 'Match to the nearest previous centroid', sub: 'j(i) = argmin<sub>j</sub> ‖c<sub>t,i</sub> − c<sub>t−1,j</sub>‖, accepted if closer than ρ'},
  {title: 'Inherit the object feature', sub: 'q<sup>0</sup><sub>t,i</sub> = q<sup>ROI</sup><sub>t,i</sub> + δ<sub>t,i</sub> ψ<sub>3D</sub>(q<sup>obj</sup><sub>t−1,j(i)</sub>)'},
  {title: 'One chain across the stream', sub: 'The target query links views 1 → 4 (model output).'},
];
const PREV = '#e69100';
const CUR = '#202124';
const CHAIN_COL = '#0a2f6b';
const PLANE = 0.32;

class InheritViewer {
  constructor(el, labels) {
    this.el = el;
    this.labels = labels;
    this.step = 0;
    this.pair = 1; // views (pair, pair + 1), zero-based
    this.renderer = null;
    this.scene3 = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(46, 1, 0.02, 100);
    this.visible = false;
    this.ready = false;
    this.rafId = 0;
    this.tStep = performance.now();
    new ResizeObserver(() => this.resize()).observe(el);
    new IntersectionObserver((e) => {
      const vis = e[0].isIntersecting;
      if (vis === this.visible) return;
      this.visible = vis;
      if (vis) this.kick();
      else if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    }).observe(el);
  }
  kick() {
    if (!this.rafId && this.visible && this.ready && this.renderer) {
      this.rafId = requestAnimationFrame(() => this.loop());
    }
  }
  async init() {
    setBoxLoading(this.el, true, 0.15, 'Loading query scene…');
    const [sc, d] = await Promise.all([
      loadScene('fig1', {onProgress: (p) => setBoxLoading(this.el, true, p, `Loading query scene · ${Math.round(p * 100)}%`)}),
      getMethod(),
    ]);
    this.renderer = new THREE.WebGLRenderer({antialias: true, alpha: true, powerPreference: 'high-performance'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0xffffff, 0);
    this.el.appendChild(this.renderer.domElement);
    this.sc = sc;
    this.d = d;
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.renderer.domElement.addEventListener('pointerdown', () => (this.userMoved = true));
    this.renderer.domElement.addEventListener('wheel', () => (this.userMoved = true), {passive: true});
    this.mat = makeMaterial(sc);
    this.mat.uniforms.uSize.value = 0.014;
    applyHighlights(this.mat, [{bit: 0, color: OURS, amount: 0}]);
    this.points = new THREE.Points(sc.geometry, this.mat);
    this.points.frustumCulled = false;
    this.scene3.add(this.points);
    this.tex = [];
    const loader = new THREE.TextureLoader();
    sc.meta.cams.forEach((_, i) =>
      loader.load(`${sc.base}/rgb/${pad(i)}.jpg`, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        this.tex[i] = t;
      }),
    );
    this.fa = new Frustum(this.scene3, new THREE.Color(PREV));
    this.fb = new Frustum(this.scene3, new THREE.Color(CUR));
    // query centroids of both views
    this.dotGeo = new THREE.BufferGeometry();
    this.dotGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(200 * 3), 3));
    this.dotGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(200 * 3), 3));
    const disc = document.createElement('canvas');
    disc.width = disc.height = 64;
    const g2 = disc.getContext('2d');
    g2.fillStyle = '#fff';
    g2.beginPath();
    g2.arc(32, 32, 29, 0, Math.PI * 2);
    g2.fill();
    this.dotMat = new THREE.PointsMaterial({size: 8, sizeAttenuation: false, vertexColors: true, transparent: true, depthTest: false, map: new THREE.CanvasTexture(disc), alphaTest: 0.5});
    this.dots = new THREE.Points(this.dotGeo, this.dotMat);
    this.dots.renderOrder = 3;
    this.scene3.add(this.dots);
    const lm = (color, width) => {
      const m = new LineMaterial({color, linewidth: width, transparent: true, depthTest: false});
      return m;
    };
    this.matchMat = lm(0x1f6fb8, 2.4);
    this.match = new LineSegments2(new LineSegmentsGeometry(), this.matchMat);
    this.match.renderOrder = 5;
    this.chainMat = lm(new THREE.Color(CHAIN_COL).getHex(), 7);
    this.chain = new LineSegments2(new LineSegmentsGeometry(), this.chainMat);
    this.chain.renderOrder = 6;
    this.match.geometry._maxInstanceCount = Infinity;
    this.chain.geometry._maxInstanceCount = Infinity;
    this.scene3.add(this.match, this.chain);
    this.nodes = [0, 1, 2, 3].map(() => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 12), new THREE.MeshBasicMaterial({color: CHAIN_COL, depthTest: false, transparent: true}));
      m.renderOrder = 7;
      this.scene3.add(m);
      return m;
    });
    this.rhoFill = new THREE.Mesh(new THREE.SphereGeometry(d.rho, 40, 24), new THREE.MeshBasicMaterial({color: OURS, transparent: true, opacity: 0.08, depthWrite: false}));
    this.rhoWire = new THREE.Mesh(new THREE.SphereGeometry(d.rho, 24, 12), new THREE.MeshBasicMaterial({color: OURS, wireframe: true, transparent: true, opacity: 0.22, depthWrite: false}));
    this.packet = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 10), new THREE.MeshBasicMaterial({color: 0xffffff, depthTest: false}));
    this.packet.renderOrder = 8;
    this.scene3.add(this.rhoFill, this.rhoWire, this.packet);
    this.ready = true;
    this.resize();
    this.flyHome(true);
    setBoxLoading(this.el, false);
    this.kick();
  }
  resize() {
    if (!this.renderer) return;
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
    if (this.mat) {
      const dpr = this.renderer.getPixelRatio();
      this.mat.uniforms.uScale.value = h * dpr / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
      this.mat.uniforms.uPixelRatio.value = dpr;
    }
    [this.matchMat, this.chainMat].forEach((m) => m && m.resolution.set(w, h));
  }
  cen(t, q) {
    const c = this.d.frames[t].centroids[q];
    return new THREE.Vector3(c[0], c[1], c[2]);
  }
  /** Camera pose that frames the given points from direction `dir`. */
  frame(pts, dir, margin = 1.12) {
    const box = new THREE.Box3().setFromPoints(pts);
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getBoundingSphere(new THREE.Sphere()).radius;
    const f = (this.camera.fov * Math.PI) / 180;
    const fh = 2 * Math.atan(Math.tan(f / 2) * Math.min(1, this.camera.aspect));
    const dist = (r / Math.sin(fh / 2)) * margin;
    return {pos: c.clone().addScaledVector(dir.clone().normalize(), dist), target: c};
  }
  pose() {
    const [a, b] = [this.pair, this.pair + 1];
    const ch = this.d.chain;
    const nodes = ch.map(([t, q]) => this.cen(t, q));
    const around = (p, r) => [p.clone().addScalar(r), p.clone().addScalar(-r)];
    if (this.step === 3) return this.frame([...around(nodes[a], 0.25), ...around(nodes[b], this.d.rho)], new THREE.Vector3(1.71, 1.25, 0.9), 1.55);
    if (this.step === 4) return this.frame(nodes.flatMap((n) => around(n, 0.22)), new THREE.Vector3(1.71, 1.25, 0.9), 1.7);
    // both frustums and the bulk (10th-90th percentile) of both views' query centroids
    const cs = [...this.d.frames[a].centroids, ...this.d.frames[b].centroids];
    const q = (k, lo) => {
      const v = cs.map((c) => c[k]).sort((x, y) => x - y);
      return v[Math.floor((lo ? 0.1 : 0.9) * (v.length - 1))];
    };
    const pts = [new THREE.Vector3(q(0, 1), q(1, 1), q(2, 1)), new THREE.Vector3(q(0, 0), q(1, 0), q(2, 0))];
    const {img_w: W, img_h: H} = this.sc.meta;
    for (const t of [a, b]) {
      pts.push(this.sc.centers[t]);
      [[0, 0], [W, 0], [0, H], [W, H]].forEach(([u, v]) => pts.push(unproject(this.sc.meta.cams[t], u, v, PLANE)));
    }
    return this.frame(pts, new THREE.Vector3(2.3, 1.63, 1.5), 0.68);
  }
  flyHome(instant = false) {
    const p = this.pose();
    if (instant) {
      this.camera.position.copy(p.pos);
      this.controls.target.copy(p.target);
      this.controls.update();
      this.tween = null;
      return;
    }
    this.tween = {p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: p.pos, t1: p.target, start: performance.now()};
  }
  setStep(k) {
    this.step = k;
    this.tStep = performance.now();
    if (this.sc && !this.userMoved) this.flyHome();
  }
  setPair(p) {
    this.pair = p;
    this.tStep = performance.now();
    if (this.sc) this.flyHome();
  }
  resetView() {
    this.userMoved = false;
    this.flyHome();
  }
  loop() {
    this.rafId = 0;
    if (!this.visible || !this.ready || !this.renderer) return;
    this.rafId = requestAnimationFrame(() => this.loop());
    const now = performance.now();
    const el = (now - this.tStep) / 1000; // seconds since the step started
    const k = this.step;
    const [a, b] = [this.pair, this.pair + 1];
    const ch = this.d.chain;
    const tq = ch[b][1];
    const pq = ch[a][1];
    const fa = this.d.frames[a];
    const fb = this.d.frames[b];
    // points: stream in view a, then view b; the chain step shows views 1-4
    let stream;
    let fmin = a;
    if (k === 0) stream = a - 0.01 + clamp01(el / 1.6);
    else if (k === 4) {
      fmin = 0;
      stream = 3.99;
    } else stream = k === 1 ? b - 0.01 + clamp01(el / 1.6) : b + 0.99;
    const focus = k >= 3 ? clamp01(el / 0.6) : 0;
    this.mat.uniforms.uStream.value = stream;
    this.mat.uniforms.uFmin.value = fmin;
    this.mat.uniforms.uDim.value = k >= 3 ? 0.35 * focus + (k === 4 ? 0.35 : 0) : 0;
    this.mat.uniforms.uEn.value[0] = k >= 3 ? 0.55 * (k === 4 ? 1 : focus) : 0;
    this.mat.uniforms.uTime.value = now / 1000;
    this.sc.geometry.setDrawRange(0, this.sc.meta.offsets[Math.min(this.sc.meta.T, Math.floor(stream) + 1)]);
    // frustums
    const showA = k <= 2;
    const showB = k >= 1 && k <= 2;
    this.fa.update(this.sc, a, this.tex[a], PLANE, showA ? 1 : 0, showA ? 0.95 * (k === 0 ? 1 - 0.7 * clamp01((el - 0.8) / 1.2) : 0.3) : 0);
    this.fb.update(this.sc, b, this.tex[b], PLANE, showB ? 1 : 0, showB ? 0.95 * (k === 1 ? 1 - 0.7 * clamp01((el - 0.8) / 1.2) : 0.3) : 0);
    // anchors fly from the image plane to their 3D centroids
    const {img_w: W, img_h: H} = this.sc.meta;
    const pos = this.dotGeo.getAttribute('position');
    const col = this.dotGeo.getAttribute('color');
    const cPrev = new THREE.Color(PREV);
    const cCur = new THREE.Color(CUR);
    let n = 0;
    const lift = (t, fr, start, color) => {
      this.d.anchors.forEach(([ax, ay], i) => {
        const kk = easeOut((el - start - hash(i + t * 101) * 0.8) / 0.9);
        const p0 = unproject(this.sc.meta.cams[t], ax * (W - 1), ay * (H - 1), PLANE);
        const c = fr.centroids[i];
        const p = start < 0 ? new THREE.Vector3(c[0], c[1], c[2]) : p0.lerp(new THREE.Vector3(c[0], c[1], c[2]), kk);
        pos.setXYZ(n, p.x, p.y, p.z);
        col.setXYZ(n, color.r, color.g, color.b);
        n++;
      });
    };
    if (k <= 3) {
      lift(a, fa, k === 0 ? 0.2 : -1, cPrev);
      if (k >= 1) lift(b, fb, k === 1 ? 0.2 : -1, cCur);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.dotGeo.setDrawRange(0, n);
    this.dotMat.opacity = k === 3 ? 1 - 0.85 * focus : k === 2 ? 0.75 : 1;
    this.dots.visible = n > 0;
    // matches (grey) from view b to its nearest centroid in view a
    const lp = [];
    if (k === 2 || k === 3) {
      fb.centroids.forEach((c, i) => {
        if (!fb.accept[i] || i === tq) return;
        const kk = k === 2 ? clamp01((el - 0.2 - hash(i) * 1.2) / 0.7) : 1;
        if (kk <= 0) return;
        const p1 = new THREE.Vector3(...c);
        const p0 = this.cen(a, fb.match[i]);
        const e = p1.clone().lerp(p0, kk);
        lp.push(p1.x, p1.y, p1.z, e.x, e.y, e.z);
      });
    }
    this.match.visible = lp.length > 0;
    if (lp.length) this.match.geometry.setPositions(lp);
    this.matchMat.opacity = k === 3 ? 0.9 * (1 - focus) : 0.9;
    // target chain
    const nodes = ch.map(([t, q]) => this.cen(t, q));
    const cp = [];
    const seg = (i, j, kk) => {
      if (kk <= 0) return;
      const e = nodes[i].clone().lerp(nodes[j], kk);
      cp.push(nodes[i].x, nodes[i].y, nodes[i].z, e.x, e.y, e.z);
    };
    if (k === 3) seg(a, b, clamp01((el - 0.2) / 0.6));
    if (k === 4) {
      seg(0, 1, clamp01(el / 0.6));
      seg(1, 2, clamp01((el - 0.4) / 0.6));
      seg(2, 3, clamp01((el - 0.8) / 0.6));
    }
    this.chain.visible = cp.length > 0;
    if (cp.length) this.chain.geometry.setPositions(cp);
    this.nodes.forEach((m, i) => {
      const on = k === 3 ? i === a || i === b : k === 4 ? clamp01((el - i * 0.4) / 0.4) : 0;
      m.visible = on > 0;
      m.position.copy(nodes[i]);
      m.scale.setScalar(Math.max(0.01, +on));
    });
    const rk = k === 3 ? easeOut(el / 0.6) : 0;
    [this.rhoFill, this.rhoWire].forEach((m) => {
      m.visible = rk > 0;
      m.position.copy(nodes[b]);
      m.scale.setScalar(Math.max(0.01, rk));
    });
    this.packet.visible = k === 3 && el > 0.8;
    if (this.packet.visible) {
      const pk = ((el - 0.8) % 1.3) / 1.3;
      this.packet.position.copy(nodes[a]).lerp(nodes[b], pk < 0.5 ? 4 * pk * pk * pk : 1 - Math.pow(-2 * pk + 2, 3) / 2);
    }
    // camera
    if (this.tween) {
      const tw = this.tween;
      const kk = clamp01((now - tw.start) / 1300);
      const e = kk < 0.5 ? 4 * kk * kk * kk : 1 - Math.pow(-2 * kk + 2, 3) / 2;
      this.camera.position.lerpVectors(tw.p0, tw.p1, e);
      this.controls.target.lerpVectors(tw.t0, tw.t1, e);
      if (kk >= 1) this.tween = null;
    }
    this.controls.update();
    this.renderer.render(this.scene3, this.camera);
    // labels
    const L = this.labels;
    const place = (el_, p, show, dx = 0, dy = 0) => {
      const s = p.clone().project(this.camera);
      el_.style.opacity = show && s.z < 1 ? 1 : 0;
      el_.style.transform = `translate(${((s.x + 1) / 2) * this.el.clientWidth + dx}px, ${((1 - s.y) / 2) * this.el.clientHeight + dy}px)`;
    };
    place(L.a, unproject(this.sc.meta.cams[a], 0, 0, PLANE), showA, -8, -30);
    place(L.b, unproject(this.sc.meta.cams[b], 0, 0, PLANE), showB, -8, -30);
    place(L.q, nodes[b], k === 3 && el > 0.4, 18, -48);
    place(L.p, nodes[a], k === 3 && el > 0.5, -90, 14);
    L.a.innerHTML = `view ${a + 1}`;
    L.b.innerHTML = `view ${b + 1}`;
    L.q.innerHTML = `query ${tq} · view ${b + 1}<br><small>ball of radius ρ = ${this.d.rho} m</small>`;
    L.p.innerHTML = `query ${pq} · view ${a + 1}`;
    const scr = nodes.map((n) => n.clone().project(this.camera));
    const mx = scr.reduce((acc, p) => acc + p.x, 0) / 4;
    const my = scr.reduce((acc, p) => acc + p.y, 0) / 4;
    const angs = scr.map((p, i) => {
      const dx = (p.x - mx) * this.camera.aspect;
      const dy = -(p.y - my);
      return Math.hypot(dx, dy) < 0.02 ? (i * Math.PI) / 2 : Math.atan2(dy, dx);
    });
    // keep at least ~75 degrees between neighbouring labels
    const order = angs.map((a, i) => [a, i]).sort((x, y) => x[0] - y[0]);
    for (let j = 1; j < order.length; j++) if (order[j][0] - order[j - 1][0] < 1.3) order[j][0] = order[j - 1][0] + 1.3;
    order.forEach(([a, i]) => (angs[i] = a));
    L.chain.forEach((l, i) => place(l, nodes[i], k === 4 && el > i * 0.4 + 0.3, Math.cos(angs[i]) * 52 - 24, Math.sin(angs[i]) * 40 - 10));
    // readout
    if (this.readout && (this.lastK !== k || this.lastPair !== this.pair)) {
      this.lastK = k;
      this.lastPair = this.pair;
      const na = fb.accept.filter(Boolean).length;
      this.readout.innerHTML = [
        `100 queries of view ${a + 1} lifted to 3D centroids.`,
        `100 queries of view ${b + 1}, in the same 3D frame.`,
        `${na} of 100 queries in view ${b + 1} find a previous centroid within ρ = ${this.d.rho} m and inherit it.`,
        `Target query ${tq} (view ${b + 1}) ← query ${pq} (view ${a + 1}): ${(fb.dist[tq] * 100).toFixed(0)} cm apart, accepted.`,
        `Target chain: query ${ch.map((c) => c[1]).join(' → ')} over views 1–4, all on the armchair.`,
      ][k];
    }
  }
}

function setupInherit() {
  const box = $('#inh-canvas');
  if (!box) return;
  const labels = {a: $('#inh-la'), b: $('#inh-lb'), q: $('#inh-lq'), p: $('#inh-lp'), chain: $$('.inh-lc')};
  const v = new InheritViewer(box, labels);
  v.readout = $('#inh-readout');
  const pairs = $('#inh-pairs');
  pairs.innerHTML = [0, 1, 2].map((p) => `<button class="chip" data-p="${p}">views ${p + 1} → ${p + 2}</button>`).join('');
  const markPair = () => $$('.chip', pairs).forEach((c) => c.classList.toggle('active', +c.dataset.p === v.pair));
  $$('.chip', pairs).forEach((c) =>
    c.addEventListener('click', () => {
      v.setPair(+c.dataset.p);
      markPair();
    }),
  );
  markPair();
  const inhReset = $('#inh-reset');
  inhReset.innerHTML = icon('expand');
  inhReset.addEventListener('click', () => v.resetView());
  onVisible(box, async () => {
    await v.init();
    stepPlayer($('#inh-steps'), {cards: INH_STEPS, vertical: true, toggle: $('#inh-auto'), interval: 4600, hold: 6500, onStep: (k) => v.setStep(k)});
  });
}

/* ================================================================== module 2c: language-guided refinement */
const REF_ITEMS = [
  {type: 'tokens', x: 0, y: 148, n: 5, size: 24, gap: 7, color: D.query, fill: D.querySoft, s: 0},
  {type: 'nulltok', x: 165, y: 148, s: 0, d: 330},
  {type: 'label', x: 95, y: 182, w: 240, size: 20, s: 0, d: 200, html: 'candidates (from q<sup>obj</sup>)<br>+ a NULL query'},
  {type: 'arrow', pts: [[196, 160], [256, 160]], color: D.query, s: 1},
  {type: 'tokens', x: 288, y: 24, n: 6, size: 20, gap: 6, color: D.text, fill: D.textSoft, s: 1, labelBelow: false, label: 'words', hl: [3, 4]},
  {type: 'arrow', pts: [[364, 50], [364, 106]], color: D.text, s: 1, d: 200},
  {type: 'block', x: 260, y: 110, w: 240, h: 100, title: 'Text attention', color: D.text, fill: D.textSoft, s: 1, d: 130, act: 1},
  {type: 'arrow', pts: [[504, 160], [546, 160]], color: D.query, s: 2},
  {type: 'block', x: 550, y: 110, w: 290, h: 100, title: 'Mask-guided attention', sub: 'to MMB features · bias log m̄<sub>i</sub>', color: D.vis, fill: D.visSoft, s: 2, d: 130, act: 2},
  {type: 'tokens', x: 612, y: 282, n: 6, size: 20, gap: 6, color: D.vis, fill: D.visSoft, s: 2, d: 200, label: 'MMB features'},
  {type: 'arrow', pts: [[695, 278], [695, 214]], color: D.vis, s: 2, d: 330},
  {type: 'arrow', pts: [[844, 160], [886, 160]], color: D.query, s: 3},
  {type: 'block', x: 890, y: 110, w: 250, h: 100, title: 'Query self-attention', sub: 'candidates ↔ NULL', color: D.query, fill: D.querySoft, s: 3, d: 130, act: 3},
  {type: 'group', x: 246, y: 92, w: 908, h: 136, s: 3, d: 400, tag: '× 4'},
  {type: 'arrow', pts: [[1144, 160], [1170, 160], [1170, 80], [1196, 80]], color: D.query, s: 4},
  {type: 'arrow', pts: [[1144, 160], [1170, 160], [1170, 230], [1196, 230]], color: D.query, s: 4},
  {type: 'block', x: 1200, y: 42, w: 240, h: 76, title: 'Relevance head', sub: 's<sub>i</sub>, s<sub>∅</sub>', color: D.query, fill: '#fff', s: 4, d: 130, size: 22, act: 4},
  {type: 'block', x: 1200, y: 192, w: 240, h: 76, title: 'Mask head', sub: 'on fused pixel features', color: D.query, fill: '#fff', s: 4, d: 130, size: 22},
  {type: 'label', x: 1480, y: 40, w: 320, size: 24, align: 'left', color: D.ink, s: 4, d: 530, html: 'p<sub>t</sub> = σ(log mean<sub>i</sub> e<sup>s<sub>i</sub></sup> − s<sub>∅</sub>)'},
  {type: 'label', x: 1480, y: 100, w: 320, size: 21, align: 'left', color: OURS, s: 4, d: 800, html: 'p<sub>t</sub> ≥ 0.5 → top query\'s mask'},
  {type: 'label', x: 1480, y: 140, w: 320, size: 21, align: 'left', color: D.dim, s: 4, d: 1000, html: 'p<sub>t</sub> &lt; 0.5 → empty mask'},
];
const REF_CARDS = [
  {title: 'Candidates + NULL', sub: 'Object queries become candidates; a learned NULL query stands for “target absent”.'},
  {title: 'Read the expression', sub: 'Every candidate attends to the words.'},
  {title: 'Look inside its proposal', sub: 'Attention to MMB features is biased toward each proposal; NULL sees the whole view.'},
  {title: 'Compare with NULL', sub: 'Candidates and the NULL query attend to each other, four layers in total.'},
  {title: 'Pick the referent — or none', sub: 'Candidate evidence vs. NULL gives visibility p<sub>t</sub>; the top query supplies the mask.'},
];

function setupRefine() {
  const host = $('#ref-dg');
  if (!host) return;
  const dg = buildDiagram(host, {w: 1800, h: 330, items: REF_ITEMS});
  stepPlayer($('#ref-cards'), {cards: REF_CARDS, onStep: (k, prev) => dg.setStep(k, k < prev), toggle: $('#ref-auto')});
  setupRefineExample();
}

function setupRefineExample() {
  const root = $('#rx');
  if (!root) return;
  const img = $('.rx-rgb', root);
  const topk = $('.rx-topk', root);
  const mask = $('.rx-mask', root);
  const nul = $('.rx-null', root);
  const cap = $('.rx-cap', root);
  const bars = $('.rx-bars', root);
  const verdict = $('.rx-verdict', root);
  const strip = $('.rx-strip', root);
  let d = null;
  let t = 2;
  let auto = true;
  let phase = null;
  const T = 8;
  const render = (tt, stage) => {
    t = tt;
    const f = d.frames[t];
    const vis = f.presence >= 0.5;
    img.src = `${FIG1}/rgb/${pad(t)}.jpg`;
    topk.src = `${FIG1}/topk/${pad(t)}.png`;
    const url = `url(${FIG1}/mask/0/${pad(t)}.png)`;
    mask.style.webkitMaskImage = url;
    mask.style.maskImage = url;
    const refined = stage === 'final';
    topk.style.opacity = refined ? 0 : 1;
    mask.style.opacity = refined && vis ? 1 : 0;
    nul.classList.toggle('show', refined && !vis);
    cap.innerHTML = `t = ${t + 1} · ${refined ? (vis ? 'refined mask of the top query' : 'target not visible — empty mask') : 'top-5 candidates (union of their proposals)'}`;
    // relevance bars: top-5 candidates and NULL
    const order = [...f.score.keys()].sort((a, b) => f.score[b] - f.score[a]).slice(0, 5);
    const rows = [...order.map((q) => ({label: `query ${q}`, v: f.score[q], isNull: false})), {label: '∅ NULL', v: f.null.score, isNull: true}];
    const lo = Math.min(...rows.map((r) => r.v)) - 0.8;
    const hi = Math.max(...rows.map((r) => r.v));
    const win = vis ? 0 : rows.length - 1;
    bars.innerHTML = rows
      .map(
        (r, i) => `<div class="rb ${r.isNull ? 'null' : ''} ${i === win ? 'win' : ''}"><span class="lb">${r.label}</span><span class="tr"><i style="--w:${((r.v - lo) / (hi - lo)) * 100}%;--i:${i}"></i></span><span class="v">${r.v.toFixed(2)}</span></div>`,
      )
      .join('');
    requestAnimationFrame(() => bars.classList.add('grow'));
    bars.classList.remove('grow');
    verdict.innerHTML = `p<sub>t</sub> = ${f.presence.toFixed(2)} → ${vis ? '<b class="c-ours">output the mask</b>' : '<b>empty mask</b>'}`;
    verdict.classList.toggle('show', refined);
    $$('.pt', strip).forEach((b, i) => b.classList.toggle('active', i === t));
  };
  const play = () => {
    clearTimeout(phase);
    if (!auto) return;
    render(t, 'topk');
    phase = setTimeout(() => {
      render(t, 'final');
      phase = setTimeout(() => {
        t = (t + 1) % T;
        play();
      }, 2200);
    }, 1400);
  };
  onVisible(root, async () => {
    d = await getMethod();
    strip.innerHTML =
      `<div class="thr"><span>0.5</span></div>` +
      d.frames
        .map((f, i) => `<button class="pt ${f.presence >= 0.5 ? 'vis' : ''}" data-t="${i}"><span class="bar" style="--h:${f.presence}"></span><span class="val">${f.presence.toFixed(2)}</span><span class="tt">t=${i + 1}</span></button>`)
        .join('');
    $$('.pt', strip).forEach((b) =>
      b.addEventListener('click', () => {
        auto = false;
        clearTimeout(phase);
        render(+b.dataset.t, 'topk');
        phase = setTimeout(() => render(+b.dataset.t, 'final'), 900);
      }),
    );
    new IntersectionObserver((es) => {
      if (es[0].isIntersecting) play();
      else clearTimeout(phase);
    }, {threshold: 0.3}).observe(root);
  });
}

export function setupMethod() {
  setupArch();
  setupMMB();
  setupProposals();
  setupInherit();
  setupRefine();
}
