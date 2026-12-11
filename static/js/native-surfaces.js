// Display-only triangulation of native pointmaps. Assets retain per-triangle
// causal birth/retirement frames; replay never exposes future observations.
import * as THREE from 'three';
export async function attachNativeSurfaces(viewer) {
  const base = viewer.sc.base;
  const response = await fetch(`${base}/surface.json`);
  if (!response.ok) return null;
  const info = await response.json();
  const data = await (await fetch(`${base}/surface.bin`)).arrayBuffer();
  const n = info.vertices;
  if (data.byteLength !== n * 13) throw new Error('Invalid native surface buffer');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Uint16Array(data, 0, n * 3), 3, true));
  geometry.setAttribute('acol', new THREE.BufferAttribute(new Uint8Array(data, n * 6, n * 3), 3, true));
  for (const [index, key] of ['birth', 'firstSeen', 'until', 'target'].entries()) {
    geometry.setAttribute(key, new THREE.BufferAttribute(new Uint8Array(data, n * (9 + index), n), 1));
  }
  const uniforms = {...viewer.mat.uniforms,
    surfaceLo: {value: new THREE.Vector3(...info.lo)},
    surfaceHi: {value: new THREE.Vector3(...info.hi)},
  };
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 acol;
      attribute float birth, firstSeen, until, target;
      uniform vec3 surfaceLo, surfaceHi;
      uniform vec3 uCam[200];
      uniform float uStream, uFly;
      varying vec3 color, world;
      varying float isTarget;
      void main() {
        vec3 p = mix(surfaceLo, surfaceHi, position);
        float age = uStream - firstSeen;
        float k = clamp(age / max(uFly, .001), 0., 1.);
        float e = 1. - pow(1.-k, 3.);
        vec3 shown = mix(uCam[int(firstSeen)], p, .35 + .65 * e);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(shown, 1.);
        if(uStream < birth || uStream >= until) gl_Position = vec4(3.,3.,3.,1.);
        color = acol;
        world = p;
        isTarget = target;
      }`,
    fragmentShader: `
      uniform float uClipY;
      uniform vec3 uCrop;
      uniform float uEn[8];
      uniform vec3 uPal[8];
      varying vec3 color, world;
      varying float isTarget;
      void main() {
        if(isTarget < .5 && world.y > uClipY) discard;
        if(length(world.xz-uCrop.xy) > uCrop.z) discard;
        vec3 c = mix(color, uPal[0], isTarget * uEn[0] * .55);
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  // Submit only currently visible triangles. Replay still applies the causal
  // checks in the shader, including fractional-frame fly-in.
  const active = new Uint32Array(n);
  geometry.setIndex(new THREE.BufferAttribute(active, 1).setUsage(THREE.DynamicDrawUsage));
  const births = geometry.getAttribute('birth').array;
  const ends = geometry.getAttribute('until').array;
  let lastFrame = -1;
  const previousHook = viewer.beforeRender;
  const update = current => {
    previousHook?.(current);
    const frame = Math.floor(current.stream);
    if (!mesh.visible || frame === lastFrame) return;
    lastFrame = frame;
    let count = 0;
    for (let i = 0; i < n; i += 3) {
      if (births[i] > frame) break;
      if (ends[i] <= frame) continue;
      active[count++] = i; active[count++] = i + 1; active[count++] = i + 2;
    }
    geometry.index.clearUpdateRanges();
    geometry.index.addUpdateRange(0, count);
    geometry.index.needsUpdate = true;
    geometry.setDrawRange(0, count);
  };
  viewer.beforeRender = update;
  viewer.scene3.add(mesh);
  update(viewer);
  return {mesh, info, dispose(){if(viewer.beforeRender === update) viewer.beforeRender = previousHook; viewer.scene3.remove(mesh); geometry.dispose(); material.dispose();}};
}
