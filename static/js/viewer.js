// Ground3R interactive streaming viewers (Three.js).
// Scene assets are exported by tools/export_web.py from the model's own streaming outputs.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

const MAXF = 200;
const NBITS = 8;
const cache = new Map();
const metaCache = new Map();
const ASSET_VER = '?v=20261211';
export const pad = (i) => String(i).padStart(3, '0');

async function fetchBinary(url, {gzip = false, onProgress} = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  let buf;
  if (onProgress && res.body) {
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      if (total > 0) onProgress(Math.min(0.95, received / total));
    }
    buf = await new Blob(chunks).arrayBuffer();
  } else {
    buf = await res.arrayBuffer();
  }
  if (onProgress) onProgress(0.96);
  if (!gzip) return buf;
  // Auto-detect gzip magic bytes (0x1f 0x8b): if a CDN already decoded Content-Encoding: gzip, return as-is.
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (head.length < 2 || head[0] !== 0x1f || head[1] !== 0x8b) {
    if (onProgress) onProgress(1);
    return buf;
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser lacks DecompressionStream for compressed 3D assets.');
  }
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([buf]).stream().pipeThrough(ds);
  const out = await new Response(stream).arrayBuffer();
  if (onProgress) onProgress(1);
  return out;
}

export function setBoxLoading(el, show, pct = 0.15, text = 'Loading scene…') {
  const ld = el && el.querySelector('.loading');
  if (!ld) return;
  ld.classList.toggle('show', !!show);
  const bar = ld.querySelector('.loading-bar i');
  if (bar) bar.style.setProperty('--p', `${Math.max(8, Math.round(pct * 100))}%`);
  const sp = ld.querySelector('span');
  if (sp && text) sp.textContent = text;
}

export async function loadMeta(name) {
  if (metaCache.has(name)) return metaCache.get(name);
  const base = `static/data/${name}`;
  const p = fetch(`${base}/meta.json${ASSET_VER}`).then((r) => {
    if (!r.ok) throw new Error(`Failed to load ${name}/meta.json`);
    return r.json();
  });
  metaCache.set(name, p);
  return p;
}

export function prefetchScene(name) {
  if (!cache.has(name)) {
    loadScene(name).catch(() => {});
  }
}

export async function loadScene(name, {onProgress} = {}) {
  if (cache.has(name)) {
    if (onProgress) onProgress(1);
    return cache.get(name);
  }
  const p = (async () => {
    const base = `static/data/${name}`;
    const meta = await loadMeta(name);
    const useGz = !!meta.gzip;
    const binUrl = `${base}/scene.bin${useGz ? '.gz' : ''}${ASSET_VER}`;
    const buf = await fetchBinary(binUrl, {gzip: useGz, onProgress});
    const n = meta.count;
    const pos = new Uint16Array(buf, 0, n * 3);
    const col = new Uint8Array(buf, n * 6, n * 3);
    const frm = new Uint8Array(buf, n * 9, n);
    const bits = new Uint8Array(buf, n * 10, n);
    const arrival = meta.has_arrival ? new Uint8Array(buf, n * 11, n) : frm;
    // frame from which a point is retired by a later, closer or contradicting frame (255 = never; prep_app.py --retire)
    const until = meta.has_until ? new Uint8Array(buf, n * (meta.has_arrival ? 12 : 11), n) : new Uint8Array(n).fill(255);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3, true));
    g.setAttribute('acol', new THREE.BufferAttribute(col, 3, true));
    g.setAttribute('fidx', new THREE.BufferAttribute(frm, 1, false));
    g.setAttribute('arrival', new THREE.BufferAttribute(arrival, 1, false));
    g.setAttribute('bits', new THREE.BufferAttribute(bits, 1, false));
    g.setAttribute('until', new THREE.BufferAttribute(until, 1, false));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    const lo = new THREE.Vector3(...meta.lo);
    const hi = new THREE.Vector3(...meta.hi);
    const centers = meta.cams.map((c) => new THREE.Vector3(...c.t));
    // robust scene centre and size (3rd-97th percentile box), nudged toward the camera path
    const rlo = new THREE.Vector3(...meta.rlo);
    const rhi = new THREE.Vector3(...meta.rhi);
    const bc = rlo.clone().add(rhi).multiplyScalar(0.5);
    const cc = centers.reduce((a, c) => a.add(c), new THREE.Vector3()).multiplyScalar(1 / centers.length);
    const center = bc.clone().lerp(cc, 0.25);
    const radius = rhi.clone().sub(rlo).length() / 2;
    // centroid of the points carrying each highlight bit
    const acc = Array.from({length: NBITS}, () => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const b = bits[i];
      if (!b) continue;
      for (let k = 0; k < NBITS; k++) {
        if (b & (1 << k)) {
          const a = acc[k];
          a[0] += pos[i * 3];
          a[1] += pos[i * 3 + 1];
          a[2] += pos[i * 3 + 2];
          a[3]++;
        }
      }
    }
    const span = hi.clone().sub(lo);
    const bitCentroid = acc.map((a) => (a[3] ? new THREE.Vector3(a[0], a[1], a[2]).multiplyScalar(1 / a[3] / 65535).multiply(span).add(lo) : null));
    return {meta, geometry: g, lo, hi, centers, center, radius, base, bitCentroid, name};
  })();
  cache.set(name, p);
  return p;
}

const vert = /* glsl */ `
attribute vec3 acol;
attribute float fidx;
attribute float arrival;
attribute float bits;
attribute float until;
uniform vec3 uLo;
uniform vec3 uHi;
uniform float uStream;
uniform float uFmin;
uniform float uClipY;
uniform float uLive;
uniform float uTgtWin;
uniform vec3 uCrop;
uniform float uFly;
uniform vec3 uCam[${MAXF}];
uniform float uSize;
uniform float uScale;
uniform float uPixelRatio;
uniform float uCoverage;
uniform float uMinPx;
uniform float uMaxPx;
uniform float uEn[${NBITS}];
uniform vec3 uPal[${NBITS}];
uniform float uDim;
uniform float uTint;
uniform float uTime;
varying vec3 vColor;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  vec3 p = uLo + position * (uHi - uLo);
  float age = uStream - fidx;
  float r = hash(float(gl_VertexID));
  float arrivalAge = uStream - arrival;
  float k = clamp((arrivalAge - r * uFly * 0.4) / max(uFly * 0.6, 1e-3), 0.0, 1.0);
  float e = 1.0 - pow(1.0 - k, 3.0);
  vec3 cam = uCam[int(arrival)];
  vec3 pos = mix(cam, p, 0.35 + 0.65 * e);
  float on = 0.0;
  vec3 hl = vec3(0.0);
  for (int b = 0; b < ${NBITS}; b++) {
    float has = mod(floor(bits / exp2(float(b))), 2.0);
    if (on == 0.0 && has > 0.5 && uEn[b] > 0.0) { on = uEn[b]; hl = uPal[b]; }
  }
  vec3 c = acol;
  float fresh = (1.0 - smoothstep(0.0, 1.5, arrivalAge)) * step(0.0, arrivalAge);
  c = mix(c, vec3(0.80, 0.90, 0.98), fresh * 0.3 * (1.0 - on));
  c = mix(c, vec3(1.0), uDim * (1.0 - on));
  float pulse = 0.92 + 0.08 * sin(uTime * 4.0 + p.y * 6.0);
  c = mix(c, hl * pulse, on * uTint);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  // Rasterize overlapping opaque discs, rather than isolated subpixel dots.
  // uScale is in drawing-buffer pixels, including Retina pixel ratio.
  gl_PointSize = clamp(uSize * uCoverage * uScale / max(-mv.z, 0.05) * (0.3 + 0.7 * e) * (1.0 + 0.25 * on), uMinPx * uPixelRatio, uMaxPx * uPixelRatio);
  bool hide = age < 0.0 || fidx < uFmin;
  hide = hide || (until < 254.5 && uStream >= until);       // retired by a later frame (closer view / seen through)
  hide = hide || (fidx >= uLive && age > 1.25);            // live-only frames (moving arms / objects)
  hide = hide || (on > 0.0 && age > uTgtWin);              // targets drawn from recent frames only
  hide = hide || (on == 0.0 && p.y > uClipY);              // dollhouse cut (targets exempt)
  hide = hide || length(p.xz - uCrop.xy) > uCrop.z;        // diorama cylinder
  if (hide) { gl_Position = vec4(3.0, 3.0, 3.0, 1.0); gl_PointSize = 0.0; }
  vColor = c;
}`;
const frag = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  if (dot(d, d) > 0.25) discard;
  gl_FragColor = vec4(vColor, 1.0);
}`;

/** Frame textures loaded on demand (current frame plus a short prefetch window). */
const texLoader = new THREE.TextureLoader();
export class FrameTextures {
  constructor(sc) {
    this.sc = sc;
    this.m = new Map();
  }
  get(i, prefetch = 2) {
    const T = this.sc.meta.T;
    for (let j = i; j <= Math.min(T - 1, i + prefetch); j++) {
      if (this.m.has(j)) continue;
      this.m.set(j, null);
      texLoader.load(`${this.sc.base}/rgb/${pad(j)}.jpg`, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        this.m.set(j, t);
      });
    }
    return this.m.get(i);
  }
}

export function makeMaterial(scene) {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      uLo: {value: scene.lo},
      uHi: {value: scene.hi},
      uStream: {value: 0},
      uFmin: {value: 0},
      uClipY: {value: 1e4},
      uLive: {value: 1e4},
      uTgtWin: {value: 1e4},
      uCrop: {value: new THREE.Vector3(0, 0, 1e4)},
      uFly: {value: 1},
      uCam: {value: Array.from({length: MAXF}, (_, i) => (scene.centers[i] ? scene.centers[i].clone() : new THREE.Vector3()))},
      uSize: {value: scene.meta.point_size ?? 0.02},
      uScale: {value: 600},
      uPixelRatio: {value: 1},
      uCoverage: {value: scene.meta.point_coverage ?? 1.45},
      uMinPx: {value: scene.meta.point_min_px ?? 1.25},
      uMaxPx: {value: scene.meta.point_max_px ?? 64},
      uEn: {value: new Array(NBITS).fill(0)},
      uPal: {value: Array.from({length: NBITS}, () => new THREE.Color('#007dd7'))},
      uDim: {value: 0},
      uTint: {value: scene.meta.has_arrival ? 0.72 : 0.9},
      uTime: {value: 0},
    },
  });
}

/** highlights: [{bit, color, amount = 1}] */
export function applyHighlights(mat, highlights) {
  const en = mat.uniforms.uEn.value;
  en.fill(0);
  for (const h of highlights) {
    en[h.bit] = h.amount ?? 1;
    mat.uniforms.uPal.value[h.bit].set(h.color);
  }
}

export function camAxes(c) {
  const R = c.R;
  return {
    x: new THREE.Vector3(R[0][0], R[1][0], R[2][0]),
    y: new THREE.Vector3(R[0][1], R[1][1], R[2][1]),
    z: new THREE.Vector3(R[0][2], R[1][2], R[2][2]),
    t: new THREE.Vector3(...c.t),
  };
}
export function unproject(c, u, v, d) {
  const {x, y, z, t} = camAxes(c);
  const [fx, fy, cx, cy] = c.intr;
  return t.clone().addScaledVector(x, ((u - cx) / fx) * d).addScaledVector(y, ((v - cy) / fy) * d).addScaledVector(z, d);
}

/** One camera frustum with its input image on the near plane. */
export class Frustum {
  constructor(parent, color = 0x3c4043) {
    this.group = new THREE.Group();
    this.lineMat = new THREE.LineBasicMaterial({color, transparent: true, opacity: 0.9});
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), this.lineMat);
    this.planeGeo = new THREE.BufferGeometry();
    this.planeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    this.planeGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2));
    this.planeGeo.setIndex([0, 2, 1, 0, 3, 2]);
    this.planeMat = new THREE.MeshBasicMaterial({transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false});
    this.plane = new THREE.Mesh(this.planeGeo, this.planeMat);
    this.group.add(this.lines, this.plane);
    parent.add(this.group);
  }
  update(sc, i, tex, depth, opacity = 1, imageOpacity = 0.95) {
    const c = sc.meta.cams[i];
    const {img_w: W, img_h: H} = sc.meta;
    const k = [unproject(c, 0, 0, depth), unproject(c, W, 0, depth), unproject(c, W, H, depth), unproject(c, 0, H, depth)];
    const t = sc.centers[i];
    const seg = [];
    for (let j = 0; j < 4; j++) {
      seg.push(t.x, t.y, t.z, k[j].x, k[j].y, k[j].z);
      seg.push(k[j].x, k[j].y, k[j].z, k[(j + 1) % 4].x, k[(j + 1) % 4].y, k[(j + 1) % 4].z);
    }
    this.lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    const pos = this.planeGeo.getAttribute('position');
    k.forEach((p, j) => pos.setXYZ(j, p.x, p.y, p.z));
    pos.needsUpdate = true;
    if (this.planeMat.map !== (tex || null)) {
      this.planeMat.map = tex || null;
      this.planeMat.needsUpdate = true;
    }
    this.plane.visible = !!tex && imageOpacity > 0;
    this.planeMat.opacity = imageOpacity;
    this.lineMat.opacity = 0.9 * opacity;
    this.group.visible = opacity > 0.01;
  }
}

/** Current-frame frustum + camera trajectory (optionally coloured per frame). */
class CameraGizmo {
  constructor(scene3) {
    this.group = new THREE.Group();
    this.frustum = new Frustum(this.group);
    this.trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({vertexColors: true, transparent: true, opacity: 0.85}));
    this.group.add(this.trail);
    scene3.add(this.group);
    this.grey = new THREE.Color(0x80868b);
  }
  update(sc, stream, tex, depth, colors) {
    const T = sc.meta.T;
    const i = Math.max(0, Math.min(T - 1, Math.floor(stream)));
    this.frustum.update(sc, i, tex, depth);
    const path = [];
    const cols = [];
    const push = (p, j) => {
      path.push(p.x, p.y, p.z);
      const c = colors ? colors[j] : this.grey;
      cols.push(c.r, c.g, c.b);
    };
    for (let j = 0; j <= i; j++) push(sc.centers[j], j);
    if (i < T - 1) push(sc.centers[i].clone().lerp(sc.centers[i + 1], Math.min(1, stream - i)), i);
    this.trail.geometry.setAttribute('position', new THREE.Float32BufferAttribute(path, 3));
    this.trail.geometry.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  }
  set visible(v) {
    this.group.visible = v;
  }
}

export function orbitPose(sc, {az = 0, el = 40, r = 1.6, target} = {}) {
  const a = (az * Math.PI) / 180;
  const e = (el * Math.PI) / 180;
  const c = target || sc.center;
  const d = sc.radius * r * 2;
  return {pos: new THREE.Vector3(c.x + d * Math.cos(e) * Math.sin(a), c.y + d * Math.sin(e), c.z + d * Math.cos(e) * Math.cos(a)), target: c.clone()};
}

function defaultPose(sc, dist = 1.0, el = 0.78) {
  // behind the first camera, lifted, looking at the scene centre
  const c0 = camAxes(sc.meta.cams[0]);
  const back = new THREE.Vector3(c0.z.x, 0, c0.z.z).normalize().multiplyScalar(-1);
  const r = sc.radius * dist * 2;
  const dir = back.multiplyScalar(Math.cos(el)).add(new THREE.Vector3(0, Math.sin(el), 0)).normalize();
  return {pos: sc.center.clone().addScaledVector(dir, r), target: sc.center.clone()};
}

/** Camera behind and above the streamed camera (Gaussian-smoothed over nearby frames), looking ahead of it. */
export function chasePose(sc, stream, {back = 1.6, up = 1.0, look = 2.0, sigma = 3} = {}) {
  const T = sc.meta.T;
  const s = Math.max(0, Math.min(T - 1, stream));
  const pos = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  let wsum = 0;
  for (let i = Math.max(0, Math.floor(s - 3 * sigma)); i <= Math.min(T - 1, Math.ceil(s + 3 * sigma)); i++) {
    const w = Math.exp(-((i - s) ** 2) / (2 * sigma * sigma));
    const R = sc.meta.cams[i].R;
    pos.addScaledVector(sc.centers[i], w);
    fwd.addScaledVector(new THREE.Vector3(R[0][2], R[1][2], R[2][2]), w);
    wsum += w;
  }
  pos.multiplyScalar(1 / wsum);
  fwd.normalize();
  const flat = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
  return {pos: pos.clone().addScaledVector(flat, -back).add(new THREE.Vector3(0, up, 0)), target: pos.clone().addScaledVector(fwd, look)};
}

/** Causal target position per frame: mean of the points carrying `bit` observed up to that frame (null before). */
export function causalCentroids(sc, bit) {
  const pos = sc.geometry.getAttribute('position');
  const fr = sc.geometry.getAttribute('fidx');
  const bits = sc.geometry.getAttribute('bits');
  const T = sc.meta.T;
  const acc = Array.from({length: T}, () => [0, 0, 0, 0]);
  for (let i = 0; i < pos.count; i++) {
    if (!(bits.getX(i) & (1 << bit))) continue;
    const a = acc[fr.getX(i)];
    a[0] += pos.getX(i);
    a[1] += pos.getY(i);
    a[2] += pos.getZ(i);
    a[3]++;
  }
  const span = sc.hi.clone().sub(sc.lo);
  const out = [];
  const run = [0, 0, 0, 0];
  for (let t = 0; t < T; t++) {
    for (let j = 0; j < 4; j++) run[j] += acc[t][j];
    // the position attribute is normalized (getX returns 0..1 of the bounds)
    out.push(run[3] > 30 ? new THREE.Vector3(run[0], run[1], run[2]).multiplyScalar(1 / run[3]).multiply(span).add(sc.lo) : null);
  }
  return out;
}

// person colours (as in the video): soft, distinct from the target blue and the reference amber
export const BODY_COLORS = ['#e8927c', '#6fbf9c', '#a58fd6', '#e3b35c', '#7fa7c9', '#d98bb5', '#9bb36b', '#c9a27e'];

/** Tracked human meshes of an application scene, interpolated between stored frames. */
export class BodyLayer {
  constructor(scene3) {
    this.group = new THREE.Group();
    this.group.add(new THREE.HemisphereLight(0xffffff, 0x9aa3ad, 1.35));
    const d = new THREE.DirectionalLight(0xffffff, 1.6);
    d.position.set(2.5, 5, 3);
    this.group.add(d);
    scene3.add(this.group);
    this.meshes = [];
  }
  async load(sc, {color} = {}) {
    this.meshes.forEach((m) => this.group.remove(m));
    this.meshes = [];
    this.b = sc.meta.bodies;
    if (!this.b) return;
    const useGz = !!sc.meta.gzip;
    const ext = useGz ? '.gz' : '';
    const [pos, faces] = await Promise.all([
      fetchBinary(`${sc.base}/bodies.bin${ext}${ASSET_VER}`, {gzip: useGz}),
      fetchBinary(`${sc.base}/body_faces.bin${ext}${ASSET_VER}`, {gzip: useGz}),
    ]);
    this.q = new Int16Array(pos);
    const idx = new THREE.BufferAttribute(new Uint16Array(faces), 1);
    const {K, V} = this.b;
    for (let k = 0; k < K; k++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V * 3), 3));
      g.setIndex(idx);
      const col = new THREE.Color(color || BODY_COLORS[k % BODY_COLORS.length]);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({color: col, roughness: 0.62, metalness: 0, emissive: col, emissiveIntensity: 0.18, transparent: true}));
      m.frustumCulled = false;
      this.meshes.push(m);
      this.group.add(m);
    }
    this.span = this.b.hi.map((h, i) => (h - this.b.lo[i]) / 65534);
  }
  update(stream) {
    if (!this.b || !this.q) return;
    const {V, stride, index, lo} = this.b;
    const s = Math.max(0, stream) / stride;
    const r0 = Math.min(index.length - 1, Math.floor(s));
    const r1 = Math.min(index.length - 1, r0 + 1);
    const w = Math.min(1, s - r0);
    this.meshes.forEach((m, k) => {
      let e0 = index[r0][k];
      let e1 = index[r1][k];
      let held = false;
      // hold: once a (static) person leaves the view, keep their last predicted mesh, faded
      if (e0 < 0 && this.hold && stream >= 0) {
        for (let r = r0 - 1; r >= 0; r--) {
          if (index[r][k] >= 0) {
            e0 = e1 = index[r][k];
            held = true;
            break;
          }
        }
      }
      m.visible = stream >= 0 && e0 >= 0;
      if (!m.visible) return;
      m.material.opacity = held ? this.hold : 1;
      m.material.depthWrite = !held;
      const arr = m.geometry.getAttribute('position').array;
      const a = e0 * V * 3;
      const b = (e1 >= 0 ? e1 : e0) * V * 3;
      for (let i = 0; i < V * 3; i++) {
        const c = i % 3;
        const x0 = (this.q[a + i] + 32767) * this.span[c] + lo[c];
        const x1 = (this.q[b + i] + 32767) * this.span[c] + lo[c];
        arr[i] = x0 + (x1 - x0) * w;
      }
      if (this.crop) {
        let cx = 0;
        let cz = 0;
        for (let i = 0; i < V * 3; i += 3) {
          cx += arr[i];
          cz += arr[i + 2];
        }
        if (Math.hypot(cx / V - this.crop[0], cz / V - this.crop[1]) > this.crop[2]) m.visible = false;
      }
      m.geometry.getAttribute('position').needsUpdate = true;
      m.geometry.computeVertexNormals();
    });
  }
  set visible(v) {
    this.group.visible = v;
  }
}

/** Goal beacon: a flat ring, a vertical pole and a dashed line from the camera. */
export class Beacon {
  constructor(scene3) {
    this.group = new THREE.Group();
    this.ringMat = new THREE.MeshBasicMaterial({color: 0x007dd7, transparent: true, depthTest: false});
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 10, 64), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 10;
    this.pole = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({color: 0x007dd7, transparent: true, depthTest: false}));
    this.link = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({color: 0x007dd7, dashSize: 0.08, gapSize: 0.06, transparent: true, depthTest: false}));
    this.tip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 10), this.ringMat);
    [this.pole, this.link, this.tip].forEach((o) => (o.renderOrder = 10));
    this.group.add(this.ring, this.pole, this.link, this.tip);
    this.group.visible = false;
    scene3.add(this.group);
  }
  update(goal, from, color, time, {height = 0.8, radius = 0.25} = {}) {
    this.group.visible = !!goal;
    if (!goal) return;
    this.ringMat.color.set(color);
    this.pole.material.color.set(color);
    this.link.material.color.set(color);
    this.ring.position.copy(goal);
    this.ring.scale.setScalar(radius * (1 + 0.2 * Math.sin(time * 5)));
    const top = goal.clone().add(new THREE.Vector3(0, height, 0));
    this.pole.geometry.setFromPoints([goal, top]);
    this.tip.position.copy(top);
    this.link.visible = !!from;
    if (from) {
      this.link.geometry.setFromPoints([from, goal]);
      this.link.computeLineDistances();
    }
  }
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Shared behaviour: lazy WebGL renderer, orbit controls, visibility-gated rAF, camera fly-to. */
class BaseViewer {
  constructor(el, {fov = 45, autoRotate = true, rotateSpeed = 0.6} = {}) {
    this.el = el;
    this._fov = fov;
    this._autoRotate = autoRotate;
    this._rotateSpeed = rotateSpeed;
    this.renderer = null;
    this.scene3 = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.02, 200);
    this.controls = null;
    this.clock = new THREE.Clock();
    this.visible = false;
    this.rafId = 0;
    this.userMoved = false;
    this.tween = null;
    this.pxScale = 600;
    new ResizeObserver(() => this.resize()).observe(el);
    new IntersectionObserver((e) => {
      const vis = e[0].isIntersecting;
      if (vis === this.visible) return;
      this.visible = vis;
      if (vis) {
        this.clock.getDelta();
        this.kick();
      } else if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    }).observe(el);
  }
  ensureRenderer() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({antialias: true, alpha: true, powerPreference: 'high-performance'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0xffffff, 0);
    this.el.appendChild(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.autoRotate = this._autoRotate;
    this.controls.autoRotateSpeed = this._rotateSpeed;
    this.renderer.domElement.addEventListener('pointerdown', () => {
      this.controls.autoRotate = false;
      this.userMoved = true;
      this.tween = null;
      if (this.follow && this.onFollowEnd) this.onFollowEnd();
      this.follow = null;
    });
    this.renderer.domElement.addEventListener('wheel', () => (this.userMoved = true), {passive: true});
    this.resize();
  }
  kick() {
    if (!this.rafId && this.visible && this.renderer && this.sc) {
      this.rafId = requestAnimationFrame(() => this.loop());
    }
  }
  resize() {
    if (!this.renderer) return;
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
    this.pxScale = h * this.renderer.getPixelRatio() / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }
  setPose(p) {
    this.tween = null;
    this.camera.position.copy(p.pos);
    if (this.controls) {
      this.controls.target.copy(p.target);
      this.controls.update();
    }
  }
  flyTo(p, ms = 1200) {
    if (!this.controls) return;
    this.tween = {p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: p.pos.clone(), t1: p.target.clone(), start: performance.now(), ms};
  }
  stepTween() {
    if (!this.tween || !this.controls) return;
    const tw = this.tween;
    const k = Math.min(1, (performance.now() - tw.start) / tw.ms);
    const e = easeInOut(k);
    this.camera.position.lerpVectors(tw.p0, tw.p1, e);
    this.controls.target.lerpVectors(tw.t0, tw.t1, e);
    if (k >= 1) this.tween = null;
  }
  /** Screen position (CSS px, relative to the element) of a world point. */
  project(v) {
    const p = v.clone().project(this.camera);
    return {x: ((p.x + 1) / 2) * this.el.clientWidth, y: ((1 - p.y) / 2) * this.el.clientHeight, front: p.z < 1};
  }
}

/** Single-scene streaming viewer with play/scrub and expression highlighting. */
export class StreamViewer extends BaseViewer {
  constructor(el, {onFrame, autoRotate = true, gizmo = true, fov = 45} = {}) {
    super(el, {fov, autoRotate});
    this.onFrame = onFrame;
    this.gizmo = new CameraGizmo(this.scene3);
    this.gizmo.visible = gizmo;
    this.stream = 0;
    this.playing = false;
    this.speed = 3.5; // frames per second
    this.highlights = [{bit: 0, color: '#0071e3'}];
    this.trailColors = null;
    this.dim = 0;
  }
  resize() {
    super.resize();
    if (this.mat && this.renderer) {
      this.mat.uniforms.uScale.value = this.pxScale;
      this.mat.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    }
  }
  async load(name, pose) {
    setBoxLoading(this.el, true, 0.12, 'Loading 3D scene…');
    const sc = await loadScene(name, {
      onProgress: (p) => setBoxLoading(this.el, true, p, p < 0.96 ? `Loading 3D scene · ${Math.round(p * 100)}%` : 'Unpacking geometry…'),
    });
    this.ensureRenderer();
    if (this.points) this.scene3.remove(this.points);
    this.sc = sc;
    this.mat = makeMaterial(sc);
    applyHighlights(this.mat, this.highlights);
    this.points = new THREE.Points(sc.geometry, this.mat);
    this.points.frustumCulled = false;
    this.scene3.add(this.points);
    this.tex = new FrameTextures(sc);
    this.mat.uniforms.uClipY.value = sc.meta.clip ?? 1e4;
    this.mat.uniforms.uLive.value = sc.meta.live_from ?? 1e4;
    this.mat.uniforms.uSize.value = sc.meta.point_size ?? 0.02;
    this.mat.uniforms.uTgtWin.value = sc.meta.tgt_window ?? 1e4;
    this.crop = null;
    if (sc.meta.crop) {
      const cs = sc.meta.exprs.map((_, k) => sc.bitCentroid[k]).filter(Boolean);
      const c = cs.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / cs.length);
      if (cs.length === 1) c.lerp(sc.center, 0.25);
      this.crop = [c.x, c.z, sc.meta.crop];
      this.mat.uniforms.uCrop.value.set(...this.crop);
      this.focus = c;
    }
    this.homePose = pose ? orbitPose(sc, pose) : defaultPose(sc);
    this.controls.autoRotate = this._autoRotate;
    this.userMoved = false;
    this.setPose(this.homePose);
    this.resize();
    this.setStream(0);
    setBoxLoading(this.el, false);
    this.kick();
    return sc;
  }
  setHighlights(list) {
    this.highlights = list;
    if (this.mat) applyHighlights(this.mat, list);
  }
  setBit(b, color) {
    this.setHighlights([{bit: b, color}]);
  }
  setStream(s) {
    if (!this.sc) return;
    const T = this.sc.meta.T;
    this.stream = Math.max(0, Math.min(T - 1 + 0.999, s));
    if (this.onFrame) this.onFrame(Math.floor(this.stream), this.stream);
  }
  play() {
    if (!this.sc) return;
    if (this.stream >= this.sc.meta.T - 1 + 0.99) this.setStream(0);
    this.playing = true;
    this.kick();
  }
  pause() {
    this.playing = false;
  }
  resetView() {
    if (this.sc) this.flyTo(this.homePose, 900);
    if (this.controls) this.controls.autoRotate = this._autoRotate;
    this.userMoved = false;
  }
  loop() {
    this.rafId = 0;
    if (!this.visible || !this.sc || !this.renderer) return;
    this.rafId = requestAnimationFrame(() => this.loop());
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (this.playing) {
      const s = this.stream + dt * this.speed;
      if (s >= this.sc.meta.T - 1 + 0.999) {
        this.setStream(this.sc.meta.T - 1 + 0.999);
        this.playing = false;
        if (this.onEnd) this.onEnd();
      } else this.setStream(s);
    }
    const n = this.sc.meta.offsets[Math.min(this.sc.meta.T, Math.floor(this.stream) + 1)];
    this.sc.geometry.setDrawRange(0, n);
    this.mat.uniforms.uStream.value = this.stream;
    this.mat.uniforms.uTime.value = this.clock.elapsedTime;
    this.mat.uniforms.uDim.value = this.dim;
    if (this.gizmo.group.visible) this.gizmo.update(this.sc, this.stream, this.tex.get(Math.floor(this.stream)), Math.max(0.18, this.sc.radius * 0.07), this.trailColors);
    if (this.follow) {
      const p = chasePose(this.sc, this.stream, this.follow);
      this.camera.position.lerp(p.pos, 0.12);
      this.controls.target.lerp(p.target, 0.12);
    }
    if (this.beforeRender) this.beforeRender(this);
    this.stepTween();
    this.controls.update();
    this.renderer.render(this.scene3, this.camera);
    if (this.onRender) this.onRender(this);
  }
}

/** Four synchronized views of one scene, each highlighting a different method's streaming masks. */
export class CompareViewer extends BaseViewer {
  constructor(el, panels, {onFrame} = {}) {
    super(el, {fov: 42, rotateSpeed: 0.5});
    this.panels = panels;
    this.onFrame = onFrame;
    this.stream = 0;
    this.playing = false;
    this.speed = 2.2;
  }
  resize() {
    if (!this.renderer) return;
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.cols = w > 700 ? 2 : 1;
    this.rows = Math.ceil(this.panels.length / this.cols);
    this.camera.aspect = w / this.cols / Math.max(h / this.rows, 1);
    this.camera.updateProjectionMatrix();
  }
  async load(name, view) {
    setBoxLoading(this.el, true, 0.12, 'Loading comparison…');
    const sc = await loadScene(name, {
      onProgress: (p) => setBoxLoading(this.el, true, p, p < 0.96 ? `Loading comparison · ${Math.round(p * 100)}%` : 'Unpacking geometry…'),
    });
    this.ensureRenderer();
    this.renderer.setScissorTest(true);
    this.sc = sc;
    if (this.points) this.scene3.remove(this.points);
    this.mats = this.panels.map((p) => {
      const m = makeMaterial(sc);
      applyHighlights(m, [{bit: p.bit, color: p.color}]);
      return m;
    });
    this.points = new THREE.Points(sc.geometry, this.mats[0]);
    this.points.frustumCulled = false;
    this.scene3.add(this.points);
    this.controls.autoRotate = true;
    this.setPose(orbitPose(sc, view));
    this.resize();
    this.setStream(0);
    setBoxLoading(this.el, false);
    this.kick();
    return sc;
  }
  setStream(s) {
    if (!this.sc) return;
    this.stream = Math.max(0, Math.min(this.sc.meta.T - 1 + 0.999, s));
    if (this.onFrame) this.onFrame(Math.floor(this.stream), this.stream);
  }
  play() {
    if (!this.sc) return;
    if (this.stream >= this.sc.meta.T - 1 + 0.99) this.setStream(0);
    this.playing = true;
    this.kick();
  }
  pause() {
    this.playing = false;
  }
  loop() {
    this.rafId = 0;
    if (!this.visible || !this.sc || !this.renderer) return;
    this.rafId = requestAnimationFrame(() => this.loop());
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (this.playing) {
      const s = this.stream + dt * this.speed;
      if (s >= this.sc.meta.T - 1 + 0.999) {
        this.setStream(this.sc.meta.T - 1 + 0.999);
        this.playing = false;
        if (this.onEnd) this.onEnd();
      } else this.setStream(s);
    }
    this.sc.geometry.setDrawRange(0, this.sc.meta.offsets[Math.min(this.sc.meta.T, Math.floor(this.stream) + 1)]);
    this.controls.update();
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    const pw = w / this.cols;
    const ph = h / this.rows;
    const scale = ph * this.renderer.getPixelRatio() / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.panels.forEach((p, i) => {
      const cx = i % this.cols;
      const cy = Math.floor(i / this.cols);
      const m = this.mats[i];
      m.uniforms.uStream.value = this.stream;
      m.uniforms.uScale.value = scale;
      m.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
      m.uniforms.uSize.value = 0.022;
      m.uniforms.uTime.value = this.clock.elapsedTime;
      this.points.material = m;
      const y = h - (cy + 1) * ph;
      this.renderer.setViewport(cx * pw, y, pw, ph);
      this.renderer.setScissor(cx * pw, y, pw, ph);
      this.renderer.render(this.scene3, this.camera);
    });
  }
}

/** Many small scenes in one canvas: lazy WebGL renderer + visibility-gated rAF. */
export class GalleryViewer {
  constructor(el, tiles, {onFrame} = {}) {
    this.el = el;
    this.tiles = tiles;
    this.onFrame = onFrame;
    this.renderer = null;
    this.progress = 0;
    this.playing = false;
    this.duration = 11;
    this.clock = new THREE.Clock();
    this.visible = false;
    this.ready = false;
    this.rafId = 0;
    new ResizeObserver(() => this.resize()).observe(el);
    new IntersectionObserver((e) => {
      const vis = e[0].isIntersecting;
      if (vis === this.visible) return;
      this.visible = vis;
      if (vis) {
        this.clock.getDelta();
        this.kick();
      } else if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    }).observe(el);
  }
  ensureRenderer() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({antialias: true, alpha: true, powerPreference: 'high-performance'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0xffffff, 0);
    this.renderer.setScissorTest(true);
    const cv = this.renderer.domElement;
    cv.className = 'gallery-canvas';
    this.el.appendChild(cv);
    this.resize();
  }
  kick() {
    if (!this.rafId && this.visible && this.ready && this.renderer) {
      this.rafId = requestAnimationFrame(() => this.loop());
    }
  }
  resize() {
    if (!this.renderer) return;
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (w && h) this.renderer.setSize(w, h, false);
  }
  async load() {
    this.ensureRenderer();
    await Promise.all(
      this.tiles.map(async (t) => {
        const sc = await loadScene(t.name);
        t.sc = sc;
        t.scene3 = new THREE.Scene();
        t.camera = new THREE.PerspectiveCamera(45, 1, 0.02, 200);
        t.controls = new OrbitControls(t.camera, t.el);
        t.controls.enableDamping = true;
        t.controls.autoRotate = false;
        t.controls.autoRotateSpeed = 0.8;
        t.controls.enableZoom = false;
        t.el.addEventListener('pointerdown', () => (t.controls.autoRotate = false));
        t.mat = makeMaterial(sc);
        applyHighlights(t.mat, [{bit: t.bit ?? 0, color: t.color}]);
        t.points = new THREE.Points(sc.geometry, t.mat);
        t.points.frustumCulled = false;
        t.scene3.add(t.points);
        t.gizmo = new CameraGizmo(t.scene3);
        t.tex = new FrameTextures(sc);
        const tgt = sc.center.clone().lerp(sc.bitCentroid[t.bit ?? 0] || sc.center, 0.35);
        const p = orbitPose(sc, {...t.view, target: tgt});
        t.camera.position.copy(p.pos);
        t.controls.target.copy(p.target);
        t.controls.update();
        t.last = -1;
      }),
    );
    this.ready = true;
    this.resize();
    this.kick();
  }
  setProgress(k) {
    this.progress = Math.max(0, Math.min(1, k));
    if (this.onFrame) this.onFrame(this.progress);
  }
  streamOf(t) {
    const T = t.sc.meta.T;
    return Math.min(T - 1 + 0.999, this.progress * (T - 1 + 0.999));
  }
  play() {
    if (this.progress >= 1) this.setProgress(0);
    this.playing = true;
    this.kick();
  }
  pause() {
    this.playing = false;
  }
  loop() {
    this.rafId = 0;
    if (!this.visible || !this.ready || !this.renderer) return;
    this.rafId = requestAnimationFrame(() => this.loop());
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (this.playing) {
      const k = this.progress + dt / this.duration;
      if (k >= 1) {
        this.setProgress(1);
        this.playing = false;
        if (this.onEnd) this.onEnd();
      } else this.setProgress(k);
    }
    const box = this.el.getBoundingClientRect();
    const H = this.el.clientHeight;
    this.renderer.setScissor(0, 0, this.el.clientWidth, H);
    this.renderer.clear();
    for (const t of this.tiles) {
      const r = t.el.getBoundingClientRect();
      const x = r.left - box.left;
      const y = r.top - box.top;
      if (r.bottom < 0 || r.top > window.innerHeight) continue;
      const s = this.streamOf(t);
      const i = Math.floor(s);
      t.points.geometry.setDrawRange(0, t.sc.meta.offsets[Math.min(t.sc.meta.T, i + 1)]);
      t.mat.uniforms.uStream.value = s;
      t.mat.uniforms.uTime.value = this.clock.elapsedTime;
      t.camera.aspect = r.width / Math.max(r.height, 1);
      t.camera.updateProjectionMatrix();
      t.mat.uniforms.uScale.value = r.height * this.renderer.getPixelRatio() / (2 * Math.tan((t.camera.fov * Math.PI) / 360));
      t.mat.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
      t.gizmo.update(t.sc, s, t.tex.get(i), Math.max(0.16, t.sc.radius * 0.07));
      t.controls.update();
      this.renderer.setViewport(x, H - y - r.height, r.width, r.height);
      this.renderer.setScissor(x, H - y - r.height, r.width, r.height);
      this.renderer.render(t.scene3, t.camera);
      if (i !== t.last && t.onFrame) t.onFrame(i);
      t.last = i;
    }
  }
}

export {THREE};
