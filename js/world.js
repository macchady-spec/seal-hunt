// Snowy island made of 2-unit blocks (Minecraft-style). Both devices generate the same island
// from the same seed; after that only block changes are sent.
import * as THREE from 'three';

export const CELL = 2, N = 112, HW = (N * CELL) / 2, MAXY = 12, WATER_Y = -0.4;
export const T = { GROUND: 1, CLIFF: 2, SNOW: 3, BUILT: 4, STONE: 5, WOOD: 6, ICE: 7 };
const BASE = { 1: 0xeef4fa, 2: 0xb4d6ec, 3: 0xfbfdff, 4: 0xc9dff8, 5: 0x8d969e, 6: 0x7b5434, 7: 0xa4dbf7 };
export const BREAKABLE = new Set([T.SNOW, T.BUILT, T.ICE]);
export const gx = x => Math.floor((x + HW) / CELL);
export const gy = y => Math.floor(y / CELL);
export const cx = i => i * CELL - HW + CELL / 2;
const key = (x, y, z) => (x * N + z) * 32 + (y + 8);

export function rng(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// fixed places. The island is mirrored left/right so neither side has an advantage.
const MID = (N - 1) / 2;                              // 55.5: the lake island sits here
const mir = c => [c, { ...c, x: N - 1 - c.x }];
export const LAKE = { rx: 12, rz: 10, island: 2.8 };
export const RIVER = { x0: 54, x1: 57, bridges: [14, 15, 30, 31, 80, 81, 96, 97] };
export const PONDS = [{ x: 24, z: 24, r: 4.6 }, { x: 24, z: 88, r: 4.6 }].flatMap(mir);
export const PEAKS = [{ x: 40, z: 18, r: 7.5, h: 5 }, { x: 38, z: 94, r: 6.5, h: 4 }].flatMap(mir);
export const BASES = { g: { x: 15, z: 56, open: 1 }, h: { x: N - 1 - 15, z: 56, open: -1 } };
export const SPAWN = { g: [cx(15), 0.05, cx(56)], h: [cx(N - 1 - 15), 0.05, cx(56)] };
export const CRATES = [
  { x: MID, z: MID, item: 'whistle', y: 0 },
  ...[
    { x: 22, z: 40, item: 'paint', y: 0 }, { x: 22, z: 72, item: 'paint', y: 0 },
    { x: 38, z: 56, item: 'paint', y: 0 }, { x: 34, z: 32, item: 'paint', y: 0 }, { x: 34, z: 80, item: 'paint', y: 0 },
    { x: 12, z: 18, item: 'paint', y: 0 }, { x: 12, z: 94, item: 'paint', y: 0 },
    { x: 40, z: 18, item: 'cannon', y: 5 * CELL }, { x: 38, z: 94, item: 'cannon', y: 4 * CELL },
  ].flatMap(mir),
].map(c => ({ ...c, wx: cx(c.x), wz: cx(c.z) }));

// fish swim in the big lake, the river and the four ponds
export const FISH_N = 24;
export function fishPos(i, t, out) {
  if (i < 8) { const a = t * 0.3 + i * (Math.PI / 4), r = LAKE.rz * CELL * 0.72 + Math.sin(i) * 1.5; return out.set(Math.cos(a) * r * 1.2, -2.2 - (i % 3) * 1.3 + Math.sin(t + i) * 0.4, Math.sin(a) * r * 0.9); }
  if (i < 14) { const k = i - 8, s = k < 3 ? -1 : 1; return out.set(Math.sin(t * 0.6 + k) * 2.4, -2.4 - (k % 2) * 1.6, s * (58 + Math.sin(t * 0.2 + k * 2.1) * 34)); }
  const k = i - 14, pd = PONDS[k % 4], a = t * (k < 18 ? 0.7 : -0.55) + k * 2.3, r = pd.r * CELL * (k < 18 ? 0.55 : 0.3);
  return out.set(cx(pd.x) + Math.cos(a) * r, -2.4 - (k % 2) * 1.4, cx(pd.z) + Math.sin(a) * r);
}

// ---------------------------------------------------------------- look (textures, shader bits)
// Shared uniforms for the block, seabed and flag shaders. env.js keeps uTime and uSunDir up to date.
export const worldUniforms = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.55, 0.45, 0.7).normalize() },
  uWaterY: { value: WATER_Y },
};

// atlas tiles (4 x 4, 128 px each)
const TILE = { SNOW_TOP: 0, GROUND_SIDE: 1, CLIFF: 2, SNOW_SIDE: 3, SNOW_TOP2: 4, BRICK_SIDE: 5, BRICK_TOP: 6, STONE_SIDE: 7, STONE_TOP: 8, BARK: 9, WOOD_END: 10, ICE: 11 };
const FACE_TILES = { // [top, side, bottom]
  [T.GROUND]: [TILE.SNOW_TOP, TILE.GROUND_SIDE, TILE.CLIFF],
  [T.CLIFF]: [TILE.CLIFF, TILE.CLIFF, TILE.CLIFF],
  [T.SNOW]: [TILE.SNOW_TOP2, TILE.SNOW_SIDE, TILE.SNOW_SIDE],
  [T.BUILT]: [TILE.BRICK_TOP, TILE.BRICK_SIDE, TILE.BRICK_SIDE],
  [T.STONE]: [TILE.STONE_TOP, TILE.STONE_SIDE, TILE.STONE_SIDE],
  [T.WOOD]: [TILE.WOOD_END, TILE.BARK, TILE.WOOD_END],
  [T.ICE]: [TILE.ICE, TILE.ICE, TILE.ICE],
};
const SPARK = { [T.GROUND]: [1, 0.5, 0], [T.CLIFF]: [0.3, 0.3, 0], [T.SNOW]: [1, 0.7, 0], [T.BUILT]: [0.8, 0.5, 0], [T.STONE]: [0.6, 0, 0], [T.WOOD]: [0, 0, 0], [T.ICE]: [1, 1, 0] };

const TS = 128;
function makeAtlas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = TS * 4;
  const g = cv.getContext('2d');
  const R = rng(777);
  const blobs = (n, col, rmin, rmax, a, x0 = 0, y0 = 0, w = TS, h = TS, sy = 1) => {
    g.fillStyle = col;
    for (let i = 0; i < n; i++) { g.globalAlpha = a * (0.4 + R() * 0.6); g.beginPath(); g.ellipse(x0 + R() * w, y0 + R() * h, rmin + R() * (rmax - rmin), (rmin + R() * (rmax - rmin)) * sy, 0, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
  };
  const dots = (n, col, a, x0 = 0, y0 = 0, w = TS, h = TS) => { g.fillStyle = col; for (let i = 0; i < n; i++) { g.globalAlpha = a * R(); g.fillRect(x0 + R() * w, y0 + R() * h, 1 + (R() < 0.2), 1 + (R() < 0.2)); } g.globalAlpha = 1; };
  const crack = (x, y, len, col, w, a) => { g.strokeStyle = col; g.lineWidth = w; g.globalAlpha = a; g.beginPath(); g.moveTo(x, y); let ang = R() * Math.PI * 2; for (let i = 0; i < len; i++) { ang += (R() - 0.5) * 1.1; x += Math.cos(ang) * 6; y += Math.sin(ang) * 6; g.lineTo(x, y); } g.stroke(); g.globalAlpha = 1; };
  const snowSurface = (base, shade) => {
    g.fillStyle = base; g.fillRect(0, 0, TS, TS);
    blobs(26, shade, 8, 26, 0.28);
    // wind ridges (sastrugi)
    for (let i = 0; i < 9; i++) {
      const y = R() * TS, x = R() * TS, w = 30 + R() * 50;
      g.globalAlpha = 0.35; g.fillStyle = shade; g.beginPath(); g.ellipse(x, y + 2, w, 3, -0.15, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 0.7; g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(x, y, w, 2.5, -0.15, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    }
    dots(260, '#ffffff', 0.9); dots(90, '#c7d9ea', 0.5);
  };
  const tiles = [];
  tiles[TILE.SNOW_TOP] = () => snowSurface('#f3f7fb', '#d6e4f1');
  tiles[TILE.SNOW_TOP2] = () => snowSurface('#f7fafd', '#dce8f4');
  tiles[TILE.GROUND_SIDE] = () => {
    const gr = g.createLinearGradient(0, 0, 0, TS); gr.addColorStop(0, '#a9c4dc'); gr.addColorStop(1, '#7f9fbd'); g.fillStyle = gr; g.fillRect(0, 0, TS, TS);
    for (let i = 0; i < 6; i++) { g.globalAlpha = 0.25; g.fillStyle = i % 2 ? '#6d8eae' : '#c3d7ea'; g.fillRect(0, 44 + i * 14 + R() * 4, TS, 3 + R() * 3); } g.globalAlpha = 1;
    blobs(30, '#5f7f9e', 3, 9, 0.3, 0, 40, TS, 88);
    // snow layer with a wavy, bulging lip
    g.fillStyle = '#f5f9fc'; g.beginPath(); g.moveTo(0, 0); g.lineTo(TS, 0);
    for (let x = TS; x >= 0; x -= 8) g.lineTo(x, 34 + Math.sin(x * 0.11) * 5 + R() * 4);
    g.closePath(); g.fill();
    g.globalAlpha = 0.35; g.fillStyle = '#c9dbec'; for (let x = 0; x <= TS; x += 8) { g.beginPath(); g.arc(x, 34 + Math.sin(x * 0.11) * 5, 5, 0, Math.PI); g.fill(); } g.globalAlpha = 1;
    dots(120, '#ffffff', 0.9, 0, 0, TS, 30);
  };
  tiles[TILE.CLIFF] = () => {
    g.fillStyle = '#87a9c4'; g.fillRect(0, 0, TS, TS);
    for (let i = 0; i < 9; i++) { g.globalAlpha = 0.3 + R() * 0.2; g.fillStyle = R() < 0.5 ? '#6789a6' : '#a7c4db'; g.fillRect(0, i * 14 + R() * 6, TS, 4 + R() * 6); } g.globalAlpha = 1;
    blobs(40, '#56789a', 4, 12, 0.25); blobs(20, '#d4e7f5', 3, 8, 0.35);
    for (let i = 0; i < 4; i++) crack(R() * TS, R() * TS, 6, '#4d6d8c', 1.5, 0.6);
    dots(100, '#e6f3fb', 0.6);
  };
  tiles[TILE.SNOW_SIDE] = () => {
    g.fillStyle = '#eef4fa'; g.fillRect(0, 0, TS, TS);
    for (let i = 0; i < 7; i++) { g.globalAlpha = 0.22; g.fillStyle = '#cbdbea'; g.fillRect(0, 10 + i * 17 + R() * 5, TS, 2 + R() * 2); } g.globalAlpha = 1;
    blobs(30, '#d5e3f0', 6, 18, 0.3); blobs(12, '#ffffff', 6, 14, 0.5);
    g.fillStyle = '#ffffff'; g.globalAlpha = 0.8; g.fillRect(0, 0, TS, 5); g.globalAlpha = 1;
    dots(180, '#ffffff', 0.8);
  };
  const bricks = (rows, cols, top) => {
    g.fillStyle = '#c4d8ec'; g.fillRect(0, 0, TS, TS);
    const bh = TS / rows, bw = TS / cols;
    for (let r = 0; r < rows; r++) for (let c = -1; c <= cols; c++) {
      const off = top ? 0 : (r % 2) * bw / 2, x = c * bw + off + 3, y = r * bh + 3, w = bw - 6, h = bh - 6;
      const gr = g.createLinearGradient(x, y, x + w * 0.3, y + h); gr.addColorStop(0, '#f8fbff'); gr.addColorStop(1, '#dce9f6');
      g.fillStyle = gr; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, 5); else g.rect(x, y, w, h); g.fill();
      g.globalAlpha = 0.5; g.fillStyle = '#ffffff'; g.fillRect(x + 3, y + 2, w - 6, 3); g.globalAlpha = 1;
    }
    blobs(18, '#cfe0f0', 4, 10, 0.3); dots(140, '#ffffff', 0.9);
  };
  tiles[TILE.BRICK_SIDE] = () => bricks(4, 2, false);
  tiles[TILE.BRICK_TOP] = () => bricks(2, 2, true);
  tiles[TILE.STONE_SIDE] = () => {
    g.fillStyle = '#87909a'; g.fillRect(0, 0, TS, TS);
    blobs(40, '#6b737d', 6, 18, 0.35); blobs(30, '#a3abb4', 5, 14, 0.3);
    for (let i = 0; i < 5; i++) crack(R() * TS, 20 + R() * TS, 7, '#4b525a', 1.5, 0.7);
    g.fillStyle = '#f5f9fc'; g.beginPath(); g.moveTo(0, 0); g.lineTo(TS, 0); for (let x = TS; x >= 0; x -= 8) g.lineTo(x, 12 + R() * 9); g.closePath(); g.fill();
    dots(80, '#c9d0d6', 0.5);
  };
  tiles[TILE.STONE_TOP] = () => {
    g.fillStyle = '#8b949e'; g.fillRect(0, 0, TS, TS);
    blobs(30, '#6c747e', 6, 16, 0.35);
    g.fillStyle = '#f5f9fc'; for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(R() * TS, R() * TS, 18 + R() * 26, 14 + R() * 20, R() * 3, 0, Math.PI * 2); g.fill(); }
    dots(120, '#ffffff', 0.8);
  };
  tiles[TILE.BARK] = () => {
    g.fillStyle = '#6a4427'; g.fillRect(0, 0, TS, TS);
    for (let x = 0; x < TS; x += 6 + R() * 6) { g.globalAlpha = 0.6; g.fillStyle = R() < 0.5 ? '#4a2e18' : '#87582f'; g.fillRect(x, 0, 2 + R() * 3, TS); } g.globalAlpha = 1;
    for (let i = 0; i < 10; i++) { g.globalAlpha = 0.5; g.fillStyle = '#3e2613'; g.fillRect(R() * TS, R() * TS, 10 + R() * 14, 2); } g.globalAlpha = 1;
    blobs(6, '#f4f8fc', 3, 8, 0.8, 0, 0, 24, TS, 2.5);
  };
  tiles[TILE.WOOD_END] = () => {
    g.fillStyle = '#c49260'; g.fillRect(0, 0, TS, TS);
    for (let r = 60; r > 4; r -= 7) { g.strokeStyle = '#8f6239'; g.globalAlpha = 0.6; g.lineWidth = 2; g.beginPath(); g.arc(64, 64, r, 0, Math.PI * 2); g.stroke(); } g.globalAlpha = 1;
  };
  tiles[TILE.ICE] = () => {
    const gr = g.createLinearGradient(0, 0, TS, TS); gr.addColorStop(0, '#c9ecfb'); gr.addColorStop(0.5, '#9fd6f2'); gr.addColorStop(1, '#bfe6f8'); g.fillStyle = gr; g.fillRect(0, 0, TS, TS);
    for (let i = 0; i < 6; i++) { g.globalAlpha = 0.35; g.strokeStyle = '#ffffff'; g.lineWidth = 6 + R() * 8; const o = R() * TS * 2 - TS; g.beginPath(); g.moveTo(o, 0); g.lineTo(o + TS, TS); g.stroke(); } g.globalAlpha = 1;
    for (let i = 0; i < 5; i++) crack(R() * TS, R() * TS, 8, '#ffffff', 1.2, 0.85);
    blobs(14, '#ffffff', 1.5, 3.5, 0.6);
  };
  tiles.forEach((fn, i) => {
    if (!fn) return;
    g.save(); g.translate((i % 4) * TS, Math.floor(i / 4) * TS); g.beginPath(); g.rect(0, 0, TS, TS); g.clip(); fn(); g.restore();
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

export const GLSL_NOISE = /* glsl */`
float wHash(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float wNoise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(wHash(i+vec3(0,0,0)),wHash(i+vec3(1,0,0)),f.x),mix(wHash(i+vec3(0,1,0)),wHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(wHash(i+vec3(0,0,1)),wHash(i+vec3(1,0,1)),f.x),mix(wHash(i+vec3(0,1,1)),wHash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float wCaustic(vec2 p, float t){
  p *= 0.45; vec2 q = p; float c = 0.0;
  for (int i = 0; i < 3; i++) { q += vec2(sin(q.y*1.3 + t*0.7 + float(i)), cos(q.x*1.1 - t*0.6 + float(i)*1.7))*0.7; c += abs(sin(q.x*2.0) * sin(q.y*2.0)); }
  return pow(clamp(1.0 - c/3.0, 0.0, 1.0), 5.0) * 4.0;
}`;

// Adds paint splotches, snow sparkle and underwater caustics to a MeshStandardMaterial.
export function decorateBlockMaterial(m) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, worldUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPaint; attribute float aSpark; varying vec4 vPaint; varying float vSpark; varying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = aPaint; vSpark = aSpark; vWPos = (modelMatrix * vec4(position, 1.0)).xyz; vWNrm = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uSunDir; uniform float uWaterY; varying vec4 vPaint; varying float vSpark; varying vec3 vWPos; varying vec3 vWNrm;\n' + GLSL_NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float pm = 0.0;
        if (vPaint.a > 0.01) {
          vec3 pp = vWPos + vPaint.rgb * 13.0;
          float n = wNoise(pp * 0.8) * 0.55 + wNoise(pp * 2.3 + 7.0) * 0.3 + wNoise(pp * 6.5) * 0.15;
          float th = 0.66 - vPaint.a * 0.62;
          pm = smoothstep(th, th + 0.035, n);
          float drip = smoothstep(0.0, 0.03, n - th - 0.08);
          diffuseColor.rgb = mix(diffuseColor.rgb, vPaint.rgb * (0.9 + 0.2 * drip), pm);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.28, pm);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 V = normalize(cameraPosition - vWPos);
          float h = wHash(floor(vWPos * 16.0));
          vec3 Rf = reflect(-V, normalize(vWNrm));
          float tw = 0.5 + 0.5 * sin(uTime * 4.0 + h * 60.0);
          float glint = step(0.975, h) * pow(max(dot(Rf, uSunDir), 0.0), 5.0) * vSpark * (1.0 - pm) * tw;
          totalEmissiveRadiance += vec3(1.0, 0.96, 0.88) * glint * 2.2;
          if (vWPos.y < uWaterY) {
            float depthF = clamp(1.0 - (uWaterY - vWPos.y) / 10.0, 0.25, 1.0);
            totalEmissiveRadiance += vec3(0.55, 0.85, 1.0) * wCaustic(vWPos.xz, uTime) * 0.28 * depthF * diffuseColor.rgb;
          }
        }`);
  };
  return m;
}

// faces: normal, u, v (u x v = normal), base offset
const FACES = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1], b: [1, 0, 0], kind: 1 },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], b: [0, 0, 0], kind: 1 },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0], b: [0, 1, 0], kind: 0 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], b: [0, 0, 0], kind: 2 },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], b: [0, 0, 1], kind: 1 },
  { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0], b: [0, 0, 0], kind: 1 },
];
const AO_LEVEL = [0.42, 0.62, 0.8, 1.0];
const CH = 8, NC = N / CH, YMIN = -4;
const PAD = 2 / TS;

// low-poly snowy pine, merged into one vertex-coloured geometry
function pineGeometry() {
  const R = rng(4242), parts = [];
  const add = (geo, col, jitter) => {
    geo = geo.toNonIndexed(); const pos = geo.attributes.position; const c = new THREE.Color(col);
    if (jitter) for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < jitter.top) { const k = 1 + (R() - 0.5) * 0.22; pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k); pos.setY(i, y - R() * jitter.droop); } }
    const cols = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) { const v = 0.92 + R() * 0.12; cols[i * 3] = c.r * v; cols[i * 3 + 1] = c.g * v; cols[i * 3 + 2] = c.b * v; }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)); geo.deleteAttribute('uv'); geo.deleteAttribute('normal'); parts.push(geo);
  };
  const greens = [0x1f4a34, 0x26573c, 0x2c6444, 0x33704b];
  for (let i = 0; i < 4; i++) {
    const r = 2.9 - i * 0.62, h = 2.7 - i * 0.12, y = i * 1.7;
    const cone = new THREE.ConeGeometry(r, h, 9, 1); cone.translate(0, y + h / 2, 0); cone.rotateY(i * 0.7);
    add(cone, greens[i], { top: y + h * 0.4, droop: 0.35 });
    const hc = h * 0.52, cap = new THREE.ConeGeometry(r * 0.52 * 1.08, hc, 9, 1); cap.translate(0, y + h - hc / 2 + 0.05, 0); cap.rotateY(i * 0.7);
    add(cap, 0xf6faff, { top: y + h - hc + 0.2, droop: 0.25 });
  }
  let count = 0; for (const p of parts) count += p.attributes.position.count;
  const P = new Float32Array(count * 3), C = new Float32Array(count * 3); let o = 0;
  for (const p of parts) { P.set(p.attributes.position.array, o * 3); C.set(p.attributes.color.array, o * 3); o += p.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.computeVertexNormals();
  return g;
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,220,150,1)'); gr.addColorStop(0.3, 'rgba(255,180,90,0.5)'); gr.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.blocks = new Map(); this.paint = new Map(); this.paintAmt = new Map();
    this.land = new Uint8Array(N * N);
    this.atlas = makeAtlas();
    this.material = decorateBlockMaterial(new THREE.MeshStandardMaterial({ map: this.atlas, vertexColors: true, roughness: 0.88, metalness: 0 }));
    this.iceMaterial = decorateBlockMaterial(new THREE.MeshStandardMaterial({ map: this.atlas, vertexColors: true, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.86 }));
    this.mesh = new THREE.Group(); scene.add(this.mesh); // holds the chunk meshes
    this.chunks = Array.from({ length: NC * NC }, () => ({ solid: null, ice: null }));
    this.chunkDirty = new Uint8Array(NC * NC).fill(1);
    this.trees = []; this.treeGroup = new THREE.Group(); scene.add(this.treeGroup);
    this.decor = new THREE.Group(); scene.add(this.decor);
    this.dirty = true; this.version = 0;
  }
  isLand(ix, iz) { return ix >= 0 && iz >= 0 && ix < N && iz < N && this.land[ix * N + iz] === 1; }
  get(ix, iy, iz) { return this.blocks.get(key(ix, iy, iz)) || 0; }
  markDirty(ix, iz) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const x = ix + dx, z = iz + dz; if (x < 0 || z < 0 || x >= N || z >= N) continue;
      this.chunkDirty[Math.floor(x / CH) * NC + Math.floor(z / CH)] = 1;
    }
    this.dirty = true;
  }
  set(ix, iy, iz, t) {
    const k = key(ix, iy, iz);
    if (t) this.blocks.set(k, t); else { this.blocks.delete(k); this.paint.delete(k); this.paintAmt.delete(k); }
    this.markDirty(ix, iz); this.version++;
  }
  solid(ix, iy, iz) {
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) return true;
    if (iy >= MAXY) return false;
    if (iy <= -5) return true;
    if (iy < 0 && this.land[ix * N + iz]) return true;
    return this.blocks.has(key(ix, iy, iz));
  }
  // first solid cell along a ray (grid DDA). Returns {x,y,z,nx,ny,nz,t} or null.
  raycast(o, d, maxT) {
    let px = (o.x + HW) / CELL, py = o.y / CELL, pz = (o.z + HW) / CELL;
    let ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    const sx = d.x > 0 ? 1 : -1, sy = d.y > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1;
    const tdx = d.x ? Math.abs(CELL / d.x) : Infinity, tdy = d.y ? Math.abs(CELL / d.y) : Infinity, tdz = d.z ? Math.abs(CELL / d.z) : Infinity;
    let tx = d.x ? (d.x > 0 ? (ix + 1 - px) : (px - ix)) * tdx : Infinity;
    let ty = d.y ? (d.y > 0 ? (iy + 1 - py) : (py - iy)) * tdy : Infinity;
    let tz = d.z ? (d.z > 0 ? (iz + 1 - pz) : (pz - iz)) * tdz : Infinity;
    let t = 0, nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < 256; i++) {
      if (this.solid(ix, iy, iz)) return { x: ix, y: iy, z: iz, nx, ny, nz, t };
      if (tx < ty && tx < tz) { ix += sx; t = tx; tx += tdx; nx = -sx; ny = 0; nz = 0; }
      else if (ty < tz) { iy += sy; t = ty; ty += tdy; nx = 0; ny = -sy; nz = 0; }
      else { iz += sz; t = tz; tz += tdz; nx = 0; ny = 0; nz = -sz; }
      if (t > maxT) return null;
    }
    return null;
  }
  // paint builds up in splotches: more hits = more coverage; a new colour takes over
  paintBlock(ix, iy, iz, color) {
    const k = key(ix, iy, iz);
    if (!this.blocks.has(k)) return;
    const prev = this.paint.get(k), amt = this.paintAmt.get(k) || 0;
    this.paintAmt.set(k, prev === color ? Math.min(1, amt + 0.3) : Math.max(0.32, amt * 0.6));
    this.paint.set(k, color);
    this.markDirty(ix, iz);
  }
  rebuild() {
    for (let ci = 0; ci < NC * NC; ci++) if (this.chunkDirty[ci]) { this.buildChunk(ci); this.chunkDirty[ci] = 0; }
    this.dirty = false;
  }
  buildChunk(ci) {
    const cx0 = Math.floor(ci / NC) * CH, cz0 = (ci % NC) * CH;
    const out = [mkBuf(), mkBuf()]; // solid, ice
    const col = new THREE.Color(), pc = new THREE.Color();
    for (let x = cx0; x < cx0 + CH; x++) for (let z = cz0; z < cz0 + CH; z++) for (let y = YMIN; y < MAXY; y++) {
      const k = key(x, y, z), t = this.blocks.get(k); if (!t) continue;
      const B = out[t === T.ICE ? 1 : 0];
      const hv = Math.sin(k * 12.9898) * 43758.5453, vary = 0.95 + (hv - Math.floor(hv)) * 0.07;
      const pHex = this.paint.get(k), pAmt = pHex === undefined ? 0 : this.paintAmt.get(k);
      if (pHex !== undefined) pc.setHex(pHex);
      for (const f of FACES) {
        const fx = x + f.n[0], fy = y + f.n[1], fz = z + f.n[2];
        if (this.solid(fx, fy, fz)) { const nt = this.get(fx, fy, fz); if (!(t !== T.ICE && nt === T.ICE)) continue; }
        if (t === T.ICE && this.get(fx, fy, fz) === T.ICE) continue;
        const tile = FACE_TILES[t][f.kind], tu = (tile % 4) / 4, tv = 1 - (Math.floor(tile / 4) + 1) / 4;
        const spark = SPARK[t][f.kind];
        const shade = f.kind === 2 ? 0.75 : 1;
        const ao = [0, 0, 0, 0], base = B.pos.length / 3;
        for (let c = 0; c < 4; c++) {
          const a = c === 1 || c === 2 ? 1 : 0, b = c >= 2 ? 1 : 0;
          const su = a ? 1 : -1, sv = b ? 1 : -1;
          const s1 = this.solid(fx + f.u[0] * su, fy + f.u[1] * su, fz + f.u[2] * su) ? 1 : 0;
          const s2 = this.solid(fx + f.v[0] * sv, fy + f.v[1] * sv, fz + f.v[2] * sv) ? 1 : 0;
          const cc = this.solid(fx + f.u[0] * su + f.v[0] * sv, fy + f.u[1] * su + f.v[1] * sv, fz + f.u[2] * su + f.v[2] * sv) ? 1 : 0;
          ao[c] = s1 && s2 ? 0 : 3 - (s1 + s2 + cc);
          const lx = f.b[0] + f.u[0] * a + f.v[0] * b, ly = f.b[1] + f.u[1] * a + f.v[1] * b, lz = f.b[2] + f.u[2] * a + f.v[2] * b;
          B.pos.push((x + lx) * CELL - HW, (y + ly) * CELL, (z + lz) * CELL - HW);
          B.nrm.push(f.n[0], f.n[1], f.n[2]);
          let U, V;
          if (f.kind === 1) { U = f.n[0] !== 0 ? (f.n[0] > 0 ? 1 - lz : lz) : (f.n[2] > 0 ? lx : 1 - lx); V = ly; } else { U = lx; V = lz; }
          B.uv.push(tu + (PAD + U * (1 - 2 * PAD)) / 4, tv + (PAD + V * (1 - 2 * PAD)) / 4);
          const l = AO_LEVEL[ao[c]] * vary * shade;
          col.setRGB(l, l, l); B.col.push(col.r, col.g, col.b);
          if (pHex !== undefined) B.paint.push(pc.r, pc.g, pc.b, pAmt); else B.paint.push(0, 0, 0, 0);
          B.spark.push(spark);
        }
        // flip the quad when it makes the AO gradient smoother
        if (ao[0] + ao[2] > ao[1] + ao[3]) B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        else B.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
      }
    }
    const ch = this.chunks[ci];
    ['solid', 'ice'].forEach((name, i) => {
      const B = out[i], old = ch[name];
      if (old) { this.mesh.remove(old); old.geometry.dispose(); ch[name] = null; }
      if (!B.idx.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
      g.setAttribute('aPaint', new THREE.Float32BufferAttribute(B.paint, 4));
      g.setAttribute('aSpark', new THREE.Float32BufferAttribute(B.spark, 1));
      g.setIndex(B.idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, i ? this.iceMaterial : this.material);
      m.castShadow = true; m.receiveShadow = true;
      this.mesh.add(m); ch[name] = m;
    });
  }
  // trees, snowmen, flags and lanterns (looks only, no collision)
  dress() {
    this.treeGroup.clear(); this.decor.clear();
    if (this.trees.length) {
      if (!this.pineGeo) this.pineGeo = pineGeometry();
      const im = new THREE.InstancedMesh(this.pineGeo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 }), this.trees.length);
      const R = rng(99), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      this.trees.forEach((t, i) => { q.setFromAxisAngle(up, R() * Math.PI * 2); s.setScalar(t.s); p.set(cx(t.x), 3.3, cx(t.z)); im.setMatrixAt(i, m.compose(p, q, s)); });
      im.castShadow = true; im.receiveShadow = true; this.treeGroup.add(im);
    }
    const team = { g: 0xff4fb0, h: 0x6fe03a };
    const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
    const glow = this.glowTex || (this.glowTex = glowTexture());
    for (const [id, b] of Object.entries(BASES)) {
      // snowmen guarding the back of each fort
      for (const dz of [-5, 5]) {
        const sm = snowman(std, team[id]); sm.position.set(cx(b.x - 5 * b.open), 0, cx(b.z + dz)); sm.rotation.y = b.open > 0 ? Math.PI / 2 : -Math.PI / 2; this.decor.add(sm);
      }
      // team flags on the back towers
      for (const dz of [-3, 3]) {
        const f = flag(std, team[id]); f.position.set(cx(b.x - 4 * b.open), 4, cx(b.z + dz)); f.rotation.y = b.open > 0 ? 0 : Math.PI; this.decor.add(f);
      }
      // lanterns either side of the doorway
      for (const dz of [-2, 2]) {
        const l = lantern(std, glow); l.position.set(cx(b.x + 4 * b.open), 4, cx(b.z + dz)); this.decor.add(l);
      }
    }
    this.decor.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }
  generate(seed, makeTree) { // makeTree is no longer needed: pines are built here
    this.blocks.clear(); this.paint.clear(); this.paintAmt.clear(); this.chunkDirty.fill(1);
    const R = rng(seed);
    const both = (x, z, f) => { f(x, z); f(N - 1 - x, z); };
    // ---- land / water: a rounded island with a wiggly (mirrored) coast
    const forced = [...Object.values(BASES).map(b => [b.x, b.z, 8]), ...CRATES.filter(c => c.item !== 'whistle').map(c => [c.x, c.z, 2.5]), ...PEAKS.map(p => [p.x, p.z, p.r + 2])];
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) {
      const dx = Math.abs(x - MID), dz = z - MID, a = Math.atan2(dz, dx);
      const sq = Math.cbrt(dx ** 3 + Math.abs(dz) ** 3), eu = Math.hypot(dx, dz), d = sq * 0.55 + eu * 0.45;
      const coast = 47 + 2.6 * Math.sin(3 * a + 1) + 2 * Math.sin(5 * a + 2.2) + 1.3 * Math.sin(11 * a + 0.5);
      let land = d < coast && Math.min(x, z, N - 1 - x, N - 1 - z) >= 4;
      if (forced.some(([fx, fz, r]) => Math.hypot(x - fx, z - fz) < r)) land = true;
      const lx = (x - MID) / LAKE.rx, lz = (z - MID) / LAKE.rz;
      if (lx * lx + lz * lz < 1) land = false;
      if (Math.hypot(x - MID, z - MID) < LAKE.island) land = true;
      if (x >= RIVER.x0 && x <= RIVER.x1 && (z < MID - LAKE.rz + 1 || z > MID + LAKE.rz - 1)) land = false;
      for (const p of PONDS) if (Math.hypot(x - p.x, z - p.z) < p.r) land = false;
      this.land[x * N + z] = land ? 1 : 0;
    }
    const isW = (x, z) => x >= 0 && z >= 0 && x < N && z < N && !this.land[x * N + z];
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) {
      if (!this.land[x * N + z]) continue;
      this.set(x, -1, z, T.GROUND);
      if (isW(x + 1, z) || isW(x - 1, z) || isW(x, z + 1) || isW(x, z - 1)) for (let y = -2; y >= -4; y--) this.set(x, y, z, T.CLIFF);
    }
    // ice bridges over the river, ice floes in the sea, a frozen rim on each pond
    for (const bz of RIVER.bridges) for (let bx = RIVER.x0; bx <= RIVER.x1; bx++) this.set(bx, -1, bz, T.ICE);
    for (let i = 0; i < 26; i++) { const s = Math.floor(R() * 4), p = 4 + Math.floor(R() * (N - 8)), d = 1 + Math.floor(R() * 3); const [x, z] = [[d, p], [N - 1 - d, p], [p, d], [p, N - 1 - d]][s]; if (!this.isLand(x, z)) this.set(x, -1, z, T.ICE); }
    for (const p of PONDS) for (let dx = -5; dx <= 5; dx++) for (let dz = -5; dz <= 5; dz++) {
      const d = Math.hypot(dx, dz); if (d < p.r - 1.6 || d >= p.r) continue;
      if (((dx * 7 + dz * 13) & 3) !== 0) this.set(p.x + dx, -1, p.z + dz, T.ICE);
    }
    const reserved = (x, z, pad) => Object.values(BASES).some(b => Math.abs(b.x - x) <= 6 + pad && Math.abs(b.z - z) <= 7 + pad)
      || CRATES.some(c => Math.abs(c.x - x) <= 1.5 + pad && Math.abs(c.z - z) <= 1.5 + pad)
      || PEAKS.some(p => Math.hypot(p.x - x, p.z - z) <= p.r + pad)
      || (x >= RIVER.x0 - 1 - pad && x <= RIVER.x1 + 1 + pad);
    // ---- forts: outer wall with a gate toward the middle, corner towers, a lookout in the back
    for (const b of Object.values(BASES)) {
      for (let dx = -4; dx <= 4; dx++) for (let dz = -5; dz <= 5; dz++) {
        const edgeX = Math.abs(dx) === 4, edgeZ = Math.abs(dz) === 5;
        if (!edgeX && !edgeZ) continue;
        if (dx === 4 * b.open && Math.abs(dz) <= 1) continue; // gate
        this.set(b.x + dx, 0, b.z + dz, T.SNOW);
        if (!(dx === -4 * b.open && Math.abs(dz) <= 1)) this.set(b.x + dx, 1, b.z + dz, T.SNOW);
        if (edgeX && edgeZ) { this.set(b.x + dx, 2, b.z + dz, T.SNOW); this.set(b.x + dx, 3, b.z + dz, T.SNOW); }
      }
      // steps up to the back wall so you can shoot over it
      for (let dz = -1; dz <= 1; dz++) this.set(b.x - 3 * b.open, 0, b.z + dz, T.BUILT);
      // little stone bunker in front of the gate
      for (let dz = -2; dz <= 2; dz++) if (dz) this.set(b.x + 7 * b.open, 0, b.z + dz, T.STONE);
    }
    // ---- big snowy peaks with rock cores (cannon crates on top)
    for (const p of PEAKS) {
      const r = Math.ceil(p.r);
      for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
        const d = Math.hypot(dx, dz); if (d > p.r) continue;
        const h = Math.max(1, Math.min(p.h, Math.ceil(p.h * (1 - d / (p.r + 0.6)) + 0.4)));
        for (let y = 0; y < h; y++) this.set(p.x + dx, y, p.z + dz, y < h - 1 && d < p.r * 0.55 ? T.STONE : T.SNOW);
      }
    }
    // everything below is made for the left half and mirrored to the right
    const L = x => x < MID - 3;
    // ---- snow hills
    for (let i = 0, made = 0; i < 120 && made < 9; i++) {
      const hx = 6 + Math.floor(R() * (MID - 10)), hz = 6 + Math.floor(R() * (N - 12)), r = 2 + R() * 2.8, hm = R() < 0.45 ? 3 : 2;
      if (reserved(hx, hz, Math.ceil(r)) || !this.isLand(hx, hz)) continue;
      made++;
      for (let dx = -5; dx <= 5; dx++) for (let dz = -5; dz <= 5; dz++) {
        const d = Math.hypot(dx, dz); if (d > r) continue;
        const x = hx + dx, z = hz + dz; if (!L(x) || !this.isLand(x, z)) continue;
        const h = Math.max(1, Math.round(hm * (1 - d / (r + 0.5))));
        for (let y = 0; y < h; y++) both(x, z, (a, c) => this.set(a, y, c, T.SNOW));
      }
    }
    // ---- old walls / ruins for cover
    for (let i = 0, made = 0; i < 80 && made < 11; i++) {
      const x = 6 + Math.floor(R() * (MID - 10)), z = 6 + Math.floor(R() * (N - 12)), len = 3 + Math.floor(R() * 4), alongX = R() < 0.5, tall = R() < 0.35 ? 2 : 1, t = R() < 0.4 ? T.STONE : T.BUILT;
      let ok = true;
      for (let k = 0; k < len; k++) { const a = alongX ? x + k : x, c = alongX ? z : z + k; if (!L(a) || !this.isLand(a, c) || reserved(a, c, 1) || this.get(a, 0, c)) ok = false; }
      if (!ok) continue;
      made++;
      for (let k = 0; k < len; k++) { const a = alongX ? x + k : x, c = alongX ? z : z + k; for (let y = 0; y < (k === 0 || k === len - 1 ? tall + 1 : tall); y++) both(a, c, (u, v) => this.set(u, y, v, t)); }
    }
    // ---- stones
    for (let i = 0; i < 24; i++) {
      const x = 5 + Math.floor(R() * (MID - 9)), z = 5 + Math.floor(R() * (N - 10));
      if (!L(x) || reserved(x, z, 1) || !this.isLand(x, z) || this.get(x, 0, z)) continue;
      both(x, z, (a, c) => this.set(a, 0, c, T.STONE));
      if (R() < 0.5 && this.isLand(x + 1, z) && L(x + 1)) both(x + 1, z, (a, c) => this.set(a, 0, c, T.STONE));
      if (R() < 0.3) both(x, z, (a, c) => this.set(a, 1, c, T.STONE));
    }
    // ---- pine forests (clumps)
    this.trees = [];
    const clumps = Array.from({ length: 7 }, () => [6 + R() * (MID - 12), 6 + R() * (N - 12)]);
    for (let i = 0; i < 500 && this.trees.length < 110; i++) {
      const [cxm, czm] = R() < 0.75 ? clumps[Math.floor(R() * clumps.length)] : [6 + R() * (MID - 12), 6 + R() * (N - 12)];
      const x = Math.round(cxm + (R() - 0.5) * 14), z = Math.round(czm + (R() - 0.5) * 14);
      if (!L(x) || x < 4 || z < 4 || z > N - 5 || reserved(x, z, 1) || !this.isLand(x, z) || this.get(x, 0, z)) continue;
      let near = false; for (const t of this.trees) if (Math.abs(t.x - x) < 3 && Math.abs(t.z - z) < 3) near = true;
      if (near) continue;
      const s = 0.75 + R() * 0.6;
      both(x, z, (a, c) => { this.set(a, 0, c, T.WOOD); this.set(a, 1, c, T.WOOD); this.trees.push({ x: a, z: c, s }); });
    }
    this.dress();
    this.rebuild();
  }
}

function mkBuf() { return { pos: [], nrm: [], uv: [], col: [], paint: [], spark: [], idx: [] }; }

function snowman(std, scarf) {
  const g = new THREE.Group(), snow = std(0xf7fbff, { roughness: 0.95 }), coal = std(0x1c1c22), wood = std(0x5b3a22);
  [[0.95, 0.9], [0.68, 2.2], [0.48, 3.15]].forEach(([r, y]) => { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), snow); s.position.y = y; s.scale.y = 0.92; g.add(s); });
  for (const sx of [-0.17, 0.17]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), coal); e.position.set(sx, 3.27, 0.42); g.add(e); }
  for (const y of [1.95, 2.25, 2.55]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), coal); b.position.set(0, y, 0.66 - Math.abs(y - 2.25) * 0.2); g.add(b); }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5, 8), std(0xff8a1f)); nose.rotation.x = Math.PI / 2; nose.position.set(0, 3.15, 0.68); g.add(nose);
  const sc = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.11, 8, 20), std(scarf)); sc.rotation.x = Math.PI / 2; sc.position.y = 2.75; g.add(sc);
  const tailS = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 0.08), std(scarf)); tailS.position.set(0.3, 2.45, 0.42); tailS.rotation.z = 0.25; g.add(tailS);
  for (const sx of [-1, 1]) { const a = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.3, 5), wood); a.position.set(sx * 0.95, 2.45, 0); a.rotation.z = sx * -1.0; g.add(a); }
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.06, 16), coal); brim.position.y = 3.55; g.add(brim);
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.5, 16), coal); hat.position.y = 3.82; g.add(hat);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.1, 16), std(scarf)); band.position.y = 3.65; g.add(band);
  return g;
}

function flag(std, color) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.4, 8), std(0xd8dde3, { metalness: 0.6, roughness: 0.35 })); pole.position.y = 1.7; g.add(pole);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), std(0xffd34d, { metalness: 0.7, roughness: 0.3 })); ball.position.y = 3.45; g.add(ball);
  const geo = new THREE.PlaneGeometry(1.7, 1.05, 14, 4); geo.translate(0.85, 0, 0);
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = worldUniforms.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float w = position.x / 1.7;
      transformed.z += sin(position.x * 3.2 - uTime * 6.0) * 0.18 * w + sin(position.y * 2.0 - uTime * 4.0) * 0.05 * w;
      transformed.y -= w * w * 0.12;`);
  };
  const cloth = new THREE.Mesh(geo, m); cloth.position.set(0.05, 2.75, 0); g.add(cloth);
  return g;
}

function lantern(std, glowTex) {
  const g = new THREE.Group();
  const dark = std(0x2b2f36, { metalness: 0.5, roughness: 0.5 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.9, 6), dark); post.position.y = 0.45; g.add(post);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.25, 4), dark); cap.position.y = 1.42; cap.rotation.y = Math.PI / 4; g.add(cap);
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.3), new THREE.MeshStandardMaterial({ color: 0xffd08a, emissive: 0xffa53a, emissiveIntensity: 2.4 })); core.position.y = 1.1; g.add(core);
  const snowCap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.09, 4), std(0xffffff)); snowCap.position.y = 1.58; snowCap.rotation.y = Math.PI / 4; g.add(snowCap);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85 })); s.scale.set(2.6, 2.6, 1); s.position.y = 1.1; g.add(s);
  return g;
}
