// Task illustration and "More results": native viewers and charts built from Ground3R's streaming outputs.
import {stepPlayer} from './diagram.js?v=20261211';
import {icon} from './icons.js?v=20261211';
import {GalleryViewer, loadMeta, loadScene, pad, StreamViewer, THREE} from './viewer.js?v=20261211';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const OURS = '#0071e3';
const REF = '#d98200';
const EXPR_COLORS = ['#0071e3', '#d98200', '#8e44ad', '#d64541', '#00a573', '#c2185b', '#16a085', '#5d6d7e'];
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const emph = (text, label, color) => {
  const i = text.toLowerCase().indexOf(label.toLowerCase());
  if (i < 0) return esc(text);
  return `${esc(text.slice(0, i))}<b style="color:${color}">${esc(text.slice(i, i + label.length))}</b>${esc(text.slice(i + label.length))}`;
};
const onVisible = (el, fn, margin = '300px') => {
  const io = new IntersectionObserver((es) => {
    if (es[0].isIntersecting) {
      io.disconnect();
      fn();
    }
  }, {rootMargin: margin});
  io.observe(el);
};
const bindPlayer = (viewer, {play, slider, counter, T}) => {
  const set = (on) => {
    if (on) viewer.play();
    else viewer.pause();
    play.innerHTML = on ? icon('pause') : icon('play');
  };
  play.innerHTML = icon('play');
  viewer.onEnd = () => (play.innerHTML = icon('redo'));
  play.addEventListener('click', () => set(!viewer.playing));
  slider.addEventListener('input', () => {
    set(false);
    viewer.setStream ? viewer.setStream(+slider.value) : viewer.setProgress(+slider.value);
  });
  return set;
};

/* ================================================================== task: look-alikes and a target that leaves the view */
const CH_CARDS = [
  {title: 'Look-alike objects', sub: 'Two blue couches and four blue armchairs share the room (markers: ScanNet labels).'},
  {title: 'Only one fits the words', sub: 'The couch between two round tables, next to the right wall.'},
  {title: 'It leaves the view — and returns', sub: 'Camera path: <b class="c-ours">target in view</b> · <span class="muted">out of view</span>. Earlier context must be remembered.'},
];

function setupChallenge() {
  const box = $('#ch-canvas');
  if (!box) return;
  const marks = $('#ch-marks');
  const status = $('#ch-status');
  let sc = null;
  let step = -1;
  let pts = [];
  const viewer = new StreamViewer(box, {
    gizmo: false,
    onFrame: (i) => {
      if (!sc || step !== 2) return;
      const vis = sc.meta.exprs[0].gt[i];
      status.innerHTML = `frame ${i + 1} / ${sc.meta.T} · ${vis ? '<b class="c-ours">target in view</b>' : 'target out of view'}`;
    },
  });
  viewer.speed = 5;
  viewer.onRender = (v) => {
    marks.querySelectorAll('.mk').forEach((m, j) => {
      const p = v.project(pts[j]);
      m.style.transform = `translate(${p.x}px, ${p.y}px)`;
    });
  };
  const setStep = (k) => {
    step = k;
    if (!sc) return;
    const T = sc.meta.T;
    marks.classList.toggle('show', k < 2);
    marks.classList.toggle('lock', k >= 1);
    viewer.gizmo.visible = k === 2;
    if (k < 2) {
      viewer.pause();
      viewer.setStream(T - 1 + 0.999);
      viewer.dim = 0.25;
      viewer.setHighlights(
        k === 0
          ? [
              {bit: 1, color: REF},
              {bit: 2, color: REF},
            ]
          : [
              {bit: 2, color: OURS},
              {bit: 1, color: REF, amount: 0.45},
            ],
      );
      status.innerHTML = k === 0 ? 'Which blue couch?' : '<b class="c-ours">✓</b> the referred couch';
    } else {
      viewer.dim = 0.15;
      viewer.setHighlights([{bit: 0, color: OURS}]);
      viewer.setStream(0);
      viewer.play();
    }
  };
  onVisible(box, async () => {
    sc = await viewer.load('lounge', {az: 80, el: 58, r: 0.95});
    const up = new THREE.Vector3(0, 0.5, 0);
    pts = [...sc.meta.extra['1'], ...sc.meta.extra['2']].map((c) => new THREE.Vector3(...c).add(up));
    marks.innerHTML = pts.map((_, j) => `<div class="mk ${j === pts.length - 1 ? 'target' : ''}"><span></span></div>`).join('');
    viewer.trailColors = sc.meta.exprs[0].gt.map((v) => new THREE.Color(v ? OURS : '#b9bdc3'));
    stepPlayer($('#ch-cards'), {cards: CH_CARDS, toggle: $('#ch-auto'), interval: 4200, hold: 10500, onStep: setStep});
  });
}

/* ================================================================== more results: many expressions in one stream */
const MULTI_ROOMS = [
  {name: 'bedroom', label: 'Bedroom'},
  {name: 'bathroom', label: 'Bathroom'},
  {name: 'hotel', label: 'Hotel room'},
  {name: 'classroom', label: 'Classroom'},
  {name: 'kitchen', label: 'Kitchen'},
  {name: 'office', label: 'Meeting room'},
];

function setupMulti() {
  const box = $('#multi-canvas');
  if (!box) return;
  const tags = $('#multi-tags');
  const legend = $('#multi-legend');
  const text = $('#multi-text');
  const slider = $('#multi-slider');
  const counter = $('#multi-counter');
  let sc = null;
  let on = [];
  let seen = [];
  let focus = 0;
  const viewer = new StreamViewer(box, {
    gizmo: true,
    onFrame: (i, s) => {
      if (!sc) return;
      slider.value = s;
      counter.textContent = `frame ${i + 1} / ${sc.meta.T}`;
      seen = sc.meta.exprs.map((e) => e.visible.slice(0, i + 1).some(Boolean));
    },
  });
  viewer.speed = 4;
  const setPlay = bindPlayer(viewer, {play: $('#multi-play'), slider});
  viewer.onRender = (v) => {
    if (!sc) return;
    // place labels above their targets; lift a label while it would overlap one already placed
    const placed = [];
    $$('.ptag', tags).forEach((t, k) => {
      const c = sc.bitCentroid[k];
      if (!c) return;
      const p = v.project(c.clone().add(new THREE.Vector3(0, 0.35, 0)));
      const show = on[k] && seen[k] && p.front;
      t.style.transform = `translate(${p.x}px, ${p.y}px)`;
      t.style.opacity = show ? 1 : 0;
      if (!show) return;
      const w = (t.firstChild.offsetWidth || 60) + 8;
      let lift = 0;
      while (placed.some((q) => Math.abs(q.x - p.x) < (q.w + w) / 2 && Math.abs(q.y - q.lift - (p.y - lift)) < 26) && lift < 200) lift += 26;
      placed.push({x: p.x, y: p.y, w, lift});
      t.style.setProperty('--lift', `${lift}px`);
    });
  };
  const apply = () => {
    viewer.setHighlights(sc.meta.exprs.map((_, k) => ({bit: k, color: EXPR_COLORS[k], amount: on[k] ? 1 : 0})));
    $$('.lg-item', legend).forEach((b, k) => {
      b.classList.toggle('off', !on[k]);
      b.classList.toggle('focus', k === focus);
    });
    const e = sc.meta.exprs[focus];
    text.innerHTML = `<span class="muted">${focus + 1} / ${sc.meta.exprs.length}</span> “${emph(e.text, e.label, EXPR_COLORS[focus])}”`;
  };
  const select = async (name) => {
    $$('#multi-rooms .chip').forEach((c) => c.classList.toggle('active', c.dataset.name === name));
    viewer.pause();
    sc = await viewer.load(name, {az: 200, el: 55, r: 0.95});
    slider.max = sc.meta.T - 1 + 0.999;
    on = sc.meta.exprs.map(() => true);
    focus = 0;
    legend.innerHTML = sc.meta.exprs
      .map((e, k) => `<button class="lg-item" data-k="${k}" style="--c:${EXPR_COLORS[k]}"><i></i>${e.label}</button>`)
      .join('');
    tags.innerHTML = sc.meta.exprs.map((e, k) => `<div class="ptag" style="--c:${EXPR_COLORS[k]}"><span>${e.label}</span></div>`).join('');
    $$('.lg-item', legend).forEach((b) =>
      b.addEventListener('click', () => {
        const k = +b.dataset.k;
        if (focus !== k) {
          focus = k;
          on[k] = true;
        } else on[k] = !on[k];
        apply();
      }),
    );
    apply();
    viewer.setStream(0);
    setPlay(true);
  };
  $('#multi-rooms').innerHTML = MULTI_ROOMS.map((r) => `<button class="chip" data-name="${r.name}">${r.label}</button>`).join('');
  $$('#multi-rooms .chip').forEach((c) => c.addEventListener('click', () => select(c.dataset.name)));
  $('#multi-all').addEventListener('click', () => {
    if (!sc) return;
    on = on.map(() => true);
    apply();
  });
  onVisible(box, () => select('bedroom'));
}

/* ================================================================== more results: target visibility over time */
const VIS_CASES = [
  {name: 'dorm', k: 0, label: 'Dorm · dark bed'},
  {name: 'bathroom', k: 1, label: 'Bathroom · trash can'},
  {name: 'kitchen', k: 2, label: 'Kitchen · cabinets'},
  {name: 'hotel', k: 2, label: 'Hotel · tv'},
  {name: 'classroom', k: 2, label: 'Classroom · tv'},
];

function setupVisibility() {
  const root = $('#vis');
  if (!root) return;
  const svg = $('.vc-plot svg', root);
  const img = $('.vc-rgb img', root);
  const mask = $('.vc-rgb .mask', root);
  const nul = $('.vc-rgb .null', root);
  const status = $('.vc-status', root);
  const text = $('.vc-text', root);
  const sum = $('.vc-sum', root);
  const W = 820;
  const H = 250;
  const M = {l: 44, r: 16, t: 16, b: 34};
  let meta = null;
  let e = null;
  let cur = 0;
  let user = false;
  let timer = null;
  let visible = false;
  let color = OURS;
  const x = (i) => M.l + ((W - M.l - M.r) * (i + 0.5)) / meta.T;
  const y = (p) => M.t + (H - M.t - M.b) * (1 - p);
  const draw = () => {
    const T = meta.T;
    const bw = (W - M.l - M.r) / T;
    let bands = '';
    for (let i = 0; i < T; i++) if (e.gt[i]) bands += `<rect x="${x(i) - bw / 2}" y="${M.t}" width="${bw + 0.5}" height="${H - M.t - M.b}" class="band"/>`;
    const line = e.p.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
    const dots = e.p.map((p, i) => `<circle class="pd ${p >= 0.5 ? 'on' : ''}" cx="${x(i)}" cy="${y(p)}" r="4.2"/>`).join('');
    const ticks = Array.from({length: T}, (_, i) => i)
      .filter((i) => i === 0 || (i + 1) % 5 === 0)
      .map((i) => `<text x="${x(i)}" y="${H - 12}" class="tk" text-anchor="middle">${i + 1}</text>`)
      .join('');
    const hits = Array.from({length: T}, (_, i) => `<rect class="hit" data-i="${i}" x="${x(i) - bw / 2}" y="0" width="${bw}" height="${H}"/>`).join('');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.setProperty('--c', color);
    svg.innerHTML = `${bands}
      <line x1="${M.l}" x2="${W - M.r}" y1="${y(0.5)}" y2="${y(0.5)}" class="thr"/>
      <text x="${M.l - 8}" y="${y(0.5) + 4}" class="tk" text-anchor="end">0.5</text>
      <text x="${M.l - 8}" y="${y(1) + 4}" class="tk" text-anchor="end">1</text>
      <text x="${M.l - 8}" y="${y(0) + 4}" class="tk" text-anchor="end">0</text>
      <path d="${line}" class="pl"/>${dots}${ticks}
      <line class="cur" x1="0" x2="0" y1="${M.t - 6}" y2="${H - M.b}"/>
      <text x="${M.l - 8}" y="${H - 12}" class="tk" text-anchor="end">frame</text>
      ${hits}`;
    $$('.hit', svg).forEach((h) => {
      h.addEventListener('pointerenter', () => {
        user = true;
        show(+h.dataset.i);
      });
      h.addEventListener('click', () => {
        user = true;
        show(+h.dataset.i);
      });
    });
    const ok = e.p.filter((p, i) => (p >= 0.5) === !!e.gt[i]).length;
    sum.innerHTML = `Visibility decided correctly in <b>${ok} / ${T}</b> frames · shaded: target in view (ground truth)`;
  };
  const show = (i) => {
    cur = i;
    const base = `static/data/${meta.name}`;
    img.src = `${base}/rgb/${pad(i)}.jpg`;
    const out = e.p[i] >= 0.5;
    if (out) {
      const url = `url(${base}/mask/${e.k}/${pad(i)}.png)`;
      mask.style.webkitMaskImage = url;
      mask.style.maskImage = url;
    }
    mask.style.backgroundColor = color;
    mask.style.visibility = out ? 'visible' : 'hidden';
    nul.classList.toggle('show', !out);
    const c = $('.cur', svg);
    c.setAttribute('x1', x(i));
    c.setAttribute('x2', x(i));
    status.innerHTML = `frame ${i + 1} · p<sub>t</sub> = ${e.p[i].toFixed(2)} → ${out ? `<b style="color:${color}">mask</b>` : '<b>empty mask</b>'}${e.gt[i] ? '' : ' <span class="muted">(target not in view)</span>'}`;
  };
  const tick = () => {
    clearTimeout(timer);
    if (user || !visible || !meta) return;
    show((cur + 1) % meta.T);
    timer = setTimeout(tick, cur === meta.T - 1 ? 2000 : 320);
  };
  const select = async (j) => {
    const c = VIS_CASES[j];
    $$('.vc-cases .chip', root).forEach((b, i) => b.classList.toggle('active', i === j));
    meta = await loadMeta(c.name);
    color = EXPR_COLORS[c.k];
    e = {...meta.exprs[c.k], k: c.k};
    text.innerHTML = `“${emph(e.text, e.label, color)}”`;
    draw();
    show(0);
    tick();
  };
  $('.vc-cases', root).innerHTML = VIS_CASES.map((c, i) => `<button class="chip" data-i="${i}">${c.label}</button>`).join('');
  $$('.vc-cases .chip', root).forEach((b) =>
    b.addEventListener('click', () => {
      user = false;
      select(+b.dataset.i);
    }),
  );
  svg.addEventListener('pointerleave', () => {
    user = false;
    tick();
  });
  new IntersectionObserver((es) => {
    visible = es[0].isIntersecting;
    if (visible) tick();
  }, {threshold: 0.3}).observe(root);
  onVisible(root, () => select(0));
}

/* ================================================================== more results: synchronized gallery */
const TILES = [
  {name: 'g_living', view: {az: 210, el: 60, r: 1.0}},
  {name: 'g_meeting', view: {az: 40, el: 55, r: 0.95}},
  {name: 'g_copier', view: {az: 280, el: 55, r: 1.0}},
  {name: 'g_lounge', view: {az: 210, el: 60, r: 1.05}},
  {name: 'g_hotel', view: {az: 140, el: 55, r: 0.95}},
  {name: 'g_bedroom', view: {az: 150, el: 55, r: 1.0}},
];

function setupGallery() {
  const root = $('#gallery');
  if (!root) return;
  const slider = $('#gal-slider');
  root.innerHTML = TILES.map(
    (t) => `<div class="g-tile" data-name="${t.name}">
      <div class="g-text"></div>
      <div class="g-inset"><img alt=""><div class="mask"></div></div>
    </div>`,
  ).join('');
  const els = $$('.g-tile', root);
  const tiles = TILES.map((t, i) => ({...t, el: els[i], bit: 0, color: OURS}));
  const viewer = new GalleryViewer(root, tiles, {onFrame: (k) => (slider.value = k)});
  const setPlay = bindPlayer(viewer, {play: $('#gal-play'), slider});
  onVisible(root, async () => {
    const metas = await Promise.all(tiles.map((t) => loadScene(t.name)));
    metas.forEach((sc, i) => {
      const t = tiles[i];
      const e = sc.meta.exprs[0];
      const txt = e.text.length > 110 ? `${e.text.slice(0, e.text.lastIndexOf(' ', 108))}…` : e.text;
      $('.g-text', t.el).innerHTML = `<span class="room">${sc.meta.room}</span> “${emph(txt, e.label, OURS)}”`;
      const img = $('.g-inset img', t.el);
      const mask = $('.g-inset .mask', t.el);
      t.onFrame = (f) => {
        img.src = `${sc.base}/rgb/${pad(f)}.jpg`;
        const on = e.visible[f];
        mask.style.visibility = on ? 'visible' : 'hidden';
        if (on) {
          const url = `url(${sc.base}/mask/0/${pad(f)}.png)`;
          mask.style.webkitMaskImage = url;
          mask.style.maskImage = url;
        }
      };
    });
    await viewer.load();
    setPlay(true);
  });
}

export function setupMore() {
  setupChallenge();
  setupMulti();
  setupVisibility();
  setupGallery();
}
