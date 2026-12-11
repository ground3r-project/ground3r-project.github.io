import {setupApps} from './apps.js?v=20261211';
import {icon} from './icons.js?v=20261211';
import {setupMethod} from './method.js?v=20261211';
import {setupMore} from './more.js?v=20261211';
import {CompareViewer, prefetchScene, StreamViewer} from './viewer.js?v=20261211';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pad = (i) => String(i).padStart(3, '0');
const EXPR_COLORS = ['#0071e3', '#d98200', '#8e44ad', '#d64541', '#00a573', '#c2185b', '#16a085', '#5d6d7e'];
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function highlightText(text, label, color) {
  const i = text.toLowerCase().indexOf(label.toLowerCase());
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  if (i < 0) return esc(text);
  return `${esc(text.slice(0, i))}<b style="color:${color}">${esc(text.slice(i, i + label.length))}</b>${esc(text.slice(i + label.length))}`;
}

/* ------------------------------------------------------------------ live streaming demo */
const SCENES = [
  {name: 'lounge', label: 'Lounge'},
  {name: 'bedroom', label: 'Bedroom'},
  {name: 'bathroom', label: 'Bathroom'},
  {name: 'kitchen', label: 'Kitchen'},
  {name: 'hotel', label: 'Hotel room'},
  {name: 'classroom', label: 'Classroom'},
  {name: 'dorm', label: 'Dorm room'},
  {name: 'office', label: 'Meeting room'},
];

function setupDemo() {
  const root = $('#demo');
  if (!root) return;
  const canvasBox = $('#demo-canvas');
  const rgb = $('#demo-rgb');
  const mask = $('#demo-mask');
  const status = $('#demo-status');
  const track = $('#demo-track');
  const slider = $('#demo-slider');
  const playBtn = $('#demo-play');
  const resetBtn = $('#demo-reset');
  const exprBox = $('#demo-exprs');
  const textBox = $('#demo-text');
  const counter = $('#demo-counter');
  let sc = null;
  let expr = 0;
  let lastFrame = -1;

  resetBtn.innerHTML = icon('expand');
  playBtn.innerHTML = `${icon('play')}<span>Play</span>`;

  const viewer = new StreamViewer(canvasBox, {
    onFrame: (i, s) => {
      if (!sc) return;
      slider.value = s;
      if (i === lastFrame) return;
      lastFrame = i;
      const T = sc.meta.T;
      rgb.src = `${sc.base}/rgb/${pad(i)}.jpg`;
      const vis = sc.meta.exprs[expr].visible[i];
      mask.style.visibility = vis ? 'visible' : 'hidden';
      if (vis) {
        const url = `url(${sc.base}/mask/${expr}/${pad(i)}.png)`;
        mask.style.webkitMaskImage = url;
        mask.style.maskImage = url;
        mask.style.backgroundColor = EXPR_COLORS[expr];
      }
      counter.textContent = `frame ${i + 1} / ${T}`;
      status.innerHTML = vis
        ? `<span class="dot" style="background:${EXPR_COLORS[expr]}"></span>Target in view · mask output`
        : `<span class="dot hollow"></span>Target out of view · <b>empty mask</b>`;
      $$('.tick', track).forEach((t, j) => {
        t.classList.toggle('arrived', j <= i);
        t.classList.toggle('current', j === i);
      });
    },
  });
  viewer.onEnd = () => (playBtn.innerHTML = `${icon('redo')}<span>Replay</span>`);

  function renderTrack() {
    const vis = sc.meta.exprs[expr].visible;
    track.innerHTML = vis.map((v) => `<span class="tick ${v ? 'on' : ''}" style="--c:${EXPR_COLORS[expr]}"></span>`).join('');
  }

  function selectExpr(k) {
    expr = k;
    const e = sc.meta.exprs[k];
    viewer.setBit(k, EXPR_COLORS[k]);
    $$('.chip', exprBox).forEach((c, j) => c.classList.toggle('active', j === k));
    textBox.innerHTML = `“${highlightText(e.text, e.label, EXPR_COLORS[k])}”`;
    renderTrack();
    lastFrame = -1;
    viewer.setStream(viewer.stream);
  }

  async function selectScene(name) {
    viewer.pause();
    $$('#demo-scenes .chip').forEach((c) => c.classList.toggle('active', c.dataset.name === name));
    sc = await viewer.load(name);
    slider.max = sc.meta.T - 1 + 0.999;
    exprBox.innerHTML = sc.meta.exprs
      .map((e, k) => `<button class="chip expr" type="button" data-k="${k}" style="--c:${EXPR_COLORS[k]}"><span class="sw"></span>${e.label}</button>`)
      .join('');
    $$('.chip', exprBox).forEach((c) => c.addEventListener('click', () => selectExpr(+c.dataset.k)));
    selectExpr(0);
    lastFrame = -1;
    viewer.setStream(0);
    viewer.play();
    playBtn.innerHTML = `${icon('pause')}<span>Pause</span>`;
  }

  $('#demo-scenes').innerHTML = SCENES.map((s) => `<button class="chip" type="button" data-name="${s.name}">${s.label}</button>`).join('');
  $$('#demo-scenes .chip').forEach((c) => {
    c.addEventListener('click', () => selectScene(c.dataset.name));
    c.addEventListener('pointerenter', () => prefetchScene(c.dataset.name), {once: true});
  });

  playBtn.addEventListener('click', () => {
    if (viewer.playing) {
      viewer.pause();
      playBtn.innerHTML = `${icon('play')}<span>Play</span>`;
    } else {
      viewer.play();
      playBtn.innerHTML = `${icon('pause')}<span>Pause</span>`;
    }
  });
  slider.addEventListener('input', () => {
    viewer.pause();
    playBtn.innerHTML = `${icon('play')}<span>Play</span>`;
    viewer.setStream(+slider.value);
  });
  resetBtn.addEventListener('click', () => viewer.resetView());
  $('#demo-speed').addEventListener('change', (e) => (viewer.speed = +e.target.value));

  const io = new IntersectionObserver(
    (es) => {
      if (es[0].isIntersecting) {
        io.disconnect();
        selectScene('lounge');
      }
    },
    {rootMargin: '500px'},
  );
  io.observe(root);
}

/* ------------------------------------------------------------------ qualitative comparison */
const CASES = [
  {name: 'cmp_tvset', label: 'TV set', view: {az: 2, el: 38, r: 0.85}},
  {name: 'cmp_cabinet', label: 'White cabinet', view: {az: 18, el: 38, r: 0.85}},
  {name: 'cmp_stool', label: 'Orange stool', view: {az: -30, el: 38, r: 0.75}},
  {name: 'cmp_curtain', label: 'Curtains (16 frames)', view: {az: 150, el: 40, r: 0.72}},
];
const PANELS = [
  {bit: 2, color: '#a020c4', label: '2D-Lift (OnlineRefer)'},
  {bit: 1, color: '#e53935', label: 'MVGGT-causal'},
  {bit: 0, color: '#0071e3', label: 'Ground3R (ours)'},
  {bit: 3, color: '#00a573', label: 'Ground truth'},
];

function setupCompare() {
  const root = $('#compare');
  if (!root) return;
  const box = $('#cmp-canvas');
  const slider = $('#cmp-slider');
  const playBtn = $('#cmp-play');
  const rgb = $('#cmp-rgb');
  const counter = $('#cmp-counter');
  const text = $('#cmp-text');
  let sc = null;
  let last = -1;

  playBtn.innerHTML = `${icon('play')}<span>Play</span>`;

  const viewer = new CompareViewer(box, PANELS, {
    onFrame: (i, s) => {
      if (!sc) return;
      slider.value = s;
      if (i === last) return;
      last = i;
      rgb.src = `${sc.base}/rgb/${pad(i)}.jpg`;
      counter.textContent = `frame ${i + 1} / ${sc.meta.T}`;
    },
  });
  viewer.onEnd = () => (playBtn.innerHTML = `${icon('redo')}<span>Replay</span>`);
  $('#cmp-labels').innerHTML = PANELS.map((p) => `<div class="cmp-label" style="color:${p.color}">${p.label}</div>`).join('');

  async function select(k) {
    const c = CASES[k];
    $$('#cmp-cases .chip').forEach((b, j) => b.classList.toggle('active', j === k));
    viewer.pause();
    sc = await viewer.load(c.name, c.view);
    slider.max = sc.meta.T - 1 + 0.999;
    text.innerHTML = `“${highlightText(sc.meta.text, sc.meta.label, '#0071e3')}”`;
    last = -1;
    viewer.setStream(0);
    viewer.play();
    playBtn.innerHTML = `${icon('pause')}<span>Pause</span>`;
  }

  $('#cmp-cases').innerHTML = CASES.map((c, k) => `<button class="chip" type="button" data-k="${k}">${c.label}</button>`).join('');
  $$('#cmp-cases .chip').forEach((b) => {
    b.addEventListener('click', () => select(+b.dataset.k));
    b.addEventListener('pointerenter', () => prefetchScene(CASES[+b.dataset.k].name), {once: true});
  });

  playBtn.addEventListener('click', () => {
    if (viewer.playing) {
      viewer.pause();
      playBtn.innerHTML = `${icon('play')}<span>Play</span>`;
    } else {
      viewer.play();
      playBtn.innerHTML = `${icon('pause')}<span>Pause</span>`;
    }
  });
  slider.addEventListener('input', () => {
    viewer.pause();
    playBtn.innerHTML = `${icon('play')}<span>Play</span>`;
    viewer.setStream(+slider.value);
  });

  const io = new IntersectionObserver(
    (es) => {
      if (es[0].isIntersecting) {
        io.disconnect();
        select(0);
      }
    },
    {rootMargin: '400px'},
  );
  io.observe(root);
}

/* ------------------------------------------------------------------ online vs. offline timeline */
function setupTimeline() {
  const root = $('#online-timeline');
  if (!root) return;
  const N = 8;
  const rows = [
    {key: 'offline', title: 'Offline 3D-RES', sub: 'waits for the complete scan'},
    {key: 'causal', title: 'Causal re-processing', sub: 'e.g. MVGGT-causal: recomputes all frames seen so far'},
    {key: 'ours', title: 'Ground3R (online)', sub: 'one constant-size update per frame, memory carried forward'},
  ];
  root.innerHTML = `
    <div class="tl-head"><div></div>${Array.from({length: N}, (_, i) => `<div class="tl-frame">t=${i + 1}</div>`).join('')}</div>
    ${rows
      .map(
        (r) => `<div class="tl-row ${r.key}">
          <div class="tl-name"><b>${r.title}</b><span>${r.sub}</span></div>
          ${Array.from({length: N}, (_, i) => `<div class="tl-cell" data-i="${i}"><div class="work"></div><div class="out"></div></div>`).join('')}
        </div>`,
      )
      .join('')}`;
  let t = 0;
  let running = false;
  let timer = 0;
  const step = () => {
    if (!running) return;
    const cur = t % (N + 2);
    rows.forEach((r) => {
      $$(`.tl-row.${r.key} .tl-cell`, root).forEach((cell, i) => {
        const arrived = i <= cur;
        cell.classList.toggle('arrived', arrived);
        const work = cell.querySelector('.work');
        const out = cell.querySelector('.out');
        let w = 0;
        let o = false;
        if (r.key === 'offline') {
          w = cur >= N ? 1 : 0;
          o = cur >= N;
        } else if (r.key === 'causal') {
          w = i <= cur && cur < N ? 1 : 0;
          o = i <= Math.min(cur, N - 1);
        } else {
          w = i === cur ? 1 : 0;
          o = i <= Math.min(cur, N - 1);
        }
        work.classList.toggle('on', !!w);
        out.classList.toggle('on', o);
      });
    });
    t++;
    timer = setTimeout(step, 900);
  };
  new IntersectionObserver((es) => {
    const vis = es[0].isIntersecting;
    if (vis && !running) {
      running = true;
      step();
    } else if (!vis) {
      running = false;
      clearTimeout(timer);
    }
  }).observe(root);
}

/* ------------------------------------------------------------------ real-time latency animation (visibility-gated rAF) */
function setupLatency() {
  const root = $('#latency');
  if (!root) return;
  const lanes = [
    {name: 'Ground3R', ms: 128.0, ours: true},
    {name: '2D-Lift (OnlineRefer)', ms: 174.3},
    {name: 'MVGGT-causal', ms: 217.3},
    {name: '2D-Lift (StreamingRVOS-1B)', ms: 622.7},
    {name: 'Causal prefix re-processing', ms: 3112.3},
  ];
  root.innerHTML = lanes
    .map(
      (l) => `<div class="lane ${l.ours ? 'ours' : ''}">
        <div class="lane-name">${l.name}</div>
        <div class="lane-bar"><div class="fill"></div></div>
        <div class="lane-ms">${l.ms.toFixed(1)} ms</div>
      </div>`,
    )
    .join('');
  const fills = $$('.fill', root);
  const t0 = performance.now();
  let on = false;
  let rafId = 0;
  const tick = (now) => {
    rafId = 0;
    if (!on) return;
    const t = now - t0;
    lanes.forEach((l, i) => {
      const k = (t % (l.ms + 60)) / l.ms;
      fills[i].style.width = `${Math.min(1, k) * 100}%`;
      fills[i].classList.toggle('done', k >= 1);
    });
    rafId = requestAnimationFrame(tick);
  };
  new IntersectionObserver((es) => {
    on = es[0].isIntersecting;
    if (on && !rafId) {
      if (reduceMotion.matches) {
        lanes.forEach((l, i) => {
          fills[i].style.width = `${(l.ms / 3112.3) * 100}%`;
        });
      } else {
        rafId = requestAnimationFrame(tick);
      }
    } else if (!on && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }).observe(root);
}

/* ------------------------------------------------------------------ results explorer */
const METHODS = [
  {name: '2D-Lift (ReferDINO)', offline: true, v: [34.5, 34.3, 32.5, 24.7, 24.6, 23.6, 18.5, 20.2, 21.9, 28.4, 34.3, 29.6], all: 26.5},
  {name: '2D-Lift (SSA)', offline: true, v: [24.9, 24.0, 22.2, 18.8, 17.4, 20.9, 17.9, 17.8, 17.1, 16.4, 22.8, 22.8], all: 20.0},
  {name: 'MVGGT (offline)', offline: true, v: [41.4, 45.5, 43.2, 35.1, 46.2, 53.1, 59.4, 55.3, 53.0, 32.2, 41.7, 34.5], all: 47.4},
  {name: '2D-Lift (OnlineRefer)', v: [19.3, 20.2, 17.7, 13.9, 13.4, 13.3, 10.2, 12.4, 13.3, 11.6, 16.8, 19.3], all: 14.9},
  {name: '2D-Lift (StreamingRVOS-1B)', v: [32.6, 31.9, 31.6, 23.4, 24.0, 23.6, 20.3, 21.2, 21.5, 21.9, 31.2, 26.5], all: 25.6},
  {name: 'MTU3D+CUT3R', v: [28.4, 32.1, 28.7, 19.2, 21.4, 22.7, 30.5, 29.2, 29.1, 18.2, 30.0, 26.0], all: 27.0},
  {name: 'MVGGT-causal', v: [43.2, 40.6, 36.7, 35.3, 32.6, 31.1, 36.4, 40.0, 36.9, 31.9, 38.7, 32.0], all: 37.0},
  {name: 'Ground3R (ours)', ours: true, v: [42.3, 48.2, 48.6, 37.3, 40.2, 36.3, 32.3, 41.3, 44.2, 35.9, 44.7, 36.9], all: 41.5},
];
const COUNTS = [[418, 990, 329], [366, 1323, 455], [540, 1551, 485], [243, 837, 298]];
const PATTERNS = ['Overall', 'Persistent', 'Emerging', 'Disappearing', 'Intermittent'];

function setupResults() {
  const root = $('#results-chart');
  if (!root) return;
  let pat = 0;
  let len = 3;
  let showOffline = false;
  const value = (m) => {
    if (pat === 0) return m.all;
    const p = pat - 1;
    if (len < 3) return m.v[p * 3 + len];
    const w = COUNTS[p];
    return (m.v[p * 3] * w[0] + m.v[p * 3 + 1] * w[1] + m.v[p * 3 + 2] * w[2]) / (w[0] + w[1] + w[2]);
  };
  const draw = () => {
    const ms = METHODS.filter((m) => showOffline || !m.offline);
    const vals = ms.map(value);
    const max = Math.max(60, ...vals);
    root.innerHTML = ms
      .map(
        (m, i) => `<div class="bar-row ${m.ours ? 'ours' : ''} ${m.offline ? 'offline' : ''}">
          <div class="bar-name">${m.name}${m.offline ? '<span class="tag">(offline)</span>' : ''}</div>
          <div class="bar-track"><div class="bar" style="width:${(vals[i] / max) * 100}%"></div></div>
          <div class="bar-val">${vals[i].toFixed(1)}</div>
        </div>`,
      )
      .join('');
    $$('#res-pattern .chip').forEach((c, i) => c.classList.toggle('active', i === pat));
    $$('#res-length .chip').forEach((c, i) => {
      c.classList.toggle('active', i === len);
      c.disabled = pat === 0 && i < 3;
    });
    $('#res-note').textContent =
      pat === 0
        ? 'Overall Global mIoU on StreamRefer (Table 1).'
        : len < 3
          ? `${PATTERNS[pat]} episodes, ${[8, 16, 32][len]} frames (Table 1).`
          : `${PATTERNS[pat]} episodes, all lengths (expression-weighted mean of the 8/16/32-frame cells in Table 1).`;
  };
  $('#res-pattern').innerHTML = PATTERNS.map((p, i) => `<button class="chip" type="button" data-i="${i}">${p}</button>`).join('');
  $('#res-length').innerHTML = ['8 frames', '16 frames', '32 frames', 'All lengths'].map((p, i) => `<button class="chip" type="button" data-i="${i}">${p}</button>`).join('');
  $$('#res-pattern .chip').forEach((c) =>
    c.addEventListener('click', () => {
      pat = +c.dataset.i;
      if (pat === 0) len = 3;
      draw();
    }),
  );
  $$('#res-length .chip').forEach((c) =>
    c.addEventListener('click', () => {
      len = +c.dataset.i;
      draw();
    }),
  );
  $('#res-offline').addEventListener('change', (e) => {
    showOffline = e.target.checked;
    draw();
  });
  draw();
}

/* ------------------------------------------------------------------ StreamRefer visibility patterns */
function setupPatterns() {
  const root = $('#patterns');
  if (!root) return;
  const P = [
    {name: 'Persistent', share: '22.2%', vis: '################........', d: 'Visible from the first view for at least half of the episode'},
    {name: 'Emerging', share: '27.4%', vis: '.........###############', d: 'Appears after an initial absence'},
    {name: 'Disappearing', share: '32.9%', vis: '#######.................', d: 'Visible first, then leaves for most of the episode'},
    {name: 'Intermittent', share: '17.6%', vis: '#####......####....#####', d: 'Several separate visible intervals'},
  ];
  root.innerHTML = P.map(
    (p) => `<div class="pat">
      <div class="pat-name"><b>${p.name}</b><span>${p.share}</span></div>
      <div class="pat-cells">${[...p.vis].map((c, j) => `<i class="${c === '#' ? 'on' : ''}" style="--d:${j * 36}ms"></i>`).join('')}</div>
      <div class="pat-desc">${p.d}</div>
    </div>`,
  ).join('');
  new IntersectionObserver((es) => es[0].isIntersecting && root.classList.add('play'), {threshold: 0.25}).observe(root);
}

/* ------------------------------------------------------------------ Chrome: nav pill, explore menu, video frame scroll motion, reveals, counters, BibTeX */
function setupChrome() {
  // Video big play button
  const vid = $('#main-video');
  const big = $('#big-play');
  if (vid && big) {
    big.addEventListener('click', () => vid.play());
    vid.addEventListener('play', () => big.classList.add('hide'));
    vid.addEventListener('pause', () => {
      if (vid.currentTime === 0) big.classList.remove('hide');
    });
    vid.addEventListener('ended', () => big.classList.remove('hide'));
  }

  // Explore dropdown pill (SuperMimic pattern)
  const expBtn = $('#exploreBtn');
  const expMenu = $('#exploreMenu');
  if (expBtn && expMenu) {
    const closeMenu = () => {
      expMenu.hidden = true;
      expBtn.setAttribute('aria-expanded', 'false');
    };
    expBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = expMenu.hidden;
      expMenu.hidden = !open;
      expBtn.setAttribute('aria-expanded', String(open));
    });
    expMenu.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeMenu));
    document.addEventListener('click', (e) => {
      if (!expMenu.hidden && !expMenu.contains(e.target) && e.target !== expBtn) closeMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !expMenu.hidden) {
        closeMenu();
        expBtn.focus();
      }
    });
  }

  // Nav elevation + scroll-to-top + SuperMimic scroll-linked frame scale
  const nav = $('#topnav');
  const topBtn = $('#scrollTopBtn');
  const heroFrame = $('#heroFrame');
  let ticking = false;
  const onScrollPaint = () => {
    ticking = false;
    const sy = window.scrollY;
    if (nav) nav.classList.toggle('scrolled', sy > 24);
    if (topBtn) topBtn.classList.toggle('visible', sy > 420);
    if (heroFrame && !reduceMotion.matches) {
      const r = heroFrame.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const p = Math.max(0, Math.min(1, (vh - r.top) / (vh * 0.72)));
      heroFrame.style.transform = `scale(${(0.955 + 0.045 * p).toFixed(4)})`;
    }
  };
  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(onScrollPaint);
      }
    },
    {passive: true},
  );
  window.addEventListener('resize', onScrollPaint);
  onScrollPaint();

  if (topBtn) {
    topBtn.addEventListener('click', () => window.scrollTo({top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth'}));
  }

  // Highlight active section link in top nav
  const navLinks = $$('.nav-inline a');
  const navTargets = navLinks.map((a) => ({a, el: $(a.getAttribute('href'))})).filter((x) => x.el);
  if (navTargets.length) {
    const navObs = new IntersectionObserver(
      (es) => {
        es.forEach((e) => {
          if (e.isIntersecting) {
            const id = `#${e.target.id}`;
            navLinks.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === id));
          }
        });
      },
      {rootMargin: '-35% 0px -55% 0px'},
    );
    navTargets.forEach((x) => navObs.observe(x.el));
  }

  // SuperMimic scroll reveal (.rv)
  const rvObs = new IntersectionObserver(
    (es) => {
      es.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          rvObs.unobserve(e.target);
        }
      });
    },
    {threshold: 0, rootMargin: '0px 0px -40px 0px'},
  );
  $$('.rv').forEach((el) => rvObs.observe(el));

  // Count-up numbers
  const cio = new IntersectionObserver((es) =>
    es.forEach((e) => {
      if (!e.isIntersecting) return;
      cio.unobserve(e.target);
      const el = e.target;
      const to = parseFloat(el.dataset.to);
      const dec = +(el.dataset.dec || 0);
      if (reduceMotion.matches) {
        el.textContent = dec ? to.toFixed(dec) : Math.round(to).toLocaleString('en-US');
        return;
      }
      const t0 = performance.now();
      const f = (now) => {
        const k = Math.min(1, (now - t0) / 1100);
        const v = to * (1 - Math.pow(1 - k, 3));
        el.textContent = dec ? v.toFixed(dec) : Math.round(v).toLocaleString('en-US');
        if (k < 1) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    }),
  );
  $$('.count').forEach((el) => cio.observe(el));

  // BibTeX copy
  const copyBtn = $('#copyBibBtn');
  const bibCode = $('#bibtex-code');
  if (copyBtn && bibCode) {
    copyBtn.addEventListener('click', async () => {
      const txt = bibCode.textContent;
      try {
        await navigator.clipboard.writeText(txt);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = txt;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      copyBtn.classList.add('copied');
      copyBtn.textContent = 'Copied';
      setTimeout(() => {
        copyBtn.classList.remove('copied');
        copyBtn.textContent = 'Copy';
      }, 1800);
    });
  }
}

setupChrome();
setupDemo();
setupCompare();
setupTimeline();
setupLatency();
setupResults();
setupPatterns();
setupMethod();
setupMore();
setupApps();
