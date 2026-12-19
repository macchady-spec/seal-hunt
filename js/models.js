// Cute low-poly animals built from simple shapes. Every model faces +Z.
import * as THREE from 'three';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0, ...o });
const ball = (r = 1, w = 24, h = 16) => new THREE.SphereGeometry(r, w, h);

function eye(x, y, z, r = 0.17) {
  const g = new THREE.Group();
  const e = new THREE.Mesh(ball(r, 14, 10), mat(0x111418, { roughness: 0.15 }));
  const hl = new THREE.Mesh(ball(r * 0.36, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  hl.position.set(Math.sign(x) * -r * 0.25, r * 0.45, r * 0.75);
  g.add(e, hl); g.position.set(x, y, z);
  return g;
}

// ---------------- SEAL ----------------
export function makeSeal({ color = 0x8f9aa6, spots = 0x5f6974, hat = null, evil = false } = {}) {
  const group = new THREE.Group(); group.rotation.order = 'YXZ';
  const body = new THREE.Group(); group.add(body);
  const grey = mat(color), belly = mat(0xd9dee3), spotM = mat(spots);

  const torso = new THREE.Mesh(ball(1, 30, 22), grey);
  torso.scale.set(1.05, 0.9, 1.65); body.add(torso);
  const bel = new THREE.Mesh(ball(1, 24, 16), belly);
  bel.scale.set(0.88, 0.66, 1.45); bel.position.set(0, -0.3, 0.05); body.add(bel);
  // spots sit on the back surface
  for (let i = 0; i < 9; i++) {
    const x = Math.sin(i * 2.4) * 0.55, z = -1.1 + i * 0.27;
    const k = 1 - (x * x) / (1.05 * 1.05) - (z * z) / (1.65 * 1.65);
    if (k <= 0.05) continue;
    const s = new THREE.Mesh(ball(0.15 + (i % 3) * 0.04, 8, 6), spotM);
    s.position.set(x, 0.9 * Math.sqrt(k) - 0.02, z); s.scale.set(1, 0.3, 1.2); body.add(s);
  }
  const head = new THREE.Group(); head.position.set(0, 0.25, 1.5); body.add(head);
  const skull = new THREE.Mesh(ball(0.74), grey); head.add(skull);
  const muzzle = new THREE.Mesh(ball(0.4), belly); muzzle.scale.set(1.3, 0.85, 1); muzzle.position.set(0, -0.18, 0.55); head.add(muzzle);
  const nose = new THREE.Mesh(ball(0.13, 10, 8), mat(0x22262c, { roughness: 0.2 })); nose.scale.set(1.3, 0.8, 1); nose.position.set(0, -0.02, 0.92); head.add(nose);
  head.add(eye(0.3, 0.22, 0.56), eye(-0.3, 0.22, 0.56));
  // whiskers
  const wpts = [];
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
    wpts.push(new THREE.Vector3(sx * 0.3, -0.18 - i * 0.06, 0.8), new THREE.Vector3(sx * 0.95, -0.1 - i * 0.14, 0.75));
  }
  head.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wpts), new THREE.LineBasicMaterial({ color: 0xffffff })));
  // flippers
  const flippers = [];
  for (const sx of [-1, 1]) {
    const f = new THREE.Mesh(ball(1, 12, 8), grey);
    f.scale.set(0.24, 0.1, 0.55); f.position.set(sx * 0.95, -0.45, 0.55); f.rotation.set(0, sx * 0.4, sx * -0.6);
    body.add(f); flippers.push(f);
  }
  const tail = new THREE.Group(); tail.position.set(0, -0.05, -1.55); body.add(tail);
  for (const sx of [-1, 1]) {
    const t = new THREE.Mesh(ball(1, 12, 8), grey);
    t.scale.set(0.34, 0.1, 0.62); t.position.set(sx * 0.28, 0, -0.5); t.rotation.y = sx * 0.35;
    tail.add(t);
  }
  if (hat) addHat(head, hat);
  if (evil) {
    const brow = mat(0x111111);
    for (const sx of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.08), brow); b.position.set(sx * 0.3, 0.45, 0.62); b.rotation.z = sx * 0.45; head.add(b); }
    const curl = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 6, 12, Math.PI), brow);
    for (const sx of [-1, 1]) { const m2 = curl.clone(); m2.position.set(sx * 0.2, -0.08, 0.9); m2.rotation.set(0, 0, sx > 0 ? Math.PI : 0); head.add(m2); }
  }
  group.traverse(o => { if (o.isMesh) o.userData.baseColor = o.material.color?.getHex(); });
  return { group, body, torso, tail, flippers, head, kind: 'seal' };
}

function addHat(head, kind) {
  if (kind === 'pirate') {
    const h = new THREE.Mesh(ball(1, 16, 10), mat(0x1b1b1f)); h.scale.set(0.95, 0.3, 0.55); h.position.set(0, 0.68, 0); head.add(h);
    const top = new THREE.Mesh(ball(0.45, 14, 10), mat(0x1b1b1f)); top.scale.set(1, 0.8, 1); top.position.set(0, 0.8, 0); head.add(top);
    const skull = new THREE.Mesh(ball(0.1, 8, 6), mat(0xffffff)); skull.position.set(0, 0.85, 0.42); head.add(skull);
  }
  if (kind === 'beanie') {
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xff5a8a));
    h.position.set(0, 0.35, -0.05); head.add(h);
    const pom = new THREE.Mesh(ball(0.18, 10, 8), mat(0xffffff)); pom.position.set(0, 1.0, -0.05); head.add(pom);
  }
}

// ---------------- ORCA ----------------
export function makeOrca() {
  const group = new THREE.Group(); group.rotation.order = 'YXZ';
  const body = new THREE.Group(); group.add(body);
  const black = mat(0x16191e, { roughness: 0.35 }), white = mat(0xf3f6f8, { roughness: 0.45 }), grey = mat(0x6b737c, { roughness: 0.4 });

  const torso = new THREE.Mesh(ball(1, 36, 24), black); torso.scale.set(1.35, 1.25, 3.3); body.add(torso);
  const bel = new THREE.Mesh(ball(1, 28, 18), white); bel.scale.set(0.95, 0.72, 2.6); bel.position.set(0, -0.6, 0.55); body.add(bel);
  const chin = new THREE.Mesh(ball(1, 20, 14), white); chin.scale.set(0.7, 0.45, 1.0); chin.position.set(0, -0.55, 2.35); body.add(chin);
  for (const sx of [-1, 1]) {
    const patch = new THREE.Mesh(ball(1, 16, 12), white);
    patch.scale.set(0.12, 0.28, 0.62); patch.position.set(sx * 1.0, 0.38, 1.85); patch.rotation.y = sx * 0.35; body.add(patch);
    const e = eye(sx * 0.95, 0.02, 2.35, 0.13); body.add(e);
    const fin = new THREE.Mesh(ball(1, 14, 10), black);
    fin.scale.set(0.95, 0.12, 0.45); fin.position.set(sx * 1.35, -0.65, 1.1); fin.rotation.set(0, sx * -0.3, sx * -0.5); body.add(fin);
  }
  const saddle = new THREE.Mesh(ball(1, 16, 10), grey); saddle.scale.set(0.7, 0.2, 0.7); saddle.position.set(0, 1.12, -0.9); body.add(saddle);
  // dorsal fin
  const s = new THREE.Shape();
  s.moveTo(0.9, 0); s.lineTo(-1.0, 0); s.quadraticCurveTo(-0.35, 1.0, -0.75, 2.4); s.quadraticCurveTo(0.2, 1.3, 0.9, 0);
  const finGeo = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2, curveSegments: 10 });
  finGeo.translate(0, 0, -0.09); finGeo.rotateY(-Math.PI / 2);
  const dorsal = new THREE.Mesh(finGeo, black); dorsal.position.set(0, 1.05, 0.1); body.add(dorsal);
  // tail
  const tail = new THREE.Group(); tail.position.set(0, 0.05, -2.9); body.add(tail);
  const stock = new THREE.Mesh(ball(1, 16, 12), black); stock.scale.set(0.5, 0.62, 1.3); stock.position.z = -0.5; tail.add(stock);
  const flukes = new THREE.Group(); flukes.position.z = -1.6; tail.add(flukes);
  for (const sx of [-1, 1]) {
    const f = new THREE.Mesh(ball(1, 14, 10), black);
    f.scale.set(1.0, 0.1, 0.45); f.position.set(sx * 0.75, 0, -0.15); f.rotation.y = sx * -0.45; flukes.add(f);
  }
  return { group, body, torso, tail, flukes, kind: 'orca' };
}

// ---------------- sprites ----------------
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

// ---------------- POLAR BEAR ----------------
export function makeBear() {
  const group = new THREE.Group();
  const body = new THREE.Group(); group.add(body);
  const fur = mat(0xf3efe2, { roughness: 0.9 }), dark = mat(0x16181b, { roughness: 0.3 });
  const torso = new THREE.Mesh(ball(1, 28, 20), fur); torso.scale.set(0.95, 0.85, 1.5); torso.position.y = 1.35; body.add(torso);
  const rump = new THREE.Mesh(ball(0.85, 20, 14), fur); rump.position.set(0, 1.35, -0.9); body.add(rump);
  const legs = [];
  for (const [lx, lz] of [[-0.55, 0.85], [0.55, 0.85], [-0.55, -0.9], [0.55, -0.9]]) {
    const leg = new THREE.Group(); leg.position.set(lx, 1.1, lz);
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.28, 1.0, 12), fur); l.position.y = -0.55; leg.add(l);
    const paw = new THREE.Mesh(ball(0.33, 12, 8), fur); paw.scale.set(1, 0.55, 1.25); paw.position.set(0, -1.02, 0.08); leg.add(paw);
    body.add(leg); legs.push(leg);
  }
  const head = new THREE.Group(); head.position.set(0, 1.85, 1.45); body.add(head);
  head.add(new THREE.Mesh(ball(0.62, 20, 14), fur));
  const snout = new THREE.Mesh(ball(0.34, 14, 10), fur); snout.scale.set(1, 0.8, 1.3); snout.position.set(0, -0.12, 0.55); head.add(snout);
  const nose = new THREE.Mesh(ball(0.12, 10, 8), dark); nose.position.set(0, -0.02, 0.98); head.add(nose);
  head.add(eye(0.24, 0.16, 0.5, 0.09), eye(-0.24, 0.16, 0.5, 0.09));
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(ball(0.17, 10, 8), fur); e.position.set(sx * 0.42, 0.48, -0.05); head.add(e); }
  const tail = new THREE.Mesh(ball(0.18, 8, 6), fur); tail.position.set(0, 1.5, -1.7); body.add(tail);
  return { group, body, torso, head, legs, tail, kind: 'bear' };
}

// held items: paint blaster, snowball, snow block, splat cannon, whistle
export function makeHeld(paint = 0xff4fb0) {
  const g = new THREE.Group();
  const gun = new THREE.Group();
  const bodyM = mat(0x2d3640, { roughness: 0.4 }), pM = mat(paint, { roughness: 0.3, emissive: paint, emissiveIntensity: 0.25 });
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.8), bodyM); gun.add(b);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.7, 10), bodyM); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.05, 0.7); gun.add(barrel);
  const hop = new THREE.Mesh(ball(0.2, 12, 8), pM); hop.position.set(0, 0.3, -0.1); gun.add(hop);
  const cannon = new THREE.Group();
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 1.3, 14), mat(0x5a3d8a, { roughness: 0.4 })); tube.rotation.x = Math.PI / 2; tube.position.z = 0.3; cannon.add(tube);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 8, 16), pM); ring.position.z = 0.95; cannon.add(ring);
  const snowball = new THREE.Mesh(ball(0.28, 14, 10), mat(0xffffff, { roughness: 0.8 }));
  const block = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), mat(0xd6e8fc, { roughness: 0.9 }));
  g.add(gun, cannon, snowball, block);
  const show = k => { gun.visible = k === 'paint'; cannon.visible = k === 'cannon'; snowball.visible = k === 'snow'; block.visible = k === 'build'; };
  show('snow');
  return { group: g, show };
}

export function makeCrate(item) {
  const g = new THREE.Group();
  const gold = item === 'whistle';
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), mat(gold ? 0xffc93c : item === 'cannon' ? 0x7a4fc4 : 0xc98a3a, { roughness: 0.6, emissive: gold ? 0x664400 : 0x000000 }));
  box.position.y = 1.2; box.castShadow = true; g.add(box);
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.25, 1.45), mat(0x3a2a1a)); band.position.y = 1.2; g.add(band);
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.font = '96px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(gold ? '🎶' : item === 'cannon' ? '💣' : '🔫', 64, 70);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); icon.scale.set(1.4, 1.4, 1); icon.position.y = 2.6; g.add(icon);
  const glow = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 32), new THREE.MeshBasicMaterial({ color: gold ? 0xffd84a : 0xfff2a8, transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.06; g.add(glow);
  g.userData = { box, icon, glow };
  return g;
}

export function makeTree(s = 1) {
  const g = new THREE.Group();
  const green = mat(0x2f5d3f, { roughness: 0.9, flatShading: true }), snow = mat(0xffffff, { roughness: 0.8, flatShading: true });
  for (let i = 0; i < 3; i++) {
    const r = (3.2 - i * 0.8) * s, h = 3.2 * s, y = i * 2.2 * s;
    const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), green); c.position.y = y + h / 2; c.castShadow = true; g.add(c);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.55, h * 0.45, 8), snow); cap.position.y = y + h * 0.82; g.add(cap);
  }
  return g;
}
