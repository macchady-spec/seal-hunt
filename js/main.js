// Seal Hunt: snow-fort paint battle for 2-4 players, free-for-all (+ practice robot).
// The host's device runs the rules (hearts, score, fish, crates, blocks, orca pack);
// each device moves its own animal and checks its own shots.
import * as THREE from 'three';
import { World, CELL, N, HW, MAXY, WATER_Y, T, BREAKABLE, gx, gy, cx, SPAWN, CRATES, FISH_N, fishPos } from './world.js?v=3';
import { makeSeal, makeBear, makeOrca, makeHeld, makeCrate, makeTree, makeNameTag, makePingMarker, makeDotTexture } from './models.js?v=3';
import { hostRoom, joinRoom, GUEST_SLOTS } from './net.js?v=8';
import { createEnvironment } from './env.js?v=3';
import { sfx, unlockAudio } from './sound.js?v=3';

const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const r2 = v => Math.round(v * 100) / 100;
// players: 'h' is the room leader, 'g' 'c' 'd' are friends. Everyone is against everyone.
const ALL_IDS = ['h', ...GUEST_SLOTS];
const ids = () => (st ? st.ids : []);
const foes = id => ids().filter(k => k !== id && P[k]);
const alive = id => st && st.dead[id] <= 0;
function nearestFoe(id, from, anyState = false) {
  let best = null, bd = 1e9;
  for (const k of foes(id)) { if (!anyState && !alive(k)) continue; const d = P[k].pos.distanceTo(from || P[id].pos); if (d < bd) { bd = d; best = P[k]; } }
  return best;
}

// ---------------------------------------------------------------- settings
const SEED = 20261219;
const C = {
  ROUND: 360, SPLATS_TO_WIN: 10, G: 26, REACH: 11,
  SNOW_START: 14, SNOW_MAX: 30, SNOW_REGEN: 2.5,
  RESPAWN: 4, INV: 2.5, FISH_HEAL: 2, FISH_RESPAWN: 15, CRATE_RESPAWN: 20, FISH_PER_WHISTLE: 5,
  PACK: 3, PACK_LIFE: 20, PACK_SPEED: 10.5, PACK_HP: 2,
  STREAK_WHISTLE: 3, STREAK_STORM: 4, STREAK_BEARS: 5, STORM_TIME: 5, GANG: 3, GANG_LIFE: 18, GANG_SPEED: 11.5, GANG_HP: 3, REGEN_DELAY: 6, REGEN_EVERY: 1.5, SPRINT: 1.4,
};
const CHARS = {
  seal: { name: 'Seal', emoji: '🦭', hp: 10, speed: 7.5, swim: 12, jump: 11, air: 30, w: 0.75, h: 1.4, eye: 1.25 },
  evil: { name: 'Evil Seal', emoji: '😈', hp: 10, speed: 7.5, swim: 12, jump: 11, air: 30, w: 0.75, h: 1.4, eye: 1.25 },
  bear: { name: 'Polar Bear', emoji: '🐻', hp: 12, speed: 9, swim: 7, jump: 11.5, air: 12, w: 0.95, h: 2.3, eye: 2.1 },
};
const W = {
  snow: { name: 'Snowballs', icon: '⚪', rate: 0.5, speed: 34, grav: 16, dmg: 2, r: 0.32 },
  paint: { name: 'Paint Blaster', icon: '🔫', rate: 0.15, speed: 62, grav: 5, dmg: 1, r: 0.22, ammo: 30 },
  cannon: { name: 'Splat Cannon', icon: '💣', rate: 0.9, speed: 36, grav: 14, dmg: 3, r: 0.6, ammo: 5, splash: 4.5 },
  storm: { name: 'Blizzard', icon: '🌨️', rate: 0, speed: 0, grav: 0, dmg: 2, r: 0.75, splash: 3.6 },
};
const PAINT = { h: 0x6fe03a, g: 0xff4fb0, c: 0xffb020, d: 0x4fc3ff };
const PAINT_CSS = { h: '#6fe03a', g: '#ff4fb0', c: '#ffb020', d: '#4fc3ff' };

// ---------------------------------------------------------------- scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const TOUCH = matchMedia('(pointer: coarse)').matches;
let pixRatio = Math.min(devicePixelRatio, TOUCH ? 1.5 : 2);
renderer.setPixelRatio(pixRatio);
renderer.setSize(innerWidth, innerHeight);
$('game').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 1000);
camera.rotation.order = 'YXZ';
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const world = new World(scene);
world.generate(SEED, makeTree);
const env = createEnvironment(scene, renderer, world);
// two extra spawn spots for players 3 and 4 (point-mirrored so they're fair); same on every device
function findSpawn(tx, tz) {
  for (let r = 0; r < 30; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const x = tx + dx, z = tz + dz; if (x < 3 || z < 3 || x > N - 4 || z > N - 4) continue;
    let ok = world.isLand(x, z);
    for (let ax = -1; ok && ax <= 1; ax++) for (let az = -1; ok && az <= 1; az++) ok = world.isLand(x + ax, z + az) && !world.solid(x + ax, 0, z + az) && !world.solid(x + ax, 1, z + az) && !world.solid(x + ax, 2, z + az);
    if (ok) return [cx(x), 0.05, cx(z)];
  }
  return SPAWN.h;
}
const SPAWNS = { h: SPAWN.h, g: SPAWN.g, c: findSpawn(40, 10), d: findSpawn(N - 1 - 40, N - 1 - 10) };

// fish
let fishMesh;
{
  const body = new THREE.ConeGeometry(0.32, 1.2, 7); body.rotateX(Math.PI / 2);
  fishMesh = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ color: 0xffa52a, emissive: 0x8a3a00, emissiveIntensity: 0.8 }), FISH_N);
  fishMesh.frustumCulled = false; scene.add(fishMesh);
}
// crates
const crateMeshes = CRATES.map(c => { const m = makeCrate(c.item); m.position.set(c.wx, c.y, c.wz); scene.add(m); return m; });

// particles (paint, snow puffs, bubbles)
const PART_N = 700;
const partPos = new Float32Array(PART_N * 3).fill(-9999), partCol = new Float32Array(PART_N * 3).fill(1);
const parts = Array.from({ length: PART_N }, () => ({ life: 0, v: new V3(), g: 1 }));
const partGeo = new THREE.BufferGeometry();
partGeo.setAttribute('position', new THREE.BufferAttribute(partPos, 3));
partGeo.setAttribute('color', new THREE.BufferAttribute(partCol, 3));
const partPts = new THREE.Points(partGeo, new THREE.PointsMaterial({ size: 0.5, vertexColors: true, map: makeDotTexture(), transparent: true, depthWrite: false }));
partPts.frustumCulled = false; scene.add(partPts);
let partI = 0;
function emit(p, n = 8, color = 0xffffff, speed = 4, grav = 1) {
  const c = new THREE.Color(color);
  for (let k = 0; k < n; k++) {
    const i = (partI = (partI + 1) % PART_N), q = parts[i];
    q.life = 0.6 + Math.random() * 0.6; q.g = grav;
    q.v.set((Math.random() * 2 - 1) * speed, Math.random() * speed, (Math.random() * 2 - 1) * speed);
    partPos[i * 3] = p.x; partPos[i * 3 + 1] = p.y; partPos[i * 3 + 2] = p.z;
    partCol[i * 3] = c.r; partCol[i * 3 + 1] = c.g; partCol[i * 3 + 2] = c.b;
  }
}
function updateParticles(dt) {
  for (let i = 0; i < PART_N; i++) {
    const q = parts[i]; if (q.life <= 0) continue;
    q.life -= dt; if (q.life <= 0) { partPos[i * 3 + 1] = -9999; continue; }
    q.v.y -= 14 * q.g * dt;
    partPos[i * 3] += q.v.x * dt; partPos[i * 3 + 1] += q.v.y * dt; partPos[i * 3 + 2] += q.v.z * dt;
  }
  partGeo.attributes.position.needsUpdate = true; partGeo.attributes.color.needsUpdate = true;
}

// projectiles (visual + hit checks)
const projGeo = new THREE.SphereGeometry(1, 10, 8);
const projs = [];
const iceGeo = new THREE.IcosahedronGeometry(1, 0);
const projMat = {};
function projMaterial(w, owner) {
  const k = w + owner; if (projMat[k]) return projMat[k];
  const col = w === 'snow' ? 0xffffff : w === 'storm' ? 0xcfefff : PAINT[owner];
  return (projMat[k] = new THREE.MeshStandardMaterial({ color: col, emissive: w === 'snow' ? 0x223344 : col, emissiveIntensity: w === 'snow' ? 0.15 : 0.55, roughness: w === 'storm' ? 0.15 : 0.45, flatShading: w === 'storm' }));
}
function spawnProj(owner, w, o, v, auth = false) {
  const m = new THREE.Mesh(w === 'storm' ? iceGeo : projGeo, projMaterial(w, owner));
  m.scale.setScalar(W[w].r); m.castShadow = true; m.position.fromArray(o); scene.add(m);
  projs.push({ owner, w, pos: new V3().fromArray(o), vel: new V3().fromArray(v), life: w === 'storm' ? 4 : 3, m, auth });
  if (w === 'storm') return;
  const p = P[owner];
  if (p) {
    p.anim.kick = 1; p.anim.mouth = Math.max(p.anim.mouth, 0.5);
    if (w === 'snow') emit(m.position, 3, 0xffffff, 1.5, 0.3); else muzzleFlash(m.position, PAINT[owner], w === 'cannon' ? 2.6 : 1.3);
    if (w === 'cannon') emit(m.position, 14, 0xffffff, 3, 0.2);
  }
  if (owner !== S.myId) { if (p && !p.under) p.revealT = 2.5; }
}
const owns = pr => (pr.auth ? S.sim : isLocalId(pr.owner));


// ---------------------------------------------------------------- effects: splats, footprints, flashes, damage numbers
const DOT = makeDotTexture();
function makeSplatTexture(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round';
  if (kind === 'foot') {
    g.beginPath(); g.ellipse(64, 78, 24, 34, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(38 + i * 26, 30, 11, 0, Math.PI * 2); g.fill(); }
  } else if (kind === 'ring') {
    g.lineWidth = 9; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 26, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(64, 4); g.lineTo(64, 40); g.moveTo(64, 88); g.lineTo(64, 124); g.moveTo(4, 64); g.lineTo(40, 64); g.moveTo(88, 64); g.lineTo(124, 64); g.stroke();
  } else {
    g.beginPath(); g.arc(64, 64, 30, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2, d = 26 + Math.random() * 30, r = 3 + Math.random() * 11;
      g.lineWidth = r * 0.9; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * d * 0.85, 64 + Math.sin(a) * d * 0.85); g.stroke();
      g.beginPath(); g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const SPLAT_TEX = [0, 1, 2].map(() => makeSplatTexture('splat')), FOOT_TEX = makeSplatTexture('foot'), RING_TEX = makeSplatTexture('ring');
const decalGeo = new THREE.PlaneGeometry(1, 1); decalGeo.rotateX(-Math.PI / 2);
function decalPool(n, life, additive = false) {
  const list = Array.from({ length: n }, () => {
    const m = new THREE.Mesh(decalGeo, new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    m.visible = false; m.renderOrder = 2; m.frustumCulled = false; scene.add(m); return { m, t: 0, op: 1, life };
  });
  let i = 0;
  return {
    add(x, y, z, sx, sz, color, tex, rot, op = 1, lifeT = life) {
      const d = list[(i = (i + 1) % n)], mat = d.m.material;
      if (mat.map !== tex) { mat.map = tex; mat.needsUpdate = true; }
      mat.color.setHex(color); mat.opacity = op; d.op = op; d.t = lifeT; d.life = lifeT;
      d.m.position.set(x, y, z); d.m.scale.set(sx, 1, sz); d.m.rotation.y = rot; d.m.visible = true; return d;
    },
    update(dt, pulse) {
      for (const d of list) if (d.m.visible) {
        d.t -= dt; if (d.t <= 0) { d.m.visible = false; continue; }
        d.m.material.opacity = d.op * Math.min(1, d.t / Math.min(2, d.life * 0.5));
        if (pulse) { const k = 1 + Math.sin(d.t * 18) * 0.08; d.m.scale.x = d.sx0 ? d.sx0 * k : d.m.scale.x; }
      }
    },
    clear() { list.forEach(d => (d.m.visible = false)); },
  };
}
const splats = decalPool(110, 45), prints = decalPool(160, 10), rings = decalPool(16, 1.2, true);
function groundSplat(pos, color, size) {
  // stick a paint splat on the top of the block under the impact (if there is one close below)
  const ix = gx(pos.x), iz = gx(pos.z);
  for (let iy = gy(pos.y + 0.3); iy >= gy(pos.y) - 2; iy--) {
    if (world.solid(ix, iy, iz) && !world.solid(ix, iy + 1, iz)) {
      const top = (iy + 1) * CELL;
      if (Math.abs(top - pos.y) < 1.6) splats.add(pos.x, top + 0.03, pos.z, size, size, color, SPLAT_TEX[(Math.random() * 3) | 0], Math.random() * 6.28, 0.95);
      return;
    }
  }
}
const flashes = Array.from({ length: 6 }, () => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: DOT, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  s.visible = false; s.renderOrder = 5; scene.add(s); return { s, t: 0 };
});
let flashI = 0;
function muzzleFlash(pos, color, size = 1.2) { const f = flashes[(flashI = (flashI + 1) % flashes.length)]; f.s.material.color.setHex(color); f.s.position.copy(pos); f.s.scale.setScalar(size); f.s.visible = true; f.t = 0.07; }
const dmgPool = Array.from({ length: 8 }, () => {
  const c = document.createElement('canvas'); c.width = 160; c.height = 80;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.scale.set(1.8, 0.9, 1); s.renderOrder = 10; s.visible = false; scene.add(s); return { s, c, tex, t: 0 };
});
let dmgI = 0;
function dmgNumber(pos, text, color) {
  const d = dmgPool[(dmgI = (dmgI + 1) % dmgPool.length)], g = d.c.getContext('2d');
  g.clearRect(0, 0, 160, 80); g.font = '900 52px system-ui, -apple-system, sans-serif'; g.textAlign = 'center'; g.lineJoin = 'round';
  g.lineWidth = 10; g.strokeStyle = '#13212e'; g.strokeText(text, 80, 60); g.fillStyle = color; g.fillText(text, 80, 60);
  d.tex.needsUpdate = true; d.s.position.copy(pos); d.s.position.x += (Math.random() - 0.5) * 0.8; d.t = 0.95; d.s.visible = true;
}
function updateFx(dt) {
  for (const f of flashes) if (f.s.visible) { f.t -= dt; if (f.t <= 0) f.s.visible = false; }
  for (const d of dmgPool) if (d.s.visible) {
    d.t -= dt; if (d.t <= 0) { d.s.visible = false; continue; }
    d.s.position.y += dt * 1.8; d.s.material.opacity = Math.min(1, d.t * 2.5);
    const k = d.t > 0.8 ? 1 + (d.t - 0.8) * 4 : 1; d.s.scale.set(1.8 * k, 0.9 * k, 1);
  }
  splats.update(dt); prints.update(dt); rings.update(dt);
}

// build ghost
const ghost = new THREE.Mesh(new THREE.BoxGeometry(CELL + 0.04, CELL + 0.04, CELL + 0.04), new THREE.MeshBasicMaterial({ color: 0x7dff9a, transparent: true, opacity: 0.35, depthWrite: false }));
ghost.visible = false; scene.add(ghost);
const digBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(CELL + 0.08, CELL + 0.08, CELL + 0.08)), new THREE.LineBasicMaterial({ color: 0xff4f6d }));
digBox.visible = false; scene.add(digBox);

// orca pack models
const orcaPool = Array.from({ length: 6 }, () => {
  const m = makeOrca(); const holder = new THREE.Group(); m.group.scale.setScalar(0.42); holder.add(m.group);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.2, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; holder.add(ring);
  holder.traverse(o => { if (o.isMesh) o.castShadow = true; });
  holder.visible = false; scene.add(holder);
  return { holder, m, ring };
});

const bearPool = Array.from({ length: 4 }, () => {
  const m = makeBear(); const holder = new THREE.Group(); m.group.scale.setScalar(0.8); holder.add(m.group);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.65, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; holder.add(ring);
  holder.traverse(o => { if (o.isMesh) o.castShadow = true; });
  holder.visible = false; scene.add(holder);
  return { holder, m, ring, ph: 0 };
});
const PACK = { o: { speed: () => C.PACK_SPEED, swim: 14, dmg: 1, cd: 1.4, reach: 2.2, w: 0.6, h: 1.1, hp: () => C.PACK_HP, hitR: 1.4, hitY: 0.6 },
  b: { speed: () => C.GANG_SPEED, swim: 7, dmg: 2, cd: 1.2, reach: 2.8, w: 0.85, h: 1.9, hp: () => C.GANG_HP, hitR: 1.7, hitY: 1.1 } };

// ---------------------------------------------------------------- session
const LS = { get: (k, d) => { try { return localStorage.getItem('sh_' + k) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('sh_' + k, v); } catch (e) { /* private mode */ } } };
const url = new URL(location.href);
// Rooms: every device remembers one room code. A QR code (or link) is ?room=CODE. Whoever opens the room first
// leads it (runs the rules and picks the animals); the next one to open it joins automatically.
const cleanCode = c => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const roomParam = cleanCode(url.searchParams.get('room') || url.searchParams.get('join'));
if (roomParam) LS.set('room', roomParam);
else if (!LS.get('room') && (LS.get('isHost') === '1' ? LS.get('hostCode') : LS.get('joinCode'))) LS.set('room', cleanCode(LS.get('isHost') === '1' ? LS.get('hostCode') : LS.get('joinCode'))); // devices from before rooms keep their code
const wantNewRoom = url.searchParams.has('host') && !LS.get('room');
if (url.searchParams.has('host')) { url.searchParams.delete('host'); history.replaceState(null, '', url); }

const S = {
  mode: 'menu', isHost: false, link: null,
  sim: false, practice: false, myId: 'h', names: { h: 'Player 1', g: '' }, chars: { h: 'bear', g: 'seal' },
  hostChar: LS.get('hostChar', 'bear'), myChar: LS.get('myChar', 'seal'), bonus: +LS.get('bonus', '0'), roster: {}, slot: null, lastKiller: null, poses: {},
  myName: '', theirName: '', yaw: 0, pitch: -0.1, buildMode: false, out: [], sendAcc: 0, shake: 0,
  aiming: false, aimK: 0, sprinting: false, sprintK: 0, strafe: 0, roll: 0, recoil: 0, dip: 0, camInit: false,
};
let st = null;
const P = {};
const me = () => P[S.myId];

// how big each animal is drawn and where it holds its weapon (model units -> world)
const AV = { seal: { scale: 1.3, y: 0, held: [-0.78, 0.62, 1.15] }, bear: { scale: 0.95, y: 0, held: [-0.8, 1.55, 1.35] } };
// rotate a rig part relative to its modelled rest pose
function rest(o) { if (o && !o.userData.r0) o.userData.r0 = o.rotation.clone(); return o; }
function rot(o, x = 0, y = 0, z = 0) { if (!o) return; const r = rest(o).userData.r0; o.rotation.set(r.x + x, r.y + y, r.z + z); }
function makeAvatar(char, id) {
  const holder = new THREE.Group();
  const cfg = AV[char === 'bear' ? 'bear' : 'seal'];
  const m = char === 'bear' ? makeBear() : makeSeal(char === 'evil' ? { color: 0x4d525b, spots: 0x2b2e34, hat: 'pirate', evil: true } : { hat: 'beanie' });
  m.group.scale.setScalar(cfg.scale); m.group.position.y = cfg.y;
  holder.add(m.group);
  const held = makeHeld(PAINT[id]);
  held.group.position.fromArray(cfg.held); held.group.scale.setScalar(cfg.heldScale || 1); held.base = held.group.position.clone();
  holder.add(held.group);
  holder.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(holder);
  return { holder, m, held, char };
}
function makePlayer(id, char, name, local, bot) {
  const av = makeAvatar(char, id), cs = CHARS[char];
  const p = { id, char, cs, name, local, bot, av, pos: new V3(), vel: new V3(), yaw: 0, pitch: 0, onGround: false, inWater: false, under: false, air: cs.air,
    weapon: 'snow', ammo: 0, fireCd: 0, slideT: 0, slideCd: 0, abilCd: 0, digCd: 0, sniffT: 0, revealT: 0, net: null, tag: null, marker: null, brain: null, walk: 0, swipeT: 0,
    anim: { s: 0, sv: 0, prevVy: 0, ph: 0, blinkT: 2, blink: 0, mouth: 0, kick: 0, hurt: 0, deadT: 0, spawnT: 9, step: 0, side: 1, look: 0 } };
  if (!local || bot) { p.tag = makeNameTag(name || cs.name, PAINT_CSS[id]); scene.add(p.tag); }
  p.marker = makePingMarker(PAINT_CSS[id], cs.emoji); scene.add(p.marker);
  return p;
}
function removePlayer(id) { const p = P[id]; if (!p) return; scene.remove(p.av.holder); if (p.tag) scene.remove(p.tag); scene.remove(p.marker); delete P[id]; }
function clearPlayers() {
  for (const id of Object.keys(P)) removePlayer(id);
  for (const pr of projs) scene.remove(pr.m); projs.length = 0;
}
const lvl = id => Math.min(3, Math.floor((st ? st.fish[id] : 0) / 3));
function maxHp(id) { return CHARS[S.chars[id]].hp + (id !== 'h' && !S.practice ? st.bonus * 2 : 0) + lvl(id) * 2; } // bonus hearts go to the leader's friends
function newState(bonus, list) {
  const each = v => Object.fromEntries(list.map(id => [id, v]));
  return { ids: [...list], ph: 'count', cnt: 3.9, tl: C.ROUND, gt: 0, sc: each(0), hp: each(0), mhp: each(0), dead: each(0), inv: each(C.INV),
    snow: each(C.SNOW_START), fish: each(0), wh: each(0), fa: Array(FISH_N).fill(1), fr: Array(FISH_N).fill(0),
    ca: CRATES.map(() => 1), cr: CRATES.map(() => 0), oc: [], regen: 0, bonus, win: null, why: '',
    streak: each(0), hurtT: each(9), rgT: each(0), storm: [] };
}

function startGame({ myId, ids: list, chars, names, sim, practice, bonus }) {
  clearPlayers();
  list = (list || Object.keys(chars)).filter(id => ALL_IDS.includes(id));
  Object.assign(S, { myId, chars, names, sim, practice, mode: 'game', buildMode: false, aiming: false, aimK: 0, recoil: 0, camInit: false, poses: {}, lastKiller: null });
  splats.clear(); prints.clear(); rings.clear();
  world.generate(SEED, makeTree);
  st = newState(bonus, list);
  for (const id of list) {
    const local = id === myId || practice;
    P[id] = makePlayer(id, chars[id], names[id], local, practice && id !== myId);
    st.mhp[id] = st.hp[id] = maxHp(id);
  }
  for (const id of list) { const p = P[id]; p.pos.fromArray(SPAWNS[id]); p.yaw = Math.atan2(-p.pos.x, -p.pos.z); }
  S.yaw = me().yaw; S.pitch = -0.1;
  buildButtons();
  showScreen(null); $('hud').classList.remove('hidden');
  ['endScreen', 'pause', 'practicePick', 'howTo'].forEach(id => $(id).classList.add('hidden'));
  lastCount = 99; radarDirty = true;
}
function leaveGame() {
  clearPlayers(); st = null; S.mode = 'menu'; S.practice = false; S.sim = false;
  $('hud').classList.add('hidden'); ['endScreen', 'pause'].forEach(id => $(id).classList.add('hidden'));
  ghost.visible = digBox.visible = false;
  orcaPool.forEach(o => (o.holder.visible = false));
  if (document.pointerLockElement) document.exitPointerLock();
  showLobby();
}

// ---------------------------------------------------------------- movement + collision
const fwdVec = (yaw, pitch, out = new V3()) => out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
const rightVec = (yaw, out = new V3()) => out.set(-Math.cos(yaw), 0, Math.sin(yaw));
const _t = new V3(), _f = new V3(), _r = new V3(), _w = new V3();

function boxHits(pos, w, h) {
  const x0 = gx(pos.x - w), x1 = gx(pos.x + w), z0 = gx(pos.z - w), z1 = gx(pos.z + w), y0 = gy(pos.y + 0.001), y1 = gy(pos.y + h - 0.001);
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) if (world.solid(x, y, z)) return true;
  return false;
}
function moveCollide(b, dt, w, h) {
  const steps = Math.max(1, Math.ceil((b.vel.length() * dt) / 0.3)), sdt = dt / steps;
  b.onGround = false;
  for (let s = 0; s < steps; s++) {
    for (const ax of ['x', 'z']) {
      const d = b.vel[ax] * sdt; if (!d) continue;
      b.pos[ax] += d;
      if (boxHits(b.pos, w, h)) {
        const step = b.inWater ? 1.6 : 0.55;
        b.pos.y += step;
        if (boxHits(b.pos, w, h)) { b.pos.y -= step; b.pos[ax] -= d; b.blocked = true; }
      }
    }
    const dy = b.vel.y * sdt;
    b.pos.y += dy;
    if (boxHits(b.pos, w, h)) {
      b.pos.y -= dy;
      if (b.vel.y < 0) {
        b.onGround = true;
        const snap = Math.floor((b.pos.y + 0.001) / CELL) * CELL;
        if (b.pos.y - snap < 0.4) { const keep = b.pos.y; b.pos.y = snap; if (boxHits(b.pos, w, h)) b.pos.y = keep; }
      }
      b.vel.y = 0;
    }
  }
}
function waterAt(pos) { return !world.isLand(gx(pos.x), gx(pos.z)); }

// input: {mx, my, jump, down}
function physics(p, inp, dt) {
  const cs = p.cs;
  p.fireCd = Math.max(0, p.fireCd - dt); p.slideCd = Math.max(0, p.slideCd - dt); p.abilCd = Math.max(0, p.abilCd - dt); p.digCd = Math.max(0, p.digCd - dt);
  p.sniffT = Math.max(0, p.sniffT - dt); p.swipeT = Math.max(0, p.swipeT - dt);
  if (st.dead[p.id] > 0) { p.vel.set(0, 0, 0); return; }
  const wet = waterAt(p.pos);
  p.inWater = wet && p.pos.y < WATER_Y - 0.15;
  p.under = wet && p.pos.y + cs.h * 0.85 < WATER_Y;
  const frozen = st.ph !== 'play';
  const slow = 1 - 0.05 * lvl(p.id);
  const mx = frozen ? 0 : inp.mx, my = frozen ? 0 : inp.my;
  p.blocked = false;
  if (p.inWater) {
    fwdVec(p.yaw, p.under || my <= 0 ? p.pitch : Math.max(p.pitch, -0.2), _f); rightVec(p.yaw, _r);
    _w.set(0, 0, 0).addScaledVector(_f, my).addScaledVector(_r, mx);
    if (inp.jump) _w.y += 1; if (inp.down) _w.y -= 1;
    if (_w.length() > 1) _w.normalize();
    let sp = cs.swim * slow; if (p.slideT > 0) { p.slideT -= dt; sp *= 2; }
    if (frozen) sp = 0;
    p.vel.lerp(_w.multiplyScalar(sp), 1 - Math.exp(-4 * dt));
    if (!inp.down && Math.abs(my) < 0.1) p.vel.y += (p.char === 'bear' ? 7 : 1.2) * dt;
    if (p.under) { p.air = Math.max(0, p.air - dt); if (p.air <= 0) p.vel.y = Math.max(p.vel.y, 6); }
    else p.air = Math.min(cs.air, p.air + dt * 10);
    const floatY = WATER_Y - cs.h * 0.6;
    if (p.pos.y > floatY && !inp.jump) { p.pos.y = Math.max(floatY, p.pos.y - dt * 4); p.vel.y = Math.min(p.vel.y, 0); }
    if (inp.jump && p.pos.y > floatY - 0.3) p.vel.y = Math.max(p.vel.y, cs.jump * 0.7);
    moveCollide(p, dt, cs.w, cs.h);
  } else {
    p.air = cs.air;
    fwdVec(p.yaw, 0, _f); rightVec(p.yaw, _r);
    _w.set(0, 0, 0).addScaledVector(_f, my).addScaledVector(_r, mx);
    if (_w.length() > 1) _w.normalize();
    let sp = cs.speed * slow * (inp.sprint ? C.SPRINT : inp.aim ? 0.7 : 1);
    if (inp.sprint && p.onGround && Math.hypot(p.vel.x, p.vel.z) > 8 && Math.random() < 0.5) emit(p.pos, 1, 0xffffff, 1.5, 0.6);
    if (p.slideT > 0) { p.slideT -= dt; sp = 18; if (_w.lengthSq() < 0.01) fwdVec(p.yaw, 0, _w); if (Math.random() < 0.7) emit(p.pos, 2, 0xffffff, 2); }
    const acc = p.onGround ? (p.slideT > 0 ? 14 : 11) : 3;
    const k = 1 - Math.exp(-acc * dt);
    p.vel.x += (_w.x * sp - p.vel.x) * k; p.vel.z += (_w.z * sp - p.vel.z) * k;
    p.vel.y -= C.G * dt;
    if (inp.jump && p.onGround && !frozen) { p.vel.y = cs.jump; p.onGround = false; }
    moveCollide(p, dt, cs.w, cs.h);
  }
  if (p.pos.y < -9) p.pos.y = -7.5;
  p.walk += Math.hypot(p.vel.x, p.vel.z) * dt;
}

// ---------------------------------------------------------------- shooting
function rayBox(o, d, p) {
  const w = p.cs.w + 0.15, mn = [p.pos.x - w, p.pos.y, p.pos.z - w], mx = [p.pos.x + w, p.pos.y + p.cs.h, p.pos.z + w], oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z];
  let t0 = 0, t1 = 1e9;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dd[i]) < 1e-9) { if (oo[i] < mn[i] || oo[i] > mx[i]) return null; continue; }
    let a = (mn[i] - oo[i]) / dd[i], b = (mx[i] - oo[i]) / dd[i]; if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return null;
  }
  return t0;
}
const camDir = () => camera.getWorldDirection(new V3());
function aimPoint() {
  const o = camera.position, d = camDir();
  let best = 160; const hit = world.raycast(o, d, 160); if (hit) best = hit.t;
  for (const k of foes(S.myId)) { if (!alive(k)) continue; const t = rayBox(o, d, P[k]); if (t !== null && t < best) best = t; }
  return o.clone().addScaledVector(d, best);
}
function shoulder(p) {
  fwdVec(p.yaw, 0, _f); rightVec(p.yaw, _r);
  return p.pos.clone().add(new V3(0, p.cs.h * 0.6, 0)).addScaledVector(_f, 0.9).addScaledVector(_r, 0.45);
}
function fire(p, aim) {
  if (p.fireCd > 0 || st.ph !== 'play' || st.dead[p.id] > 0) return;
  const wd = W[p.weapon];
  p.fireCd = wd.rate * (p.bot ? 1.7 : 1);
  const o = shoulder(p), d = aim.clone().sub(o), dist = d.length(); d.normalize();
  d.y += (wd.grav * dist) / (2 * wd.speed * wd.speed);
  if (p.bot) { d.x += (Math.random() - 0.5) * 0.08; d.y += (Math.random() - 0.5) * 0.06; d.z += (Math.random() - 0.5) * 0.08; }
  else if (p.weapon === 'paint' && !S.aiming) { const sp = S.sprinting ? 0.05 : 0.022; d.x += (Math.random() - 0.5) * sp; d.y += (Math.random() - 0.5) * sp; d.z += (Math.random() - 0.5) * sp; }
  if (p.id === S.myId && !p.bot) { S.recoil += p.weapon === 'cannon' ? 0.075 : p.weapon === 'paint' ? 0.014 : 0.025; if (p.weapon === 'cannon') S.shake = Math.max(S.shake, 0.18); }
  d.normalize();
  const v = d.multiplyScalar(wd.speed);
  const oa = o.toArray().map(r2), va = v.toArray().map(r2);
  spawnProj(p.id, p.weapon, oa, va);
  if (!S.practice) S.link?.send({ t: 'shot', id: p.id, w: p.weapon, o: oa, v: va });
  playShot(p.weapon);
  if (p.weapon !== 'snow') { p.ammo--; if (p.ammo <= 0) { p.weapon = 'snow'; if (p.id === S.myId) toast('Out of paint! Back to snowballs ⚪'); } }
}
function playShot(w) { if (w === 'paint') sfx.pew(); else if (w === 'cannon') sfx.cannon(); else sfx.throw(); }
const isLocalId = id => P[id] && P[id].local;
function reportHit(victim, dmg, by) {
  if (by === S.myId) { const h = $('hitmark'); h.classList.add('show'); clearTimeout(h._t); h._t = setTimeout(() => h.classList.remove('show'), 160); }
  if (S.sim) applyHit(victim, dmg, by); else S.link?.send({ t: 'hit', v: victim, dmg });
}
function reportOrcaHit(i) { if (S.sim) hitOrca(i); else S.link?.send({ t: 'ho', i }); }
function updateProjs(dt) {
  for (let i = projs.length - 1; i >= 0; i--) {
    const pr = projs[i], wd = W[pr.w]; let done = false;
    for (let s = 0; s < 3 && !done; s++) {
      const sd = dt / 3;
      pr.vel.y -= wd.grav * sd; pr.pos.addScaledVector(pr.vel, sd); pr.life -= sd;
      for (const k of foes(pr.owner)) {
        const tgt = P[k]; if (!alive(k)) continue;
        const w = tgt.cs.w + wd.r;
        if (Math.abs(pr.pos.x - tgt.pos.x) < w && Math.abs(pr.pos.z - tgt.pos.z) < w && pr.pos.y > tgt.pos.y - wd.r && pr.pos.y < tgt.pos.y + tgt.cs.h + wd.r) {
          if (owns(pr)) reportHit(tgt.id, wd.dmg, pr.owner);
          impact(pr, null); done = true; break;
        }
      }
      if (done) break;
      if (st.oc) for (let k = 0; k < st.oc.length; k++) {
        const o = st.oc[k]; if (o.o === pr.owner) continue;
        const kd = PACK[o.ty || 'o'];
        if (pr.pos.distanceTo(_t.set(o.pos.x, o.pos.y + kd.hitY, o.pos.z)) < kd.hitR + wd.r) { if (owns(pr)) reportOrcaHit(k); impact(pr, null); done = true; break; }
      }
      if (done) break;
      if (pr.pos.y < WATER_Y && waterAt(pr.pos)) { emit(pr.pos.setY(WATER_Y + 0.1), pr.w === 'storm' ? 30 : 12, 0xdff4ff, pr.w === 'storm' ? 6 : 3.5); if (pr.w === 'storm') sfx.splat(); done = true; break; }
      const bx = gx(pr.pos.x), by = gy(pr.pos.y), bz = gx(pr.pos.z);
      if (world.solid(bx, by, bz)) { impact(pr, [bx, by, bz]); done = true; break; }
      if (pr.life <= 0) done = true;
    }
    if (done) { scene.remove(pr.m); projs.splice(i, 1); continue; }
    pr.m.position.copy(pr.pos);
    if (pr.w === 'storm') { pr.m.rotation.x += dt * 7; pr.m.rotation.z += dt * 5; emit(pr.pos, 2, 0xffffff, 0.6, 0); }
    else if (pr.w !== 'snow') { if (Math.random() < 0.8) emit(pr.pos, 1, PAINT[pr.owner], 0.25, 0.05); pr.m.rotation.y += dt * 10; }
  }
}
function impact(pr, cell) {
  const col = pr.w === 'snow' ? 0xffffff : PAINT[pr.owner];
  const big = pr.w === 'cannon' || pr.w === 'storm';
  emit(pr.pos, big ? 60 : 14, col, big ? 9 : 4);
  if (pr.w !== 'snow' && pr.w !== 'storm') groundSplat(pr.pos, col, pr.w === 'cannon' ? 5.5 : 1.6 + Math.random() * 0.6);
  else if (cell) groundSplat(pr.pos, 0xffffff, pr.w === 'storm' ? 4 : 1.1);
  if (pr.w !== 'snow' && pr.w !== 'storm' && cell) world.paintBlock(cell[0], cell[1], cell[2], col);
  if (big) {
    if (pr.w === 'cannon') sfx.cannon(); else sfx.splat();
    const mp = me(); if (mp && mp.pos.distanceTo(pr.pos) < 14) S.shake = Math.max(S.shake, pr.w === 'storm' ? 0.25 : 0.2);
    const c = cell || [gx(pr.pos.x), gy(pr.pos.y), gx(pr.pos.z)];
    if (pr.w === 'cannon') for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) world.paintBlock(c[0] + x, c[1] + y, c[2] + z, col);
    if (owns(pr)) {
      if (cell) for (const k of foes(pr.owner)) if (alive(k) && P[k].pos.distanceTo(pr.pos) < W[pr.w].splash) reportHit(k, 2, pr.owner);
      const cells = [];
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (BREAKABLE.has(world.get(c[0] + x, c[1] + y, c[2] + z))) cells.push([c[0] + x, c[1] + y, c[2] + z]);
      if (cells.length) { if (S.sim) hostBreak(cells); else { cells.forEach(k => world.set(k[0], k[1], k[2], 0)); S.link?.send({ t: 'brk', cells }); } }
    }
  } else if (cell) sfx.splat();
}

// ---------------------------------------------------------------- building
function buildTarget() {
  const o = camera.position, d = camDir(), p = me();
  const hit = world.raycast(o, d, 40);
  const centre = p.pos.clone(); centre.y += p.cs.h / 2;
  let place = null, dig = null;
  if (hit) {
    const hp = o.clone().addScaledVector(d, hit.t);
    if (hp.distanceTo(centre) <= C.REACH) { place = [hit.x + hit.nx, hit.y + hit.ny, hit.z + hit.nz]; dig = [hit.x, hit.y, hit.z]; }
  }
  // aiming at open water makes a floating block (a bridge)
  if (d.y < 0 && o.y > WATER_Y) {
    const tw = (WATER_Y - o.y) / d.y;
    if (!hit || tw < hit.t) {
      const wp = o.clone().addScaledVector(d, tw);
      if (wp.distanceTo(centre) <= C.REACH && waterAt(wp)) { place = [gx(wp.x), -1, gx(wp.z)]; dig = null; }
    }
  }
  return { place, dig };
}
function canPlace(c, skipId) {
  const [x, y, z] = c;
  if (y < -1 || y >= MAXY || world.solid(x, y, z)) return false;
  if (y === -1 && world.isLand(x, z)) return false;
  for (const id of ids()) {
    const p = P[id]; if (!p || st.dead[id] > 0 || id === skipId) continue;
    const w = p.cs.w;
    if (gx(p.pos.x - w) <= x && x <= gx(p.pos.x + w) && gx(p.pos.z - w) <= z && z <= gx(p.pos.z + w) && gy(p.pos.y + 0.01) <= y && y <= gy(p.pos.y + p.cs.h - 0.01)) return false;
  }
  for (const o of st.oc || []) if (gx(o.pos.x) === x && gx(o.pos.z) === z && gy(o.pos.y + 0.5) === y) return false;
  return true;
}
function requestBlock(id, c, t) {
  if (S.sim) return hostBlock(id, c, t);
  if (t && (st.snow[id] <= 0 || !canPlace(c))) return false;
  if (!t && !BREAKABLE.has(world.get(...c))) return false;
  world.set(c[0], c[1], c[2], t); st.snow[id] = clamp(st.snow[id] + (t ? -1 : 1), 0, C.SNOW_MAX);
  if (!t) emit(new V3(cx(c[0]), c[1] * CELL + 1, cx(c[2])), 12, 0xffffff, 4);
  S.link?.send({ t: 'blk', c, b: t });
  t ? sfx.place() : sfx.dig();
  radarDirty = true;
  return true;
}
function hostBlock(id, c, t) {
  const ok = t ? st.snow[id] > 0 && canPlace(c, id !== S.myId && !S.practice ? id : null) : BREAKABLE.has(world.get(...c));
  if (ok) { st.snow[id] = clamp(st.snow[id] + (t ? -1 : 1), 0, C.SNOW_MAX); emitEv({ k: 'blk', c, b: t, by: id }); }
  else if (id !== S.myId && !S.practice) emitEv({ k: 'blk', c, b: world.get(...c) });
  return ok;
}
function hostBreak(cells) { for (const c of cells) if (BREAKABLE.has(world.get(...c))) emitEv({ k: 'blk', c, b: 0 }); }

// ---------------------------------------------------------------- rules (host / practice)
function emitEv(e) { handleEvent(e); if (!S.practice) S.out.push(e); }
function applyHit(victim, dmg, by, from) {
  if (!st || st.ph !== 'play' || !P[victim] || !P[by] || victim === by || st.dead[victim] > 0 || st.inv[victim] > 0) return;
  st.hp[victim] = Math.max(0, st.hp[victim] - dmg); st.hurtT[victim] = 0; st.rgT[victim] = 0;
  const at = P[victim].pos.toArray().map(r2), fr = (from || P[by].pos).toArray().map(r2);
  emitEv({ k: 'hurt', id: victim, by, at, from: fr, dmg });
  if (st.hp[victim] <= 0) {
    st.dead[victim] = C.RESPAWN; st.sc[by]++; st.streak[by]++; st.streak[victim] = 0;
    const n = st.streak[by];
    emitEv({ k: 'splat', id: victim, by, at, n });
    if (st.sc[by] >= C.SPLATS_TO_WIN) return endRound(by, `${C.SPLATS_TO_WIN} splats! 🎨`);
    if (n === C.STREAK_WHISTLE) { st.wh[by]++; emitEv({ k: 'streak', id: by, n, reward: 'whistle' }); }
    if (n === C.STREAK_STORM) { st.storm.push({ o: by, t: C.STORM_TIME, drop: 0.6 }); emitEv({ k: 'streak', id: by, n, reward: 'storm' }); }
    if (n >= C.STREAK_BEARS && (n - C.STREAK_BEARS) % 2 === 0) { emitEv({ k: 'streak', id: by, n, reward: 'bears' }); callBears(by); }
  }
}
function simStorms(dt) {
  for (let i = st.storm.length - 1; i >= 0; i--) {
    const sm = st.storm[i]; sm.t -= dt; sm.drop -= dt;
    if (sm.t <= 0) { st.storm.splice(i, 1); continue; }
    if (sm.drop > 0) continue;
    sm.drop = 0.2;
    const list = foes(sm.o).filter(alive); if (!list.length) continue;
    sm.i = ((sm.i || 0) + 1) % list.length; const tgt = P[list[sm.i]];
    const a = Math.random() * Math.PI * 2, d = Math.random() * 6;
    const at = new V3(tgt.pos.x + tgt.vel.x * 0.7 + Math.cos(a) * d, tgt.pos.y, tgt.pos.z + tgt.vel.z * 0.7 + Math.sin(a) * d);
    const o = at.clone().add(new V3((Math.random() - 0.5) * 8, 30, (Math.random() - 0.5) * 8));
    const v = at.clone().sub(o).multiplyScalar(1 / 1.05);
    emitEv({ k: 'drop', id: sm.o, o: o.toArray().map(r2), v: v.toArray().map(r2), at: at.toArray().map(r2) });
  }
}
function hitOrca(i) {
  const o = st.oc[i]; if (!o) return;
  o.hp--; if (o.hp <= 0) { st.oc.splice(i, 1); emitEv({ k: 'orcapop', at: o.pos.toArray().map(r2) }); }
}
function useWhistle(id) {
  if (!st || st.ph !== 'play' || st.wh[id] <= 0 || st.dead[id] > 0) return;
  st.wh[id]--; const p = P[id];
  for (let k = 0; k < C.PACK; k++) {
    const a = (k / C.PACK) * Math.PI * 2;
    const pos = p.pos.clone().add(new V3(Math.cos(a) * 2.5, 1, Math.sin(a) * 2.5));
    if (boxHits(pos, 0.6, 1.1)) pos.copy(p.pos).y += 2.5;
    st.oc.push({ pos, vel: new V3(), yaw: p.yaw, hp: C.PACK_HP, o: id, life: C.PACK_LIFE, cd: 1, inWater: false, onGround: false, k, ty: 'o' });
  }
  emitEv({ k: 'whistle', id });
}
function callBears(id) {
  const tgt = nearestFoe(id) || nearestFoe(id, null, true), from = P[id]; if (!tgt || !from) return;
  const dir = from.pos.clone().sub(tgt.pos).setY(0); if (dir.lengthSq() < 1) dir.set(1, 0, 0); dir.normalize();
  for (let k = 0; k < C.GANG; k++) {
    const side = (k - 1) * 5;
    const pos = tgt.pos.clone().addScaledVector(dir, 16).add(new V3(-dir.z * side, 6, dir.x * side));
    for (let tries = 0; tries < 6 && boxHits(pos, 0.85, 1.9); tries++) pos.y += 2;
    st.oc.push({ pos, vel: new V3(), yaw: Math.atan2(-dir.x, -dir.z), hp: C.GANG_HP, o: id, life: C.GANG_LIFE, cd: 1.5, inWater: false, onGround: false, k, ty: 'b' });
  }
  emitEv({ k: 'bears', id });
}
function simOrcas(dt) {
  for (let i = st.oc.length - 1; i >= 0; i--) {
    const o = st.oc[i];
    o.life -= dt; o.cd = Math.max(0, o.cd - dt);
    if (o.life <= 0) { st.oc.splice(i, 1); emitEv({ k: 'orcabye', at: o.pos.toArray().map(r2) }); continue; }
    const own = P[o.o]; if (!own) { st.oc.splice(i, 1); continue; }
    const tgt = nearestFoe(o.o, o.pos);
    const chase = !!tgt && !(tgt.under && tgt.pos.distanceTo(o.pos) > 14);
    const goal = chase ? tgt.pos : own.pos.clone().add(new V3(Math.cos(o.k * 2.1 + st.gt) * 4, 0, Math.sin(o.k * 2.1 + st.gt) * 4));
    const d = goal.clone().sub(o.pos); const flat = Math.hypot(d.x, d.z);
    o.inWater = waterAt(o.pos) && o.pos.y < WATER_Y - 0.1;
    const kind = PACK[o.ty || 'o'];
    const sp = (o.inWater ? kind.swim : kind.speed()) * (chase ? 1 : 0.6);
    const k = 1 - Math.exp(-5 * dt);
    if (flat > 0.5) { o.vel.x += ((d.x / flat) * sp - o.vel.x) * k; o.vel.z += ((d.z / flat) * sp - o.vel.z) * k; o.yaw = Math.atan2(d.x, d.z); }
    if (o.inWater) o.vel.y += (clamp(d.y, -3, 3) * 2 - o.vel.y) * k; else o.vel.y -= C.G * dt;
    o.blocked = false;
    moveCollide(o, dt, kind.w, kind.h);
    if (o.blocked && o.onGround) o.vel.y = 11.5;
    if (o.pos.y < -9) o.pos.y = -7.5;
    if (chase && o.cd <= 0 && tgt.pos.distanceTo(o.pos) < kind.reach) { o.cd = kind.cd; applyHit(tgt.id, kind.dmg, o.o, o.pos); emitEv({ k: o.ty === 'b' ? 'maul' : 'chomp', at: tgt.pos.toArray().map(r2) }); }
  }
}
const _fp = new V3();
function simRules(dt) {
  if (st.ph === 'count') { st.cnt -= dt; if (st.cnt <= 0) { st.ph = 'play'; emitEv({ k: 'go' }); } return; }
  if (st.ph !== 'play') return;
  st.gt += dt; st.tl -= dt;
  for (const id of ids()) {
    st.inv[id] = Math.max(0, st.inv[id] - dt);
    if (st.dead[id] > 0) { st.dead[id] -= dt; if (st.dead[id] <= 0) { st.dead[id] = 0; st.mhp[id] = maxHp(id); st.hp[id] = st.mhp[id]; st.inv[id] = C.INV; emitEv({ k: 'respawn', id }); } }
    else {
      st.hurtT[id] += dt;
      if (st.hurtT[id] > C.REGEN_DELAY && st.hp[id] < st.mhp[id]) { st.rgT[id] += dt; if (st.rgT[id] >= C.REGEN_EVERY) { st.rgT[id] = 0; st.hp[id]++; } }
    }
  }
  st.regen += dt;
  if (st.regen >= C.SNOW_REGEN) { st.regen = 0; for (const id of ids()) st.snow[id] = Math.min(C.SNOW_MAX, st.snow[id] + 1); }
  for (let i = 0; i < FISH_N; i++) {
    if (!st.fa[i]) { st.fr[i] -= dt; if (st.fr[i] <= 0) st.fa[i] = 1; continue; }
    fishPos(i, st.gt, _fp);
    for (const id of ids()) {
      const p = P[id]; if (!p || st.dead[id] > 0) continue;
      if (_fp.distanceTo(_t.copy(p.pos).setY(p.pos.y + p.cs.h / 2)) < 2.1) {
        st.fa[i] = 0; st.fr[i] = C.FISH_RESPAWN; st.fish[id]++;
        const before = st.mhp[id]; st.mhp[id] = maxHp(id); st.hp[id] = Math.min(st.mhp[id], st.hp[id] + C.FISH_HEAL + (st.mhp[id] - before));
        const earn = st.fish[id] % C.FISH_PER_WHISTLE === 0; if (earn) st.wh[id]++;
        emitEv({ k: 'eat', id, at: _fp.toArray().map(r2), up: st.mhp[id] > before, wh: earn });
        break;
      }
    }
  }
  for (let i = 0; i < CRATES.length; i++) {
    if (!st.ca[i]) { st.cr[i] -= dt; if (st.cr[i] <= 0) st.ca[i] = 1; continue; }
    const c = CRATES[i];
    for (const id of ids()) {
      const p = P[id]; if (!p || st.dead[id] > 0) continue;
      if (Math.hypot(p.pos.x - c.wx, p.pos.z - c.wz) < 2.2 && Math.abs(p.pos.y - c.y) < 3) {
        st.ca[i] = 0; st.cr[i] = C.CRATE_RESPAWN;
        if (c.item === 'whistle') st.wh[id]++;
        emitEv({ k: 'got', id, item: c.item }); break;
      }
    }
  }
  simOrcas(dt); simStorms(dt);
  if (st.tl <= 0) {
    st.tl = 0;
    const top = Math.max(...ids().map(k => st.sc[k])), lead = ids().filter(k => st.sc[k] === top);
    const w = lead.length === 1 ? lead[0] : null;
    endRound(w, w ? 'Most splats when time ran out! ⏰' : 'Same score! Rematch? ⏰');
  }
}
function endRound(win, why) { st.ph = 'end'; st.win = win; st.why = why; st.oc = []; st.storm = []; emitEv({ k: 'end', win, why, sc: { ...st.sc } }); }
const roundAll = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, r2(v)]));
function packState() {
  return { ids: st.ids, ph: st.ph, cnt: r2(st.cnt), tl: r2(st.tl), gt: r2(st.gt), sc: st.sc, hp: st.hp, mhp: st.mhp, dead: roundAll(st.dead), inv: roundAll(st.inv),
    snow: st.snow, fish: st.fish, wh: st.wh, fa: st.fa.join(''), ca: st.ca.join(''), oc: st.oc.map(o => [r2(o.pos.x), r2(o.pos.y), r2(o.pos.z), r2(o.yaw), o.o, o.ty || 'o']), bonus: st.bonus, win: st.win, why: st.why, streak: st.streak, hurtT: roundAll(st.hurtT) };
}
function unpackState(m) {
  const prev = st;
  st = { ...m, fa: m.fa.split('').map(Number), ca: m.ca.split('').map(Number), oc: m.oc.map(a => ({ pos: new V3(a[0], a[1], a[2]), yaw: a[3], o: a[4], ty: a[5] })) };
  if (prev && Math.abs(prev.gt - st.gt) < 0.3) st.gt = prev.gt + (st.gt - prev.gt) * 0.2;
  for (const id of Object.keys(P)) if (!st.ids.includes(id)) removePlayer(id); // someone left the game
}

// ---------------------------------------------------------------- events (both devices)
const nameOf = id => S.names[id] || CHARS[S.chars[id]].name;
function feed(msg) { const f = $('feed'); f.textContent = msg; clearTimeout(f._t); f._t = setTimeout(() => (f.textContent = ''), 3000); }
function handleEvent(e) {
  const mine = e.id === S.myId, at = e.at ? new V3().fromArray(e.at) : null;
  switch (e.k) {
    case 'go': sfx.go(); toast('GO! ❄️ Build, hunt, splat!'); break;
    case 'blk': {
      const was = world.get(...e.c);
      world.set(e.c[0], e.c[1], e.c[2], e.b);
      const echo = e.by === S.myId && !S.sim; // my own block coming back from the host
      if (!echo && was !== e.b) {
        if (!e.b) { emit(new V3(cx(e.c[0]), e.c[1] * CELL + 1, cx(e.c[2])), 12, 0xffffff, 4); sfx.dig(); } else sfx.place();
      }
      radarDirty = true; break;
    }
    case 'hurt': {
      const p = P[e.id];
      if (at) { emit(_t.copy(at).setY(at.y + 1), 16, PAINT[e.by], 5); groundSplat(_t.copy(at).setY(at.y + 0.2), PAINT[e.by], 1.4); }
      if (p) {
        p.anim.sv -= 3.5; p.anim.hurt = 1; p.anim.mouth = 1;
        if (p.local && e.from && !p.inWater) {
          const dx = p.pos.x - e.from[0], dz = p.pos.z - e.from[2], L = Math.hypot(dx, dz) || 1;
          p.vel.x += (dx / L) * 7; p.vel.z += (dz / L) * 7; p.vel.y = Math.max(p.vel.y, 4.5);
        }
      }
      if (e.by === S.myId && at && e.dmg) dmgNumber(_t.copy(at).setY(at.y + (p ? p.cs.h : 1.5) + 0.6), `-${e.dmg}`, PAINT_CSS[e.by]);
      if (mine) { sfx.hurt(); paintScreen(PAINT_CSS[e.by]); S.shake = Math.max(S.shake, 0.28); }
      break;
    }
    case 'splat': {
      sfx.splat(); if (at) { emit(_t.copy(at).setY(at.y + 1), 90, PAINT[e.by], 10); groundSplat(_t.copy(at).setY(at.y + 0.2), PAINT[e.by], 5); }
      const vp = P[e.id]; if (vp) vp.anim.deadT = 0.0001;
      if (mine) { S.lastKiller = e.by; feed(`💥 ${nameOf(e.by)} splatted you!`); }
      else if (e.by === S.myId) {
        feed(`🎨 You splatted ${nameOf(e.id)}!`);
        const hm = $('hitmark'); hm.classList.add('kill'); setTimeout(() => hm.classList.remove('kill'), 500);
        const n = e.n || 1;
        medal(['SPLAT!', 'DOUBLE SPLAT!', 'TRIPLE SPLAT!', 'MEGA SPLAT!', 'UNSTOPPABLE!'][Math.min(4, n - 1)] , n > 1 ? `🔥 ${n} in a row` : '🎨');
      } else feed(`🎨 ${nameOf(e.by)} splatted ${nameOf(e.id)}`);
      break;
    }
    case 'respawn': { const p = P[e.id]; if (p) { p.anim.spawnT = 0; p.anim.deadT = 0; emit(_t.fromArray(SPAWNS[e.id]).setY(1), 30, PAINT[e.id], 5, 0.5); } if (p && p.local) { p.pos.fromArray(SPAWNS[e.id]); p.vel.set(0, 0, 0); p.air = p.cs.air; if (mine) S.yaw = Math.atan2(-p.pos.x, -p.pos.z); } break; }
    case 'eat': {
      if (at) emit(at, 10, 0xffb84d, 3);
      if (mine) { sfx.eat(); if (e.wh) { sfx.pickup(); toast('🎶 Orca Whistle earned! Tap 🎶 to call the pack!', 2400); } else if (e.up) toast('Chonkier! +1 ❤️ 🍩', 1500); else toast('Yum! 🐟', 800); }
      break;
    }
    case 'got': {
      const p = P[e.id];
      if (p && p.local && e.item !== 'whistle') { p.weapon = e.item; p.ammo = W[e.item].ammo; if (mine) S.buildMode = false; }
      if (mine) { sfx.pickup(); toast(e.item === 'whistle' ? '🎶 ORCA WHISTLE! Tap 🎶 to call the pack!' : `${W[e.item].icon} ${W[e.item].name}!`, 1800); }
      break;
    }
    case 'whistle': sfx.whistle(); toast(mine ? '🎶 The orca pack is coming!' : `🎶 ${nameOf(e.id)} called the ORCA PACK! Run!`, 2400); break;
    case 'bears': break;
    case 'maul': sfx.swipe(); S.shake = Math.max(S.shake, e.at && me() && me().pos.distanceTo(_t.fromArray(e.at)) < 4 ? 0.3 : 0); if (e.at) emit(_t.fromArray(e.at).setY(e.at[1] + 1), 20, 0xffffff, 5); break;
    case 'chomp': sfx.slap(); if (at) emit(at.setY(at.y + 1), 14, 0x222222, 4); break;
    case 'orcapop': case 'orcabye': if (at) emit(at, 25, 0xffffff, 5); if (e.k === 'orcapop') sfx.splat(); break;
    case 'streak': {
      sfx.mega();
      if (e.reward === 'whistle') { if (mine) medal('ORCA PACK READY!', '🎶 3 splats in a row: tap 🎶'); else feed(`🎶 ${nameOf(e.id)} earned an Orca Whistle!`); }
      else if (e.reward === 'storm') { if (mine) medal('ICE STORM!', '🌨️ 4 in a row: giant ice is falling on everyone else!'); else { toast('🌨️ ICE STORM! Keep moving!', 2600); S.shake = 0.3; } sfx.bomb(); }
      else { if (mine) medal('POLAR BEAR GANG!', '🐻🐻🐻 5 in a row: the bears are coming!'); else { toast('🐻🐻🐻 POLAR BEAR GANG! RUN!', 2800); S.shake = 0.35; } sfx.bomb(); }
      break;
    }
    case 'drop': { spawnProj(e.id, 'storm', e.o, e.v, true); const a = e.at; rings.add(a[0], a[1] + 0.06, a[2], 3, 3, 0xff4060, RING_TEX, 0, 0.9, 1.1); break; }
    case 'left': { if (st) { st.ids = st.ids.filter(k => k !== e.id); } delete S.poses[e.id]; removePlayer(e.id); feed(`👋 ${e.name || 'A player'} left the game`); break; }
    case 'end': showEnd(e); break;
  }
}

// ---------------------------------------------------------------- robot (practice)
function botThink(p, dt) {
  const B = p.brain || (p.brain = { strafe: 1, t: 0, stuck: 0, lastHp: 99, buildT: 0 });
  const inp = { mx: 0, my: 0, jump: false, down: false };
  if (st.dead[p.id] > 0) { physics(p, inp, dt); return; }
  const tgt = nearestFoe(p.id) || foes(p.id).map(k => P[k])[0];
  if (!tgt) { physics(p, inp, dt); return; }
  B.t -= dt; B.buildT -= dt; if (B.t <= 0) { B.t = 1.5 + Math.random() * 2; B.strafe = -B.strafe; }
  const eye = p.pos.clone(); eye.y += p.cs.eye;
  const te = tgt.pos.clone(); te.y += tgt.cs.h * 0.6;
  const to = te.clone().sub(eye), dist = to.length();
  const los = st.dead[tgt.id] <= 0 && !tgt.under && !world.raycast(eye, to.clone().normalize(), dist);
  let goal = null;
  if (p.weapon === 'snow') {
    let best = 90;
    CRATES.forEach((c, i) => { if (st.ca[i] && c.item !== 'whistle') { const d = Math.hypot(c.wx - p.pos.x, c.wz - p.pos.z); if (d < best) { best = d; goal = new V3(c.wx, 0, c.wz); } } });
  }
  const lowHp = st.hp[p.id] <= 4;
  if (st.hp[p.id] < B.lastHp) { B.strafe = -B.strafe; B.t = 1 + Math.random(); if (Math.random() < 0.5) B.hop = 0.2; }
  if (lowHp && !goal) { let best = 70; for (let i = 0; i < FISH_N; i++) if (st.fa[i]) { fishPos(i, st.gt, _fp); const d = _fp.distanceTo(p.pos); if (d < best) { best = d; goal = _fp.clone(); } } }
  if (lowHp && !goal && dist < 20) goal = new V3().fromArray(SPAWNS[p.id]);
  if (!goal) {
    if (los && dist < 30) { rightVec(p.yaw, _r); goal = p.pos.clone().addScaledVector(_r, B.strafe * 6).addScaledVector(to.clone().setY(0).normalize(), dist > 16 ? 5 : dist < 9 ? -5 : 0); }
    else goal = tgt.pos.clone();
  }
  const mv = goal.clone().sub(p.pos); const flat = Math.hypot(mv.x, mv.z);
  const wantYaw = los ? Math.atan2(to.x, to.z) : flat > 0.5 ? Math.atan2(mv.x, mv.z) : p.yaw;
  p.yaw += angDiff(wantYaw, p.yaw) * Math.min(1, dt * 6);
  p.pitch = los ? Math.atan2(to.y, Math.hypot(to.x, to.z)) : p.inWater ? clamp(mv.y * 0.1, -0.8, 0.8) : 0;
  if (flat > 0.8) { fwdVec(p.yaw, 0, _f); rightVec(p.yaw, _r); mv.setY(0).normalize(); inp.my = mv.dot(_f); inp.mx = mv.dot(_r); }
  if (p.inWater && !p.under && goal.y > -1) inp.jump = flat < 4 || p.blocked;
  if (p.inWater && goal.y < -1.5) inp.down = p.pos.y > goal.y;
  if (Math.hypot(p.vel.x, p.vel.z) < 1.5 && flat > 2) B.stuck += dt; else B.stuck = 0;
  if (B.stuck > 0.25 || (p.blocked && p.onGround)) inp.jump = true;
  if (B.hop > 0) { B.hop -= dt; inp.jump = true; }
  inp.sprint = !los && flat > 12 && p.onGround;
  if (los && dist < 34 && Math.random() < dt * 2.2) fire(p, te.addScaledVector(tgt.vel, dist / W[p.weapon].speed));
  if (st.hp[p.id] < B.lastHp && p.char !== 'bear' && B.buildT <= 0 && Math.random() < 0.5) {
    B.buildT = 3; fwdVec(p.yaw, 0, _f);
    hostBlock(p.id, [gx(p.pos.x + _f.x * 2.6), gy(p.pos.y + 0.1), gx(p.pos.z + _f.z * 2.6)], T.BUILT);
  }
  if (p.char === 'bear' && p.abilCd <= 0 && !los) { p.abilCd = 15; p.sniffT = 4; }
  if (p.char !== 'bear' && p.slideCd <= 0 && los && dist < 10 && p.onGround) { p.slideT = 0.7; p.slideCd = 3.5; }
  if (st.wh[p.id] > 0 && los && dist < 25) useWhistle(p.id);
  B.lastHp = st.hp[p.id];
  physics(p, inp, dt);
}

// ---------------------------------------------------------------- input
const keys = new Set(), look = { dx: 0, dy: 0 }, joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 }, lookTouch = { id: null, x: 0, y: 0 };
const hold = { jump: 0, down: 0, fire: 0 };
const KEYMAP = { KeyR: 'swap', Tab: 'swap', KeyE: 'dig', KeyQ: 'abil', KeyG: 'whistle', KeyF: 'fire', KeyV: 'aim' };
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  keys.add(e.code);
  if (S.mode !== 'game') return;
  if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
  if (e.repeat) return;
  if (KEYMAP[e.code]) doAction(KEYMAP[e.code]);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); hold.fire = 0; S.aiming = false; });
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', e => {
  unlockAudio();
  if (S.mode !== 'game') return;
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement !== canvas) { try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch (err) { /* not allowed here */ } return; }
    if (e.button === 2) S.aiming = true; else { hold.fire = 1; doAction('fire'); }
    return;
  }
  if (e.clientX < innerWidth * 0.42 && joy.id === null) {
    joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
    const b = $('joyBase'); b.style.display = 'block'; b.style.left = e.clientX + 'px'; b.style.top = e.clientY + 'px'; $('joyKnob').style.transform = '';
  } else if (lookTouch.id === null) { lookTouch.id = e.pointerId; lookTouch.x = e.clientX; lookTouch.y = e.clientY; }
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mouseup', e => { if (e.button === 2) S.aiming = false; else hold.fire = 0; });
addEventListener('pointermove', e => {
  if (document.pointerLockElement === canvas && e.pointerType === 'mouse') { look.dx += e.movementX * 0.0024; look.dy += e.movementY * 0.0024; return; }
  if (e.pointerId === joy.id) {
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy; const L = Math.hypot(dx, dy), M = 60;
    if (L > M) { dx *= M / L; dy *= M / L; }
    joy.x = dx / M; joy.y = -dy / M; $('joyKnob').style.transform = `translate(${dx}px,${dy}px)`;
  } else if (e.pointerId === lookTouch.id) {
    look.dx += (e.clientX - lookTouch.x) * 0.006; look.dy += (e.clientY - lookTouch.y) * 0.006;
    lookTouch.x = e.clientX; lookTouch.y = e.clientY;
  }
});
const endPointer = e => {
  if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; $('joyBase').style.display = 'none'; }
  if (e.pointerId === lookTouch.id) lookTouch.id = null;
};
addEventListener('pointerup', endPointer); addEventListener('pointercancel', endPointer);
// ---- no zooming on iPad/iPhone. Safari ignores user-scalable=no, so block every zoom gesture by hand ----
const noZoom = e => e.preventDefault();
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, noZoom, { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
let lastTouchEnd = 0; // double-tap zoom
document.addEventListener('touchend', e => { const now = Date.now(); if (now - lastTouchEnd < 350 && !e.target.closest?.('input')) e.preventDefault(); lastTouchEnd = now; unzoom(); }, { passive: false });
document.addEventListener('dblclick', noZoom, { passive: false });
// if the page got zoomed anyway (older iOS, accessibility zoom), snap it back to normal size
const vpMeta = document.querySelector('meta[name=viewport]'), vpBase = vpMeta.content;
let unzoomT = 0;
function unzoom() {
  if (!window.visualViewport || visualViewport.scale <= 1.01 || performance.now() - unzoomT < 400) return;
  unzoomT = performance.now();
  vpMeta.content = 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
  setTimeout(() => { vpMeta.content = vpBase; window.scrollTo(0, 0); }, 120);
}
window.visualViewport?.addEventListener('resize', unzoom);

// touch buttons: [action, icon, label, key, size, right, bottom]
function buildButtons() {
  const bear = S.chars[S.myId] === 'bear';
  const defs = [
    ['fire', '⚪', 'Throw', 'Click', 112, 26, 34],
    ['jump', '⤴️', 'Jump', 'Space', 80, 156, 24],
    ['dig', bear ? '🐾' : '⛏️', bear ? 'Swipe' : 'Dig', 'E', 72, 150, 124],
    ['swap', '🧱', 'Build', 'R', 72, 38, 166],
    ['abil', bear ? '👃' : '💨', bear ? 'Sniff' : 'Slide', 'Q', 72, 252, 34],
    ['down', '⬇️', 'Dive', 'C', 58, 262, 128],
    ['whistle', '🎶', 'Orcas!', 'G', 76, 126, 214],
    ['aim', '🎯', 'Aim', 'R-click', 62, 250, 200],
  ];
  const box = $('buttons'); box.innerHTML = '';
  for (const [a, icon, label, key, size, right, bottom] of defs) {
    const b = document.createElement('button');
    b.className = 'abtn' + (a === 'whistle' ? ' whistle' : ''); b.dataset.a = a;
    Object.assign(b.style, { width: size + 'px', height: size + 'px', right: right + 'px', bottom: bottom + 'px', fontSize: size * 0.4 + 'px' });
    b.innerHTML = `<span class="ic">${icon}</span><small>${label}</small><span class="k">${key}</span>`;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); unlockAudio(); b.classList.add('down');
      if (a === 'jump') hold.jump = 1; else if (a === 'down') hold.down = 1; else if (a === 'fire') { hold.fire = 1; doAction('fire'); } else doAction(a);
    });
    const rel = () => { b.classList.remove('down'); if (a === 'jump') hold.jump = 0; if (a === 'down') hold.down = 0; if (a === 'fire') hold.fire = 0; };
    b.addEventListener('pointerup', rel); b.addEventListener('pointercancel', rel); b.addEventListener('pointerleave', rel);
    box.appendChild(b);
  }
}
function doAction(a) {
  if (!st || st.ph !== 'play') return;
  const p = me(); if (st.dead[p.id] > 0) return;
  if (a === 'swap') { S.buildMode = !S.buildMode; if (S.buildMode) S.aiming = false; return; }
  if (a === 'aim') { S.aiming = !S.aiming; if (S.aiming) S.buildMode = false; return; }
  if (a === 'fire') {
    if (S.buildMode) {
      const bt = buildTarget();
      if (bt.place && p.fireCd <= 0) { p.fireCd = 0.18; if (!requestBlock(p.id, bt.place, T.BUILT) && st.snow[p.id] <= 0) toast('Out of snow! It comes back by itself ❄️', 1200); }
    } else fire(p, aimPoint());
    return;
  }
  if (a === 'dig') {
    if (p.digCd > 0) return;
    if (p.char === 'bear') { p.digCd = 0.7; bearSwipe(p); return; }
    p.digCd = 0.2; const bt = buildTarget(); if (bt.dig) requestBlock(p.id, bt.dig, 0); return;
  }
  if (a === 'abil') {
    if (p.char === 'bear') { if (p.abilCd <= 0) { p.abilCd = 15; p.sniffT = 4; sfx.sniff(); toast('👃 Sniff sniff… found them!', 1200); if (!S.practice) S.link?.send({ t: 'fx', k: 'sniff', id: S.myId }); } }
    else if (p.slideCd <= 0) { p.slideT = 0.7; p.slideCd = 3.5; sfx.whoosh(); }
    return;
  }
  if (a === 'whistle' && st.wh[p.id] > 0) { if (S.sim) useWhistle(p.id); else S.link?.send({ t: 'whistle' }); }
}
function bearSwipe(p) {
  sfx.swipe(); p.swipeT = 0.3;
  fwdVec(p.yaw, 0, _f);
  const front = p.pos.clone().addScaledVector(_f, 1.8); front.y += 1;
  emit(front, 12, 0xffffff, 4);
  for (const k of foes(p.id)) { const t = P[k]; if (alive(k) && t.pos.distanceTo(p.pos) < 3.6 && _f.dot(t.pos.clone().sub(p.pos).setY(0).normalize()) > 0.3) reportHit(k, 2, p.id); }
  (st.oc || []).forEach((o, i) => { if (o.o !== p.id && o.pos.distanceTo(p.pos) < 3.6) reportOrcaHit(i); });
  for (const dy of [0.3, 2.3]) { const c = [gx(front.x), gy(p.pos.y + dy), gx(front.z)]; if (BREAKABLE.has(world.get(...c))) requestBlock(p.id, c, 0); }
}
function localInput(dt) {
  if (keys.has('ArrowLeft')) look.dx -= dt * 2; if (keys.has('ArrowRight')) look.dx += dt * 2;
  if (keys.has('ArrowUp')) look.dy -= dt * 1.5; if (keys.has('ArrowDown')) look.dy += dt * 1.5;
  const sens = 1 - 0.55 * S.aimK;
  S.yaw -= look.dx * sens; S.pitch = clamp(S.pitch - look.dy * sens, -1.2, 1.2); look.dx = look.dy = 0;
  let mx = joy.x, my = joy.y;
  if (keys.has('KeyW')) my += 1; if (keys.has('KeyS')) my -= 1; if (keys.has('KeyA')) mx -= 1; if (keys.has('KeyD')) mx += 1;
  const p = me(); p.yaw = S.yaw; p.pitch = S.pitch;
  const sprint = !S.aiming && !S.buildMode && my > 0.5 && (keys.has('ShiftLeft') || keys.has('ShiftRight') || Math.hypot(joy.x, joy.y) > 0.93);
  S.sprinting = sprint && !p.inWater; S.strafe = clamp(mx, -1, 1);
  if (hold.fire && p.weapon === 'paint' && !S.buildMode) doAction('fire');
  return { mx: clamp(mx, -1, 1), my: clamp(my, -1, 1), jump: !!(hold.jump || keys.has('Space')), down: !!(hold.down || keys.has('KeyC') || keys.has('ControlLeft')), sprint: S.sprinting, aim: S.aiming };
}
function updateRemote(p, dt) {
  if (!p.net) return;
  const n = p.net, age = Math.min(0.25, (performance.now() - n.t) / 1000);
  _t.set(n.x + n.vx * age, n.y + n.vy * age, n.z + n.vz * age);
  if (p.pos.distanceTo(_t) > 12) p.pos.copy(_t); else p.pos.lerp(_t, 1 - Math.exp(-14 * dt));
  p.vel.set(n.vx, n.vy, n.vz);
  p.yaw += angDiff(n.yw, p.yaw) * Math.min(1, dt * 14); p.pitch = n.pt;
  p.weapon = n.w; p.remoteBuild = !!n.b; p.slideT = n.sl ? 0.1 : 0; p.under = !!n.u; p.inWater = !!n.iw; p.sniffT = n.sn ? 1 : 0; p.swipeT = n.sw ? 0.2 : 0;
  p.walk += Math.hypot(p.vel.x, p.vel.z) * dt;
}
const poseOf = p => ({ x: r2(p.pos.x), y: r2(p.pos.y), z: r2(p.pos.z), vx: r2(p.vel.x), vy: r2(p.vel.y), vz: r2(p.vel.z), yw: r2(p.yaw), pt: r2(p.pitch), w: p.weapon, b: S.buildMode ? 1 : 0, sl: p.slideT > 0 ? 1 : 0, u: p.under ? 1 : 0, iw: p.inWater ? 1 : 0, sn: p.sniffT > 0 ? 1 : 0, sw: p.swipeT > 0 ? 1 : 0 });

// ---------------------------------------------------------------- per-frame visuals
const dummy = new THREE.Object3D(), _p2 = new V3();
function animateFish(t) {
  for (let i = 0; i < FISH_N; i++) {
    const alive = !st || st.fa[i];
    fishPos(i, t, _fp); fishPos(i, t + 0.05, _p2);
    dummy.position.copy(_fp); dummy.lookAt(_p2); dummy.rotateY(Math.sin(t * 12 + i) * 0.3);
    dummy.scale.setScalar(alive ? 1 : 0); dummy.updateMatrix(); fishMesh.setMatrixAt(i, dummy.matrix);
  }
  fishMesh.instanceMatrix.needsUpdate = true;
}
function animatePlayer(p, t, dt) {
  const av = p.av, h = av.holder, m = av.m, A = p.anim, dead = st.dead[p.id] > 0, bear = av.char === 'bear', cfg = AV[bear ? 'bear' : 'seal'];
  if (dead) A.deadT = Math.max(A.deadT, 0.0001) + dt; else if (A.deadT > 0) { A.deadT = 0; A.spawnT = 0; }
  A.spawnT += dt;
  const blinkInv = st.inv[p.id] > 0 && st.ph === 'play' && A.spawnT > 0.5 && Math.floor(t * 10) % 3 === 0;
  h.visible = (!dead || A.deadT < 1.4) && !blinkInv;
  if (p.tag) p.tag.visible = !dead;
  h.position.copy(p.pos);
  if (!dead) h.rotation.y = p.yaw;
  const sp = Math.hypot(p.vel.x, p.vel.z), lv = lvl(p.id), amp = Math.min(1, sp / 7.5);
  // squash & stretch spring (jump, land, hits)
  const vy = p.vel.y, ground = !p.inWater && Math.abs(vy) < 1.5;
  if (A.prevVy < -7 && vy > -1.5 && !p.inWater) {
    A.sv -= Math.min(9, -A.prevVy * 0.5); emit(_t.copy(p.pos).setY(p.pos.y + 0.15), 8, 0xffffff, 2.5, 0.5);
    if (p === me()) S.dip += Math.min(0.5, -A.prevVy * 0.03);
  }
  if (A.prevVy < 3 && vy > 6 && !p.inWater) A.sv += 4.5;
  A.prevVy = vy;
  A.sv += (-A.s * 170 - A.sv * 11) * dt; A.s = clamp(A.s + A.sv * dt, -0.4, 0.45);
  let sy = 1 + A.s, sxz = 1 - A.s * 0.5, spin = 0;
  if (A.spawnT < 0.5) { const k = A.spawnT / 0.5; const pop = k < 0.6 ? (k / 0.6) * 1.2 : 1.2 - ((k - 0.6) / 0.4) * 0.2; sy *= pop; sxz *= pop; }
  if (dead) { const k = Math.min(1, A.deadT / 0.22); sy = 1 - 0.8 * k; sxz = 1 + 0.55 * k; spin = (1 - k) * 0.6; h.rotation.y += spin; }
  const sc = cfg.scale * (1 + 0.1 * lv);
  m.group.scale.set(sc * sxz, sc * sy, sc * sxz);
  m.group.position.y = cfg.y * sy;
  A.ph += sp * dt * (bear ? 1.15 : 1.8);
  A.mouth = Math.max(0, A.mouth - dt * 3); A.kick = Math.max(0, A.kick - dt * 7); A.hurt = Math.max(0, A.hurt - dt * 3);
  // blink
  A.blinkT -= dt; if (A.blinkT <= 0) { A.blink = 0.14; A.blinkT = 2 + Math.random() * 3.5; }
  A.blink = Math.max(0, A.blink - dt);
  const lid = dead ? 1 : Math.max(A.blink > 0 ? 1 : 0, A.hurt * 0.7);
  m.eyes?.setBlink?.(lid);
  A.look += (Math.sin(t * 0.7 + p.walk) * 0.4 - A.look) * Math.min(1, dt * 2);
  m.eyes?.setLook?.(A.look, clamp(p.pitch, -1, 1) * 0.6);
  if (m.mouth) m.mouth.scale.y = 1 + A.mouth * 3.5;
  const breathe = Math.sin(t * 3 + (bear ? 1 : 0)) * 0.025;
  if (m.belly) m.belly.scale.set(1 + breathe + A.s * 0.3, 1 - breathe * 0.5 - A.s * 0.2, 1 + breathe);
  const headPitch = p.inWater ? 0 : clamp(-p.pitch * 0.55, -0.45, 0.4);
  if (bear) {
    const sw = Math.sin(A.ph * 1.4) * Math.min(0.75, sp * 0.09);
    (m.legs || []).forEach((l, i) => rot(l, p.inWater ? Math.sin(t * 7 + i * 1.6) * 0.7 : i === 0 || i === 3 ? sw : -sw));
    if (p.swipeT > 0 && m.legs?.[0]) rot(m.legs[0], -1.7 * Math.sin((p.swipeT / 0.3) * Math.PI));
    m.body.position.y = (p.inWater ? -0.6 : 0) + Math.abs(Math.sin(A.ph * 1.4)) * 0.08 * amp;
    rot(m.body, 0, 0, Math.sin(A.ph * 1.4) * 0.05 * amp);
    rot(m.head, headPitch + Math.sin(A.ph * 2.8) * 0.06 * amp - (p.sniffT > 0 ? Math.abs(Math.sin(t * 12)) * 0.15 : 0), A.look * 0.3);
    rot(m.tail, 0, Math.sin(t * 5) * 0.3);
    m.group.rotation.x = p.inWater ? -0.15 : sp > 9 ? 0.08 : 0;
  } else {
    const slide = p.slideT > 0, swim = p.inWater;
    m.body.position.y = swim ? Math.sin(t * 2.5) * 0.05 : slide ? 0 : Math.abs(Math.sin(A.ph)) * 0.2 * amp;
    rot(m.body, 0, 0, swim ? Math.sin(t * 4) * 0.1 : Math.sin(A.ph) * 0.16 * amp);
    m.group.rotation.x = slide ? 0.2 : swim ? clamp(-p.pitch, -0.9, 0.9) * (p.under ? 1 : 0.35) : -Math.abs(Math.sin(A.ph)) * 0.05 * amp;
    const fl = m.flippers || [];
    const flapL = swim ? Math.sin(t * 9) * 0.6 : slide ? -0.9 : Math.sin(A.ph) * 0.45 * amp + Math.sin(t * 2) * 0.04;
    const flapR = swim ? Math.sin(t * 9) * 0.6 : slide ? -0.9 : -Math.sin(A.ph) * 0.45 * amp + Math.sin(t * 2) * 0.04;
    rot(fl[0], 0, slide ? 0.8 : 0, flapL);
    rot(fl[1], 0, slide ? -0.8 : 0, -flapR);
    rot(m.tail, Math.sin(t * (swim ? 10 : 4 + sp)) * (swim ? 0.45 : 0.25));
    rot(m.head, slide ? -0.3 : headPitch * 0.8 + Math.sin(A.ph * 2) * 0.05 * amp, A.look * 0.35);
  }
  // footprints in the snow
  if (ground && !dead && sp > 1.2) {
    A.step += sp * dt;
    if (A.step > (bear ? 1.7 : 1.2)) {
      A.step = 0; A.side = -A.side; rightVec(p.yaw, _r);
      const x = p.pos.x + _r.x * A.side * (bear ? 0.5 : 0.32), z = p.pos.z + _r.z * A.side * (bear ? 0.5 : 0.32);
      if (world.solid(gx(x), gy(p.pos.y - 0.2), gx(z))) prints.add(x, p.pos.y + 0.03, z, bear ? 0.6 : 0.45, bear ? 0.75 : 0.55, 0x9db4cc, FOOT_TEX, p.yaw, 0.55);
    }
  }
  const build = p.local && !p.bot ? S.buildMode : p.remoteBuild;
  av.held.show(build ? 'build' : p.weapon);
  av.held.group.visible = !dead;
  if (av.held.base) { av.held.group.position.copy(av.held.base); av.held.group.position.z -= A.kick * 0.25; av.held.group.position.y += A.s * 0.3; }
  av.held.group.rotation.x = -p.pitch * 0.6 - A.kick * 0.35;
  if (p.tag) p.tag.position.set(p.pos.x, p.pos.y + p.cs.h + 0.9, p.pos.z);
  const mine = me();
  p.marker.visible = p !== mine && !dead && mine.sniffT > 0;
  if (p.marker.visible) { p.marker.position.set(p.pos.x, p.pos.y + p.cs.h + 1.5, p.pos.z); const k = 3 + Math.sin(t * 8) * 0.4; p.marker.scale.set(k, k, 1); }
  if (p.inWater && sp > 3 && Math.random() < 0.35) emit(_t.copy(p.pos).setY(WATER_Y), 2, 0xe6f7ff, 2);
}
function animateWorld(t, dt) {
  CRATES.forEach((c, i) => {
    const m = crateMeshes[i]; const on = !st || st.ca[i];
    m.visible = !!on; if (!on) return;
    m.userData.box.rotation.y = t * 0.8; m.userData.box.position.y = 1.2 + Math.sin(t * 2 + i) * 0.15;
    m.userData.icon.position.y = 2.7 + Math.sin(t * 2 + i) * 0.15;
  });
  const list = st ? st.oc : [];
  const orcas = list.filter(o => (o.ty || 'o') === 'o'), bears = list.filter(o => o.ty === 'b');
  bearPool.forEach((b, i) => {
    const d = bears[i]; b.holder.visible = !!d; if (!d) return;
    if (b.holder.position.distanceTo(d.pos) > 10) b.holder.position.copy(d.pos); else b.holder.position.lerp(d.pos, S.sim ? 1 : 0.35);
    const mv = Math.min(1, b.holder.position.distanceTo(b.last || b.holder.position) / Math.max(dt, 1e-3) / 8); b.last = b.holder.position.clone();
    b.holder.rotation.y = d.yaw; b.ph += dt * 9 * mv;
    const sw = Math.sin(b.ph) * 0.8 * mv;
    (b.m.legs || []).forEach((l, k) => rot(l, k === 0 || k === 3 ? sw : -sw));
    rot(b.m.head, Math.sin(b.ph * 2) * 0.1, 0, 0); rot(b.m.body, 0, 0, Math.sin(b.ph) * 0.06);
    b.m.eyes?.setBlink?.(0.35);
    b.ring.material.color.setHex(PAINT[d.o]);
    if (mv > 0.4 && Math.random() < 0.3) emit(b.holder.position, 2, 0xffffff, 2.5, 0.6);
  });
  orcaPool.forEach((o, i) => {
    const d = orcas[i]; o.holder.visible = !!d; if (!d) return;
    if (o.holder.position.distanceTo(d.pos) > 10) o.holder.position.copy(d.pos); else o.holder.position.lerp(d.pos, S.sim ? 1 : 0.35);
    o.holder.rotation.y = d.yaw;
    const vy = (d.pos.y - (o.py ?? d.pos.y)) / Math.max(dt, 1e-3); o.py = d.pos.y;
    o.pitch = (o.pitch || 0) + (clamp(-vy * 0.08, -0.7, 0.7) - (o.pitch || 0)) * Math.min(1, dt * 8);
    o.m.group.rotation.x = o.pitch;
    rot(o.m.tail, Math.sin(t * 9 + i) * 0.35); rot(o.m.flukes, Math.sin(t * 9 + i + 0.6) * 0.3); rot(o.m.body, 0, 0, Math.sin(t * 6 + i) * 0.12);
    (o.m.flippers || []).forEach((f, k) => rot(f, 0, 0, Math.sin(t * 7 + i + k * 3) * 0.25));
    o.ring.material.color.setHex(PAINT[d.o]);
    if (Math.random() < 0.25) emit(o.holder.position, 1, 0xffffff, 2);
  });
  env.update(dt, t, camera);
  if (world.dirty) world.rebuild();
}
const _cd = new V3(), _piv = new V3();
function updateCamera(dt) {
  const p = me(), dead = st.dead[p.id] > 0, aim = S.aiming && !dead;
  const ease = k => 1 - Math.exp(-k * dt);
  S.aimK += ((aim ? 1 : 0) - S.aimK) * ease(14);
  S.sprintK += ((S.sprinting ? 1 : 0) - S.sprintK) * ease(6);
  S.recoil *= Math.exp(-9 * dt); S.dip *= Math.exp(-7 * dt);
  S.roll += (-S.strafe * 0.035 * (1 - S.aimK) - S.roll) * ease(6);
  const pitch = S.pitch + S.recoil;
  const f = fwdVec(S.yaw, pitch, _f), r = rightVec(S.yaw, _r);
  const dist = (p.char === 'bear' ? 6.4 : 4.9) * (1 + 0.08 * lvl(p.id)) * (1 - 0.5 * S.aimK) * (dead ? 1.6 : 1);
  _piv.copy(p.pos); _piv.y += p.cs.h + 0.45 - S.dip; _piv.addScaledVector(r, 1.05 - 0.25 * S.aimK);
  _cd.copy(_piv).addScaledVector(f, -dist);
  const dir = _cd.clone().sub(_piv), len = dir.length(); dir.normalize();
  const hit = world.raycast(_piv, dir, len);
  let snap = false;
  if (hit) { _cd.copy(_piv).addScaledVector(dir, Math.max(0.3, hit.t - 0.35)); snap = true; }
  if (!S.camInit || snap || camera.position.distanceTo(_cd) > 6) { camera.position.copy(_cd); S.camInit = true; }
  else camera.position.lerp(_cd, ease(30));
  if (S.shake > 0) { S.shake = Math.max(0, S.shake - dt); const k = S.shake * 0.9; camera.position.x += (Math.random() - 0.5) * k; camera.position.y += (Math.random() - 0.5) * k; }
  camera.rotation.set(pitch, S.yaw + Math.PI, S.roll);
  const fov = 72 + S.sprintK * 8 + (p.slideT > 0 ? 8 : 0) - S.aimK * 24;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * ease(10); camera.updateProjectionMatrix(); }
  env.followTarget(p.pos);
  env.setUnderwater(camera.position.y < WATER_Y && waterAt(camera.position));
}
function menuCamera(t) {
  camera.position.set(Math.cos(t * 0.035) * 120, 52, Math.sin(t * 0.035) * 120);
  camera.lookAt(0, -6, 0);
  env.followTarget(_t.set(Math.cos(t * 0.035) * 40, 0, Math.sin(t * 0.035) * 40));
  env.setUnderwater(false);
}
function updateBuildGhost() {
  ghost.visible = digBox.visible = false;
  if (!S.buildMode || st.ph !== 'play' || st.dead[S.myId] > 0) return;
  const bt = buildTarget();
  if (bt.place) { ghost.visible = true; ghost.position.set(cx(bt.place[0]), bt.place[1] * CELL + CELL / 2, cx(bt.place[2])); ghost.material.color.setHex(canPlace(bt.place) && st.snow[S.myId] > 0 ? 0x7dff9a : 0xff5a5a); }
  if (bt.dig && BREAKABLE.has(world.get(...bt.dig))) { digBox.visible = true; digBox.position.set(cx(bt.dig[0]), bt.dig[1] * CELL + CELL / 2, cx(bt.dig[2])); }
}

// ---------------------------------------------------------------- HUD
let toastTimer = null, lastCount = 99, radarDirty = true;
function medal(big, small = '') {
  const el = $('medal'); el.innerHTML = `<b>${big}</b>${small ? `<small>${small}</small>` : ''}`;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
function toast(msg, ms = 1400) { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms); }
function paintScreen(css) {
  const box = $('paintScreen');
  for (let i = 0; i < 3; i++) {
    const d = document.createElement('div'); d.className = 'ps';
    const s = 80 + Math.random() * 110, edge = Math.random() < 0.5;
    Object.assign(d.style, { width: s + 'px', height: s + 'px', background: css,
      left: (edge ? (Math.random() < 0.5 ? -s / 3 : innerWidth - s * 0.66) : Math.random() * innerWidth) + 'px',
      top: (edge ? Math.random() * innerHeight : Math.random() < 0.5 ? -s / 3 : innerHeight - s * 0.66) + 'px' });
    box.appendChild(d); setTimeout(() => (d.style.opacity = 0), 500); setTimeout(() => d.remove(), 1800);
  }
}
const radarBase = document.createElement('canvas'); radarBase.width = radarBase.height = N;
function drawRadarBase() {
  const g = radarBase.getContext('2d'); const img = g.createImageData(N, N);
  for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) {
    const i = (z * N + x) * 4, land = world.isLand(x, z), b = world.get(x, 0, z);
    const c = !land ? (world.get(x, -1, z) ? [170, 220, 245] : [60, 140, 190]) : b === T.WOOD ? [60, 110, 70] : b === T.STONE ? [140, 145, 150] : b ? [180, 198, 222] : [245, 250, 255];
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); radarDirty = false;
}
function drawRadar() {
  if (radarDirty) drawRadarBase();
  const cv = $('radar'), g = cv.getContext('2d'), R = cv.width / 2, p = me(), zoom = 2.4;
  const px = (p.pos.x + HW) / CELL, pz = (p.pos.z + HW) / CELL;
  g.save(); g.clearRect(0, 0, cv.width, cv.height);
  g.beginPath(); g.arc(R, R, R, 0, Math.PI * 2); g.clip();
  // map x -> screen right when facing yaw=PI/2... rotate so "forward" is up
  g.translate(R, R); g.scale(zoom, zoom); g.rotate(S.yaw - Math.PI); g.scale(-1, 1);
  g.imageSmoothingEnabled = false;
  g.save(); g.translate(-px, -pz); g.drawImage(radarBase, 0, 0); g.restore();
  const dot = (x, z, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x - px, z - pz, r, 0, Math.PI * 2); g.fill(); };
  CRATES.forEach((c, i) => { if (st.ca[i]) dot(c.x + 0.5, c.z + 0.5, 1.1, c.item === 'whistle' ? '#ffcc33' : c.item === 'cannon' ? '#9b6be8' : '#d99a45'); });
  for (const k of foes(S.myId)) { const e = P[k]; if (alive(k) && (e.revealT > 0 || p.sniffT > 0)) dot((e.pos.x + HW) / CELL, (e.pos.z + HW) / CELL, 1.6, PAINT_CSS[k]); }
  (st.oc || []).forEach(o => dot((o.pos.x + HW) / CELL, (o.pos.z + HW) / CELL, 0.9, PAINT_CSS[o.o]));
  g.restore();
  g.fillStyle = PAINT_CSS[S.myId]; g.strokeStyle = '#000'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(R, R - 9); g.lineTo(R - 6, R + 6); g.lineTo(R + 6, R + 6); g.closePath(); g.fill(); g.stroke();
}
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const shortName = id => { const n = nameOf(id); return n.length > 7 ? n.slice(0, 6) + '…' : n; };
function hearts(hp, max) { let s = ''; for (let i = 0; i < max; i += 2) s += hp >= i + 2 ? '❤️' : hp === i + 1 ? '💗' : '🤍'; return s; }
function updateHUD(dt) {
  const p = me(), id = S.myId;
  const m = Math.max(0, Math.ceil(st.tl)); $('pTimer').textContent = `⏱ ${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const others = foes(id);
  const sTxt = others.length === 1
    ? `${CHARS[S.chars[id]].emoji} ${S.names[id] || 'You'} ${st.sc[id]}  –  ${st.sc[others[0]]} ${nameOf(others[0])} ${CHARS[S.chars[others[0]]].emoji}`
    : [id, ...others].sort((a, b) => st.sc[b] - st.sc[a]).map(k => `<span style="color:${PAINT_CSS[k]}">${k === id ? '⭐' : ''}${esc(shortName(k))}</span> ${st.sc[k]}`).join('  ·  ');
  if ($('pScore')._t !== sTxt) { if (others.length === 1) $('pScore').textContent = sTxt; else $('pScore').innerHTML = sTxt; $('pScore')._t = sTxt; }
  $('pHearts').textContent = hearts(st.hp[id], st.mhp[id]);
  $('pSnow').textContent = `🧱 ${st.snow[id]}  🐟 ${st.fish[id]}` + (st.streak?.[id] ? `  🔥 ${st.streak[id]}` : '');
  const frac = st.hp[id] / Math.max(1, st.mhp[id]);
  $('lowhp').style.opacity = st.dead[id] > 0 ? 0 : frac <= 0.34 ? 0.6 + 0.3 * Math.sin(TT * 6) : frac <= 0.5 ? 0.25 : 0;
  $('pHearts').classList.toggle('regen', st.hurtT?.[id] > C.REGEN_DELAY && st.hp[id] < st.mhp[id]);
  $('crosshair').style.transform = `scale(${1 - 0.4 * S.aimK + 0.6 * S.sprintK})`;
  const aimB = document.querySelector('.abtn[data-a=aim]'); if (aimB) aimB.classList.toggle('on', S.aiming);
  const am = $('airMeter'); am.style.display = p.under ? 'flex' : 'none';
  if (p.under) { const af = $('airFill'); af.style.width = (p.air / p.cs.air) * 100 + '%'; af.classList.toggle('low', p.air < p.cs.air * 0.3); }
  $('weapon').textContent = (S.aiming ? '🎯 ' : '') + (S.buildMode ? `🧱 Building · ${st.snow[id]} snow` : p.weapon === 'snow' ? '⚪ Snowballs' : `${W[p.weapon].icon} ${W[p.weapon].name} · ${p.ammo}`);
  const cdEl = $('countdown');
  if (st.ph === 'count') { const n = Math.ceil(st.cnt); cdEl.textContent = n > 3 ? '' : n; if (n !== lastCount && n <= 3 && n > 0) sfx.tick(); lastCount = n; } else cdEl.textContent = '';
  const dead = st.dead[id] > 0; $('deadScreen').classList.toggle('hidden', !dead);
  if (dead) { $('deadSub').textContent = `Back in ${Math.ceil(st.dead[id])}…`; $('deadScreen').style.background = (PAINT_CSS[S.lastKiller] || '#ff4fb0') + '44'; }
  const fireB = document.querySelector('.abtn[data-a=fire]');
  if (fireB) {
    const ic = S.buildMode ? '🧱' : W[p.weapon].icon, lb = S.buildMode ? 'Place' : p.weapon === 'snow' ? 'Throw' : 'Fire';
    if (fireB._ic !== ic + lb) { fireB.querySelector('.ic').textContent = ic; fireB.querySelector('small').textContent = lb; fireB._ic = ic + lb; }
    fireB.style.setProperty('--p', S.buildMode ? 0 : clamp(p.fireCd / W[p.weapon].rate, 0, 1));
  }
  const sw = document.querySelector('.abtn[data-a=swap]');
  if (sw) { sw.classList.toggle('on', S.buildMode); const ic = S.buildMode ? '🔫' : '🧱'; if (sw._ic !== ic) { sw.querySelector('.ic').textContent = ic; sw.querySelector('small').textContent = S.buildMode ? 'Fight' : 'Build'; sw._ic = ic; } }
  const ab = document.querySelector('.abtn[data-a=abil]'); if (ab) ab.style.setProperty('--p', p.char === 'bear' ? p.abilCd / 15 : p.slideCd / 3.5);
  const wb = document.querySelector('.abtn[data-a=whistle]'); if (wb) wb.style.display = st.wh[id] > 0 ? '' : 'none';
  const db = document.querySelector('.abtn[data-a=down]'); if (db) db.style.display = p.inWater ? '' : 'none';
  $('crosshair').style.display = dead ? 'none' : '';
  for (const k of ids()) if (P[k]) P[k].revealT = Math.max(0, P[k].revealT - dt);
  drawRadar();
}
function showEnd(e) {
  (e.win === S.myId ? sfx.win : sfx.lose)();
  $('endBig').textContent = e.win ? `${CHARS[S.chars[e.win]].emoji} ${nameOf(e.win)} WINS!` : "🤝 It's a tie!";
  $('endWhy').textContent = e.why;
  $('endStats').textContent = 'Splats: ' + Object.keys(e.sc).sort((a, b) => e.sc[b] - e.sc[a]).map(k => `${CHARS[S.chars[k]]?.emoji || ''} ${nameOf(k)} ${e.sc[k]}`).join(' · ');
  const can = S.isHost || S.practice;
  $('btnSwap').classList.toggle('hidden', !S.practice);
  $('endButtons').classList.toggle('hidden', !can); $('endWait').classList.toggle('hidden', can);
  $('endScreen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}

// ---------------------------------------------------------------- networking glue
function netSend(dt) {
  S.sendAcc += dt; if (S.sendAcc < 0.05 || S.practice || !S.link) return; S.sendAcc = 0;
  if (S.isHost) { S.poses.h = poseOf(me()); S.link.send({ t: 's', p: S.poses, s: packState(), ev: S.out }); S.out = []; }
  else S.link.send({ t: 'p', p: poseOf(me()) });
}
// who is in the room right now (leader + friends connected), in slot order
function roomIds() { return ['h', ...GUEST_SLOTS.filter(id => S.link?.ids?.().includes(id) && S.roster[id])]; }
function hostStart() {
  const list = roomIds(); if (list.length < 2) return;
  const chars = { h: S.hostChar }, names = { h: S.myName || 'Leader' };
  for (const id of list.slice(1)) { chars[id] = S.roster[id].char || 'seal'; names[id] = S.roster[id].name || `Player ${ALL_IDS.indexOf(id) + 1}`; }
  S.out = [];
  S.link.send({ t: 'start', ids: list, chars, names, bonus: S.bonus });
  startGame({ myId: 'h', ids: list, chars, names, sim: true, practice: false, bonus: S.bonus });
}
function onAnyData(m) {
  if (m.t === 'shot') { if (S.mode === 'game' && !S.practice && st && m.id !== S.myId && P[m.id]) { spawnProj(m.id, m.w, m.o, m.v); playShot(m.w); } return true; }
  if (m.t === 'fx') { if (m.k === 'sniff' && S.mode === 'game' && m.id !== S.myId) { sfx.sniff(); toast('👃 A bear is sniffing you out!', 1800); } return true; }
  return false;
}
function onHostData(m, from) {
  // shots and sniffs from one friend go on to all the others
  if (m.t === 'shot' || m.t === 'fx') { m.id = from; S.link.sendExcept(from, m); onAnyData(m); return; }
  const live = S.mode === 'game' && !S.practice && st && st.ids.includes(from);
  if (m.t === 'hello') {
    const first = !S.roster[from];
    S.roster[from] = { name: String(m.name || '').slice(0, 12), char: CHARS[m.char] ? m.char : 'seal' };
    if (first) sfx.bell();
    refreshLobby(); sendLobby();
  }
  else if (m.t === 'p') { if (live) { setNet(P[from], m.p); S.poses[from] = m.p; } }
  else if (m.t === 'hit') { if (live) applyHit(m.v, m.dmg, from); }
  else if (m.t === 'blk') { if (live) hostBlock(from, m.c, m.b); }
  else if (m.t === 'brk') { if (live) hostBreak(m.cells); }
  else if (m.t === 'ho') { if (live) hitOrca(m.i); }
  else if (m.t === 'whistle') { if (live) useWhistle(from); }
}
function onGuestData(m) {
  if (m.t === 'full') { S.fullT = performance.now(); setGuestStatus('🚫 This room already has 4 players. Waiting for a free spot…'); return; }
  if (onAnyData(m)) return;
  if (m.t === 'start') {
    if (!S.slot || !m.ids.includes(S.slot)) { setGuestStatus('⏳ A game is on. You\'ll join the next round!', true); return; }
    startGame({ myId: S.slot, ids: m.ids, chars: m.chars, names: m.names, sim: false, practice: false, bonus: m.bonus });
  }
  else if (m.t === 's') {
    if (S.mode !== 'game' || S.practice || !st) return;
    unpackState(m.s);
    for (const [id, pose] of Object.entries(m.p || {})) if (id !== S.myId) setNet(P[id], pose);
    for (const e of m.ev || []) handleEvent(e);
  } else if (m.t === 'lobby') {
    S.slot = m.you || S.slot; S.lobby = m;
    if (S.mode === 'game' && !S.practice && !m.ingame) leaveGame();
    renderPlayers($('gPlayers'), m.players);
    const n = m.leader && m.leader !== 'Your friend' ? m.leader : 'Your friend';
    if (m.ingame && S.mode !== 'game') setGuestStatus(`⏳ ${n} is in a game. You'll join the next round!`, true);
    else if (S.mode !== 'game') setGuestStatus(`✅ You're in! ${n} is the leader and presses Start. Pick your animal below.`, true);
  }
}
const setNet = (p, pose) => { if (p) p.net = { ...pose, t: performance.now() }; };
function sendHello() { S.link?.send({ t: 'hello', name: S.myName, char: S.myChar }); }
// the leader tells every friend who is in the room (and which slot they are)
function sendLobby() {
  if (!S.isHost || !S.link) return;
  const players = roomIds().map(id => ({ id, name: id === 'h' ? (S.myName || 'Leader') : S.roster[id].name || `Player ${ALL_IDS.indexOf(id) + 1}`, char: id === 'h' ? S.hostChar : S.roster[id].char }));
  for (const id of S.link.ids()) S.link.sendTo(id, { t: 'lobby', you: id, leader: S.myName || 'Your friend', players, ingame: S.mode === 'game' && !S.practice });
}
function renderPlayers(el, players) {
  if (!el) return;
  el.innerHTML = '';
  for (const pl of players || []) {
    const d = document.createElement('div'); d.className = 'plr';
    d.style.borderColor = PAINT_CSS[pl.id];
    d.textContent = `${CHARS[pl.char]?.emoji || '🦭'} ${pl.name || 'Player'}${pl.id === 'h' ? ' ⭐' : ''}${pl.id === (S.isHost ? 'h' : S.slot) ? ' (you)' : ''}`;
    el.appendChild(d);
  }
}

// ---------------------------------------------------------------- lobby screens
function showScreen(id) { ['hostLobby', 'guestLobby', 'noInvite'].forEach(s => $(s).classList.toggle('hidden', s !== id)); $('menus').classList.toggle('hidden', !id); }
function gameUrl() { const u = new URL(location.href); u.search = ''; u.hash = ''; return u.toString(); }
// PRINTED QR CODES: this address is printed on paper. Never change its shape (see README.md "Printed QR codes").
const QR_BASE = location.hostname.endsWith('github.io') ? 'https://macchady-spec.github.io/seal-hunt/' : null;
function inviteUrl() { return (QR_BASE || gameUrl()) + '?room=' + S.code; }
function refreshLobby() {
  document.querySelectorAll('.roomCode').forEach(el => (el.textContent = (S.code || '').toUpperCase()));
  document.querySelectorAll('.printLink').forEach(a => (a.href = 'print.html?room=' + S.code));
  drawQr($(S.isHost ? 'qr' : 'qr2'));
  document.querySelectorAll('#segMyChar button').forEach(b => b.classList.toggle('on', b.dataset.c === S.myChar));
  if (!S.isHost) return;
  document.querySelectorAll('#segHostChar button').forEach(b => b.classList.toggle('on', b.dataset.c === S.hostChar));
  document.querySelectorAll('#segBonus button').forEach(b => b.classList.toggle('on', +b.dataset.b === S.bonus));
  const list = roomIds(), n = list.length - 1, hs = $('hStatus');
  renderPlayers($('hPlayers'), list.map(id => ({ id, name: id === 'h' ? (S.myName || 'You') : S.roster[id].name || `Player ${ALL_IDS.indexOf(id) + 1}`, char: id === 'h' ? S.hostChar : S.roster[id].char })));
  hs.textContent = n >= 3 ? '🎉 4 players! The room is full. Press Start!' : n >= 1 ? `🦭 ${n + 1} players here. Press Start, or wait for more (up to 4).` : S.hostState === 'open' ? '⏳ Waiting for friends. They scan the QR code or open Seal Hunt.' : 'Opening the room…';
  hs.classList.toggle('ready', n >= 1);
  $('btnStart').disabled = n < 1;
}
function drawQr(cv) {
  if (!cv || !S.code || typeof qrcode !== 'function') return;
  const text = inviteUrl(); if (cv.dataset.text === text) return;
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), pad = 3, cell = Math.floor(cv.width / (n + pad * 2)), off = Math.floor((cv.width - cell * n) / 2), g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#0b2a3d';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(off + c * cell, off + r * cell, cell, cell);
  cv.dataset.text = text;
}
function setGuestStatus(txt, ready = false) { if (!ready && !txt.startsWith('🚫') && performance.now() - (S.fullT || -1e9) < 9000) return; const g = $('gStatus'); g.textContent = txt; g.classList.toggle('ready', ready); }
function showLobby() {
  if (S.mode === 'game') return;
  if (!S.code) showScreen('noInvite'); else showScreen(S.isHost ? 'hostLobby' : 'guestLobby');
  refreshLobby();
  sendLobby();
}
function newCode() { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; let c = ''; for (let i = 0; i < 5; i++) c += a[Math.floor(Math.random() * a.length)]; return c; }
// room negotiation: try to lead; if someone already leads, join them; if the leader goes away, try to lead again
let roomTry = 0;
function dropLink() { const l = S.link; S.link = null; S.roster = {}; S.slot = null; try { l?.close(); } catch (e) { /* gone */ } }
function enterRoom(code) {
  S.code = cleanCode(code); LS.set('room', S.code);
  try { history.replaceState(null, '', inviteUrl()); } catch (e) { /* */ } // keeps the room in the address, so Add to Home Screen remembers it
  S.myName = LS.get('name', ''); $('hName').value = $('gName').value = S.myName;
  leadRoom();
}
function leadRoom() {
  dropLink(); const t = ++roomTry; S.isHost = true; S.hostState = 'connecting';
  const link = hostRoom(S.code, {
    onTaken: () => { if (t === roomTry) followRoom(); },
    onStatus: s => { if (t !== roomTry) return; S.hostState = s; refreshLobby(); },
    onConn: () => { if (t !== roomTry) return; refreshLobby(); sendLobby(); },
    onData: (m, from) => { if (t === roomTry) onHostData(m, from); },
    onClose: id => {
      if (t !== roomTry) return;
      const name = S.roster[id]?.name; delete S.roster[id]; refreshLobby(); sendLobby();
      if (S.mode === 'game' && !S.practice && st && st.ids.includes(id)) {
        emitEv({ k: 'left', id, name });
        if (st.ids.length < 2) { toast('Everyone else left the game'); setTimeout(leaveGame, 1500); }
      }
    },
  });
  S.link = link; showLobby();
}
function followRoom() {
  dropLink(); const t = ++roomTry; S.isHost = false;
  setGuestStatus('🔍 Joining the room…');
  S.link = joinRoom(S.code, {
    onEmpty: () => { const go = () => { if (t !== roomTry) return; if (S.mode === 'game') { setTimeout(go, 800); return; } leadRoom(); }; setTimeout(go, 200 + Math.random() * 1200); },
    onStatus: s => { if (t === roomTry && !S.link?.connected) setGuestStatus(s === 'offline' ? 'No internet? Trying again…' : '🔍 Joining the room…'); },
    onOpen: () => { if (t !== roomTry) return; sfx.bell(); sendHello(); setGuestStatus('✅ Joined! Pick your animal below.', true); },
    onData: m => { if (t === roomTry) onGuestData(m); },
    onClose: () => { if (t !== roomTry) return; setGuestStatus('🔍 Your friend left… looking again'); if (S.mode === 'game' && !S.practice) { toast('Lost connection'); setTimeout(leaveGame, 1200); } },
  });
  showLobby();
}
function joinCode(raw) {
  const c = cleanCode(raw);
  if (c.length !== 5) { alert('Room codes have 5 letters. Check the code on your friend\'s screen.'); return; }
  $('joinPick').classList.add('hidden');
  if (c !== S.code) enterRoom(c);
}
document.querySelectorAll('.newRoomBtn').forEach(b => (b.onclick = () => {
  unlockAudio();
  if (S.code && !confirm('Make a brand new room? Your friends will need to scan the new QR code.')) return;
  enterRoom(newCode());
}));
document.querySelectorAll('.joinOtherBtn').forEach(b => (b.onclick = () => { $('joinPick').classList.remove('hidden'); setTimeout(() => $('joinPick').querySelector('input').focus(), 50); }));
document.querySelectorAll('.codeForm').forEach(f => (f.onsubmit = e => { e.preventDefault(); joinCode(f.querySelector('input').value); f.querySelector('input').value = ''; }));
$('hName').addEventListener('input', e => { S.myName = e.target.value.trim(); LS.set('name', S.myName); $('gName').value = S.myName; refreshLobby(); sendLobby(); });
$('gName').addEventListener('input', e => { S.myName = e.target.value.trim(); LS.set('name', S.myName); $('hName').value = S.myName; if (!S.isHost) sendHello(); });
document.querySelectorAll('#segHostChar button').forEach(b => (b.onclick = () => { S.hostChar = b.dataset.c; LS.set('hostChar', S.hostChar); refreshLobby(); sendLobby(); }));
document.querySelectorAll('#segMyChar button').forEach(b => (b.onclick = () => { S.myChar = b.dataset.c; LS.set('myChar', S.myChar); refreshLobby(); sendHello(); }));
document.querySelectorAll('#segBonus button').forEach(b => (b.onclick = () => { S.bonus = +b.dataset.b; LS.set('bonus', S.bonus); refreshLobby(); }));
$('btnInvite').onclick = async () => {
  unlockAudio();
  const text = `${S.myName || 'Your friend'} wants to play Seal Hunt! 🦭❄️ Tap to join the room:`;
  if (navigator.share) { try { await navigator.share({ title: 'Seal Hunt', text, url: inviteUrl() }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copyLink();
};
async function copyLink() { try { await navigator.clipboard.writeText(inviteUrl()); const h = $('hStatus'); h.textContent = 'Link copied! Paste it in Messages 📨'; setTimeout(refreshLobby, 2200); } catch (e) { prompt('Copy this invite link:', inviteUrl()); } }
$('btnCopy').onclick = copyLink;
$('btnStart').onclick = () => { unlockAudio(); hostStart(); };
document.querySelectorAll('.practiceBtn').forEach(b => (b.onclick = () => { unlockAudio(); $('practicePick').classList.remove('hidden'); }));
document.querySelectorAll('.howBtn').forEach(b => (b.onclick = () => $('howTo').classList.remove('hidden')));
document.querySelectorAll('.closeModal').forEach(b => (b.onclick = () => b.closest('.modal').classList.add('hidden')));
function startPractice(botChar, myChar) {
  const mine = myChar || (S.isHost ? S.hostChar : S.myChar);
  startGame({ myId: 'h', ids: ['h', 'g'], chars: { h: mine, g: botChar }, names: { h: S.myName || 'You', g: 'Robo-' + CHARS[botChar].name.replace(' ', '-') }, sim: true, practice: true, bonus: 0 });
}
document.querySelectorAll('[data-bot]').forEach(b => (b.onclick = () => startPractice(b.dataset.bot)));
$('btnPause').onclick = () => {
  $('pauseNote').textContent = S.isHost || S.practice ? 'The game keeps going, so be quick!' : 'Only the leader can end the game.';
  $('btnQuit').classList.toggle('hidden', !(S.isHost || S.practice));
  $('pause').classList.remove('hidden'); if (document.pointerLockElement) document.exitPointerLock();
};
$('btnResume').onclick = () => $('pause').classList.add('hidden');
$('btnQuit').onclick = () => leaveGame();
$('btnAgain').onclick = () => (S.practice ? startPractice(S.chars.g, S.chars.h) : hostStart());
$('btnSwap').onclick = () => { if (S.practice) startPractice(S.chars.h, S.chars.g); };
$('btnToLobby').onclick = () => leaveGame();

// ---------------------------------------------------------------- main loop
let last = performance.now(), TT = 0;
function tick(dt) {
  TT += dt;
  if (S.mode !== 'game' || !st || !me()) { menuCamera(TT); animateFish(TT); animateWorld(TT, dt); updateParticles(dt); return; }
  if (!S.sim) for (const id of ids()) st.inv[id] = Math.max(0, st.inv[id] - dt);
  if (!S.sim && st.ph === 'play') st.gt += dt;
  physics(me(), localInput(dt), dt);
  for (const k of foes(S.myId)) { if (S.practice) botThink(P[k], dt); else updateRemote(P[k], dt); }
  if (S.sim) simRules(dt);
  if (!st || !me()) return;
  updateProjs(dt);
  netSend(dt);
  for (const k of ids()) if (P[k]) animatePlayer(P[k], TT, dt);
  updateFx(dt);
  animateFish(st.gt); animateWorld(TT, dt); updateParticles(dt); updateCamera(dt); updateBuildGhost(); updateHUD(dt);
}
function advance(now) {
  let left = Math.min(1.5, (now - last) / 1000); last = now;
  while (left > 0) { const dt = Math.min(0.05, left); tick(dt); left -= dt; }
}
// lower the resolution a little if the device is struggling (keeps iPads smooth)
let perfT = 0, perfN = 0, perfLast = performance.now();
function adaptResolution() {
  const now = performance.now(), ms = now - perfLast; perfLast = now;
  if (document.hidden || ms > 200) return;
  perfT += ms; perfN++;
  if (perfN < 90) return;
  const avg = perfT / perfN; perfT = perfN = 0;
  const next = avg > 24 ? Math.max(0.75, pixRatio - 0.25) : avg < 14 ? Math.min(Math.min(devicePixelRatio, TOUCH ? 1.5 : 2), pixRatio + 0.25) : pixRatio;
  if (next !== pixRatio) { pixRatio = next; renderer.setPixelRatio(pixRatio); renderer.setSize(innerWidth, innerHeight); }
}
function frame() { requestAnimationFrame(frame); advance(performance.now()); env.render(camera); adaptResolution(); }
setInterval(() => { const now = performance.now(); if (now - last > 120) advance(now); }, 50);

function fitHud() { document.documentElement.style.setProperty('--hs', Math.max(0.62, Math.min(1, Math.min(innerHeight / 640, innerWidth / 1000))).toFixed(3)); }
addEventListener('resize', fitHud); fitHud();
$('rotate').onclick = () => $('rotate').classList.add('hidden');
S.myName = LS.get('name', ''); $('hName').value = $('gName').value = S.myName;
if (wantNewRoom) enterRoom(newCode()); else if (LS.get('room')) enterRoom(LS.get('room')); else showLobby();
requestAnimationFrame(frame);
window.__seal = { S, P, get st() { return st; }, world, startGame, applyHit, useWhistle, fishPos, C, CRATES, camera, renderer, scene, env, tick: dt => tick(dt) }; // for testing
