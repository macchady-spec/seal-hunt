// Snowy island made of 2-unit blocks (Minecraft-style). Both devices generate the same island
// from the same seed; after that only block changes are sent.
import * as THREE from 'three';

export const CELL = 2, N = 64, HW = (N * CELL) / 2, MAXY = 10, WATER_Y = -0.4;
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

// fixed places
export const BASES = { g: { x: 10, z: 32, open: 1 }, h: { x: 53, z: 32, open: -1 } };
export const SPAWN = { g: [cx(10), 0.05, cx(32)], h: [cx(53), 0.05, cx(32)] };
export const CRATES = [
  { x: 31, z: 31, item: 'whistle' },
  { x: 22, z: 14, item: 'paint' }, { x: 41, z: 14, item: 'paint' },
  { x: 22, z: 49, item: 'paint' }, { x: 41, z: 49, item: 'paint' },
  { x: 16, z: 22, item: 'paint' }, { x: 47, z: 42, item: 'paint' },
  { x: 36, z: 6, item: 'cannon' }, { x: 27, z: 57, item: 'cannon' },
].map(c => ({ ...c, wx: cx(c.x), wz: cx(c.z) }));

// fish swim in the lake, the two rivers and the sea corners
export const FISH_N = 14;
export function fishPos(i, t, out) {
  if (i < 6) { const a = t * 0.35 + i * (Math.PI / 3), r = 9 + Math.sin(i) * 0.8; return out.set(Math.cos(a) * r, -2.2 - (i % 3) * 1.4 + Math.sin(t + i) * 0.4, Math.sin(a) * r * 0.72); }
  if (i < 10) { const s = i < 8 ? -1 : 1; return out.set(Math.sin(t * 0.5 + i) * 0.6, -2.5 - (i % 2) * 1.5, s * (35 + Math.sin(t * 0.25 + i * 2) * 14)); }
  const k = i - 10, sx = k % 2 ? 1 : -1, sz = k < 2 ? -1 : 1, a = t * 0.6 + k;
  return out.set(sx * 59 + Math.cos(a) * 2.2, -2.5 + Math.sin(t + k) * 0.5, sz * 59 + Math.sin(a) * 2.2);
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.blocks = new Map(); this.paint = new Map(); this.idx = new Map();
    this.land = new Uint8Array(N * N);
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, CELL, CELL), new THREE.MeshStandardMaterial({ roughness: 0.9 }), 9000);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
    this.trees = []; this.treeGroup = new THREE.Group(); scene.add(this.treeGroup);
    this.dirty = true; this.version = 0;
  }
  isLand(ix, iz) { return ix >= 0 && iz >= 0 && ix < N && iz < N && this.land[ix * N + iz] === 1; }
  get(ix, iy, iz) { return this.blocks.get(key(ix, iy, iz)) || 0; }
  set(ix, iy, iz, t) {
    const k = key(ix, iy, iz);
    if (t) this.blocks.set(k, t); else { this.blocks.delete(k); this.paint.delete(k); }
    this.dirty = true; this.version++;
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
  baseColor(k, t, c) {
    const h = Math.sin(k * 12.9898) * 43758.5453; const n = h - Math.floor(h);
    return c.setHex(BASE[t]).multiplyScalar(0.93 + n * 0.07);
  }
  paintBlock(ix, iy, iz, color) {
    const k = key(ix, iy, iz), t = this.blocks.get(k);
    if (!t) return;
    const c = new THREE.Color(), prev = this.paint.get(k);
    if (prev !== undefined) c.setHex(prev); else this.baseColor(k, t, c);
    c.lerp(new THREE.Color(color), 0.6);
    this.paint.set(k, c.getHex());
    const i = this.idx.get(k);
    if (i !== undefined) { this.mesh.setColorAt(i, c); this.mesh.instanceColor.needsUpdate = true; }
  }
  rebuild() {
    const m = new THREE.Matrix4(), c = new THREE.Color();
    let i = 0; this.idx.clear();
    for (const [k, t] of this.blocks) {
      const y = (k % 32) - 8, xz = (k - (k % 32)) / 32, z = xz % N, x = (xz - z) / N;
      if (this.solid(x, y + 1, z) && this.solid(x, y - 1, z) && this.solid(x + 1, y, z) && this.solid(x - 1, y, z) && this.solid(x, y, z + 1) && this.solid(x, y, z - 1)) continue;
      if (i >= 9000) break;
      m.makeTranslation(cx(x), y * CELL + CELL / 2, cx(z));
      this.mesh.setMatrixAt(i, m);
      const p = this.paint.get(k);
      if (p !== undefined) c.setHex(p); else this.baseColor(k, t, c);
      this.mesh.setColorAt(i, c); this.idx.set(k, i); i++;
    }
    this.mesh.count = i;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.dirty = false;
  }
  generate(seed, makeTree) {
    this.blocks.clear(); this.paint.clear();
    const R = rng(seed);
    // land / water
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) {
      const edge = Math.min(x, z, N - 1 - x, N - 1 - z);
      let land = edge >= 4;
      const lx = (x - 31.5) / 9.5, lz = (z - 31.5) / 7.5;
      if (lx * lx + lz * lz < 1) land = false;
      if (Math.hypot(x - 31.5, z - 31.5) < 2.3) land = true; // little island
      if ((x === 31 || x === 32) && (z < 26 || z > 37)) land = false; // rivers north + south
      this.land[x * N + z] = land ? 1 : 0;
    }
    const isW = (x, z) => x >= 0 && z >= 0 && x < N && z < N && !this.land[x * N + z];
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) {
      if (!this.land[x * N + z]) continue;
      this.set(x, -1, z, T.GROUND);
      if (isW(x + 1, z) || isW(x - 1, z) || isW(x, z + 1) || isW(x, z - 1)) for (let y = -2; y >= -4; y--) this.set(x, y, z, T.CLIFF);
    }
    // ice bridges over the rivers
    for (const bz of [12, 13, 50, 51]) for (const bx of [31, 32]) this.set(bx, -1, bz, T.ICE);
    // a few ice floes in the sea
    for (let i = 0; i < 14; i++) { const s = Math.floor(R() * 4), p = 4 + Math.floor(R() * (N - 8)), d = Math.floor(R() * 3); const [x, z] = [[d, p], [N - 1 - d, p], [p, d], [p, N - 1 - d]][s]; this.set(x, -1, z, T.ICE); }
    // reserved spots: bases, crates, spawns
    const reserved = (x, z, pad) => Object.values(BASES).some(b => Math.abs(b.x - x) <= 5 + pad && Math.abs(b.z - z) <= 6 + pad) || CRATES.some(c => Math.abs(c.x - x) <= 1 + pad && Math.abs(c.z - z) <= 1 + pad);
    // forts at each base (U-shape, open toward the middle)
    for (const b of Object.values(BASES)) {
      for (let dx = -3; dx <= 3; dx++) for (let dz = -4; dz <= 4; dz++) {
        const edgeX = Math.abs(dx) === 3, edgeZ = Math.abs(dz) === 4;
        if (!edgeX && !edgeZ) continue;
        if (dx === 3 * b.open && Math.abs(dz) <= 1) continue; // doorway
        this.set(b.x + dx, 0, b.z + dz, T.SNOW);
        if (edgeX && edgeZ) this.set(b.x + dx, 1, b.z + dz, T.SNOW); // corner towers
      }
    }
    // snow hills
    for (let i = 0, made = 0; i < 60 && made < 9; i++) {
      const hx = 6 + Math.floor(R() * (N - 12)), hz = 6 + Math.floor(R() * (N - 12)), r = 2 + R() * 2.5, hm = R() < 0.4 ? 3 : 2;
      if (reserved(hx, hz, Math.ceil(r)) || !this.isLand(hx, hz)) continue;
      made++;
      for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
        const d = Math.hypot(dx, dz); if (d > r) continue;
        const x = hx + dx, z = hz + dz; if (!this.isLand(x, z)) continue;
        const h = Math.max(1, Math.round(hm * (1 - d / (r + 0.5))));
        for (let y = 0; y < h; y++) this.set(x, y, z, T.SNOW);
      }
    }
    // stones
    for (let i = 0; i < 16; i++) {
      const x = 5 + Math.floor(R() * (N - 10)), z = 5 + Math.floor(R() * (N - 10));
      if (reserved(x, z, 1) || !this.isLand(x, z) || this.get(x, 0, z)) continue;
      this.set(x, 0, z, T.STONE); if (R() < 0.5 && this.isLand(x + 1, z)) this.set(x + 1, 0, z, T.STONE); if (R() < 0.3) this.set(x, 1, z, T.STONE);
    }
    // pine trees
    this.trees = [];
    for (let i = 0; i < 120 && this.trees.length < 34; i++) {
      const x = 5 + Math.floor(R() * (N - 10)), z = 5 + Math.floor(R() * (N - 10));
      if (reserved(x, z, 1) || !this.isLand(x, z) || this.get(x, 0, z)) continue;
      let near = false; for (const t of this.trees) if (Math.abs(t.x - x) < 3 && Math.abs(t.z - z) < 3) near = true;
      if (near) continue;
      this.set(x, 0, z, T.WOOD); this.set(x, 1, z, T.WOOD);
      this.trees.push({ x, z, s: 0.8 + R() * 0.5 });
    }
    this.treeGroup.clear();
    if (makeTree) for (const t of this.trees) { const m = makeTree(t.s); m.position.set(cx(t.x), 3.6, cx(t.z)); this.treeGroup.add(m); }
    this.rebuild();
  }
}
