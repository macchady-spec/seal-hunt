// Seal Hunt: seal vs orca hide-and-chase for two players.
// The host's device runs the rules; each player moves their own animal.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeSeal, makeOrca, makeNameTag, makePingMarker, makeDotTexture } from './models.js';
import { hostRoom, joinRoom } from './net.js';
import { sfx, unlockAudio } from './sound.js';

const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const r2 = v => Math.round(v * 100) / 100;

// ---------------------------------------------------------------- settings
const C = {
  HALF: 110, FLOOR: -48, ROUND: 180, BOOPS_TO_WIN: 3, FISH_TO_WIN: 25,
  HOLES: [[0, 0], [60, 42], [-66, 36], [46, -70], [-52, -62], [88, -12], [-92, -4]], HOLE_R: 5.5,
  AIR_MAX: 45, AIR_REFILL: 18,
  SEAL_SPEED: 12.5, ORCA_SPEED: 15, MEGA_SPEED: 17, SEAL_ACC: 6, ORCA_ACC: 2.4,
  SONAR_CD: 12, SONAR_T: 3, BOMB_CD: 1.8, BOMB_SPEED: 38, BOMB_LIFE: 1.6, STUN_T: 1.6,
  CLOUD_CD: 10, CLOUD_T: 7, CLOUD_R: 9, SLAP_CD: 7, SLAP_R: 7.5, SLAP_STUN: 1.4,
  DASH_CD: 4, DASH_T: 0.6, SHIELD_T: 3, MEGA_T: 10, FISH_N: 40,
};
const CD_MAX = { sonar: C.SONAR_CD, bomb: C.BOMB_CD, cloud: C.CLOUD_CD, slap: C.SLAP_CD, dash: C.DASH_CD };

// seeded random so both devices build the same ocean
function rng(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(20261219);
const floorY = (x, z) => C.FLOOR + Math.sin(x * 0.05) * 2.2 + Math.cos(z * 0.045) * 2 + Math.sin((x + z) * 0.11) * 0.9;
const nearHole = (p, pad = 0) => C.HOLES.some(h => Math.hypot(h[0] - p.x, h[1] - p.z) < C.HOLE_R - 1 + pad);
const nearestHole = p => C.HOLES.reduce((b, h) => (Math.hypot(h[0] - p.x, h[1] - p.z) < Math.hypot(b[0] - p.x, b[1] - p.z) ? h : b));

const ROCKS = [];
for (let i = 0; i < 40 && ROCKS.length < 30; i++) {
  const x = (R() * 2 - 1) * 100, z = (R() * 2 - 1) * 100, r = 2.5 + R() * 6;
  if (C.HOLES.some(h => Math.hypot(h[0] - x, h[1] - z) < 12)) continue;
  ROCKS.push({ x, y: floorY(x, z) + r * 0.35, z, r });
}
const KELP = [];
for (let f = 0; f < 11; f++) {
  const cx = (R() * 2 - 1) * 90, cz = (R() * 2 - 1) * 90;
  for (let k = 0; k < 26; k++) { const a = R() * Math.PI * 2, d = R() * 12; KELP.push({ x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, h: 16 + R() * 22, rot: R() * Math.PI }); }
}
const SCHOOLS = [];
for (let s = 0; s < 8; s++) SCHOOLS.push({ x: (R() * 2 - 1) * 85, y: -8 - R() * 30, z: (R() * 2 - 1) * 85, r: 3 + R() * 4, w: (0.4 + R() * 0.5) * (R() < 0.5 ? -1 : 1) });
function fishPos(i, t, out) {
  const s = SCHOOLS[i % 8], k = Math.floor(i / 8), ph = k * 1.256 + (i % 8), a = t * s.w + ph, rr = s.r + k * 0.7;
  return out.set(s.x + Math.cos(a) * rr, s.y + Math.sin(t * 0.8 + ph) * 1.5 + k * 0.4 - 1, s.z + Math.sin(a) * rr);
}

// ---------------------------------------------------------------- three.js scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$('game').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const WATER = new THREE.Color(0x0e6386), SKY = new THREE.Color(0xa8dcf4);
scene.background = WATER.clone();
scene.fog = new THREE.FogExp2(WATER.clone(), 0.021);
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 700);
scene.add(new THREE.HemisphereLight(0xb5ecff, 0x0b2c3c, 1.5));
const sun = new THREE.DirectionalLight(0xeaf8ff, 1.5); sun.position.set(20, 60, 10); scene.add(sun);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const kelpUniform = { value: 0 };
let fishMesh, snow, shafts = [];
(function buildWorld() {
  // sea ice with breathing holes
  const S = C.HALF + 40, shape = new THREE.Shape();
  shape.moveTo(-S, -S); shape.lineTo(S, -S); shape.lineTo(S, S); shape.lineTo(-S, S); shape.lineTo(-S, -S);
  for (const [hx, hz] of C.HOLES) { const p = new THREE.Path(); p.absarc(hx, -hz, C.HOLE_R, 0, Math.PI * 2, true); shape.holes.push(p); }
  const iceGeo = new THREE.ShapeGeometry(shape, 28); iceGeo.rotateX(-Math.PI / 2);
  scene.add(new THREE.Mesh(iceGeo, new THREE.MeshStandardMaterial({ color: 0xd6f1ff, emissive: 0x5d9fbd, emissiveIntensity: 0.45, roughness: 0.35, side: THREE.DoubleSide })));
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x9fd8ee, emissiveIntensity: 0.4, roughness: 0.3 });
  const shaftMat = new THREE.MeshBasicMaterial({ color: 0xc8f4ff, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
  for (const [hx, hz] of C.HOLES) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(C.HOLE_R, 0.6, 10, 40), rimMat); rim.rotation.x = Math.PI / 2; rim.position.set(hx, 0, hz); scene.add(rim);
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(C.HOLE_R * 0.9, C.HOLE_R * 2.6, 46, 28, 1, true), shaftMat); sh.position.set(hx, -23, hz); scene.add(sh); shafts.push(sh);
  }
  // snowy top of the ice (seen when the seal pops up)
  const snowTop = new THREE.Mesh(iceGeo.clone(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })); snowTop.position.y = 0.05; scene.add(snowTop);
  // sea floor
  const fg = new THREE.PlaneGeometry(C.HALF * 2 + 80, C.HALF * 2 + 80, 90, 90); fg.rotateX(-Math.PI / 2);
  const pos = fg.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, floorY(pos.getX(i), pos.getZ(i)));
  fg.computeVertexNormals();
  scene.add(new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: 0xc9b98a, roughness: 1 })));
  // rocks
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x55716b, roughness: 0.95, flatShading: true });
  for (const r of ROCKS) { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 1), rockMat); m.scale.setScalar(r.r); m.position.set(r.x, r.y, r.z); m.rotation.set(R() * 3, R() * 3, R() * 3); scene.add(m); }
  // kelp forests (swaying in a shader)
  const p1 = new THREE.PlaneGeometry(1.4, 1, 1, 10); p1.translate(0, 0.5, 0);
  const p2 = p1.clone(); p2.rotateY(Math.PI / 2);
  const kelpGeo = mergeGeometries([p1, p2]);
  const kelpMat = new THREE.MeshStandardMaterial({ color: 0x4a9a3c, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x123a10, emissiveIntensity: 0.6 });
  kelpMat.onBeforeCompile = sh => {
    sh.uniforms.uTime = kelpUniform;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `vec3 transformed = vec3(position);
       float ph = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17;
       transformed.x += sin(uTime * 1.2 + ph + position.y * 3.0) * position.y * 1.6;
       transformed.z += cos(uTime * 0.9 + ph + position.y * 2.0) * position.y * 1.0;`);
  };
  const kelp = new THREE.InstancedMesh(kelpGeo, kelpMat, KELP.length);
  const d = new THREE.Object3D();
  KELP.forEach((k, i) => { d.position.set(k.x, floorY(k.x, k.z) - 0.5, k.z); d.rotation.set(0, k.rot, 0); d.scale.set(1, k.h, 1); d.updateMatrix(); kelp.setMatrixAt(i, d.matrix); });
  scene.add(kelp);
  // fish
  const body = new THREE.ConeGeometry(0.3, 1.1, 7); body.rotateX(Math.PI / 2);
  const tailG = new THREE.ConeGeometry(0.3, 0.45, 4); tailG.rotateX(Math.PI / 2); tailG.translate(0, 0, -0.75);
  fishMesh = new THREE.InstancedMesh(mergeGeometries([body, tailG]), new THREE.MeshStandardMaterial({ color: 0xffa52a, emissive: 0x8a3a00, emissiveIntensity: 0.7, roughness: 0.4 }), C.FISH_N);
  fishMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); fishMesh.frustumCulled = false; scene.add(fishMesh);
  // floating "marine snow"
  const N = 1800, sp = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { sp[i * 3] = (Math.random() * 2 - 1) * 40; sp[i * 3 + 1] = (Math.random() * 2 - 1) * 25; sp[i * 3 + 2] = (Math.random() * 2 - 1) * 40; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  snow = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.18, color: 0xdff8ff, transparent: true, opacity: 0.55, map: makeDotTexture(), depthWrite: false }));
  snow.frustumCulled = false; scene.add(snow);
})();

// bubbles / particles
const PART_N = 500;
const partPos = new Float32Array(PART_N * 3).fill(-9999), partCol = new Float32Array(PART_N * 3).fill(1);
const parts = Array.from({ length: PART_N }, () => ({ life: 0, v: new V3() }));
const partGeo = new THREE.BufferGeometry();
partGeo.setAttribute('position', new THREE.BufferAttribute(partPos, 3));
partGeo.setAttribute('color', new THREE.BufferAttribute(partCol, 3));
const partPts = new THREE.Points(partGeo, new THREE.PointsMaterial({ size: 0.6, vertexColors: true, transparent: true, opacity: 0.85, map: makeDotTexture(), depthWrite: false }));
partPts.frustumCulled = false; scene.add(partPts);
let partI = 0;
function emit(p, n = 6, color = 0xdff8ff, speed = 3, size = 1) {
  const c = new THREE.Color(color);
  for (let k = 0; k < n; k++) {
    const i = partI = (partI + 1) % PART_N, q = parts[i];
    q.life = 1 + Math.random() * 0.8 * size;
    q.v.set((Math.random() * 2 - 1) * speed, Math.random() * speed + 1.5, (Math.random() * 2 - 1) * speed);
    partPos[i * 3] = p.x + (Math.random() - 0.5) * size; partPos[i * 3 + 1] = p.y + (Math.random() - 0.5) * size; partPos[i * 3 + 2] = p.z + (Math.random() - 0.5) * size;
    partCol[i * 3] = c.r; partCol[i * 3 + 1] = c.g; partCol[i * 3 + 2] = c.b;
  }
}
function updateParticles(dt) {
  for (let i = 0; i < PART_N; i++) {
    const q = parts[i]; if (q.life <= 0) continue;
    q.life -= dt;
    if (q.life <= 0 || partPos[i * 3 + 1] > -0.3) { q.life = 0; partPos[i * 3 + 1] = -9999; continue; }
    q.v.multiplyScalar(1 - dt * 1.5); q.v.y += dt * 3;
    partPos[i * 3] += q.v.x * dt; partPos[i * 3 + 1] += q.v.y * dt; partPos[i * 3 + 2] += q.v.z * dt;
  }
  partGeo.attributes.position.needsUpdate = true; partGeo.attributes.color.needsUpdate = true;
}

// bubble bombs + mud clouds (visual pools)
const bombMat = new THREE.MeshStandardMaterial({ color: 0x9ff0ff, emissive: 0x4fd8ff, emissiveIntensity: 1.2, transparent: true, opacity: 0.8 });
const bombPool = Array.from({ length: 12 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), bombMat); m.visible = false; scene.add(m); return m; });
const cloudPool = Array.from({ length: 4 }, () => {
  const g = new THREE.Group(); g.visible = false;
  const m = new THREE.MeshLambertMaterial({ color: 0x6a4f30, transparent: true, opacity: 0.85, depthWrite: false });
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(2.6 + Math.random() * 2, 12, 10), m);
    s.position.set((Math.random() * 2 - 1) * 5, (Math.random() * 2 - 1) * 3.5, (Math.random() * 2 - 1) * 5); g.add(s);
  }
  g.userData.mat = m; scene.add(g); return g;
});

// ---------------------------------------------------------------- session + players
const LS = { get: (k, d) => { try { return localStorage.getItem('sh_' + k) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('sh_' + k, v); } catch (e) { /* private mode */ } } };
const url = new URL(location.href);
if (url.searchParams.has('host')) { LS.set('isHost', '1'); url.searchParams.delete('host'); history.replaceState(null, '', url); }
if (url.searchParams.get('join')) LS.set('joinCode', url.searchParams.get('join').toLowerCase().replace(/[^a-z0-9]/g, ''));

const S = {
  mode: 'menu', isHost: LS.get('isHost') === '1', link: null, connected: false,
  sim: false, practice: false, myRole: 'orca', myName: '', theirName: '',
  hostRole: LS.get('hostRole', 'orca'), boost: +LS.get('boost', '0'),
  yaw: 0, pitch: -0.15, out: [], sendAcc: 0, shake: 0,
};
let st = null;
const players = { me: null, them: null };
const isLocal = p => p && (p.isMe || p.bot);
const roleP = role => (players.me && players.me.role === role ? players.me : players.them);

function makePlayer(role, name, isMe, bot = false) {
  const m = role === 'seal' ? makeSeal({ hat: 'beanie' }) : makeOrca();
  scene.add(m.group);
  const p = { role, name, isMe, bot, m, pos: new V3(), vel: new V3(), hy: 0, hp: 0, roll: 0, dashT: 0, dashCd: 0, net: null, tag: null, marker: null, brain: null, botSlow: role === 'orca' ? 0.8 : 0.9 };
  if (!isMe) { p.tag = makeNameTag(name || (role === 'seal' ? 'Seal' : 'Orca'), role === 'seal' ? '#ffd9a8' : '#bfe6ff'); scene.add(p.tag); }
  p.marker = makePingMarker(role === 'seal' ? '#ffb84d' : '#ff4f6d', role === 'seal' ? '🦭' : '🐋'); scene.add(p.marker);
  return p;
}
function clearPlayers() {
  for (const k of ['me', 'them']) { const p = players[k]; if (!p) continue; scene.remove(p.m.group); if (p.tag) scene.remove(p.tag); scene.remove(p.marker); players[k] = null; }
}
function newState(boost) {
  return { ph: 'count', cnt: 3.9, tl: C.ROUND, gt: 0, bo: 0, fe: 0, ch: 0, air: C.AIR_MAX, mg: 0, stS: 0, stO: 0, sh: C.SHIELD_T, son: 0, bk: 0,
    fa: Array(C.FISH_N).fill(1), fr: Array(C.FISH_N).fill(0), pj: [], cl: [], cd: { sonar: 0, bomb: 0, cloud: 0, slap: 0 }, boost, win: null, why: '', aw: false };
}
const sealSpawn = () => { const h = C.HOLES.reduce((b, x) => (Math.hypot(x[0], x[1]) > Math.hypot(b[0], b[1]) ? x : b)); return new V3(h[0], -3, h[1]); };
const ORCA_SPAWN = new V3(0, -30, 0);

function startGame({ myRole, theirName, sim, practice, boost }) {
  clearPlayers();
  Object.assign(S, { sim, practice, myRole, theirName, mode: 'game' });
  players.me = makePlayer(myRole, S.myName, true);
  players.them = makePlayer(myRole === 'seal' ? 'orca' : 'seal', theirName, false, practice);
  st = newState(boost);
  for (const p of [players.me, players.them]) {
    p.pos.copy(p.role === 'seal' ? sealSpawn() : ORCA_SPAWN);
    const toward = (p.role === 'seal' ? ORCA_SPAWN : sealSpawn()).clone().sub(p.pos);
    p.hy = Math.atan2(toward.x, toward.z);
  }
  S.yaw = players.me.hy; S.pitch = -0.1;
  camera.position.copy(players.me.pos).add(new V3(0, 3, -10));
  buildButtons(myRole);
  showScreen(null); $('hud').classList.remove('hidden');
  ['endScreen', 'pause', 'practicePick', 'howTo'].forEach(id => $(id).classList.add('hidden'));
  $('sealHud').style.display = myRole === 'seal' ? '' : 'none';
  $('crosshair').style.display = myRole === 'orca' ? 'block' : 'none';
  lastCount = 99;
}
function leaveGame() {
  clearPlayers(); st = null; S.mode = 'menu'; S.practice = false; S.sim = false;
  $('hud').classList.add('hidden'); ['endScreen', 'pause'].forEach(id => $(id).classList.add('hidden'));
  if (document.pointerLockElement) document.exitPointerLock();
  showLobby();
}

// ---------------------------------------------------------------- movement
const fwdVec = (yaw, pitch, out = new V3()) => out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
const rightVec = (yaw, out = new V3()) => out.set(-Math.cos(yaw), 0, Math.sin(yaw));
const _t = new V3(), _f = new V3(), _r = new V3();

function moveAnimal(p, wish, dt) {
  let sp = p.role === 'orca' ? C.ORCA_SPEED : C.SEAL_SPEED * (1 + 0.08 * st.boost);
  if (p.role === 'seal') { sp *= 1 - 0.03 * st.ch; if (st.mg > 0) sp = C.MEGA_SPEED; if (st.air <= 0) sp *= 0.55; }
  if ((p.role === 'seal' ? st.stS : st.stO) > 0) sp *= 0.2;
  if (st.ph !== 'play') sp = 0;
  if (p.bot) sp *= p.botSlow;
  p.dashCd = Math.max(0, p.dashCd - dt);
  if (p.dashT > 0) { p.dashT -= dt; sp *= 2.3; if (Math.random() < 0.6) emit(p.pos, 2, 0xffffff, 1, 0.6); }
  const acc = (p.role === 'orca' ? C.ORCA_ACC : C.SEAL_ACC) * (p.dashT > 0 ? 3 : 1);
  _t.copy(wish).multiplyScalar(sp);
  p.vel.lerp(_t, 1 - Math.exp(-acc * dt));
  p.pos.addScaledVector(p.vel, dt);
  collide(p);
  const spd = p.vel.length();
  if (spd > 0.6) {
    const ty = Math.atan2(p.vel.x, p.vel.z), tp = Math.asin(clamp(p.vel.y / spd, -1, 1));
    const dy = angDiff(ty, p.hy);
    p.hy += dy * Math.min(1, dt * (p.role === 'seal' ? 8 : 4));
    p.hp += (clamp(tp, -1.2, 1.2) - p.hp) * Math.min(1, dt * 5);
    p.roll += (clamp(-dy * 1.5, -0.6, 0.6) - p.roll) * Math.min(1, dt * 4);
  } else p.roll *= 1 - Math.min(1, dt * 3);
}
function collide(p) {
  const H = C.HALF - 2, big = p.role === 'orca';
  p.pos.x = clamp(p.pos.x, -H, H); p.pos.z = clamp(p.pos.z, -H, H);
  const fy = floorY(p.pos.x, p.pos.z) + (big ? 2 : 1.2);
  if (p.pos.y < fy) { p.pos.y = fy; if (p.vel.y < 0) p.vel.y = 0; }
  const top = big ? -3 : (nearHole(p.pos) ? 0.6 : -1.4);
  if (p.pos.y > top) { p.pos.y = top; if (p.vel.y > 0) p.vel.y = 0; }
  const rad = big ? 2.2 : 1.2;
  for (const r of ROCKS) {
    _t.set(p.pos.x - r.x, p.pos.y - r.y, p.pos.z - r.z);
    const d = _t.length(), m = r.r + rad;
    if (d < m && d > 0.001) { p.pos.addScaledVector(_t, (m - d) / d); }
  }
}
function updateRemote(p, dt) {
  if (!p.net) return;
  const n = p.net, age = Math.min(0.25, (performance.now() - n.t) / 1000);
  _t.set(n.x + n.vx * age, n.y + n.vy * age, n.z + n.vz * age);
  if (p.pos.distanceTo(_t) > 25) p.pos.copy(_t); else p.pos.lerp(_t, 1 - Math.exp(-12 * dt));
  p.vel.set(n.vx, n.vy, n.vz);
  const dy = angDiff(n.hy, p.hy); p.hy += dy * Math.min(1, dt * 10); p.hp += (n.hp - p.hp) * Math.min(1, dt * 10);
  p.roll += (clamp(-dy * 1.5, -0.6, 0.6) - p.roll) * Math.min(1, dt * 4);
  if (n.d && Math.random() < 0.5) emit(p.pos, 2, 0xffffff, 1, 0.6);
}
const poseOf = p => ({ x: r2(p.pos.x), y: r2(p.pos.y), z: r2(p.pos.z), vx: r2(p.vel.x), vy: r2(p.vel.y), vz: r2(p.vel.z), hy: r2(p.hy), hp: r2(p.hp), d: p.dashT > 0 ? 1 : 0 });
const setNet = (p, pose) => { if (p) p.net = { ...pose, t: performance.now() }; };

// ---------------------------------------------------------------- game rules (host / practice only)
function emitEv(e) { handleEvent(e); if (!S.practice) S.out.push(e); }
function applyAction(role, a, data = {}) {
  if (!st || st.ph !== 'play') return;
  const me = roleP(role), cd = st.cd;
  if (role === 'orca') {
    if (a === 'sonar' && cd.sonar <= 0) { cd.sonar = C.SONAR_CD; st.son = C.SONAR_T; emitEv({ k: 'ping' }); }
    if (a === 'bomb' && cd.bomb <= 0 && st.stO <= 0) {
      cd.bomb = C.BOMB_CD;
      const d = new V3().fromArray(data.d || [0, 0, 1]).normalize(), o = me.pos.clone().addScaledVector(d, 3.5);
      st.pj.push({ x: o.x, y: o.y, z: o.z, vx: d.x * C.BOMB_SPEED, vy: d.y * C.BOMB_SPEED, vz: d.z * C.BOMB_SPEED, life: C.BOMB_LIFE });
      emitEv({ k: 'bomb', at: o.toArray().map(r2) });
    }
  } else {
    if (a === 'cloud' && cd.cloud <= 0) { cd.cloud = C.CLOUD_CD; st.cl.push({ x: me.pos.x, y: me.pos.y, z: me.pos.z, life: C.CLOUD_T }); emitEv({ k: 'cloud', at: me.pos.toArray().map(r2) }); }
    if (a === 'slap' && cd.slap <= 0) {
      const o = roleP('orca');
      if (o.pos.distanceTo(me.pos) < C.SLAP_R) {
        cd.slap = C.SLAP_CD; st.stO = C.SLAP_STUN; st.sh = Math.max(st.sh, 1);
        const imp = o.pos.clone().sub(me.pos).normalize().multiplyScalar(24);
        emitEv({ k: 'slap', imp: imp.toArray().map(r2), at: o.pos.toArray().map(r2) });
      } else { cd.slap = 1; emitEv({ k: 'whiff' }); }
    }
  }
}
const _n = new V3(), _fp = new V3();
function simRules(dt) {
  if (st.ph === 'count') { st.cnt -= dt; if (st.cnt <= 0) { st.ph = 'play'; emitEv({ k: 'go' }); } return; }
  if (st.ph !== 'play') return;
  st.gt += dt; st.tl -= dt;
  for (const k of ['stS', 'stO', 'sh', 'son', 'bk']) st[k] = Math.max(0, st[k] - dt);
  for (const k in st.cd) st.cd[k] = Math.max(0, st.cd[k] - dt);
  const seal = roleP('seal'), orca = roleP('orca');
  // air
  if (nearHole(seal.pos, 1.5) && seal.pos.y > -4) { if (st.air < C.AIR_MAX - 1 && st.air + C.AIR_REFILL * dt >= C.AIR_MAX - 1) emitEv({ k: 'air' }); st.air = Math.min(C.AIR_MAX, st.air + C.AIR_REFILL * dt); st.aw = false; }
  else { st.air = Math.max(0, st.air - dt); if (st.air < 12 && !st.aw) { st.aw = true; emitEv({ k: 'lowair' }); } }
  // mega chonk
  if (st.mg > 0) { st.mg -= dt; if (st.mg <= 0) { st.mg = 0; st.ch = 3; emitEv({ k: 'megaend' }); } }
  // fish
  const sealR = 1.4 * (1 + 0.06 * st.ch);
  for (let i = 0; i < C.FISH_N; i++) {
    if (!st.fa[i]) { st.fr[i] -= dt; if (st.fr[i] <= 0) st.fa[i] = 1; continue; }
    fishPos(i, st.gt, _fp);
    if (_fp.distanceTo(seal.pos) < sealR + 1.2) {
      st.fa[i] = 0; st.fr[i] = 12; st.fe++;
      if (st.mg <= 0) { st.ch = Math.min(10, st.ch + 1); if (st.ch >= 10) { st.mg = C.MEGA_T; emitEv({ k: 'mega' }); } }
      emitEv({ k: 'eat', at: _fp.toArray().map(r2) });
    }
  }
  // boop / bonk
  fwdVec(orca.hy, orca.hp, _n); _n.multiplyScalar(3).add(orca.pos);
  const touch = _n.distanceTo(seal.pos) < sealR + 1.4 || orca.pos.distanceTo(seal.pos) < sealR + 2.2;
  if (touch) {
    if (st.mg > 0) {
      if (st.bk <= 0) { st.bk = 1.5; st.stO = 1.8; emitEv({ k: 'bonk', imp: orca.pos.clone().sub(seal.pos).normalize().multiplyScalar(30).toArray().map(r2), at: seal.pos.toArray().map(r2) }); }
    } else if (st.sh <= 0 && st.stO <= 0) {
      st.bo++; st.sh = C.SHIELD_T; st.stO = 1.2; st.air = C.AIR_MAX;
      const spawn = C.HOLES.reduce((b, h) => (Math.hypot(h[0] - orca.pos.x, h[1] - orca.pos.z) > Math.hypot(b[0] - orca.pos.x, b[1] - orca.pos.z) ? h : b));
      emitEv({ k: 'boop', sp: [spawn[0], -3, spawn[1]], at: seal.pos.toArray().map(r2), n: st.bo });
      if (st.bo >= C.BOOPS_TO_WIN) return endRound('orca', `${C.BOOPS_TO_WIN} boops!`);
    }
  }
  // bubble bombs
  for (let i = st.pj.length - 1; i >= 0; i--) {
    const b = st.pj[i];
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.life -= dt;
    const hit = Math.hypot(b.x - seal.pos.x, b.y - seal.pos.y, b.z - seal.pos.z) < sealR + 1.3;
    if (hit && st.mg <= 0 && st.sh <= 0) { st.stS = C.STUN_T; emitEv({ k: 'zap', at: [r2(b.x), r2(b.y), r2(b.z)] }); st.pj.splice(i, 1); continue; }
    if (b.life <= 0 || b.y > -0.5 || b.y < floorY(b.x, b.z)) { emitEv({ k: 'pop', at: [r2(b.x), r2(b.y), r2(b.z)] }); st.pj.splice(i, 1); }
  }
  for (let i = st.cl.length - 1; i >= 0; i--) { st.cl[i].life -= dt; if (st.cl[i].life <= 0) st.cl.splice(i, 1); }
  if (st.fe >= C.FISH_TO_WIN) return endRound('seal', `Ate ${C.FISH_TO_WIN} fish! 🐟`);
  if (st.tl <= 0) { st.tl = 0; return endRound('seal', 'Survived the whole time! ⏰'); }
}
function endRound(win, why) { st.ph = 'end'; st.win = win; st.why = why; emitEv({ k: 'end', win, why, bo: st.bo, fe: st.fe }); }
function packState() {
  return { ph: st.ph, cnt: r2(st.cnt), tl: r2(st.tl), gt: r2(st.gt), bo: st.bo, fe: st.fe, ch: st.ch, air: r2(st.air), mg: r2(st.mg), stS: r2(st.stS), stO: r2(st.stO), sh: r2(st.sh), son: r2(st.son),
    fa: st.fa.join(''), pj: st.pj.map(b => [r2(b.x), r2(b.y), r2(b.z)]), cl: st.cl.map(c => [r2(c.x), r2(c.y), r2(c.z), r2(c.life)]),
    cd: Object.fromEntries(Object.entries(st.cd).map(([k, v]) => [k, r2(v)])), boost: st.boost, win: st.win, why: st.why };
}
function unpackState(m) {
  const prev = st;
  st = { ...m, fa: m.fa.split('').map(Number), fr: [], pj: m.pj.map(a => ({ x: a[0], y: a[1], z: a[2] })), cl: m.cl.map(a => ({ x: a[0], y: a[1], z: a[2], life: a[3] })) };
  if (prev && Math.abs(prev.gt - st.gt) < 0.3) st.gt = prev.gt + (st.gt - prev.gt) * 0.2; // keep fish smooth
}

// ---------------------------------------------------------------- events (both devices)
function handleEvent(e) {
  const me = S.myRole, at = e.at ? new V3().fromArray(e.at) : null;
  switch (e.k) {
    case 'go': sfx.go(); toast(me === 'seal' ? 'GO! Eat fish, stay hidden! 🦭' : 'GO! Find that seal! 🐋'); break;
    case 'ping': sfx.ping(); toast(me === 'seal' ? 'PING! 📡 The orca heard you!' : 'PING! 📡 Seal spotted!', 1800); break;
    case 'bomb': sfx.bomb(); if (at) emit(at, 10, 0x9ff0ff, 2); break;
    case 'pop': if (at) emit(at, 8, 0x9ff0ff, 3); break;
    case 'zap': sfx.zap(); if (at) emit(at, 30, 0x9ff0ff, 6, 2); toast(me === 'seal' ? 'Bubble bomb! You\'re dizzy! 💫' : 'Direct hit! 💥'); if (me === 'seal') S.shake = 0.4; break;
    case 'cloud': sfx.whoosh(); if (at) emit(at, 20, 0x8a6a40, 4, 3); if (me === 'orca') toast('Mud cloud! 🟤'); break;
    case 'slap': case 'bonk': {
      sfx.slap(); const o = roleP('orca');
      if (isLocal(o)) o.vel.add(new V3().fromArray(e.imp));
      if (at) emit(at, 20, 0xffd27a, 6, 2);
      if (e.k === 'slap') toast(me === 'seal' ? 'FISH SLAP! 🐟💥' : 'You got fish-slapped! 🐟');
      else toast(me === 'seal' ? 'BONK! 💪' : 'BONKED by Mega Chonk!');
      if (me === 'orca') S.shake = 0.5; break;
    }
    case 'whiff': if (me === 'seal') toast('Too far to slap!', 900); break;
    case 'eat': if (me === 'seal') sfx.eat(); if (at) emit(at, 6, 0xffb84d, 2); break;
    case 'mega': sfx.mega(); toast(me === 'seal' ? 'MEGA CHONK! 💪 Bonk the orca!' : 'Uh oh… MEGA CHONK! 😱', 2200); break;
    case 'megaend': if (me === 'seal') toast('Mega Chonk wore off', 1200); break;
    case 'lowair': if (me === 'seal') { sfx.air(); toast('Need air! Swim up into a light beam ⬆️', 2200); } break;
    case 'air': if (me === 'seal') { sfx.air(); toast('Fresh air! 🫧', 900); } break;
    case 'boop': {
      sfx.boop(); const seal = roleP('seal');
      if (isLocal(seal)) { seal.pos.fromArray(e.sp); seal.vel.set(0, 0, 0); if (seal.isMe) { const d = ORCA_SPAWN.clone().sub(seal.pos); S.yaw = Math.atan2(-d.x, -d.z); } }
      if (at) emit(at, 40, 0xff7ab8, 7, 2);
      toast(me === 'orca' ? `BOOP! 🐋 ${e.n}/${C.BOOPS_TO_WIN}` : (e.n >= C.BOOPS_TO_WIN ? 'BOOPED! 💦' : `BOOPED! 💦 ${C.BOOPS_TO_WIN - e.n} left. Swim away!`), 1800); S.shake = 0.3; break;
    }
    case 'end': showEnd(e); break;
  }
}

// ---------------------------------------------------------------- robot (practice)
function botThink(p, dt) {
  const B = p.brain || (p.brain = { t: 0, wander: null, last: null, t2: 0 });
  B.t -= dt; B.t2 -= dt;
  const wish = new V3();
  if (p.role === 'seal') {
    const o = roleP('orca'), dO = o.pos.distanceTo(p.pos);
    if (st.air < 14) { const h = nearestHole(p.pos); wish.set(h[0] - p.pos.x, 1 - p.pos.y, h[1] - p.pos.z); }
    else if (dO < 24 && st.mg <= 0) {
      wish.subVectors(p.pos, o.pos); wish.y *= 0.3; wish.normalize();
      wish.addScaledVector(rightVec(p.hy, _r), Math.sin(st.gt * 0.7) * 0.6);
      if (p.dashCd <= 0 && dO < 12) { p.dashT = C.DASH_T; p.dashCd = C.DASH_CD + 1.5; }
      if (dO < 10 && B.t2 <= 0) { B.t2 = 2; applyAction('seal', Math.random() < 0.5 ? 'cloud' : 'slap'); }
    } else if (st.mg > 0) { wish.subVectors(o.pos, p.pos); }
    else {
      let best = null, bd = 1e9;
      for (let i = 0; i < C.FISH_N; i++) if (st.fa[i]) { fishPos(i, st.gt, _fp); const d = _fp.distanceTo(p.pos); if (d < bd) { bd = d; best = _fp.clone(); } }
      if (best) wish.subVectors(best, p.pos);
    }
    // keep off the walls
    if (Math.abs(p.pos.x) > C.HALF - 12) wish.x -= Math.sign(p.pos.x) * 2;
    if (Math.abs(p.pos.z) > C.HALF - 12) wish.z -= Math.sign(p.pos.z) * 2;
  } else {
    const s = roleP('seal'), dS = s.pos.distanceTo(p.pos), sees = dS < 30 || st.son > 0;
    if (sees) B.last = s.pos.clone();
    if (st.cd.sonar <= 0 && !sees && B.t <= 0) { applyAction('orca', 'sonar'); B.t = 4; }
    let target = sees ? s.pos : B.last;
    if (!target || (!sees && p.pos.distanceTo(target) < 5)) {
      B.last = null;
      if (!B.wander || p.pos.distanceTo(B.wander) < 8) { const h = C.HOLES[Math.floor(Math.random() * C.HOLES.length)]; B.wander = new V3(h[0], -10, h[1]); }
      target = B.wander;
    }
    if (st.mg > 0 && dS < 25) wish.subVectors(p.pos, s.pos); else wish.subVectors(target, p.pos);
    if (sees && dS < 24 && st.cd.bomb <= 0 && Math.random() < dt * 0.8) {
      const d = s.pos.clone().addScaledVector(s.vel, dS / C.BOMB_SPEED).sub(p.pos).normalize();
      p.hy = Math.atan2(d.x, d.z); applyAction('orca', 'bomb', { d: d.toArray() });
    }
  }
  if (wish.lengthSq() > 1e-4) wish.normalize();
  moveAnimal(p, wish, dt);
}

// ---------------------------------------------------------------- input
const keys = new Set(), look = { dx: 0, dy: 0 }, joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 }, lookTouch = { id: null, x: 0, y: 0 };
let holdUp = 0, holdDown = 0;
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  keys.add(e.code);
  if (S.mode !== 'game' || e.repeat) return;
  const map = S.myRole === 'orca' ? { KeyF: 'bomb', KeyQ: 'sonar', KeyE: 'sonar' } : { KeyF: 'slap', KeyQ: 'cloud', KeyE: 'dash', ShiftLeft: 'dash' };
  if (map[e.code]) doAction(map[e.code]);
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', e => {
  unlockAudio();
  if (S.mode !== 'game') return;
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; }
    doAction(S.myRole === 'orca' ? 'bomb' : 'slap'); return;
  }
  if (e.clientX < innerWidth * 0.45 && joy.id === null) {
    joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
    const b = $('joyBase'); b.style.display = 'block'; b.style.left = e.clientX + 'px'; b.style.top = e.clientY + 'px'; $('joyKnob').style.transform = '';
  } else if (lookTouch.id === null) { lookTouch.id = e.pointerId; lookTouch.x = e.clientX; lookTouch.y = e.clientY; }
});
addEventListener('pointermove', e => {
  if (document.pointerLockElement === canvas && e.pointerType === 'mouse') { look.dx += e.movementX * 0.0025; look.dy += e.movementY * 0.0025; return; }
  if (e.pointerId === joy.id) {
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy; const L = Math.hypot(dx, dy), M = 60;
    if (L > M) { dx *= M / L; dy *= M / L; }
    joy.x = dx / M; joy.y = -dy / M; $('joyKnob').style.transform = `translate(${dx}px,${dy}px)`;
  } else if (e.pointerId === lookTouch.id) {
    look.dx += (e.clientX - lookTouch.x) * 0.0055; look.dy += (e.clientY - lookTouch.y) * 0.0055;
    lookTouch.x = e.clientX; lookTouch.y = e.clientY;
  }
});
const endPointer = e => {
  if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; $('joyBase').style.display = 'none'; }
  if (e.pointerId === lookTouch.id) lookTouch.id = null;
};
addEventListener('pointerup', endPointer); addEventListener('pointercancel', endPointer);
document.addEventListener('gesturestart', e => e.preventDefault());

function buildButtons(role) {
  const defs = role === 'orca'
    ? [['up', '⬆️', 'Up', 'Space', 'tiny'], ['sonar', '📡', 'Sonar', 'Q', ''], ['bomb', '🫧', 'Bubble', 'F', 'primary'], ['down', '⬇️', 'Down', 'C', 'tiny']]
    : [['up', '⬆️', 'Up', 'Space', 'tiny'], ['cloud', '🟤', 'Mud', 'Q', ''], ['slap', '🐟', 'Slap', 'F', 'primary'], ['down', '⬇️', 'Down', 'C', 'tiny'], ['dash', '💨', 'Dash', 'E', '']];
  const box = $('buttons'); box.innerHTML = '';
  const layout = { up: '1/3', down: '2/3', primary: '2/2', second: '1/2', third: '2/1' };
  let n = 0;
  for (const [a, icon, label, key, cls] of defs) {
    const b = document.createElement('button');
    b.className = 'abtn ' + cls; b.dataset.a = a;
    b.innerHTML = `${icon}<small>${label}</small><span class="k">${key}</span>`;
    const slot = a === 'up' ? layout.up : a === 'down' ? layout.down : cls === 'primary' ? layout.primary : (n++ === 0 ? layout.second : layout.third);
    const [row, col] = slot.split('/'); b.style.gridRow = row; b.style.gridColumn = col;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); unlockAudio(); b.classList.add('down');
      if (a === 'up') holdUp = 1; else if (a === 'down') holdDown = 1; else doAction(a);
    });
    const rel = () => { b.classList.remove('down'); if (a === 'up') holdUp = 0; if (a === 'down') holdDown = 0; };
    b.addEventListener('pointerup', rel); b.addEventListener('pointercancel', rel); b.addEventListener('pointerleave', rel);
    box.appendChild(b);
  }
}
function doAction(a) {
  if (!st || st.ph !== 'play') return;
  const p = players.me;
  if (a === 'dash') { if (p.dashCd <= 0) { p.dashT = C.DASH_T; p.dashCd = C.DASH_CD; sfx.whoosh(); } return; }
  const d = fwdVec(S.yaw, S.pitch).toArray().map(r2);
  if (S.sim) applyAction(S.myRole, a, { d }); else S.link?.send({ t: 'a', a, d });
}
function controlMe(dt) {
  if (keys.has('ArrowLeft')) look.dx -= dt * 2; if (keys.has('ArrowRight')) look.dx += dt * 2;
  if (keys.has('ArrowUp')) look.dy -= dt * 1.5; if (keys.has('ArrowDown')) look.dy += dt * 1.5;
  S.yaw -= look.dx; S.pitch = clamp(S.pitch - look.dy, -1.25, 1.25); look.dx = look.dy = 0;
  let mx = joy.x, my = joy.y, mu = holdUp - holdDown;
  if (keys.has('KeyW')) my += 1; if (keys.has('KeyS')) my -= 1; if (keys.has('KeyA')) mx -= 1; if (keys.has('KeyD')) mx += 1;
  if (keys.has('Space')) mu += 1; if (keys.has('KeyC') || keys.has('ControlLeft')) mu -= 1;
  fwdVec(S.yaw, S.pitch, _f); rightVec(S.yaw, _r);
  const wish = new V3().addScaledVector(_f, my).addScaledVector(_r, mx); wish.y += mu;
  if (wish.length() > 1) wish.normalize();
  moveAnimal(players.me, wish, dt);
}

// ---------------------------------------------------------------- per-frame visuals
const dummy = new THREE.Object3D(), _p2 = new V3();
function animateFish(t) {
  for (let i = 0; i < C.FISH_N; i++) {
    const alive = !st || st.fa[i];
    fishPos(i, t, _fp); fishPos(i, t + 0.05, _p2);
    dummy.position.copy(_fp); dummy.lookAt(_p2); dummy.rotateY(Math.sin(t * 12 + i) * 0.25);
    dummy.scale.setScalar(alive ? 1 : 0); dummy.updateMatrix(); fishMesh.setMatrixAt(i, dummy.matrix);
  }
  fishMesh.instanceMatrix.needsUpdate = true;
}
function animatePlayer(p, t, dt) {
  const g = p.m.group, sp = p.vel.length();
  g.position.copy(p.pos); g.rotation.set(-p.hp, p.hy, p.roll);
  const stun = st ? (p.role === 'seal' ? st.stS : st.stO) : 0;
  if (stun > 0) g.rotation.z += Math.sin(t * 18) * 0.5;
  if (p.role === 'seal') {
    const ch = st ? st.ch : 0, mega = st && st.mg > 0;
    const s = mega ? 1.9 + Math.sin(t * 10) * 0.08 : 1 + 0.06 * ch;
    g.scale.setScalar(s);
    p.m.torso.scale.set(1.05 + ch * 0.03, 0.9 * (1 + Math.sin(t * 9) * (0.02 + ch * 0.006)), 1.65);
    p.m.tail.rotation.x = Math.sin(t * (6 + sp * 0.6)) * (0.2 + Math.min(0.5, sp * 0.03));
    p.m.flippers.forEach((f, i) => { f.rotation.x = Math.sin(t * 5 + i) * 0.4; });
    p.m.body.rotation.z = Math.sin(t * 3) * 0.06;
    g.visible = !(st && st.sh > 0 && st.ph === 'play' && Math.floor(t * 8) % 2 === 0);
    const glow = st && (st.son > 0 || mega);
    g.traverse(o => { if (o.isMesh && o.material.emissive) o.material.emissive.setHex(glow ? (mega ? 0x664400 : 0x553300) : 0x000000); });
    if (st && st.air <= 0 && Math.random() < 0.3) emit(p.pos, 1, 0xffffff, 1, 0.6);
  } else {
    p.m.tail.rotation.x = Math.sin(t * (3 + sp * 0.25)) * (0.15 + Math.min(0.35, sp * 0.02));
    p.m.flukes.rotation.x = Math.sin(t * (3 + sp * 0.25) - 0.8) * 0.3;
    p.m.body.rotation.z = Math.sin(t * 1.5) * 0.04;
    if (sp > 8 && Math.random() < 0.15) emit(p.pos, 1, 0xffffff, 1, 1.5);
  }
  if (p.tag) { p.tag.position.copy(p.pos).y += p.role === 'orca' ? 3.6 : 2.6; }
  p.marker.visible = !!(st && st.son > 0 && !p.isMe && st.ph === 'play');
  if (p.marker.visible) { p.marker.position.copy(p.pos); const k = 5 + Math.sin(t * 8) * 0.8; p.marker.scale.set(k, k, 1); }
}
function updateFX(t) {
  // bombs
  bombPool.forEach((m, i) => { const b = st && st.pj[i]; m.visible = !!b; if (b) { m.position.set(b.x, b.y, b.z); m.scale.setScalar(1 + Math.sin(t * 20) * 0.1); } });
  // mud clouds + blindness
  let blind = 0;
  cloudPool.forEach((g, i) => {
    const c = st && st.cl[i]; g.visible = !!c; if (!c) return;
    g.position.set(c.x, c.y, c.z); g.rotation.y = t * 0.2;
    const f = Math.min(1, c.life / 1.5); g.userData.mat.opacity = 0.85 * f; g.scale.setScalar(0.6 + 0.4 * Math.min(1, (C.CLOUD_T - c.life) * 3));
    const me = players.me, d = Math.min(camera.position.distanceTo(g.position), me ? me.pos.distanceTo(g.position) : 99);
    if (d < C.CLOUD_R * 0.8) blind = Math.max(blind, (S.myRole === 'orca' ? 0.92 : 0.35) * f);
  });
  $('blind').style.opacity = blind;
}
const _cd = new V3();
function updateCamera(dt) {
  const p = players.me;
  const f = fwdVec(S.yaw, S.pitch, _f);
  const dist = p.role === 'orca' ? 13 : 8 * (st && st.mg > 0 ? 1.6 : 1 + 0.04 * (st ? st.ch : 0));
  const target = _t.copy(p.pos); target.y += p.role === 'orca' ? 2.2 : 1.4;
  _cd.copy(target).addScaledVector(f, -dist);
  if (p.pos.y < -1 && _cd.y > -0.4) _cd.y = -0.4;
  _cd.y = Math.max(_cd.y, floorY(_cd.x, _cd.z) + 0.8);
  camera.position.lerp(_cd, 1 - Math.exp(-14 * dt));
  if (S.shake > 0) { S.shake -= dt; camera.position.x += (Math.random() - 0.5) * S.shake * 2; camera.position.y += (Math.random() - 0.5) * S.shake * 2; }
  camera.lookAt(target.addScaledVector(f, 5));
}
function setAtmosphere() {
  const above = camera.position.y > 0.1;
  scene.background.copy(above ? SKY : WATER); scene.fog.color.copy(above ? SKY : WATER); scene.fog.density = above ? 0.004 : 0.021;
  snow.position.set(Math.round(camera.position.x / 80) * 80, Math.min(-25, camera.position.y), Math.round(camera.position.z / 80) * 80);
}

// ---------------------------------------------------------------- HUD
let toastTimer = null, lastCount = 99;
function toast(msg, ms = 1400) { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms); }
function placeArrow(el, world, show) {
  if (!show) { el.style.display = 'none'; return; }
  const v = world.clone().project(camera);
  const onScreen = v.z < 1 && Math.abs(v.x) < 0.92 && Math.abs(v.y) < 0.88;
  if (onScreen) { el.style.display = 'none'; return; }
  const rel = world.clone().applyMatrix4(camera.matrixWorldInverse); // camera space
  let ang = Math.atan2(rel.y, rel.x); if (rel.z > 0 && Math.abs(rel.x) < 0.01) ang = -Math.PI / 2;
  const cx = innerWidth / 2, cy = innerHeight / 2, rx = cx - 50, ry = cy - 60;
  el.style.display = 'block';
  el.style.transform = `translate(${cx + Math.cos(ang) * rx - 20}px, ${cy - Math.sin(ang) * ry - 25}px) rotate(${-ang}rad)`;
}
function updateHUD() {
  const m = Math.max(0, Math.ceil(st.tl)), mm = Math.floor(m / 60), ss = String(m % 60).padStart(2, '0');
  $('pTimer').textContent = `⏱ ${mm}:${ss}`;
  $('pBoops').textContent = '🐋 ' + '●'.repeat(st.bo) + '○'.repeat(Math.max(0, C.BOOPS_TO_WIN - st.bo));
  $('pFish').textContent = `🐟 ${st.fe}/${C.FISH_TO_WIN}`;
  if (S.myRole === 'seal') {
    const af = $('airFill'); af.style.width = (st.air / C.AIR_MAX * 100) + '%'; af.classList.toggle('low', st.air < 12);
    const cf = $('chonkFill'); cf.style.width = (st.mg > 0 ? st.mg / C.MEGA_T * 100 : st.ch * 10) + '%'; cf.classList.toggle('mega', st.mg > 0);
  }
  const cdEl = $('countdown');
  if (st.ph === 'count') { const n = Math.ceil(st.cnt); cdEl.textContent = n > 3 ? '' : n; if (n !== lastCount && n <= 3 && n > 0) sfx.tick(); lastCount = n; }
  else cdEl.textContent = '';
  document.querySelectorAll('.abtn').forEach(b => {
    const a = b.dataset.a; if (!CD_MAX[a]) return;
    const left = a === 'dash' ? players.me.dashCd : (st.cd[a] || 0);
    b.style.setProperty('--p', clamp(left / CD_MAX[a], 0, 1));
  });
  const stun = S.myRole === 'seal' ? st.stS : st.stO;
  $('vignette').style.opacity = stun > 0 ? 1 : 0;
  // arrows: sonar target, and nearest air hole when the seal is low on air
  const them = players.them;
  placeArrow($('arrow'), them.pos, st.son > 0 && st.ph === 'play');
  const h = S.myRole === 'seal' && st.air < 15 ? nearestHole(players.me.pos) : null;
  placeArrow($('airArrow'), h ? new V3(h[0], -1, h[1]) : _t, !!h);
}
function showEnd(e) {
  const iWon = e.win === S.myRole;
  (iWon ? sfx.win : sfx.lose)();
  $('endBig').textContent = e.win === 'seal' ? '🦭 SEAL WINS!' : '🐋 ORCA WINS!';
  $('endWhy').textContent = e.why;
  $('endStats').textContent = `Boops: ${e.bo} · Fish eaten: ${e.fe}`;
  const canRestart = S.isHost || S.practice;
  $('endButtons').classList.toggle('hidden', !canRestart);
  $('endWait').classList.toggle('hidden', canRestart);
  $('endScreen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}

// ---------------------------------------------------------------- networking glue
function netSend(dt) {
  S.sendAcc += dt; if (S.sendAcc < 0.05 || S.practice || !S.link) return; S.sendAcc = 0;
  if (S.isHost) { S.link.send({ t: 's', p: poseOf(players.me), s: packState(), ev: S.out }); S.out = []; }
  else S.link.send({ t: 'p', p: poseOf(players.me) });
}
function hostStart(hostRole) {
  if (!S.link?.connected) return;
  S.hostRole = hostRole; LS.set('hostRole', hostRole); refreshLobby();
  const guestRole = hostRole === 'orca' ? 'seal' : 'orca';
  S.out = [];
  S.link.send({ t: 'start', role: guestRole, name: S.myName, boost: S.boost });
  startGame({ myRole: hostRole, theirName: S.theirName, sim: true, practice: false, boost: S.boost });
}
function onHostData(m) {
  if (m.t === 'hello') {
    const first = !S.theirName; S.theirName = (m.name || 'Player 2').slice(0, 12);
    if (first) sfx.bell();
    if (players.them && !S.practice && S.mode === 'game') { scene.remove(players.them.tag); players.them.tag = makeNameTag(S.theirName, players.them.role === 'seal' ? '#ffd9a8' : '#bfe6ff'); scene.add(players.them.tag); }
    refreshLobby();
  } else if (m.t === 'p') { if (S.mode === 'game' && !S.practice) setNet(players.them, m.p); }
  else if (m.t === 'a') { if (S.mode === 'game' && !S.practice) applyAction(S.hostRole === 'orca' ? 'seal' : 'orca', m.a, m); }
}
function onGuestData(m) {
  if (m.t === 'start') { S.theirName = m.name; startGame({ myRole: m.role, theirName: m.name, sim: false, practice: false, boost: m.boost }); }
  else if (m.t === 's') {
    if (S.mode !== 'game' || S.practice) return;
    setNet(players.them, m.p); unpackState(m.s);
    for (const e of m.ev || []) handleEvent(e);
  } else if (m.t === 'lobby') { S.theirName = m.name; if (S.mode === 'game' && !S.practice) leaveGame(); setGuestStatus(`✅ Connected to ${m.name}! Waiting for ${m.name} to press Start…`, true); }
}
function sendHello() { S.link?.send({ t: 'hello', name: S.myName }); }

// ---------------------------------------------------------------- lobby screens
function showScreen(id) { ['hostLobby', 'guestLobby', 'noInvite'].forEach(s => $(s).classList.toggle('hidden', s !== id)); $('menus').classList.toggle('hidden', !id); }
function inviteUrl() { const u = new URL(location.href); u.search = ''; u.hash = ''; u.searchParams.set('join', S.code); return u.toString(); }
function refreshLobby() {
  if (!S.isHost) return;
  $('hCode').textContent = S.code.toUpperCase();
  document.querySelectorAll('#segRole button').forEach(b => b.classList.toggle('on', b.dataset.role === S.hostRole));
  document.querySelectorAll('#segBoost button').forEach(b => b.classList.toggle('on', +b.dataset.boost === S.boost));
  const ok = S.link?.connected;
  const hs = $('hStatus');
  hs.textContent = ok ? `🦭 ${S.theirName || 'Your player'} is here! Press Start.` : (S.hostState === 'taken' ? 'This game is already open in another tab or device…' : S.hostState === 'open' ? 'Waiting for your player to open the invite…' : 'Connecting…');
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
  S.myName = LS.get('name', 'Dad');
  $('hName').value = S.myName;
  S.link = hostRoom(S.code, {
    onStatus: s => { S.hostState = s; refreshLobby(); },
    onConn: () => { sfx.bell(); refreshLobby(); S.link.send({ t: 'lobby', name: S.myName }); },
    onData: onHostData,
    onClose: () => { S.theirName = ''; refreshLobby(); if (S.mode === 'game' && !S.practice) { toast('Your player left the game'); setTimeout(leaveGame, 1500); } },
  });
}
function initGuest() {
  S.code = LS.get('joinCode', '');
  S.myName = LS.get('name', '');
  $('gName').value = S.myName;
  if (!S.code) return;
  S.link = joinRoom(S.code, {
    onStatus: s => { if (!S.link?.connected) setGuestStatus(s === 'offline' ? 'No internet? Trying again…' : '🔍 Waiting for the host to open the game…'); },
    onOpen: () => { sfx.bell(); sendHello(); setGuestStatus('✅ Connected! Waiting for the host to press Start…', true); },
    onData: onGuestData,
    onClose: () => { setGuestStatus('🔍 Lost the host… looking again'); if (S.mode === 'game' && !S.practice) { toast('Lost connection'); setTimeout(leaveGame, 1200); } },
  });
}

// buttons
$('hName').addEventListener('input', e => { S.myName = e.target.value.trim() || 'Dad'; LS.set('name', S.myName); });
$('gName').addEventListener('input', e => { S.myName = e.target.value.trim(); LS.set('name', S.myName); sendHello(); });
document.querySelectorAll('#segRole button').forEach(b => b.onclick = () => { S.hostRole = b.dataset.role; LS.set('hostRole', S.hostRole); refreshLobby(); });
document.querySelectorAll('#segBoost button').forEach(b => b.onclick = () => { S.boost = +b.dataset.boost; LS.set('boost', S.boost); refreshLobby(); });
$('btnNewCode').onclick = () => {
  if (!confirm('Make a new game code? The old invite link will stop working.')) return;
  S.code = newCode(); LS.set('hostCode', S.code); S.link?.close(); initHost(); refreshLobby();
};
$('btnInvite').onclick = async () => {
  unlockAudio();
  const text = `${S.myName || 'Dad'} wants to play Seal Hunt! 🦭🐋 Tap to join:`;
  if (navigator.share) { try { await navigator.share({ title: 'Seal Hunt', text, url: inviteUrl() }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copyLink();
};
async function copyLink() { try { await navigator.clipboard.writeText(inviteUrl()); toastMenu('Link copied! Paste it in Messages 📨'); } catch (e) { prompt('Copy this invite link:', inviteUrl()); } }
$('btnCopy').onclick = copyLink;
function toastMenu(msg) { const h = $('hStatus'); const old = h.textContent; h.textContent = msg; setTimeout(refreshLobby, 2200); return old; }
$('btnStart').onclick = () => { unlockAudio(); hostStart(S.hostRole); };
document.querySelectorAll('.practiceBtn').forEach(b => b.onclick = () => { unlockAudio(); $('practicePick').classList.remove('hidden'); });
document.querySelectorAll('.howBtn').forEach(b => b.onclick = () => $('howTo').classList.remove('hidden'));
document.querySelectorAll('.closeModal').forEach(b => b.onclick = () => b.closest('.modal').classList.add('hidden'));
document.querySelectorAll('[data-prole]').forEach(b => b.onclick = () => {
  const role = b.dataset.prole;
  startGame({ myRole: role, theirName: role === 'seal' ? 'Robo-Orca' : 'Robo-Seal', sim: true, practice: true, boost: S.isHost ? S.boost : 0 });
});
$('btnPause').addEventListener('pointerdown', e => { e.stopPropagation(); });
$('btnPause').onclick = () => {
  $('pauseNote').textContent = S.practice ? 'Practice is paused for nobody, keep it quick!' : (S.isHost ? 'The game keeps going, so be quick!' : 'Only the host can end the game.');
  $('btnQuit').classList.toggle('hidden', !(S.isHost || S.practice));
  $('pause').classList.remove('hidden'); if (document.pointerLockElement) document.exitPointerLock();
};
$('btnResume').onclick = () => $('pause').classList.add('hidden');
$('btnQuit').onclick = () => leaveGame();
$('btnAgain').onclick = () => S.practice ? startGame({ myRole: S.myRole, theirName: S.theirName, sim: true, practice: true, boost: st?.boost || 0 }) : hostStart(S.hostRole);
$('btnSwap').onclick = () => {
  const r = S.myRole === 'orca' ? 'seal' : 'orca';
  if (S.practice) startGame({ myRole: r, theirName: r === 'seal' ? 'Robo-Orca' : 'Robo-Seal', sim: true, practice: true, boost: st?.boost || 0 });
  else hostStart(r);
};
$('btnToLobby').onclick = () => leaveGame();

// ---------------------------------------------------------------- menu backdrop + main loop
const menuSeal = makeSeal({ hat: 'beanie' }), menuOrca = makeOrca();
scene.add(menuSeal.group, menuOrca.group);
function menuScene(t) {
  const a = t * 0.35, b = a - 0.55;
  menuSeal.group.visible = menuOrca.group.visible = true;
  menuSeal.group.position.set(Math.cos(a) * 18, -14 + Math.sin(t) * 1.5, Math.sin(a) * 18); menuSeal.group.rotation.set(0, -a, Math.sin(t * 3) * 0.1);
  menuSeal.tail.rotation.x = Math.sin(t * 9) * 0.4;
  menuOrca.group.position.set(Math.cos(b) * 18, -15 + Math.sin(t + 1), Math.sin(b) * 18); menuOrca.group.rotation.set(0, -b, 0.15);
  menuOrca.tail.rotation.x = Math.sin(t * 4) * 0.3;
  camera.position.set(Math.cos(t * 0.05) * 34, -10, Math.sin(t * 0.05) * 34); camera.lookAt(0, -15, 0);
}

let last = performance.now(), T = 0;
function tick(dt) {
  T += dt; kelpUniform.value = T;
  shafts.forEach((s, i) => { s.material.opacity = 0.08 + Math.sin(T * 0.8 + i) * 0.02; });
  if (S.mode !== 'game' || !players.me) { menuScene(T); animateFish(T); updateParticles(dt); setAtmosphere(); return; }
  menuSeal.group.visible = menuOrca.group.visible = false;
  if (!S.sim) { st.gt += dt; for (const k of ['son', 'stS', 'stO', 'sh', 'mg']) st[k] = Math.max(0, st[k] - dt); }
  controlMe(dt);
  if (S.practice) botThink(players.them, dt); else updateRemote(players.them, dt);
  if (S.sim) simRules(dt);
  netSend(dt);
  animatePlayer(players.me, T, dt); animatePlayer(players.them, T, dt);
  animateFish(st.gt); updateParticles(dt); updateFX(T); updateCamera(dt); setAtmosphere(); updateHUD();
}
// advance in small steps so the clock stays on real time even when frames stall
function advance(now) {
  let left = Math.min(1.5, (now - last) / 1000); last = now;
  while (left > 0) { const dt = Math.min(0.05, left); tick(dt); left -= dt; }
}
function frame(now) { requestAnimationFrame(frame); advance(performance.now()); renderer.render(scene, camera); }
setInterval(() => { const now = performance.now(); if (now - last > 120) advance(now); }, 50);

if (S.isHost) initHost(); else initGuest();
showLobby();
requestAnimationFrame(frame);
window.__seal = { S, players, get st() { return st; }, startGame, applyAction, C, fishPos }; // for testing
