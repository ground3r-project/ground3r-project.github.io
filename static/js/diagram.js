import {icon} from './icons.js?v=20261211';

// Step-by-step architecture diagrams: web versions of the promo video's diagram components
// (Block, Arrow, Tokens, Plus, Label, Group, Cards), drawn as SVG + HTML and revealed per step.

// Paper-figure colours
export const D = {
  text: '#2f8f7f',
  textSoft: '#dff1ec',
  vis: '#d9774e',
  visSoft: '#fbe9e0',
  geo: '#5c7c99',
  geoSoft: '#e4ebf2',
  query: '#3c4043',
  querySoft: '#eceef1',
  null: '#9aa0a6',
  hl: '#0071e3',
  ink: '#202124',
  dim: '#5f6368',
};

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const div = (cls, style = {}, html = '') => {
  const e = document.createElement('div');
  e.className = cls;
  Object.assign(e.style, style);
  e.innerHTML = html;
  return e;
};

function arrowPath(pts) {
  return pts.map((p, i) => `${i ? 'L' : 'M'} ${p[0]} ${p[1]}`).join(' ');
}

/**
 * Build a diagram inside `host`. Items are authored in design units (w x h) and scaled to fit.
 * Every item has `s` (the step at which it appears), optional `d` (extra delay in ms) and `act` (steps where it is highlighted).
 */
export function buildDiagram(host, {w: w0, h: h0, items, minScale = 0.55, pad = [24, 24]}) {
  host.classList.add('dg');
  // an inner margin keeps labels that hang over the design box visible
  const w = w0 + 2 * pad[0];
  const h = h0 + 2 * pad[1];
  const outer = div('dg-stage', {width: `${w}px`, height: `${h}px`});
  const stage = div('dg-inner', {left: `${pad[0]}px`, top: `${pad[1]}px`, width: `${w0}px`, height: `${h0}px`});
  const svg = svgEl('svg', {width: w0, height: h0, viewBox: `0 0 ${w0} ${h0}`, class: 'dg-svg'});
  stage.appendChild(svg);
  outer.appendChild(stage);
  host.appendChild(outer);
  const els = [];
  const reg = (el, it) => {
    el.classList.add('dg-el');
    el._s = it.s ?? 0;
    el._d = it.d ?? 0;
    el._act = [].concat(it.act ?? []);
    els.push(el);
    return el;
  };

  for (const it of items) {
    switch (it.type) {
      case 'block': {
        const b = div('dg-block', {left: `${it.x}px`, top: `${it.y}px`, width: `${it.w}px`, height: `${it.h}px`, borderColor: it.color, background: it.fill, '--c': it.color});
        const size = it.size ?? 24;
        b.innerHTML = `<div class="t" style="font-size:${size}px">${it.title}${it.frozen ? ' <span class="frz">❄</span>' : ''}</div>${it.sub ? `<div class="s" style="font-size:${size * 0.72}px">${it.sub}</div>` : ''}`;
        stage.appendChild(reg(b, it));
        break;
      }
      case 'arrow': {
        const g = svgEl('g', {class: `dg-arrow${it.dashed ? ' dashed' : ''}`});
        const d = arrowPath(it.pts);
        const path = svgEl('path', {d, stroke: it.color, 'stroke-width': it.width ?? 2.5, fill: 'none', 'stroke-linejoin': 'round', ...(it.dashed ? {} : {pathLength: 1})});
        g.appendChild(path);
        const [a, b] = it.pts.slice(-2);
        const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
        const head = svgEl('polygon', {points: '0,-6 12,0 0,6', fill: it.color, class: 'head', transform: `translate(${b[0]} ${b[1]}) rotate(${ang}) translate(-10 0)`});
        g.appendChild(head);
        if (it.pulse !== false) {
          const dot = svgEl('circle', {r: 4.5, fill: it.color, class: 'pulse'});
          const m = svgEl('animateMotion', {dur: `${it.pulseDur ?? 1.6}s`, repeatCount: 'indefinite', path: d});
          dot.appendChild(m);
          g.appendChild(dot);
        }
        svg.appendChild(reg(g, it));
        break;
      }
      case 'tokens': {
        const size = it.size ?? 22;
        const gap = it.gap ?? 6;
        const g = svgEl('g', {class: 'dg-tokens'});
        for (let i = 0; i < it.n; i++) {
          const hot = (it.hl || []).includes(i);
          const r = svgEl('rect', {x: it.x + i * (size + gap), y: it.y, width: size, height: size, rx: 4, fill: hot ? it.color : it.fill, stroke: it.color, 'stroke-width': 1.8});
          r.style.transitionDelay = `calc(var(--d, 0ms) + ${i * 45}ms)`;
          g.appendChild(r);
        }
        svg.appendChild(reg(g, it));
        if (it.label) {
          const below = it.labelBelow !== false;
          const lw = it.n * (size + gap) + 120;
          const l = div('dg-label', {left: `${it.x - 60}px`, top: `${below ? it.y + size + 6 : it.y - 34}px`, width: `${lw}px`, color: it.color, fontSize: `${it.labelSize ?? 20}px`, textAlign: 'center'}, it.label);
          stage.appendChild(reg(l, it));
        }
        break;
      }
      case 'plus': {
        const r = it.r ?? 16;
        const c = it.color ?? D.query;
        const g = svgEl('g', {class: 'dg-pop'});
        g.append(
          svgEl('circle', {cx: it.x, cy: it.y, r, fill: '#fff', stroke: c, 'stroke-width': 2.5}),
          svgEl('line', {x1: it.x - r * 0.55, x2: it.x + r * 0.55, y1: it.y, y2: it.y, stroke: c, 'stroke-width': 2.5}),
          svgEl('line', {x1: it.x, x2: it.x, y1: it.y - r * 0.55, y2: it.y + r * 0.55, stroke: c, 'stroke-width': 2.5}),
        );
        svg.appendChild(reg(g, it));
        break;
      }
      case 'dot': {
        const g = svgEl('g', {class: 'dg-pop'});
        g.append(svgEl('circle', {cx: it.x, cy: it.y, r: 17, fill: '#fff', stroke: D.query, 'stroke-width': 2.5}), svgEl('circle', {cx: it.x, cy: it.y, r: 4, fill: D.query}));
        svg.appendChild(reg(g, it));
        break;
      }
      case 'nulltok': {
        const g = svgEl('g', {class: 'dg-pop'});
        g.append(
          svgEl('rect', {x: it.x, y: it.y, width: 24, height: 24, rx: 4, fill: '#fff', stroke: D.null, 'stroke-width': 2, 'stroke-dasharray': '4 3'}),
        );
        const t = svgEl('text', {x: it.x + 12, y: it.y + 18, 'text-anchor': 'middle', 'font-size': 17, fill: D.null});
        t.textContent = '∅';
        g.appendChild(t);
        svg.appendChild(reg(g, it));
        break;
      }
      case 'group': {
        const g = svgEl('g', {class: 'dg-fade'});
        g.appendChild(svgEl('rect', {x: it.x, y: it.y, width: it.w, height: it.h, rx: 16, fill: 'none', stroke: it.color ?? '#b8bcc2', 'stroke-width': 2, 'stroke-dasharray': '10 8'}));
        if (it.tag) {
          const t = svgEl('text', {x: it.x + it.w - 14, y: it.y + it.h - 14, 'text-anchor': 'end', 'font-size': 22, fill: D.dim});
          t.textContent = it.tag;
          g.appendChild(t);
        }
        svg.appendChild(reg(g, it));
        break;
      }
      case 'label': {
        const lw = it.w ?? 400;
        const align = it.align ?? 'center';
        const left = align === 'center' ? it.x - lw / 2 : align === 'right' ? it.x - lw : it.x;
        const l = div('dg-label', {left: `${left}px`, top: `${it.y}px`, width: `${lw}px`, textAlign: align, fontSize: `${it.size ?? 22}px`, color: it.color ?? D.dim}, it.html);
        stage.appendChild(reg(l, it));
        break;
      }
      case 'img': {
        const box = div('dg-img', {left: `${it.x}px`, top: `${it.y}px`, width: `${it.w}px`, height: `${it.h}px`});
        box.innerHTML = `<img src="${it.src}" alt="">`;
        if (it.grid) {
          const gs = svgEl('svg', {width: it.w, height: it.h, viewBox: `0 0 ${it.w} ${it.h}`});
          for (let i = 0; i <= it.grid; i++) {
            gs.appendChild(svgEl('line', {x1: (i * it.w) / it.grid, x2: (i * it.w) / it.grid, y1: 0, y2: it.h, stroke: '#fff', 'stroke-width': 1, opacity: 0.8}));
            gs.appendChild(svgEl('line', {x1: 0, x2: it.w, y1: (i * it.h) / it.grid, y2: (i * it.h) / it.grid, stroke: '#fff', 'stroke-width': 1, opacity: 0.8}));
          }
          box.appendChild(gs);
        }
        stage.appendChild(reg(box, it));
        break;
      }
      default:
        break;
    }
  }

  const fit = () => {
    const avail = host.clientWidth;
    const s = Math.max(minScale, Math.min(1, avail / w));
    outer.style.transform = `scale(${s})`;
    host.style.height = `${h * s}px`;
    outer.style.left = s * w < avail ? `${(avail - s * w) / 2}px` : '0px';
    host.classList.toggle('scrolls', s * w > avail + 1);
    host.style.setProperty('--sw', `${s * w}px`);
  };
  new ResizeObserver(fit).observe(host);
  fit();

  return {
    /** Show everything up to step k; `replay` first hides all items so step k animates in from scratch. */
    setStep(k, replay = false) {
      if (replay) {
        host.classList.add('instant');
        els.forEach((el) => el.classList.remove('on', 'act'));
        void host.offsetWidth;
        host.classList.remove('instant');
      }
      for (const el of els) {
        const on = el._s <= k;
        const was = el.classList.contains('on');
        el.style.setProperty('--d', on && !was ? `${el._d}ms` : '0ms');
        el.classList.toggle('on', on);
        el.classList.toggle('act', el._act.includes(k));
      }
    },
  };
}

/**
 * Numbered step cards (as in the video) that drive a diagram. Auto-advances while visible;
 * clicking a card jumps to it and pauses auto-play.
 */
export function stepPlayer(root, {cards, onStep, interval = 4200, hold = 7000, vertical = false, toggle}) {
  root.classList.add(vertical ? 'steps' : 'cards');
  root.innerHTML = cards
    .map(
      (c, i) => `<button class="scard" data-i="${i}">
        <span class="num">${i + 1}</span>
        <span class="body"><span class="ttl">${c.title}</span>${c.sub ? `<span class="sub">${c.sub}</span>` : ''}</span>
        <span class="prog"></span>
      </button>`,
    )
    .join('');
  const btns = [...root.querySelectorAll('.scard')];
  let cur = -1;
  let auto = true;
  let visible = false;
  let timer = null;
  const set = (k) => {
    const prev = cur;
    cur = k;
    btns.forEach((b, i) => {
      b.classList.toggle('active', i === k);
      b.classList.toggle('done', i < k);
      b.classList.toggle('todo', i > k);
      const pr = b.querySelector('.prog');
      pr.style.animation = 'none';
      void pr.offsetWidth;
      pr.style.animation = auto && i === k ? `prog ${(k === cards.length - 1 ? hold : interval) / 1000}s linear forwards` : 'none';
    });
    onStep(k, prev);
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!auto || !visible) return;
    const wait = cur === cards.length - 1 ? hold : interval;
    timer = setTimeout(() => {
      set((cur + 1) % cards.length);
      schedule();
    }, wait);
  };
  const setAuto = (v) => {
    auto = v;
    if (toggle) {
      toggle.innerHTML = auto ? `${icon('pause')} Pause` : `${icon('play')} Auto-play`;
    }
    set(cur < 0 ? 0 : cur);
    schedule();
  };
  btns.forEach((b) =>
    b.addEventListener('click', () => {
      auto = false;
      if (toggle) toggle.innerHTML = `${icon('play')} Auto-play`;
      set(+b.dataset.i);
      clearTimeout(timer);
    }),
  );
  if (toggle) {
    toggle.innerHTML = `${icon('pause')} Pause`;
    toggle.addEventListener('click', () => setAuto(!auto));
  }
  new IntersectionObserver(
    (es) => {
      const v = es[0].isIntersecting;
      if (v && !visible) {
        visible = true;
        if (cur < 0) set(0);
        schedule();
      } else if (!v) {
        visible = false;
        clearTimeout(timer);
      }
    },
    {threshold: 0.35},
  ).observe(root.parentElement);
  return {set, get step() { return cur; }};
}
