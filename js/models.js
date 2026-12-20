// Stylised, chubby animals built from sculpted procedural meshes. Every model faces +Z and
// stands on y = 0 of its `group`. Rig fields (shared by every animal):
//   group, body (squash/stretch pivot at bottom centre), torso, head (neck pivot), tail,
//   flippers [L, R], legs [FL, FR, BL, BR], eyes {setBlink, setLook}, mouth, belly, hat
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
const phys = (o) => new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0, ...o });
const SPH = new Map();
const ball = (r = 1, w = 24, h = 16) => { const k = `${r}|${w}|${h}`; if (!SPH.has(k)) SPH.set(k, new THREE.SphereGeometry(r, w, h)); return SPH.get(k); };
const UNIT = () => ball(1, 28, 20), UNIT_LO = () => ball(1, 16, 12);
function mesh(geo, m, pos, scale, rot) {
  const o = new THREE.Mesh(geo, m);
  if (pos) o.position.copy(pos);
  if (scale) typeof scale === 'number' ? o.scale.setScalar(scale) : o.scale.copy(scale);
  if (rot) o.rotation.set(rot[0], rot[1], rot[2]);
  return o;
}
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function prng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
const css = hex => '#' + new THREE.Color(hex).getHexString();
const shadows = g => { g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } }); return g; };

// smooth closed body of revolution along +Z. pts = [radius, z] from back to front.
function sculpt(pts, { sx = 1, sy = 1, flatBelow = null, flatK = 0.7, seg = 32, div = 48 } = {}) {
  const curve = new THREE.SplineCurve(pts.map(([r, z]) => new THREE.Vector2(r, z)));
  const prof = curve.getPoints(div).map(p => new THREE.Vector2(Math.max(0, p.x), p.y));
  prof[0].x = 0; prof[prof.length - 1].x = 0;
  const g = new THREE.LatheGeometry(prof, seg);
  g.rotateX(Math.PI / 2); // lathe axis (y) -> +z ; top of the body is lathe u = 0.5
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * sx, y = p.getY(i) * sy;
    if (flatBelow !== null && y < flatBelow) y = flatBelow + (y - flatBelow) * flatK;
    p.setXYZ(i, x, y, p.getZ(i));
  }
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

// big glossy cartoon eye with sparkles and an eyelid that can blink
const EYE_BLACK = phys({ color: 0x0c0f14, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 });
const SPARK = new THREE.MeshBasicMaterial({ color: 0xffffff });
const SPARK_RED = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
function makeEyes(parent, lidMat, { r = 0.11, x = 0.17, y = 0.18, z = 0.5, out = 0.35, tilt = 0, base = 0, glint = SPARK }) {
  const pupils = [], lids = [];
  for (const s of [-1, 1]) {
    const socket = new THREE.Group(); socket.position.set(s * x, y, z); socket.rotation.y = s * out; parent.add(socket);
    const ball2 = new THREE.Group(); socket.add(ball2);
    ball2.add(mesh(ball(r, 20, 14), EYE_BLACK, null, V(1, 1.08, 0.8)));
    ball2.add(mesh(ball(r * 0.34, 10, 8), glint, V(s * -r * 0.28, r * 0.42, r * 0.62)));
    ball2.add(mesh(ball(r * 0.16, 8, 6), SPARK, V(s * r * 0.3, -r * 0.3, r * 0.7)));
    const lidPivot = new THREE.Group(); lidPivot.rotation.z = s * tilt; socket.add(lidPivot);
    const lid = mesh(new THREE.SphereGeometry(r * 1.13, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), lidMat, null, V(1, 1.08, 0.86));
    lidPivot.add(lid);
    pupils.push(ball2); lids.push(lid);
  }
  const eyes = {
    socketBase: base,
    setBlink(v) { const a = -1.2 + base + (1.62 - base + 1.2 - 0.05) * Math.min(1, Math.max(0, v)); for (const l of lids) l.rotation.x = Math.min(1.57, a); },
    setLook(lx = 0, ly = 0) { for (const p of pupils) { p.rotation.y = lx * 0.35; p.rotation.x = -ly * 0.3; } },
  };
  eyes.setBlink(0);
  return eyes;
}

// mouth: a dark flattened ellipsoid (closed at scale.y = 1, open up to ~5) with a tongue
const MOUTH_M = mat(0x3a1820, { roughness: 0.6 }), TONGUE_M = mat(0xff7f98, { roughness: 0.5 });
function makeMouth(parent, pos, w = 0.08) {
  const m = new THREE.Group(); m.position.copy(pos); parent.add(m);
  m.add(mesh(ball(1, 14, 8), MOUTH_M, null, V(w, 0.018, w * 0.35)));
  m.add(mesh(ball(1, 10, 6), TONGUE_M, V(0, -0.008, 0.004), V(w * 0.55, 0.01, w * 0.25)));
  return m;
}
// curved "smile" line under the nose
function smile(parent, pos, w, color = 0x2a2026) {
  const g = new THREE.TorusGeometry(w, w * 0.12, 6, 14, Math.PI * 0.8);
  g.rotateZ(Math.PI + Math.PI * 0.1);
  const s = mesh(g, mat(color, { roughness: 0.5 }), pos); parent.add(s); return s;
}

// ---------------------------------------------------------------- SEAL
const SEAL_TEX = new Map();
function sealSkin(back, belly, spots, evil) {
  const k = [back, belly, spots, evil].join('|');
  if (SEAL_TEX.has(k)) return SEAL_TEX.get(k);
  const R = prng(evil ? 77 : 11);
  const t = canvasTex(512, 256, (g, W, H) => {
    const cb = new THREE.Color(back), cl = new THREE.Color(belly), c = new THREE.Color();
    for (let x = 0; x < W; x++) {
      const top = -Math.cos((x / W) * Math.PI * 2); // 1 on the back, -1 on the belly
      const k2 = THREE.MathUtils.smoothstep(top, -0.45, 0.2);
      c.copy(cl).lerp(cb, k2);
      const shade = 1 - 0.08 * Math.max(0, top); // slightly darker ridge
      g.fillStyle = c.multiplyScalar(shade).getStyle();
      g.fillRect(x, 0, 1, H);
    }
    g.fillStyle = css(spots);
    for (let i = 0; i < 46; i++) {
      const u = 0.3 + R() * 0.4, v = 0.12 + R() * 0.7, s = 4 + R() * 11;
      g.globalAlpha = 0.45 + R() * 0.35;
      g.beginPath(); g.ellipse(u * W, v * H, s, s * (0.6 + R() * 0.5), R() * 3, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  });
  SEAL_TEX.set(k, t);
  return t;
}

export function makeSeal({ color = 0x8f9aa6, spots = 0x5f6974, hat = null, evil = false } = {}) {
  const group = new THREE.Group(); group.rotation.order = 'YXZ';
  const body = new THREE.Group(); group.add(body);
  const bellyCol = evil ? 0xb7bcc4 : 0xeef1f4;
  if (evil) color = new THREE.Color(color).lerp(new THREE.Color(0x7d8a99), 0.15).getHex(); // keep slate readable under tone mapping
  const skin = phys({ map: sealSkin(color, bellyCol, spots, evil), roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.35 });
  const plain = phys({ color, roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.35 });
  const light = phys({ color: bellyCol, roughness: 0.5, clearcoat: 0.25 });
  const flipM = phys({ color: new THREE.Color(color).multiplyScalar(0.8), roughness: 0.45, clearcoat: 0.3 });

  // big round sausage body: fat in the middle, tapering to the tail, neck rises to the head
  const torsoGeo = sculpt([[0, -1.0], [0.14, -0.96], [0.26, -0.8], [0.4, -0.52], [0.5, -0.18], [0.53, 0.1], [0.5, 0.35], [0.42, 0.56], [0.3, 0.72], [0.12, 0.8], [0, 0.82]], { sx: 1.04, sy: 0.96, flatBelow: -0.12, flatK: 0.62 });
  torsoGeo.translate(0, -torsoGeo.boundingBox.min.y, 0);
  const torso = mesh(torsoGeo, skin); body.add(torso);
  // soft belly bulge for jiggle
  const belly = new THREE.Group(); belly.position.set(0, 0.2, 0.1); body.add(belly);
  belly.add(mesh(UNIT(), light, V(0, 0, 0), V(0.4, 0.2, 0.58)));

  // head on a neck pivot, tilted up a little
  const head = new THREE.Group(); head.position.set(0, 0.58, 0.55); body.add(head);
  const HC = V(0, 0.14, 0.2), HS = V(0.4, 0.37, 0.38);
  head.add(mesh(UNIT(), plain, HC, HS));
  const onHead = (dx, dy, dz, k = 1) => { const d = V(dx, dy, dz).normalize(); return V(HC.x + d.x * HS.x * k, HC.y + d.y * HS.y * k, HC.z + d.z * HS.z * k); };
  // muzzle: two puffy cheeks + chin
  for (const s of [-1, 1]) head.add(mesh(UNIT(), light, onHead(s * 0.32, -0.42, 0.85, 0.86), V(0.15, 0.12, 0.13)));
  head.add(mesh(UNIT(), light, onHead(0, -0.75, 0.66, 0.84), V(0.13, 0.08, 0.1)));
  // nose
  const noseG = new THREE.SphereGeometry(0.075, 14, 10); noseG.scale(1.35, 0.85, 0.9);
  head.add(mesh(noseG, phys({ color: 0x1c1f24, roughness: 0.25, clearcoat: 1 }), onHead(0, -0.12, 1, 1.02)));
  // mouth & smile
  const mouth = makeMouth(head, onHead(0, -0.62, 0.8, 1.0), 0.07);
  smile(head, onHead(0, -0.5, 0.86, 1.02), 0.065);
  // cheek blush
  const blushM = new THREE.MeshBasicMaterial({ color: 0xff7aa2, transparent: true, opacity: evil ? 0 : 0.55, depthWrite: false });
  for (const s of [-1, 1]) {
    const p = onHead(s * 0.75, -0.25, 0.62, 1.01);
    const b = mesh(new THREE.CircleGeometry(0.06, 16), blushM, p);
    b.lookAt(p.clone().add(V(s * 0.75, -0.25, 0.62))); head.add(b);
  }
  // whiskers
  const wpts = [];
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const a = onHead(s * 0.42, -0.4 - i * 0.07, 0.8, 1.04);
    const ctrl = a.clone().add(V(s * 0.2, 0.03 - i * 0.03, 0.02)), b2 = a.clone().add(V(s * 0.38, -0.04 - i * 0.07, -0.06));
    const c = new THREE.QuadraticBezierCurve3(a, ctrl, b2).getPoints(6);
    for (let j = 0; j < c.length - 1; j++) wpts.push(c[j], c[j + 1]);
  }
  head.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wpts), new THREE.LineBasicMaterial({ color: 0xfafafa, transparent: true, opacity: 0.85 })));
  // eyes
  const eyes = makeEyes(head, plain, { r: 0.105, x: 0.165, y: 0.26, z: 0.49, out: 0.32, tilt: evil ? -0.5 : 0, base: evil ? 0.55 : -0.15, glint: evil ? SPARK_RED : SPARK });

  // front flippers (pivot at the shoulder)
  const flipG = new THREE.SphereGeometry(1, 16, 10); flipG.translate(0, 0, 1); flipG.scale(0.14, 0.045, 0.2);
  const flippers = [];
  for (const s of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(s * 0.43, 0.2, 0.34); body.add(piv);
    const f = mesh(flipG, flipM, null, null, [0.35, s * 1.05, s * -0.55]); piv.add(f);
    // little claws
    for (let i = -1; i <= 1; i++) f.add(mesh(ball(0.02, 6, 4), mat(0x3a3a3a), V(i * 0.06, 0.01, 0.36), V(1, 0.6, 2)));
    flippers.push(piv);
  }
  // rear flippers fan out from the tail
  const tail = new THREE.Group(); tail.position.set(0, 0.2, -0.88); body.add(tail);
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0); finShape.quadraticCurveTo(0.2, -0.18, 0.2, -0.42); finShape.quadraticCurveTo(0.1, -0.36, 0.02, -0.46);
  finShape.quadraticCurveTo(-0.06, -0.36, -0.16, -0.42); finShape.quadraticCurveTo(-0.16, -0.18, 0, 0);
  const finG = new THREE.ExtrudeGeometry(finShape, { depth: 0.03, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 8 });
  finG.rotateX(Math.PI / 2); finG.translate(0, 0, 0);
  for (const s of [-1, 1]) tail.add(mesh(finG, flipM, V(s * 0.06, -0.02, -0.02), null, [0.1, s * 0.5, 0]));

  // hat / evil extras
  let hatObj = null;
  if (hat) { hatObj = addHat(head, hat, HC, HS); }
  if (evil) {
    const brow = mat(0x121316, { roughness: 0.6 });
    const bg = new THREE.CapsuleGeometry(0.025, 0.13, 4, 8); bg.rotateZ(Math.PI / 2);
    for (const s of [-1, 1]) head.add(mesh(bg, brow, onHead(s * 0.4, 0.7, 0.62, 1.02), null, [0.25, 0, s * -0.5]));
    // curly mustache
    const curl = new THREE.TorusGeometry(0.06, 0.018, 6, 16, Math.PI * 1.5);
    for (const s of [-1, 1]) {
      const m2 = mesh(curl, brow, onHead(s * 0.28, -0.3, 0.92, 1.05).add(V(s * 0.04, 0, 0)), null, [0, s > 0 ? 0 : Math.PI, s > 0 ? -0.6 : -0.6]);
      head.add(m2);
    }
  }
  shadows(group);
  return { group, body, torso, head, tail, flippers, legs: [], eyes, mouth, belly, hat: hatObj, kind: 'seal' };
}

function addHat(head, kind, HC, HS) {
  const hatG = new THREE.Group(); hatG.position.set(HC.x, HC.y + HS.y * 0.55, HC.z - 0.04); hatG.rotation.x = -0.15; head.add(hatG);
  if (kind === 'pirate') {
    const felt = mat(0x1a1a1f, { roughness: 0.85 }), gold = mat(0xe8b62f, { roughness: 0.3, metalness: 0.7 });
    const brimG = new THREE.CylinderGeometry(0.5, 0.5, 0.045, 3, 1); brimG.rotateY(Math.PI / 6 + Math.PI);
    const brim = mesh(brimG, felt, V(0, 0.02, 0)); brim.scale.set(1, 1, 0.85); hatG.add(brim);
    // upturned corners
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      const w = mesh(new THREE.BoxGeometry(0.42, 0.16, 0.035), felt, V(Math.cos(a) * 0.22, 0.09, Math.sin(a) * 0.19), null, [0, -a + Math.PI / 2, 0]);
      w.rotation.order = 'YXZ'; w.rotation.x = -0.35; hatG.add(w);
    }
    const crown = mesh(new THREE.SphereGeometry(0.27, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), felt, V(0, 0.03, 0), V(1, 0.85, 0.9)); hatG.add(crown);
    hatG.add(mesh(new THREE.TorusGeometry(0.27, 0.018, 6, 24), gold, V(0, 0.04, 0), V(1, 0.9, 1), [Math.PI / 2, 0, 0]));
    // skull badge
    const sk = new THREE.Group(); sk.position.set(0, 0.13, 0.27); hatG.add(sk);
    sk.add(mesh(ball(0.05, 10, 8), mat(0xffffff)));
    for (const s of [-1, 1]) sk.add(mesh(ball(0.013, 6, 4), mat(0x000000), V(s * 0.02, 0.005, 0.045)));
    const bone = new THREE.CapsuleGeometry(0.01, 0.1, 2, 6);
    for (const s of [-1, 1]) sk.add(mesh(bone, mat(0xffffff), V(0, -0.055, 0.01), null, [0, 0, s * 0.9 + Math.PI / 2]));
  } else if (kind === 'beanie') {
    const knit = canvasTex(64, 64, (g) => { g.fillStyle = '#ff5f93'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#e8467c'; for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 3, 64); });
    knit.wrapS = knit.wrapT = THREE.RepeatWrapping; knit.repeat.set(4, 1);
    const knitM = mat(0xffffff, { map: knit, roughness: 0.95 });
    hatG.add(mesh(new THREE.SphereGeometry(0.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), knitM, V(0, -0.02, 0), V(1.02, 0.95, 1)));
    hatG.add(mesh(new THREE.TorusGeometry(0.39, 0.06, 10, 32), mat(0xffc1d6, { roughness: 0.95 }), V(0, -0.01, 0), V(1.02, 1, 1), [Math.PI / 2, 0, 0]));
    // fluffy pom-pom
    const pg = new THREE.IcosahedronGeometry(0.12, 2); const pp = pg.attributes.position, R = prng(5);
    for (let i = 0; i < pp.count; i++) { const k = 1 + (R() - 0.5) * 0.25; pp.setXYZ(i, pp.getX(i) * k, pp.getY(i) * k, pp.getZ(i) * k); }
    pg.computeVertexNormals();
    hatG.add(mesh(pg, mat(0xffffff, { roughness: 1, flatShading: true }), V(0, 0.42, -0.02)));
  }
  return hatG;
}

// ---------------------------------------------------------------- POLAR BEAR
const FUR_BUMP = canvasTex(128, 128, (g, W, H) => {
  const R = prng(3); g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 1800; i++) { const v = (R() * 255) | 0; g.strokeStyle = `rgb(${v},${v},${v})`; g.globalAlpha = 0.35; const x = R() * W, y = R() * H; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 3, y + 4 + R() * 4); g.stroke(); }
}, false);
FUR_BUMP.wrapS = FUR_BUMP.wrapT = THREE.RepeatWrapping; FUR_BUMP.repeat.set(3, 3);

export function makeBear() {
  const group = new THREE.Group(); group.rotation.order = 'YXZ';
  const body = new THREE.Group(); group.add(body);
  const fur = phys({ color: 0xf6f1e3, roughness: 0.9, sheen: 1, sheenColor: new THREE.Color(0xfff8ea), sheenRoughness: 0.45, bumpMap: FUR_BUMP, bumpScale: 0.6 });
  const cream = phys({ color: 0xe9dfc6, roughness: 0.9, sheen: 0.6, sheenColor: new THREE.Color(0xffffff) });
  const dark = phys({ color: 0x16181b, roughness: 0.25, clearcoat: 0.8 });
  const pad = mat(0x2a2326, { roughness: 0.7 });

  const torsoGeo = sculpt([[0, -1.15], [0.36, -1.08], [0.62, -0.82], [0.74, -0.4], [0.76, 0.05], [0.74, 0.45], [0.64, 0.82], [0.42, 1.08], [0, 1.18]], { sx: 1.05, sy: 0.92, seg: 28, div: 32 });
  const torso = mesh(torsoGeo, fur, V(0, 1.38, 0)); body.add(torso);
  // chunky shoulders + rump humps
  body.add(mesh(UNIT(), fur, V(0, 1.62, 0.5), V(0.66, 0.55, 0.6)));
  body.add(mesh(UNIT(), fur, V(0, 1.5, -0.62), V(0.7, 0.62, 0.66)));
  const belly = new THREE.Group(); belly.position.set(0, 1.05, 0.1); body.add(belly);
  belly.add(mesh(UNIT(), fur, null, V(0.66, 0.42, 0.9)));

  // legs (pivot at hip/shoulder), paws touch y = 0
  const legs = [];
  const legG = new THREE.CapsuleGeometry(0.26, 0.55, 6, 14);
  const pawG = new THREE.SphereGeometry(0.3, 16, 10); pawG.scale(1, 0.55, 1.2);
  for (const [lx, lz] of [[-0.46, 0.68], [0.46, 0.68], [-0.46, -0.72], [0.46, -0.72]]) {
    const leg = new THREE.Group(); leg.position.set(lx, 1.08, lz); body.add(leg);
    leg.add(mesh(legG, fur, V(0, -0.5, 0)));
    const paw = mesh(pawG, fur, V(0, -0.92, 0.07)); leg.add(paw);
    paw.add(mesh(ball(0.1, 10, 8), pad, V(0, -0.12, 0.06), V(1.3, 0.35, 1)));
    for (let i = -1; i <= 1; i++) paw.add(mesh(ball(0.045, 8, 6), pad, V(i * 0.11, -0.04, 0.3), V(1, 0.6, 1)));
    legs.push(leg);
  }
  // head
  const head = new THREE.Group(); head.position.set(0, 1.78, 1.02); body.add(head);
  head.add(mesh(UNIT(), fur, V(0, 0.12, 0.3), V(0.52, 0.48, 0.5)));
  head.add(mesh(UNIT(), cream, V(0, -0.02, 0.72), V(0.27, 0.22, 0.3)));
  const noseG = new THREE.SphereGeometry(0.1, 14, 10); noseG.scale(1.35, 0.8, 0.9);
  head.add(mesh(noseG, dark, V(0, 0.08, 1.0)));
  head.add(mesh(new THREE.CapsuleGeometry(0.012, 0.08, 2, 6), dark, V(0, -0.02, 1.0)));
  const mouth = makeMouth(head, V(0, -0.12, 0.96), 0.1);
  smile(head, V(0, -0.08, 0.99), 0.07);
  for (const s of [-1, 1]) {
    const ear = new THREE.Group(); ear.position.set(s * 0.36, 0.52, 0.18); head.add(ear);
    ear.add(mesh(ball(0.15, 14, 10), fur, null, V(1, 1, 0.6)));
    ear.add(mesh(ball(0.09, 12, 8), mat(0x8b7f7a, { roughness: 0.8 }), V(0, -0.01, 0.06), V(1, 1, 0.4)));
  }
  const blushM = new THREE.MeshBasicMaterial({ color: 0xffa3b8, transparent: true, opacity: 0.45, depthWrite: false });
  for (const s of [-1, 1]) { const b = mesh(new THREE.CircleGeometry(0.07, 16), blushM, V(s * 0.36, 0.0, 0.68)); b.lookAt(V(s * 2, -0.2, 2.6)); head.add(b); }
  const eyes = makeEyes(head, fur, { r: 0.075, x: 0.2, y: 0.24, z: 0.74, out: 0.28, base: -0.35 });
  // tail
  const tail = new THREE.Group(); tail.position.set(0, 1.55, -1.28); body.add(tail);
  tail.add(mesh(ball(0.16, 12, 8), fur));
  shadows(group);
  return { group, body, torso, head, tail, flippers: [], legs, eyes, mouth, belly, hat: null, kind: 'bear' };
}

// ---------------------------------------------------------------- ORCA
let ORCA_TEX = null;
function orcaSkin() {
  if (ORCA_TEX) return ORCA_TEX;
  ORCA_TEX = canvasTex(1024, 512, (g, W, H) => {
    g.fillStyle = '#121519'; g.fillRect(0, 0, W, H);
    // v (canvas y) runs tail (top, y=0) to nose (bottom, y=H); u around: belly at 0/1, back at .5
    const ell = (u, v, ru, rv, col, rot = 0) => { g.fillStyle = col; for (const du of [-1, 0, 1]) { g.beginPath(); g.ellipse((u + du) * W, v * H, ru * W, rv * H, rot, 0, Math.PI * 2); g.fill(); } };
    // white belly + chin
    g.fillStyle = '#f4f7fa';
    for (const du of [0, 1]) {
      g.beginPath();
      g.moveTo(du * W, 0.3 * H);
      g.bezierCurveTo((du ? 0.86 : 0.14) * W, 0.4 * H, (du ? 0.83 : 0.17) * W, 0.72 * H, (du ? 0.8 : 0.2) * W, 0.92 * H);
      g.lineTo((du ? 0.8 : 0.2) * W, H); g.lineTo(du * W, H); g.closePath(); g.fill();
    }
    // flank flash behind the belly
    ell(0.1, 0.4, 0.11, 0.1, '#f4f7fa', 0.5); ell(0.9, 0.4, 0.11, 0.1, '#f4f7fa', -0.5);
    // eye patches on both sides
    ell(0.34, 0.86, 0.045, 0.07, '#f4f7fa', 0.35); ell(0.66, 0.86, 0.045, 0.07, '#f4f7fa', -0.35);
    // grey saddle behind the dorsal fin
    g.globalAlpha = 0.85; ell(0.5, 0.44, 0.09, 0.09, '#59626c'); g.globalAlpha = 1;
  });
  ORCA_TEX.flipY = false;
  return ORCA_TEX;
}
export function makeOrca() {
  const group = new THREE.Group(); group.rotation.order = 'YXZ';
  const body = new THREE.Group(); group.add(body);
  const skin = phys({ map: orcaSkin(), roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const black = phys({ color: 0x121519, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.2 });

  const torsoGeo = sculpt([[0, -2.3], [0.1, -2.25], [0.17, -2.0], [0.3, -1.6], [0.52, -1.0], [0.74, -0.3], [0.84, 0.3], [0.82, 0.9], [0.72, 1.4], [0.55, 1.85], [0.32, 2.15], [0.12, 2.28], [0, 2.3]], { sx: 0.88, sy: 1, seg: 32, div: 56 });
  const lift = -torsoGeo.boundingBox.min.y;
  const torso = mesh(torsoGeo, skin, V(0, lift, 0)); body.add(torso);
  const belly = new THREE.Group(); belly.position.set(0, lift, 0); body.add(belly);
  // head group at the front (eyes + mouth) so it can nod
  const head = new THREE.Group(); head.position.set(0, lift, 1.4); body.add(head);
  const eyes = makeEyes(head, black, { r: 0.07, x: 0.6, y: 0.0, z: 0.35, out: 1.15 });
  const mouth = makeMouth(head, V(0, -0.38, 0.78), 0.18); mouth.rotation.x = -0.25;
  smile(head, V(0, -0.3, 0.84), 0.16, 0x0a0a0c);
  // dorsal fin
  const s = new THREE.Shape();
  s.moveTo(0.75, 0); s.lineTo(-0.85, 0); s.quadraticCurveTo(-0.3, 0.9, -0.62, 2.0); s.quadraticCurveTo(0.2, 1.15, 0.75, 0);
  const finGeo = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3, curveSegments: 12 });
  finGeo.translate(0, 0, -0.06); finGeo.rotateY(-Math.PI / 2);
  body.add(mesh(finGeo, black, V(0, lift + 0.72, 0.05)));
  // pectoral fins (pivot at the shoulder)
  const flippers = [];
  const pecG = new THREE.SphereGeometry(1, 16, 10); pecG.translate(0, 0, -1); pecG.scale(0.22, 0.06, 0.42);
  for (const sx of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(sx * 0.55, lift - 0.42, 0.9); body.add(piv);
    piv.add(mesh(pecG, black, null, null, [0.3, sx * -0.9, sx * -0.4]));
    flippers.push(piv);
  }
  // tail + flukes
  const tail = new THREE.Group(); tail.position.set(0, lift, -1.9); body.add(tail);
  const flukes = new THREE.Group(); flukes.position.z = -0.32; tail.add(flukes);
  const fs = new THREE.Shape();
  fs.moveTo(0, 0.1); fs.quadraticCurveTo(0.5, 0.05, 1.05, -0.45); fs.quadraticCurveTo(0.6, -0.4, 0.06, -0.7); fs.lineTo(-0.06, -0.7);
  fs.quadraticCurveTo(-0.6, -0.4, -1.05, -0.45); fs.quadraticCurveTo(-0.5, 0.05, 0, 0.1);
  const flG = new THREE.ExtrudeGeometry(fs, { depth: 0.05, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 10 });
  flG.translate(0, 0, -0.025); flG.rotateX(Math.PI / 2);
  flukes.add(mesh(flG, black));
  shadows(group);
  return { group, body, torso, head, tail, flukes, flippers, legs: [], eyes, mouth, belly, hat: null, kind: 'orca' };
}

// ---------------------------------------------------------------- sprites
export function makeNameTag(text, color = '#ffffff') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.font = '900 64px ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 14; g.strokeStyle = 'rgba(0,20,35,.75)'; g.strokeText(text, 256, 64);
  g.fillStyle = color; g.fillText(text, 256, 64);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: true }));
  sp.scale.set(6, 1.5, 1);
  return sp;
}

export function makePingMarker(color = '#ff4f6d', emoji = '🦭') {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.strokeStyle = color; g.lineWidth = 14;
  g.beginPath(); g.arc(128, 128, 100, 0, Math.PI * 2); g.stroke();
  g.globalAlpha = 0.5; g.beginPath(); g.arc(128, 128, 120, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
  g.font = '110px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(emoji, 128, 136);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  sp.renderOrder = 999; sp.scale.set(5, 5, 1); sp.visible = false;
  return sp;
}

export function makeDotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); return t;
}

// ---------------------------------------------------------------- held items
// returns {group, show(k), muzzle}; k = 'paint' | 'cannon' | 'snow' | 'build'. Items point along +z.
export function makeHeld(paint = 0xff4fb0) {
  const g = new THREE.Group();
  const shell = phys({ color: 0x2b3440, roughness: 0.35, clearcoat: 0.6 });
  const pM = phys({ color: paint, roughness: 0.25, clearcoat: 0.8, emissive: paint, emissiveIntensity: 0.2 });
  const glowM = phys({ color: paint, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.75, emissive: paint, emissiveIntensity: 0.9 });
  const tipM = mat(0xffb020, { roughness: 0.4 });

  // toy paint blaster
  const gun = new THREE.Group(); g.add(gun);
  const bodyG = new THREE.CapsuleGeometry(0.17, 0.5, 6, 14); bodyG.rotateX(Math.PI / 2);
  gun.add(mesh(bodyG, pM, V(0, 0, 0), V(1, 1.1, 1)));
  gun.add(mesh(new THREE.BoxGeometry(0.12, 0.3, 0.16), shell, V(0, -0.24, -0.12), null, [-0.3, 0, 0]));
  const barrelG = new THREE.CylinderGeometry(0.07, 0.085, 0.5, 14); barrelG.rotateX(Math.PI / 2);
  gun.add(mesh(barrelG, shell, V(0, 0.03, 0.5)));
  const tipG = new THREE.TorusGeometry(0.08, 0.03, 8, 16);
  gun.add(mesh(tipG, tipM, V(0, 0.03, 0.75)));
  gun.add(mesh(ball(0.15, 18, 12), glowM, V(0, 0.24, -0.08)));
  gun.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10), shell, V(0, 0.12, -0.08)));
  for (const s of [-1, 1]) gun.add(mesh(new THREE.BoxGeometry(0.02, 0.08, 0.3), shell, V(s * 0.18, 0.02, 0.05)));

  // splat cannon
  const cannon = new THREE.Group(); g.add(cannon);
  const tubeG = new THREE.CylinderGeometry(0.27, 0.31, 1.1, 20); tubeG.rotateX(Math.PI / 2);
  const purple = phys({ color: 0x6a45b0, roughness: 0.35, clearcoat: 0.7 });
  cannon.add(mesh(tubeG, purple, V(0, 0, 0.25)));
  const lipG = new THREE.TorusGeometry(0.29, 0.07, 10, 24);
  cannon.add(mesh(lipG, pM, V(0, 0, 0.82)));
  for (const z of [-0.05, 0.4]) cannon.add(mesh(new THREE.TorusGeometry(0.31, 0.03, 6, 24), mat(0xffcf3f, { roughness: 0.3, metalness: 0.6 }), V(0, 0, z)));
  cannon.add(mesh(ball(0.3, 18, 12), purple, V(0, 0, -0.3), V(1, 1, 0.6)));
  cannon.add(mesh(new THREE.BoxGeometry(0.1, 0.28, 0.14), shell, V(0, -0.36, -0.05), null, [-0.25, 0, 0]));
  cannon.add(mesh(ball(0.07, 10, 8), glowM, V(0, 0.31, 0.1)));

  // snowball (lumpy)
  const sg = new THREE.IcosahedronGeometry(0.27, 3); const sp = sg.attributes.position, R = prng(9);
  for (let i = 0; i < sp.count; i++) { const k = 1 + (R() - 0.5) * 0.07; sp.setXYZ(i, sp.getX(i) * k, sp.getY(i) * k, sp.getZ(i) * k); }
  sg.computeVertexNormals();
  const snowball = mesh(sg, phys({ color: 0xffffff, roughness: 0.75, sheen: 0.5, sheenColor: new THREE.Color(0xcfe8ff) })); g.add(snowball);

  // snow block for build mode
  const block = new THREE.Group(); g.add(block);
  block.add(mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), phys({ color: 0xe8f3ff, roughness: 0.7, sheen: 0.4, sheenColor: new THREE.Color(0xbfe1ff) })));
  block.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.56, 0.56, 0.56)), new THREE.LineBasicMaterial({ color: 0x9cc6ec })));

  const muzzle = new THREE.Object3D(); g.add(muzzle);
  const tips = { paint: V(0, 0.03, 0.8), cannon: V(0, 0, 0.9), snow: V(0, 0, 0.3), build: V(0, 0, 0.3) };
  const show = k => {
    gun.visible = k === 'paint'; cannon.visible = k === 'cannon'; snowball.visible = k === 'snow'; block.visible = k === 'build';
    muzzle.position.copy(tips[k] || tips.snow);
  };
  show('snow');
  shadows(g);
  return { group: g, show, muzzle };
}

// ---------------------------------------------------------------- supply crates
const CRATE_TEX = new Map();
function crateTex(item) {
  if (CRATE_TEX.has(item)) return CRATE_TEX.get(item);
  const gold = item === 'whistle';
  const base = gold ? ['#f7c548', '#e0a92a', '#c98d17'] : item === 'cannon' ? ['#8a63cf', '#7650bb', '#5f3d9c'] : ['#c88a45', '#b37637', '#94602b'];
  const t = canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = base[0]; g.fillRect(0, 0, W, H);
    const R = prng(item.length * 13 + 1);
    for (let i = 0; i < 4; i++) { // planks
      g.fillStyle = i % 2 ? base[1] : base[0]; g.fillRect(0, i * 64, W, 64);
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 3; g.strokeRect(0, i * 64, W, 64);
      g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 1;
      for (let k = 0; k < 8; k++) { const y = i * 64 + 6 + R() * 52; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(W * 0.3, y + R() * 6 - 3, W * 0.6, y + R() * 6 - 3, W, y); g.stroke(); }
    }
    // diagonal brace
    g.save(); g.translate(W / 2, H / 2); g.rotate(-Math.PI / 4); g.fillStyle = base[2]; g.fillRect(-W * 0.75, -16, W * 1.5, 32); g.restore();
    // metal frame + rivets
    g.strokeStyle = '#3c434c'; g.lineWidth = 26; g.strokeRect(13, 13, W - 26, H - 26);
    g.fillStyle = '#c6ccd3';
    for (const [x, y] of [[13, 13], [W - 13, 13], [13, H - 13], [W - 13, H - 13], [W / 2, 13], [W / 2, H - 13], [13, H / 2], [W - 13, H / 2]]) { g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill(); }
  });
  CRATE_TEX.set(item, t);
  return t;
}
const BEAM_FADE = canvasTex(4, 128, (g, W, H) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#000'); gr.addColorStop(0.7, '#555'); gr.addColorStop(1, '#bbb'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }, false);
export function makeCrate(item) {
  const g = new THREE.Group();
  const gold = item === 'whistle';
  const accent = gold ? 0xffd84a : item === 'cannon' ? 0xb48cff : 0xfff2a8;
  const box = new THREE.Group(); box.position.y = 1.2; g.add(box);
  const cube = mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), mat(0xffffff, { map: crateTex(item), roughness: 0.65, metalness: 0.05, emissive: gold ? 0x3a2600 : 0x000000 }));
  cube.castShadow = true; box.add(cube);
  // snow cap on top
  const capG = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); capG.scale(0.78, 0.2, 0.78);
  box.add(mesh(capG, phys({ color: 0xffffff, roughness: 0.8, sheen: 0.5, sheenColor: new THREE.Color(0xd6ecff) }), V(0, 0.7, 0)));
  const icicleM = phys({ color: 0xcfeeff, roughness: 0.1, transparent: true, opacity: 0.8 });
  for (let i = 0; i < 4; i++) box.add(mesh(new THREE.ConeGeometry(0.05, 0.22, 6), icicleM, V(-0.45 + i * 0.3, 0.6, 0.71), null, [Math.PI, 0, 0]));
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.font = '96px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(gold ? '🎶' : item === 'cannon' ? '💣' : '🔫', 64, 70);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); icon.scale.set(1.4, 1.4, 1); icon.position.y = 2.7; g.add(icon);
  const glow = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 40), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.06; g.add(glow);
  // supply-drop light beam
  const beamG = new THREE.CylinderGeometry(0.35, 0.75, 10, 20, 1, true); beamG.translate(0, 5, 0);
  const beam = new THREE.Mesh(beamG, new THREE.MeshBasicMaterial({ color: accent, alphaMap: BEAM_FADE, transparent: true, opacity: gold ? 0.55 : 0.35, side: THREE.DoubleSide, depthWrite: false, fog: true }));
  g.add(beam);
  g.userData = { box, icon, glow, beam };
  return g;
}

// ---------------------------------------------------------------- trees
const TREE_M = {
  greens: [0x2c5a3e, 0x2f6444, 0x26513a].map(c => mat(c, { roughness: 0.9, flatShading: true })),
  snow: phys({ color: 0xffffff, roughness: 0.75, flatShading: true, sheen: 0.4, sheenColor: new THREE.Color(0xd8eeff) }),
};
let treeN = 0;
export function makeTree(s = 1) {
  const g = new THREE.Group();
  const R = prng(++treeN * 97 + 3), green = TREE_M.greens[treeN % 3];
  for (let i = 0; i < 4; i++) {
    const r = (3.1 - i * 0.68) * s, h = 2.7 * s, y = i * 1.75 * s;
    const cg = new THREE.ConeGeometry(r, h, 9, 1);
    const c = mesh(cg, green, V(0, y + h / 2, 0), null, [0, R() * 3, 0]); c.castShadow = true; g.add(c);
    const cap = mesh(new THREE.ConeGeometry(r * 0.72, h * 0.42, 9), TREE_M.snow, V(0, y + h * 0.83, 0), null, [0, R() * 3, 0]); cap.castShadow = true; g.add(cap);
  }
  g.rotation.z = (R() - 0.5) * 0.06; g.rotation.x = (R() - 0.5) * 0.06;
  return g;
}
