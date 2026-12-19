// Seal Hunt v2: snow-fort paint battle for two players (+ practice robot).
// The host's device runs the rules (hearts, score, fish, crates, blocks, orca pack);
// each device moves its own animal and checks its own shots.
import * as THREE from 'three';
import { World, CELL, N, HW, MAXY, WATER_Y, T, BREAKABLE, gx, gy, cx, SPAWN, CRATES, FISH_N, fishPos } from './world.js';
import { makeSeal, makeBear, makeOrca, makeHeld, makeCrate, makeTree, makeNameTag, makePingMarker, makeDotTexture } from './models.js';
import { hostRoom, joinRoom } from './net.js';
import { sfx, unlockAudio } from './sound.js';

const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const r2 = v => Math.round(v * 100) / 100;
const other = id => (id === 'h' ? 'g' : 'h');

// ---------------------------------------------------------------- settings
const SEED = 20261219;
const C = {
  ROUND: 300, SPLATS_TO_WIN: 7, G: 26, REACH: 11,
  SNOW_START: 14, SNOW_MAX: 30, SNOW_REGEN: 2.5,
  RESPAWN: 4, INV: 2.5, FISH_HEAL: 2, FISH_RESPAWN: 15, CRATE_RESPAWN: 20, FISH_PER_WHISTLE: 5,
  PACK: 3, PACK_LIFE: 20, PACK_SPEED: 10.5, PACK_HP: 2,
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
};
const PAINT = { h: 0x6fe03a, g: 0xff4fb0 };
const PAINT_CSS = { h: '#6fe03a', g: '#ff4fb0' };

// ---------------------------------------------------------------- scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('game').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const SKY = new THREE.Color(0xcfe6f6), DEEP = new THREE.Color(0x1d6a92);
scene.background = SKY.clone();
scene.fog = new THREE.Fog(SKY.clone(), 45, 170);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 600);
camera.rotation.order = 'YXZ';
scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x7f9db5, 1.15));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.8);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 200 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const world = new World(scene);
world.generate(SEED, makeTree);

// water, sea floor, icebergs
const water = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshStandardMaterial({ color: 0x2a86b8, transparent: true, opacity: 0.78, roughness: 0.15, metalness: 0.1, side: THREE.DoubleSide }));
water.rotation.x = -Math.PI / 2; water.position.y = WATER_Y; scene.add(water);
const seabed = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshStandardMaterial({ color: 0x3b6f85, roughness: 1 }));
seabed.rotation.x = -Math.PI / 2; seabed.position.y = -8; scene.add(seabed);
{
  const berg = new THREE.MeshStandardMaterial({ color: 0xf2fbff, roughness: 0.5, flatShading: true });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.2, d = 120 + (i % 3) * 30;
    const m = new THREE.Mesh(new THREE.ConeGeometry(10 + (i % 4) * 5, 18 + (i % 5) * 8, 6), berg);
    m.position.set(Math.cos(a) * d, 4, Math.sin(a) * d); m.rotation.y = i; scene.add(m);
  }
}
// falling snow
const SNOW_N = 1500, snowPos = new Float32Array(SNOW_N * 3);
for (let i = 0; i < SNOW_N; i++) { snowPos[i * 3] = (Math.random() * 2 - 1) * 45; snowPos[i * 3 + 1] = Math.random() * 30; snowPos[i * 3 + 2] = (Math.random() * 2 - 1) * 45; }
const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snowFall = new THREE.Points(snowGeo, new THREE.PointsMaterial({ size: 0.28, color: 0xffffff, transparent: true, opacity: 0.9, map: makeDotTexture(), depthWrite: false }));
snowFall.frustumCulled = false; scene.add(snowFall);
// fish
let fishMesh;
{
  const body = new THREE.ConeGeometry(0.32, 1.2, 7); body.rotateX(Math.PI / 2);
  fishMesh = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ color: 0xffa52a, emissive: 0x8a3a00, emissiveIntensity: 0.8 }), FISH_N);
  fishMesh.frustumCulled = false; scene.add(fishMesh);
}
// crates
const crateMeshes = CRATES.map(c => { const m = makeCrate(c.item); m.position.set(c.wx, 0, c.wz); scene.add(m); return m; });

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
function spawnProj(owner, w, o, v) {
  const col = w === 'snow' ? 0xffffff : PAINT[owner];
  const m = new THREE.Mesh(projGeo, new THREE.MeshStandardMaterial({ color: col, emissive: w === 'snow' ? 0x000000 : col, emissiveIntensity: 0.35, roughness: 0.5 }));
  m.scale.setScalar(W[w].r); m.castShadow = true; m.position.fromArray(o); scene.add(m);
  projs.push({ owner, w, pos: new V3().fromArray(o), vel: new V3().fromArray(v), life: 3, m });
  if (owner !== S.myId) { const p = P[owner]; if (p && !p.under) p.revealT = 2.5; }
}

// build ghost
const ghost = new THREE.Mesh(new THREE.BoxGeometry(CELL + 0.04, CELL + 0.04, CELL + 0.04), new THREE.MeshBasicMaterial({ color: 0x7dff9a, transparent: true, opacity: 0.35, depthWrite: false }));
ghost.visible = false; scene.add(ghost);
const digBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(CELL + 0.08, CELL + 0.08, CELL + 0.08)), new THREE.LineBasicMaterial({ color: 0xff4f6d }));
digBox.visible = false; scene.add(digBox);

// orca pack models
const orcaPool = Array.from({ length: 6 }, () => {
  const m = makeOrca(); const holder = new THREE.Group(); m.group.scale.setScalar(0.42); m.group.position.y = 0.55; holder.add(m.group);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.2, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; holder.add(ring);
  holder.traverse(o => { if (o.isMesh) o.castShadow = true; });
  holder.visible = false; scene.add(holder);
  return { holder, m, ring };
});

// ---------------------------------------------------------------- session
const LS = { get: (k, d) => { try { return localStorage.getItem('sh_' + k) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('sh_' + k, v); } catch (e) { /* private mode */ } } };
const url = new URL(location.href);
if (url.searchParams.has('host')) { LS.set('isHost', '1'); url.searchParams.delete('host'); history.replaceState(null, '', url); }
if (url.searchParams.get('join')) LS.set('joinCode', url.searchParams.get('join').toLowerCase().replace(/[^a-z0-9]/g, ''));

const S = {
  mode: 'menu', isHost: LS.get('isHost') === '1', link: null,
  sim: false, practice: false, myId: 'h', names: { h: 'Dad', g: '' }, chars: { h: 'bear', g: 'seal' },
  hostChar: LS.get('hostChar', 'bear'), guestChar: LS.get('guestChar', 'seal'), bonus: +LS.get('bonus', '0'),
  myName: '', theirName: '', yaw: 0, pitch: -0.1, buildMode: false, out: [], sendAcc: 0, shake: 0,
};
let st = null;
const P = { h: null, g: null };
const me = () => P[S.myId], them = () => P[other(S.myId)];

function makeAvatar(char, id) {
  const holder = new THREE.Group();
  let m;
  if (char === 'bear') { m = makeBear(); m.group.scale.setScalar(0.95); }
  else {
    m = makeSeal(char === 'evil' ? { color: 0x4d525b, spots: 0x2b2e34, hat: 'pirate', evil: true } : { hat: 'beanie' });
    m.group.scale.setScalar(0.72); m.group.position.y = 0.66; m.head.rotation.x = -0.35;
  }
  holder.add(m.group);
  const held = makeHeld(PAINT[id]);
  if (char === 'bear') held.group.position.set(-0.75, 1.55, 1.3); else held.group.position.set(-0.75, 0.55, 0.9);
  holder.add(held.group);
  holder.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(holder);
  return { holder, m, held, char };
}
function makePlayer(id, char, name, local, bot) {
  const av = makeAvatar(char, id), cs = CHARS[char];
  const p = { id, char, cs, name, local, bot, av, pos: new V3(), vel: new V3(), yaw: 0, pitch: 0, onGround: false, inWater: false, under: false, air: cs.air,
    weapon: 'snow', ammo: 0, fireCd: 0, slideT: 0, slideCd: 0, abilCd: 0, digCd: 0, sniffT: 0, revealT: 0, net: null, tag: null, marker: null, brain: null, walk: 0, swipeT: 0 };
  if (!local || bot) { p.tag = makeNameTag(name || cs.name, PAINT_CSS[id]); scene.add(p.tag); }
  p.marker = makePingMarker(PAINT_CSS[id], cs.emoji); scene.add(p.marker);
  return p;
}
function clearPlayers() {
  for (const id of ['h', 'g']) { const p = P[id]; if (!p) continue; scene.remove(p.av.holder); if (p.tag) scene.remove(p.tag); scene.remove(p.marker); P[id] = null; }
  for (const pr of projs) scene.remove(pr.m); projs.length = 0;
}
const lvl = id => Math.min(3, Math.floor((st ? st.fish[id] : 0) / 3));
function maxHp(id) { return CHARS[S.chars[id]].hp + (id === 'g' && !S.practice ? st.bonus * 2 : 0) + lvl(id) * 2; }
function newState(bonus) {
  return { ph: 'count', cnt: 3.9, tl: C.ROUND, gt: 0, sc: { h: 0, g: 0 }, hp: { h: 0, g: 0 }, mhp: { h: 0, g: 0 }, dead: { h: 0, g: 0 }, inv: { h: C.INV, g: C.INV },
    snow: { h: C.SNOW_START, g: C.SNOW_START }, fish: { h: 0, g: 0 }, wh: { h: 0, g: 0 }, fa: Array(FISH_N).fill(1), fr: Array(FISH_N).fill(0),
    ca: CRATES.map(() => 1), cr: CRATES.map(() => 0), oc: [], regen: 0, bonus, win: null, why: '' };
}

function startGame({ myId, chars, names, sim, practice, bonus }) {
  clearPlayers();
  Object.assign(S, { myId, chars, names, sim, practice, mode: 'game', buildMode: false });
  world.generate(SEED, makeTree);
  st = newState(bonus);
  for (const id of ['h', 'g']) {
    const local = id === myId || practice;
    P[id] = makePlayer(id, chars[id], names[id], local, practice && id !== myId);
    st.mhp[id] = st.hp[id] = maxHp(id);
  }
  for (const id of ['h', 'g']) { const p = P[id]; p.pos.fromArray(SPAWN[id]); p.yaw = Math.atan2(-p.pos.x, -p.pos.z); }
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
    let sp = cs.speed * slow;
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
  const e = them(); if (e && st.dead[e.id] <= 0) { const t = rayBox(o, d, e); if (t !== null && t < best) best = t; }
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
      const tgt = P[other(pr.owner)];
      if (tgt && st.dead[tgt.id] <= 0) {
        const w = tgt.cs.w + wd.r;
        if (Math.abs(pr.pos.x - tgt.pos.x) < w && Math.abs(pr.pos.z - tgt.pos.z) < w && pr.pos.y > tgt.pos.y - wd.r && pr.pos.y < tgt.pos.y + tgt.cs.h + wd.r) {
          if (isLocalId(pr.owner)) reportHit(tgt.id, wd.dmg, pr.owner);
          impact(pr, null); done = true; break;
        }
      }
      if (st.oc) for (let k = 0; k < st.oc.length; k++) {
        const o = st.oc[k]; if (o.o === pr.owner) continue;
        if (pr.pos.distanceTo(_t.set(o.pos.x, o.pos.y + 0.6, o.pos.z)) < 1.4 + wd.r) { if (isLocalId(pr.owner)) reportOrcaHit(k); impact(pr, null); done = true; break; }
      }
      if (done) break;
      if (pr.pos.y < WATER_Y && waterAt(pr.pos)) { emit(pr.pos, 10, 0xdff4ff, 3); done = true; break; }
      const bx = gx(pr.pos.x), by = gy(pr.pos.y), bz = gx(pr.pos.z);
      if (world.solid(bx, by, bz)) { impact(pr, [bx, by, bz]); done = true; break; }
      if (pr.life <= 0) done = true;
    }
    if (done) { scene.remove(pr.m); projs.splice(i, 1); } else pr.m.position.copy(pr.pos);
  }
}
function impact(pr, cell) {
  const col = pr.w === 'snow' ? 0xffffff : PAINT[pr.owner];
  emit(pr.pos, pr.w === 'cannon' ? 60 : 14, col, pr.w === 'cannon' ? 9 : 4);
  if (pr.w !== 'snow' && cell) world.paintBlock(cell[0], cell[1], cell[2], col);
  if (pr.w === 'cannon') {
    sfx.cannon();
    const c = cell || [gx(pr.pos.x), gy(pr.pos.y), gx(pr.pos.z)];
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) world.paintBlock(c[0] + x, c[1] + y, c[2] + z, col);
    if (isLocalId(pr.owner)) {
      const tgt = P[other(pr.owner)];
      if (cell && tgt && st.dead[tgt.id] <= 0 && tgt.pos.distanceTo(pr.pos) < W.cannon.splash) reportHit(tgt.id, 2, pr.owner);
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
  for (const id of ['h', 'g']) {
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
function applyHit(victim, dmg, by) {
  if (!st || st.ph !== 'play' || st.dead[victim] > 0 || st.inv[victim] > 0) return;
  st.hp[victim] = Math.max(0, st.hp[victim] - dmg);
  const at = P[victim].pos.toArray().map(r2);
  emitEv({ k: 'hurt', id: victim, by, at });
  if (st.hp[victim] <= 0) {
    st.dead[victim] = C.RESPAWN; st.sc[by]++;
    emitEv({ k: 'splat', id: victim, by, at });
    if (st.sc[by] >= C.SPLATS_TO_WIN) endRound(by, `${C.SPLATS_TO_WIN} splats! 🎨`);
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
    st.oc.push({ pos, vel: new V3(), yaw: p.yaw, hp: C.PACK_HP, o: id, life: C.PACK_LIFE, cd: 1, inWater: false, onGround: false, k });
  }
  emitEv({ k: 'whistle', id });
}
function simOrcas(dt) {
  for (let i = st.oc.length - 1; i >= 0; i--) {
    const o = st.oc[i];
    o.life -= dt; o.cd = Math.max(0, o.cd - dt);
    if (o.life <= 0) { st.oc.splice(i, 1); emitEv({ k: 'orcabye', at: o.pos.toArray().map(r2) }); continue; }
    const tgt = P[other(o.o)], own = P[o.o];
    const chase = st.dead[tgt.id] <= 0 && !(tgt.under && tgt.pos.distanceTo(o.pos) > 14);
    const goal = chase ? tgt.pos : own.pos.clone().add(new V3(Math.cos(o.k * 2.1 + st.gt) * 4, 0, Math.sin(o.k * 2.1 + st.gt) * 4));
    const d = goal.clone().sub(o.pos); const flat = Math.hypot(d.x, d.z);
    o.inWater = waterAt(o.pos) && o.pos.y < WATER_Y - 0.1;
    const sp = (o.inWater ? 14 : C.PACK_SPEED) * (chase ? 1 : 0.6);
    const k = 1 - Math.exp(-5 * dt);
    if (flat > 0.5) { o.vel.x += ((d.x / flat) * sp - o.vel.x) * k; o.vel.z += ((d.z / flat) * sp - o.vel.z) * k; o.yaw = Math.atan2(d.x, d.z); }
    if (o.inWater) o.vel.y += (clamp(d.y, -3, 3) * 2 - o.vel.y) * k; else o.vel.y -= C.G * dt;
    o.blocked = false;
    moveCollide(o, dt, 0.6, 1.1);
    if (o.blocked && o.onGround) o.vel.y = 11.5;
    if (o.pos.y < -9) o.pos.y = -7.5;
    if (chase && o.cd <= 0 && tgt.pos.distanceTo(o.pos) < 2.2) { o.cd = 1.4; applyHit(tgt.id, 1, o.o); emitEv({ k: 'chomp', at: tgt.pos.toArray().map(r2) }); }
  }
}
const _fp = new V3();
function simRules(dt) {
  if (st.ph === 'count') { st.cnt -= dt; if (st.cnt <= 0) { st.ph = 'play'; emitEv({ k: 'go' }); } return; }
  if (st.ph !== 'play') return;
  st.gt += dt; st.tl -= dt;
  for (const id of ['h', 'g']) {
    st.inv[id] = Math.max(0, st.inv[id] - dt);
    if (st.dead[id] > 0) { st.dead[id] -= dt; if (st.dead[id] <= 0) { st.dead[id] = 0; st.mhp[id] = maxHp(id); st.hp[id] = st.mhp[id]; st.inv[id] = C.INV; emitEv({ k: 'respawn', id }); } }
  }
  st.regen += dt;
  if (st.regen >= C.SNOW_REGEN) { st.regen = 0; for (const id of ['h', 'g']) st.snow[id] = Math.min(C.SNOW_MAX, st.snow[id] + 1); }
  for (let i = 0; i < FISH_N; i++) {
    if (!st.fa[i]) { st.fr[i] -= dt; if (st.fr[i] <= 0) st.fa[i] = 1; continue; }
    fishPos(i, st.gt, _fp);
    for (const id of ['h', 'g']) {
      const p = P[id]; if (st.dead[id] > 0) continue;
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
    for (const id of ['h', 'g']) {
      const p = P[id]; if (st.dead[id] > 0) continue;
      if (Math.hypot(p.pos.x - c.wx, p.pos.z - c.wz) < 2.2 && Math.abs(p.pos.y) < 3) {
        st.ca[i] = 0; st.cr[i] = C.CRATE_RESPAWN;
        if (c.item === 'whistle') st.wh[id]++;
        emitEv({ k: 'got', id, item: c.item }); break;
      }
    }
  }
  simOrcas(dt);
  if (st.tl <= 0) {
    st.tl = 0;
    const w = st.sc.h === st.sc.g ? null : st.sc.h > st.sc.g ? 'h' : 'g';
    endRound(w, w ? 'Most splats when time ran out! ⏰' : 'Same score! Rematch? ⏰');
  }
}
function endRound(win, why) { st.ph = 'end'; st.win = win; st.why = why; st.oc = []; emitEv({ k: 'end', win, why, sc: { ...st.sc } }); }
function packState() {
  return { ph: st.ph, cnt: r2(st.cnt), tl: r2(st.tl), gt: r2(st.gt), sc: st.sc, hp: st.hp, mhp: st.mhp, dead: { h: r2(st.dead.h), g: r2(st.dead.g) }, inv: { h: r2(st.inv.h), g: r2(st.inv.g) },
    snow: st.snow, fish: st.fish, wh: st.wh, fa: st.fa.join(''), ca: st.ca.join(''), oc: st.oc.map(o => [r2(o.pos.x), r2(o.pos.y), r2(o.pos.z), r2(o.yaw), o.o]), bonus: st.bonus, win: st.win, why: st.why };
}
function unpackState(m) {
  const prev = st;
  st = { ...m, fa: m.fa.split('').map(Number), ca: m.ca.split('').map(Number), oc: m.oc.map(a => ({ pos: new V3(a[0], a[1], a[2]), yaw: a[3], o: a[4] })) };
  if (prev && Math.abs(prev.gt - st.gt) < 0.3) st.gt = prev.gt + (st.gt - prev.gt) * 0.2;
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
      if (at) emit(at.setY(at.y + 1), 16, PAINT[e.by], 5);
      if (mine) { sfx.hurt(); paintScreen(PAINT_CSS[e.by]); S.shake = 0.25; }
      break;
    }
    case 'splat': {
      sfx.splat(); if (at) emit(at.setY(at.y + 1), 70, PAINT[e.by], 9);
      if (mine) feed(`💥 ${nameOf(e.by)} splatted you!`);
      else if (e.by === S.myId) { feed(`🎨 You splatted ${nameOf(e.id)}!`); toast('SPLAT! 🎨', 1200); }
      else feed(`🎨 ${nameOf(e.by)} splatted ${nameOf(e.id)}`);
      break;
    }
    case 'respawn': { const p = P[e.id]; if (p && p.local) { p.pos.fromArray(SPAWN[e.id]); p.vel.set(0, 0, 0); p.air = p.cs.air; if (mine) S.yaw = Math.atan2(-p.pos.x, -p.pos.z); } break; }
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
    case 'chomp': sfx.slap(); if (at) emit(at.setY(at.y + 1), 14, 0x222222, 4); break;
    case 'orcapop': case 'orcabye': if (at) emit(at, 25, 0xffffff, 5); if (e.k === 'orcapop') sfx.splat(); break;
    case 'end': showEnd(e); break;
  }
}

// ---------------------------------------------------------------- robot (practice)
function botThink(p, dt) {
  const B = p.brain || (p.brain = { strafe: 1, t: 0, stuck: 0, lastHp: 99, buildT: 0 });
  const inp = { mx: 0, my: 0, jump: false, down: false };
  if (st.dead[p.id] > 0) { physics(p, inp, dt); return; }
  const tgt = P[other(p.id)];
  B.t -= dt; B.buildT -= dt; if (B.t <= 0) { B.t = 1.5 + Math.random() * 2; B.strafe = -B.strafe; }
  const eye = p.pos.clone(); eye.y += p.cs.eye;
  const te = tgt.pos.clone(); te.y += tgt.cs.h * 0.6;
  const to = te.clone().sub(eye), dist = to.length();
  const los = st.dead[tgt.id] <= 0 && !tgt.under && !world.raycast(eye, to.clone().normalize(), dist);
  let goal = null;
  if (p.weapon === 'snow') {
    let best = 45;
    CRATES.forEach((c, i) => { if (st.ca[i] && c.item !== 'whistle') { const d = Math.hypot(c.wx - p.pos.x, c.wz - p.pos.z); if (d < best) { best = d; goal = new V3(c.wx, 0, c.wz); } } });
  }
  if (st.hp[p.id] <= 4 && !goal) { let best = 40; for (let i = 0; i < FISH_N; i++) if (st.fa[i]) { fishPos(i, st.gt, _fp); const d = _fp.distanceTo(p.pos); if (d < best) { best = d; goal = _fp.clone(); } } }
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
const KEYMAP = { KeyR: 'swap', Tab: 'swap', KeyE: 'dig', KeyQ: 'abil', KeyG: 'whistle', KeyF: 'fire' };
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  keys.add(e.code);
  if (S.mode !== 'game') return;
  if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
  if (e.repeat) return;
  if (KEYMAP[e.code]) doAction(KEYMAP[e.code]);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); hold.fire = 0; });
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', e => {
  unlockAudio();
  if (S.mode !== 'game') return;
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement !== canvas) { try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch (err) { /* not allowed here */ } return; }
    if (e.button === 2) doAction('dig'); else { hold.fire = 1; doAction('fire'); }
    return;
  }
  if (e.clientX < innerWidth * 0.42 && joy.id === null) {
    joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
    const b = $('joyBase'); b.style.display = 'block'; b.style.left = e.clientX + 'px'; b.style.top = e.clientY + 'px'; $('joyKnob').style.transform = '';
  } else if (lookTouch.id === null) { lookTouch.id = e.pointerId; lookTouch.x = e.clientX; lookTouch.y = e.clientY; }
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mouseup', () => (hold.fire = 0));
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
document.addEventListener('gesturestart', e => e.preventDefault());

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
  if (a === 'swap') { S.buildMode = !S.buildMode; return; }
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
    if (p.char === 'bear') { if (p.abilCd <= 0) { p.abilCd = 15; p.sniffT = 4; sfx.sniff(); toast('👃 Sniff sniff… found them!', 1200); if (!S.practice) S.link?.send({ t: 'fx', k: 'sniff' }); } }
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
  const t = P[other(p.id)];
  if (st.dead[t.id] <= 0 && t.pos.distanceTo(p.pos) < 3.6 && _f.dot(t.pos.clone().sub(p.pos).setY(0).normalize()) > 0.3) reportHit(t.id, 2, p.id);
  (st.oc || []).forEach((o, i) => { if (o.o !== p.id && o.pos.distanceTo(p.pos) < 3.6) reportOrcaHit(i); });
  for (const dy of [0.3, 2.3]) { const c = [gx(front.x), gy(p.pos.y + dy), gx(front.z)]; if (BREAKABLE.has(world.get(...c))) requestBlock(p.id, c, 0); }
}
function localInput(dt) {
  if (keys.has('ArrowLeft')) look.dx -= dt * 2; if (keys.has('ArrowRight')) look.dx += dt * 2;
  if (keys.has('ArrowUp')) look.dy -= dt * 1.5; if (keys.has('ArrowDown')) look.dy += dt * 1.5;
  S.yaw -= look.dx; S.pitch = clamp(S.pitch - look.dy, -1.2, 1.2); look.dx = look.dy = 0;
  let mx = joy.x, my = joy.y;
  if (keys.has('KeyW')) my += 1; if (keys.has('KeyS')) my -= 1; if (keys.has('KeyA')) mx -= 1; if (keys.has('KeyD')) mx += 1;
  const p = me(); p.yaw = S.yaw; p.pitch = S.pitch;
  if (hold.fire && p.weapon === 'paint' && !S.buildMode) doAction('fire');
  return { mx: clamp(mx, -1, 1), my: clamp(my, -1, 1), jump: !!(hold.jump || keys.has('Space')), down: !!(hold.down || keys.has('KeyC') || keys.has('ControlLeft')) };
}

// ---------------------------------------------------------------- remote players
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
function animatePlayer(p, t) {
  const av = p.av, h = av.holder, dead = st.dead[p.id] > 0;
  const blink = st.inv[p.id] > 0 && st.ph === 'play' && Math.floor(t * 8) % 2 === 0;
  h.visible = !dead && !blink;
  if (p.tag) p.tag.visible = !dead;
  h.position.copy(p.pos); h.rotation.y = p.yaw;
  const sc = 1 + 0.1 * lvl(p.id), sp = Math.hypot(p.vel.x, p.vel.z), m = av.m;
  if (av.char === 'bear') {
    m.group.scale.setScalar(0.95 * sc);
    const sw = Math.sin(p.walk * 1.4) * Math.min(0.7, sp * 0.08);
    m.legs.forEach((l, i) => (l.rotation.x = i === 0 || i === 3 ? sw : -sw));
    m.head.rotation.x = p.swipeT > 0 ? -0.4 : Math.sin(t * 2) * 0.03;
    m.body.position.y = p.inWater ? -0.6 : 0;
  } else {
    m.group.scale.setScalar(0.72 * sc);
    m.body.position.y = p.inWater ? 0 : Math.abs(Math.sin(p.walk * 1.6)) * Math.min(0.25, sp * 0.03);
    m.tail.rotation.x = Math.sin(t * (4 + sp)) * 0.3;
    m.body.rotation.z = Math.sin(p.walk * 1.6) * Math.min(0.12, sp * 0.015);
    m.torso.scale.set(1.05 + lvl(p.id) * 0.06, 0.9 * (1 + Math.sin(t * 9) * 0.02), 1.65);
    m.group.rotation.x = p.slideT > 0 ? 0.25 : p.under ? -p.pitch * 0.8 : 0;
    m.head.rotation.x = p.inWater ? 0 : -0.35;
  }
  const build = p.local && !p.bot ? S.buildMode : p.remoteBuild;
  av.held.show(build ? 'build' : p.weapon);
  if (p.tag) p.tag.position.set(p.pos.x, p.pos.y + p.cs.h + 0.9, p.pos.z);
  const mine = me();
  p.marker.visible = p !== mine && !dead && mine.sniffT > 0;
  if (p.marker.visible) { p.marker.position.set(p.pos.x, p.pos.y + p.cs.h + 1.5, p.pos.z); const k = 3 + Math.sin(t * 8) * 0.4; p.marker.scale.set(k, k, 1); }
  if (p.inWater && sp > 3 && Math.random() < 0.3) emit(_t.copy(p.pos).setY(WATER_Y), 2, 0xe6f7ff, 2);
}
function animateWorld(t, dt) {
  CRATES.forEach((c, i) => {
    const m = crateMeshes[i]; const on = !st || st.ca[i];
    m.visible = !!on; if (!on) return;
    m.userData.box.rotation.y = t * 0.8; m.userData.box.position.y = 1.2 + Math.sin(t * 2 + i) * 0.15;
    m.userData.icon.position.y = 2.7 + Math.sin(t * 2 + i) * 0.15;
  });
  const list = st ? st.oc : [];
  orcaPool.forEach((o, i) => {
    const d = list && list[i]; o.holder.visible = !!d; if (!d) return;
    if (o.holder.position.distanceTo(d.pos) > 10) o.holder.position.copy(d.pos); else o.holder.position.lerp(d.pos, S.sim ? 1 : 0.35);
    o.holder.rotation.y = d.yaw;
    o.m.tail.rotation.x = Math.sin(t * 9 + i) * 0.35; o.m.body.rotation.z = Math.sin(t * 6 + i) * 0.12;
    o.ring.material.color.setHex(PAINT[d.o]);
    if (Math.random() < 0.25) emit(o.holder.position, 1, 0xffffff, 2);
  });
  for (let i = 0; i < SNOW_N; i++) { snowPos[i * 3 + 1] -= dt * 3; snowPos[i * 3] += Math.sin(t + i) * dt * 0.4; if (snowPos[i * 3 + 1] < -2) snowPos[i * 3 + 1] += 30; }
  snowGeo.attributes.position.needsUpdate = true;
  snowFall.position.set(camera.position.x, camera.position.y - 10, camera.position.z);
  if (world.dirty) world.rebuild();
}
const _cd = new V3(), _piv = new V3();
function updateCamera(dt) {
  const p = me(); const f = fwdVec(S.yaw, S.pitch, _f), r = rightVec(S.yaw, _r);
  const dist = (p.char === 'bear' ? 6.2 : 4.6) * (1 + 0.08 * lvl(p.id));
  _piv.copy(p.pos); _piv.y += p.cs.h + 0.45; _piv.addScaledVector(r, 1.0);
  _cd.copy(_piv).addScaledVector(f, -dist);
  const dir = _cd.clone().sub(_piv), len = dir.length(); dir.normalize();
  const hit = world.raycast(_piv, dir, len);
  if (hit) _cd.copy(_piv).addScaledVector(dir, Math.max(0.3, hit.t - 0.35));
  camera.position.copy(_cd);
  if (S.shake > 0) { S.shake -= dt; camera.position.x += (Math.random() - 0.5) * S.shake; camera.position.y += (Math.random() - 0.5) * S.shake; }
  camera.rotation.set(S.pitch, S.yaw + Math.PI, 0);
  sun.position.set(p.pos.x + 30, 60, p.pos.z + 20); sun.target.position.copy(p.pos); sun.target.updateMatrixWorld();
  const underCam = camera.position.y < WATER_Y && waterAt(camera.position);
  scene.background.copy(underCam ? DEEP : SKY); scene.fog.color.copy(underCam ? DEEP : SKY);
  scene.fog.near = underCam ? 1 : 45; scene.fog.far = underCam ? 26 : 170;
}
function menuCamera(t) {
  camera.position.set(Math.cos(t * 0.04) * 70, 34, Math.sin(t * 0.04) * 70);
  camera.lookAt(0, 0, 0);
  sun.position.set(30, 60, 20); sun.target.position.set(0, 0, 0); sun.target.updateMatrixWorld();
  scene.background.copy(SKY); scene.fog.color.copy(SKY); scene.fog.near = 60; scene.fog.far = 220;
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
  const e = them();
  if (e && st.dead[e.id] <= 0 && (e.revealT > 0 || p.sniffT > 0)) dot((e.pos.x + HW) / CELL, (e.pos.z + HW) / CELL, 1.6, '#ff2d55');
  (st.oc || []).forEach(o => dot((o.pos.x + HW) / CELL, (o.pos.z + HW) / CELL, 0.9, PAINT_CSS[o.o]));
  g.restore();
  g.fillStyle = PAINT_CSS[S.myId]; g.strokeStyle = '#000'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(R, R - 9); g.lineTo(R - 6, R + 6); g.lineTo(R + 6, R + 6); g.closePath(); g.fill(); g.stroke();
}
function hearts(hp, max) { let s = ''; for (let i = 0; i < max; i += 2) s += hp >= i + 2 ? '❤️' : hp === i + 1 ? '💗' : '🤍'; return s; }
function updateHUD(dt) {
  const p = me(), id = S.myId, oid = other(id);
  const m = Math.max(0, Math.ceil(st.tl)); $('pTimer').textContent = `⏱ ${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  $('pScore').textContent = `${CHARS[S.chars[id]].emoji} ${S.names[id] || 'You'} ${st.sc[id]}  –  ${st.sc[oid]} ${nameOf(oid)} ${CHARS[S.chars[oid]].emoji}`;
  $('pHearts').textContent = hearts(st.hp[id], st.mhp[id]);
  $('pSnow').textContent = `🧱 ${st.snow[id]}  🐟 ${st.fish[id]}`;
  const am = $('airMeter'); am.style.display = p.under ? 'flex' : 'none';
  if (p.under) { const af = $('airFill'); af.style.width = (p.air / p.cs.air) * 100 + '%'; af.classList.toggle('low', p.air < p.cs.air * 0.3); }
  $('weapon').textContent = S.buildMode ? `🧱 Building · ${st.snow[id]} snow` : p.weapon === 'snow' ? '⚪ Snowballs' : `${W[p.weapon].icon} ${W[p.weapon].name} · ${p.ammo}`;
  const cdEl = $('countdown');
  if (st.ph === 'count') { const n = Math.ceil(st.cnt); cdEl.textContent = n > 3 ? '' : n; if (n !== lastCount && n <= 3 && n > 0) sfx.tick(); lastCount = n; } else cdEl.textContent = '';
  const dead = st.dead[id] > 0; $('deadScreen').classList.toggle('hidden', !dead);
  if (dead) { $('deadSub').textContent = `Back in ${Math.ceil(st.dead[id])}…`; $('deadScreen').style.background = PAINT_CSS[oid] + '44'; }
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
  p.revealT = Math.max(0, p.revealT - dt); const e = them(); e.revealT = Math.max(0, e.revealT - dt);
  drawRadar();
}
function showEnd(e) {
  (e.win === S.myId ? sfx.win : sfx.lose)();
  $('endBig').textContent = e.win ? `${CHARS[S.chars[e.win]].emoji} ${nameOf(e.win)} WINS!` : "🤝 It's a tie!";
  $('endWhy').textContent = e.why;
  $('endStats').textContent = `Splats: ${nameOf('h')} ${e.sc.h} · ${nameOf('g')} ${e.sc.g}`;
  const can = S.isHost || S.practice;
  $('endButtons').classList.toggle('hidden', !can); $('endWait').classList.toggle('hidden', can);
  $('endScreen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}

// ---------------------------------------------------------------- networking glue
function netSend(dt) {
  S.sendAcc += dt; if (S.sendAcc < 0.05 || S.practice || !S.link) return; S.sendAcc = 0;
  if (S.isHost) { S.link.send({ t: 's', p: poseOf(me()), s: packState(), ev: S.out }); S.out = []; }
  else S.link.send({ t: 'p', p: poseOf(me()) });
}
function hostStart() {
  if (!S.link?.connected) return;
  const chars = { h: S.hostChar, g: S.guestChar }, names = { h: S.myName || 'Dad', g: S.theirName || 'Player 2' };
  S.out = [];
  S.link.send({ t: 'start', chars, names, bonus: S.bonus });
  startGame({ myId: 'h', chars, names, sim: true, practice: false, bonus: S.bonus });
}
function onAnyData(m) {
  if (m.t === 'shot') { if (S.mode === 'game' && !S.practice && st && m.id !== S.myId) { spawnProj(m.id, m.w, m.o, m.v); playShot(m.w); } return true; }
  if (m.t === 'fx') { if (m.k === 'sniff' && S.mode === 'game') { sfx.sniff(); toast('👃 The bear is sniffing you out!', 1800); } return true; }
  return false;
}
function onHostData(m) {
  if (onAnyData(m)) return;
  const live = S.mode === 'game' && !S.practice && st;
  if (m.t === 'hello') { const first = !S.theirName; S.theirName = (m.name || 'Player 2').slice(0, 12); if (first) sfx.bell(); refreshLobby(); }
  else if (m.t === 'p') { if (live) setNet(P.g, m.p); }
  else if (m.t === 'hit') { if (live) applyHit(m.v, m.dmg, 'g'); }
  else if (m.t === 'blk') { if (live) hostBlock('g', m.c, m.b); }
  else if (m.t === 'brk') { if (live) hostBreak(m.cells); }
  else if (m.t === 'ho') { if (live) hitOrca(m.i); }
  else if (m.t === 'whistle') { if (live) useWhistle('g'); }
}
function onGuestData(m) {
  if (onAnyData(m)) return;
  if (m.t === 'start') { S.theirName = m.names.h; startGame({ myId: 'g', chars: m.chars, names: m.names, sim: false, practice: false, bonus: m.bonus }); }
  else if (m.t === 's') {
    if (S.mode !== 'game' || S.practice || !st) return;
    setNet(P.h, m.p); unpackState(m.s);
    for (const e of m.ev || []) handleEvent(e);
  } else if (m.t === 'lobby') { S.theirName = m.name; if (S.mode === 'game' && !S.practice) leaveGame(); setGuestStatus(`✅ Connected to ${m.name}! Waiting for ${m.name} to press Start…`, true); }
}
const setNet = (p, pose) => { if (p) p.net = { ...pose, t: performance.now() }; };
function sendHello() { S.link?.send({ t: 'hello', name: S.myName }); }

// ---------------------------------------------------------------- lobby screens
function showScreen(id) { ['hostLobby', 'guestLobby', 'noInvite'].forEach(s => $(s).classList.toggle('hidden', s !== id)); $('menus').classList.toggle('hidden', !id); }
function inviteUrl() { const u = new URL(location.href); u.search = ''; u.hash = ''; u.searchParams.set('join', S.code); return u.toString(); }
function refreshLobby() {
  if (!S.isHost) return;
  $('hCode').textContent = (S.code || '').toUpperCase();
  document.querySelectorAll('#segHostChar button').forEach(b => b.classList.toggle('on', b.dataset.c === S.hostChar));
  document.querySelectorAll('#segGuestChar button').forEach(b => b.classList.toggle('on', b.dataset.c === S.guestChar));
  document.querySelectorAll('#segBonus button').forEach(b => b.classList.toggle('on', +b.dataset.b === S.bonus));
  document.querySelectorAll('.guestNameLbl').forEach(el => (el.textContent = S.theirName || 'Your player'));
  const ok = S.link?.connected, hs = $('hStatus');
  hs.textContent = ok ? `🦭 ${S.theirName || 'Your player'} is here! Press Start.` : S.hostState === 'taken' ? 'This game is already open in another tab or device…' : S.hostState === 'open' ? 'Waiting for your player to open the invite…' : 'Connecting…';
  hs.classList.toggle('ready', !!ok);
  $('btnStart').disabled = !ok;
}
function setGuestStatus(txt, ready = false) { const g = $('gStatus'); g.textContent = txt; g.classList.toggle('ready', ready); }
function showLobby() {
  if (S.isHost) showScreen('hostLobby'); else if (S.code) showScreen('guestLobby'); else showScreen('noInvite');
  refreshLobby();
  if (S.isHost && S.link?.connected) S.link.send({ t: 'lobby', name: S.myName });
}
function newCode() { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; let c = ''; for (let i = 0; i < 5; i++) c += a[Math.floor(Math.random() * a.length)]; return c; }
function initHost() {
  S.code = LS.get('hostCode') || newCode(); LS.set('hostCode', S.code);
  S.myName = LS.get('name', 'Dad'); $('hName').value = S.myName;
  S.link = hostRoom(S.code, {
    onStatus: s => { S.hostState = s; refreshLobby(); },
    onConn: () => { sfx.bell(); refreshLobby(); S.link.send({ t: 'lobby', name: S.myName }); },
    onData: onHostData,
    onClose: () => { S.theirName = ''; refreshLobby(); if (S.mode === 'game' && !S.practice) { toast('Your player left the game'); setTimeout(leaveGame, 1500); } },
  });
}
function initGuest() {
  S.code = LS.get('joinCode', ''); S.myName = LS.get('name', ''); $('gName').value = S.myName;
  if (!S.code) return;
  S.link = joinRoom(S.code, {
    onStatus: s => { if (!S.link?.connected) setGuestStatus(s === 'offline' ? 'No internet? Trying again…' : '🔍 Waiting for the host to open the game…'); },
    onOpen: () => { sfx.bell(); sendHello(); setGuestStatus('✅ Connected! Waiting for the host to press Start…', true); },
    onData: onGuestData,
    onClose: () => { setGuestStatus('🔍 Lost the host… looking again'); if (S.mode === 'game' && !S.practice) { toast('Lost connection'); setTimeout(leaveGame, 1200); } },
  });
}
$('hName').addEventListener('input', e => { S.myName = e.target.value.trim() || 'Dad'; LS.set('name', S.myName); });
$('gName').addEventListener('input', e => { S.myName = e.target.value.trim(); LS.set('name', S.myName); sendHello(); });
document.querySelectorAll('#segHostChar button').forEach(b => (b.onclick = () => { S.hostChar = b.dataset.c; LS.set('hostChar', S.hostChar); refreshLobby(); }));
document.querySelectorAll('#segGuestChar button').forEach(b => (b.onclick = () => { S.guestChar = b.dataset.c; LS.set('guestChar', S.guestChar); refreshLobby(); }));
document.querySelectorAll('#segBonus button').forEach(b => (b.onclick = () => { S.bonus = +b.dataset.b; LS.set('bonus', S.bonus); refreshLobby(); }));
$('btnNewCode').onclick = () => { if (!confirm('Make a new game code? The old invite link will stop working.')) return; S.code = newCode(); LS.set('hostCode', S.code); S.link?.close(); initHost(); refreshLobby(); };
$('btnInvite').onclick = async () => {
  unlockAudio();
  const text = `${S.myName || 'Dad'} wants to play Seal Hunt! 🦭❄️ Tap to join:`;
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
  const mine = myChar || (S.isHost ? S.hostChar : 'seal');
  startGame({ myId: 'h', chars: { h: mine, g: botChar }, names: { h: S.myName || 'You', g: 'Robo-' + CHARS[botChar].name.replace(' ', '-') }, sim: true, practice: true, bonus: 0 });
}
document.querySelectorAll('[data-bot]').forEach(b => (b.onclick = () => startPractice(b.dataset.bot)));
$('btnPause').onclick = () => {
  $('pauseNote').textContent = S.isHost || S.practice ? 'The game keeps going, so be quick!' : 'Only the host can end the game.';
  $('btnQuit').classList.toggle('hidden', !(S.isHost || S.practice));
  $('pause').classList.remove('hidden'); if (document.pointerLockElement) document.exitPointerLock();
};
$('btnResume').onclick = () => $('pause').classList.add('hidden');
$('btnQuit').onclick = () => leaveGame();
$('btnAgain').onclick = () => (S.practice ? startPractice(S.chars.g, S.chars.h) : hostStart());
$('btnSwap').onclick = () => {
  if (S.practice) return startPractice(S.chars.h, S.chars.g);
  [S.hostChar, S.guestChar] = [S.guestChar, S.hostChar]; LS.set('hostChar', S.hostChar); LS.set('guestChar', S.guestChar); hostStart();
};
$('btnToLobby').onclick = () => leaveGame();

// ---------------------------------------------------------------- main loop
let last = performance.now(), TT = 0;
function tick(dt) {
  TT += dt;
  if (S.mode !== 'game' || !st || !me()) { menuCamera(TT); animateFish(TT); animateWorld(TT, dt); updateParticles(dt); return; }
  if (!S.sim) for (const id of ['h', 'g']) st.inv[id] = Math.max(0, st.inv[id] - dt);
  if (!S.sim && st.ph === 'play') st.gt += dt;
  physics(me(), localInput(dt), dt);
  const o = them();
  if (S.practice) botThink(o, dt); else updateRemote(o, dt);
  if (S.sim) simRules(dt);
  if (!st) return;
  updateProjs(dt);
  netSend(dt);
  animatePlayer(me(), TT); animatePlayer(o, TT);
  animateFish(st.gt); animateWorld(TT, dt); updateParticles(dt); updateCamera(dt); updateBuildGhost(); updateHUD(dt);
}
function advance(now) {
  let left = Math.min(1.5, (now - last) / 1000); last = now;
  while (left > 0) { const dt = Math.min(0.05, left); tick(dt); left -= dt; }
}
function frame() { requestAnimationFrame(frame); advance(performance.now()); renderer.render(scene, camera); }
setInterval(() => { const now = performance.now(); if (now - last > 120) advance(now); }, 50);

if (S.isHost) initHost(); else initGuest();
showLobby();
requestAnimationFrame(frame);
window.__seal = { S, P, get st() { return st; }, world, startGame, applyHit, useWhistle, fishPos, C, CRATES, camera }; // for testing
