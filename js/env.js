// Sky, sea, light, weather. Owns everything around the island that isn't a block.
import * as THREE from 'three';
import { N, HW, CELL, WATER_Y, worldUniforms, GLSL_NOISE } from './world.js?v=3';

const SUN_DIR = new THREE.Vector3(0.62, 0.36, 0.7).normalize();
const C = {
  zenith: new THREE.Color(0x4f93d0), mid: new THREE.Color(0x9fcbee), horizon: new THREE.Color(0xf4e1d2),
  fog: new THREE.Color(0xdfe6ec), deep: new THREE.Color(0x15627f), sun: new THREE.Color(0xfff0d6),
};

export function createEnvironment(scene, renderer, world) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  worldUniforms.uSunDir.value.copy(SUN_DIR);

  scene.background = C.fog.clone();
  scene.fog = new THREE.Fog(C.fog.clone(), 60, 330);

  // ---------------------------------------------------------- light
  const hemi = new THREE.HemisphereLight(0xdcecff, 0x8ea6bd, 1.15);
  const sun = new THREE.DirectionalLight(0xffe6c4, 2.7);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 220 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  scene.add(hemi, sun, sun.target);
  const texel = 84 / 2048;
  function followTarget(v) {
    const x = Math.round(v.x / texel) * texel, z = Math.round(v.z / texel) * texel;
    sun.target.position.set(x, 0, z); sun.position.set(x + SUN_DIR.x * 100, SUN_DIR.y * 100, z + SUN_DIR.z * 100);
    sun.target.updateMatrixWorld();
  }
  followTarget(new THREE.Vector3());

  // ---------------------------------------------------------- sky dome
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: worldUniforms.uTime, uSunDir: { value: SUN_DIR }, uZenith: { value: C.zenith }, uMid: { value: C.mid }, uHorizon: { value: C.horizon }, uFog: { value: C.fog } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uSunDir, uZenith, uMid, uHorizon, uFog; varying vec3 vDir;
      ${GLSL_NOISE}
      float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*wNoise(p); p*=2.03; a*=0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir); float y = d.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.18, y));
        col = mix(col, uZenith, smoothstep(0.18, 0.75, y));
        float s = max(dot(d, uSunDir), 0.0);
        col += vec3(1.0,0.82,0.6) * pow(s, 8.0) * 0.35 + vec3(1.0,0.9,0.75) * pow(s, 64.0) * 0.6;
        col = mix(col, vec3(1.25,1.2,1.1), smoothstep(0.9993, 0.9997, s));
        // aurora ribbons in the north, very soft by day
        if (y > 0.1) {
          vec2 q = d.xz / (y + 0.25);
          float band = sin(q.x * 1.4 + wNoise(vec3(q * 0.9, uTime * 0.05)) * 4.0 + uTime * 0.08);
          float a = smoothstep(0.75, 1.0, band) * smoothstep(0.1, 0.4, y) * smoothstep(0.9, 0.45, y) * smoothstep(0.2, -0.5, d.z);
          col += mix(vec3(0.3,1.0,0.6), vec3(0.7,0.4,1.0), smoothstep(0.3,0.7,y)) * a * 0.18;
        }
        // clouds
        if (y > 0.0) {
          vec2 uv = d.xz / (y + 0.12) * 1.4;
          float c = fbm(vec3(uv + vec2(uTime * 0.012, uTime * 0.004), uTime * 0.01));
          c = smoothstep(0.48, 0.78, c) * smoothstep(0.0, 0.2, y);
          vec3 cc = mix(vec3(0.86,0.9,0.97), vec3(1.0,0.97,0.93), pow(s, 3.0));
          col = mix(col, cc, c * 0.85);
        }
        col = mix(uFog, col, smoothstep(-0.02, 0.07, y));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

  // ---------------------------------------------------------- far mountains + icebergs
  const outer = new THREE.Group(); scene.add(outer);
  {
    const R = mulberry(31), seg = 160, rad = 250, pos = [], col = [], idx = [];
    const rock = new THREE.Color(0x7d95ad), snow = new THREE.Color(0xf4f8fc), c = new THREE.Color();
    let ph = [R() * 9, R() * 9, R() * 9];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      let h = 34 + Math.sin(a * 3 + ph[0]) * 16 + Math.sin(a * 7 + ph[1]) * 10 + Math.abs(Math.sin(a * 17 + ph[2])) * 14 + R() * 6;
      if (Math.abs(Math.sin(a * 2.0 + 1.0)) < 0.18) h *= 0.55; // gaps
      const r = rad + Math.sin(a * 5) * 18;
      pos.push(Math.cos(a) * r, -4, Math.sin(a) * r, Math.cos(a) * (r + 30), h, Math.sin(a) * (r + 30));
      c.copy(rock).multiplyScalar(0.85 + R() * 0.2); col.push(c.r, c.g, c.b); c.copy(snow); col.push(c.r, c.g, c.b);
      if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    // midpoints with snow line
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    outer.add(m);
    // ice bergs
    const bergMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.45 });
    for (let i = 0; i < 16; i++) {
      const geo = new THREE.IcosahedronGeometry(1, 1), p = geo.attributes.position, cols = [];
      for (let j = 0; j < p.count; j++) {
        const v = new THREE.Vector3().fromBufferAttribute(p, j); const n = 0.75 + R() * 0.45; v.multiplyScalar(n); if (v.y < 0) v.y *= 0.3; p.setXYZ(j, v.x, v.y, v.z);
        const cc = new THREE.Color(v.y > 0.25 ? 0xf6fbff : 0x9fd5f0); cols.push(cc.r, cc.g, cc.b);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); geo.computeVertexNormals();
      const b = new THREE.Mesh(geo, bergMat);
      const a = (i / 16) * Math.PI * 2 + R() * 0.3, d = 95 + R() * 70, s = 5 + R() * 9;
      b.scale.set(s * (1 + R()), s * (1.2 + R() * 1.6), s * (1 + R())); b.position.set(Math.cos(a) * d, WATER_Y - 0.5, Math.sin(a) * d); b.rotation.y = R() * 6;
      b.userData.ph = R() * 6; b.castShadow = false; outer.add(b);
    }
  }

  // ---------------------------------------------------------- sea floor (with caustics)
  const bedMat = new THREE.MeshStandardMaterial({ color: 0x6f9cb3, roughness: 1 });
  bedMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, worldUniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vWPos;\n' + GLSL_NOISE)
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= 0.85 + 0.3 * wNoise(vec3(vWPos.xz * 0.15, 0.0));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.5,0.85,1.0) * wCaustic(vWPos.xz, uTime) * 0.12;');
  };
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), bedMat); bed.rotation.x = -Math.PI / 2; bed.position.y = -8; bed.receiveShadow = true; scene.add(bed);

  // ---------------------------------------------------------- water
  const SH = 256; // shore-distance texture over the island grid
  const shoreData = new Uint8Array(SH * SH);
  const shoreTex = new THREE.DataTexture(shoreData, SH, SH, THREE.RedFormat, THREE.UnsignedByteType);
  shoreTex.magFilter = shoreTex.minFilter = THREE.LinearFilter; shoreTex.wrapS = shoreTex.wrapT = THREE.ClampToEdgeWrapping;
  const waterU = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uSunDir: { value: SUN_DIR }, uSunCol: { value: new THREE.Color(0xfff1dc) }, uShore: { value: shoreTex },
    uZenith: { value: C.zenith }, uHorizon: { value: C.horizon }, uDeep: { value: new THREE.Color(0x0f5d86) }, uShallow: { value: new THREE.Color(0x3fb6cf) },
    uHW: { value: HW },
  }]);
  waterU.uTime = worldUniforms.uTime; waterU.uShore.value = shoreTex;
  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterU, transparent: true, fog: true, side: THREE.DoubleSide, depthWrite: false,
    vertexShader: `uniform float uTime; varying vec3 vWPos;
      #include <fog_pars_vertex>
      void main(){
        vec3 p = position; vec4 w = modelMatrix * vec4(p,1.0);
        float d = length(w.xz) ;
        w.y += (sin(w.x*0.35 + uTime*1.3) * 0.05 + sin(w.z*0.28 - uTime*1.1) * 0.05 + sin((w.x+w.z)*0.6 + uTime*2.0)*0.025) * smoothstep(400.0, 100.0, d);
        vWPos = w.xyz;
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uTime, uHW; uniform vec3 uSunDir, uSunCol, uZenith, uHorizon, uDeep, uShallow; uniform sampler2D uShore; varying vec3 vWPos;
      #include <fog_pars_fragment>
      ${GLSL_NOISE}
      vec2 wv(vec2 p, vec2 dir, float f, float sp, float a){ float ph = dot(p, dir) * f + uTime * sp; return dir * cos(ph) * a * f; }
      void main(){
        vec2 p = vWPos.xz;
        vec2 g = wv(p, normalize(vec2(1.0,0.3)), 0.35, 1.3, 0.05) + wv(p, normalize(vec2(-0.4,1.0)), 0.28, 1.1, 0.05)
               + wv(p, normalize(vec2(0.7,0.7)), 0.9, 2.2, 0.03) + wv(p, normalize(vec2(-0.8,0.3)), 1.7, 2.9, 0.02);
        float n1 = wNoise(vec3(p*0.9, uTime*0.5)), n2 = wNoise(vec3(p*2.3 + 5.0, uTime*0.8));
        g += vec2(n1 - 0.5, n2 - 0.5) * 0.18;
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(cameraPosition - vWPos);
        vec2 suv = (p + uHW) / (2.0 * uHW);
        float shore = texture2D(uShore, vec2(suv.y, suv.x)).r; // 0 at land, 1 far away
        bool inGrid = all(greaterThan(suv, vec2(0.0))) && all(lessThan(suv, vec2(1.0)));
        if (!inGrid) shore = 1.0;
        if (!gl_FrontFacing) {
          // looking up from under the surface
          float fr = pow(max(dot(-N, V), 0.0), 2.0);
          vec3 c = mix(vec3(0.1,0.45,0.6), vec3(0.75,0.95,1.0), fr);
          c += uSunCol * pow(max(dot(refract(-V, -N, 1.33), uSunDir), 0.0), 30.0) * 1.5;
          gl_FragColor = vec4(c, 0.92);
        } else {
          float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
          vec3 R = reflect(-V, N);
          vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.6, R.y));
          vec3 body = mix(uShallow, uDeep, smoothstep(0.05, 0.9, shore));
          vec3 c = mix(body, sky, clamp(fres * 1.1, 0.0, 1.0));
          float spec = pow(max(dot(R, uSunDir), 0.0), 220.0) * 6.0 + pow(max(dot(R, uSunDir), 0.0), 18.0) * 0.25;
          c += uSunCol * spec;
          // foam at shores
          float fn = wNoise(vec3(p * 1.3, uTime * 0.6)) * 0.6 + wNoise(vec3(p * 3.7, uTime)) * 0.4;
          float band = smoothstep(0.14, 0.02, shore + (fn - 0.5) * 0.08);
          float ripple = smoothstep(0.55, 0.9, sin(shore * 60.0 - uTime * 2.2) * 0.5 + 0.5) * smoothstep(0.3, 0.06, shore) * step(0.45, fn);
          float foam = clamp(band + ripple * 0.6, 0.0, 1.0);
          c = mix(c, vec3(0.97,0.99,1.0), foam);
          float alpha = mix(0.62, 0.93, clamp(fres + smoothstep(0.1, 0.8, shore) * 0.5, 0.0, 1.0));
          alpha = max(alpha, foam);
          gl_FragColor = vec4(c, alpha);
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 150, 150), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.y = WATER_Y; water.renderOrder = 2; water.frustumCulled = false;
  scene.add(water);

  let shoreSig = -1;
  function shoreSignature() {
    let s = 0; if (!world) return 0;
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) if (!world.land[x * N + z] && world.get(x, -1, z)) s = (s * 31 + x * N + z + 1) | 0;
    return s;
  }
  function buildShore() {
    if (!world) { shoreData.fill(255); shoreTex.needsUpdate = true; return; }
    const solidAt = (x, z) => x < 0 || z < 0 || x >= N || z >= N ? false : world.land[x * N + z] === 1 || world.get(x, -1, z) > 0;
    const MAXD = 4, k = SH / N;
    for (let i = 0; i < SH; i++) for (let j = 0; j < SH; j++) {
      const px = (i + 0.5) / k, pz = (j + 0.5) / k, gx = Math.floor(px), gz = Math.floor(pz);
      let best = MAXD;
      if (solidAt(gx, gz)) best = 0;
      else for (let dx = -MAXD; dx <= MAXD; dx++) for (let dz = -MAXD; dz <= MAXD; dz++) {
        const x = gx + dx, z = gz + dz; if (!solidAt(x, z)) continue;
        const ex = Math.max(x - px, 0, px - (x + 1)), ez = Math.max(z - pz, 0, pz - (z + 1)), d = Math.hypot(ex, ez);
        if (d < best) best = d;
      }
      shoreData[i * SH + j] = Math.round((best / MAXD) * 255);
    }
    shoreTex.needsUpdate = true;
  }
  buildShore(); shoreSig = shoreSignature();

  // ---------------------------------------------------------- falling snow
  const FLAKES = 2600, BOX = new THREE.Vector3(90, 46, 90);
  const fp = new Float32Array(FLAKES * 3), fs = new Float32Array(FLAKES * 2);
  { const R = mulberry(5); for (let i = 0; i < FLAKES; i++) { fp[i * 3] = R() * BOX.x; fp[i * 3 + 1] = R() * BOX.y; fp[i * 3 + 2] = R() * BOX.z; fs[i * 2] = 0.6 + R() * 1.4; fs[i * 2 + 1] = R() * 6.28; } }
  const flakeGeo = new THREE.BufferGeometry(); flakeGeo.setAttribute('position', new THREE.BufferAttribute(fp, 3)); flakeGeo.setAttribute('aRnd', new THREE.BufferAttribute(fs, 2));
  const flakeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: worldUniforms.uTime, uCam: { value: new THREE.Vector3() }, uBox: { value: BOX }, uUnder: { value: 0 }, uScale: { value: 1 } },
    vertexShader: `uniform float uTime, uUnder, uScale; uniform vec3 uCam, uBox; attribute vec2 aRnd; varying float vA;
      void main(){
        float fall = mix(2.2 + aRnd.x * 1.2, 0.25, uUnder);
        vec3 p = position;
        p.y -= uTime * fall;
        p.x += sin(uTime * 0.7 + aRnd.y) * 1.2 + uTime * mix(0.8, 0.1, uUnder);
        p.z += cos(uTime * 0.5 + aRnd.y * 1.3) * 1.0;
        p = mod(p - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        gl_PointSize = aRnd.x * mix(9.0, 4.0, uUnder) * uScale * 10.0 / max(d, 1.0);
        vA = smoothstep(46.0, 20.0, d) * smoothstep(0.6, 2.0, d) * mix(0.95, 0.45, uUnder);
      }`,
    fragmentShader: `varying float vA; uniform float uUnder; void main(){ vec2 c = gl_PointCoord - 0.5; float r = length(c); float a = smoothstep(0.5, 0.1, r) * vA; if (a < 0.01) discard; gl_FragColor = vec4(mix(vec3(1.0), vec3(0.75,0.92,1.0), uUnder), a); }`,
  });
  const flakes = new THREE.Points(flakeGeo, flakeMat); flakes.frustumCulled = false; flakes.renderOrder = 5; scene.add(flakes);

  // ---------------------------------------------------------- underwater light shafts
  const shaftTex = (() => { const c = document.createElement('canvas'); c.width = 32; c.height = 128; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 128); const gx = g.createLinearGradient(0, 0, 32, 0); gx.addColorStop(0, 'rgba(0,0,0,1)'); gx.addColorStop(0.5, 'rgba(0,0,0,0)'); gx.addColorStop(1, 'rgba(0,0,0,1)'); g.globalCompositeOperation = 'destination-out'; g.fillStyle = gx; g.fillRect(0, 0, 32, 128); return new THREE.CanvasTexture(c); })();
  const shafts = new THREE.Group(); shafts.visible = false; scene.add(shafts);
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5 + (i % 3), 14), new THREE.MeshBasicMaterial({ map: shaftTex, color: 0xbfefff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    m.position.set(Math.cos(i * 2.4) * (3 + i * 1.3), WATER_Y - 7, Math.sin(i * 2.4) * (3 + i * 1.3)); m.rotation.z = 0.25; m.userData.ph = i; shafts.add(m);
  }

  // ---------------------------------------------------------- per frame
  let under = false, shoreT = 0;
  function update(dt, t, camera) {
    worldUniforms.uTime.value = t;
    sky.position.copy(camera.position);
    flakeMat.uniforms.uCam.value.copy(camera.position);
    flakeMat.uniforms.uScale.value = renderer.getPixelRatio() * (renderer.domElement.height / renderer.getPixelRatio()) / 800;
    outer.children.forEach(o => { if (o.userData.ph !== undefined) o.position.y = WATER_Y - 0.5 + Math.sin(t * 0.4 + o.userData.ph) * 0.25; });
    if (under) {
      shafts.position.set(camera.position.x, 0, camera.position.z);
      shafts.children.forEach(s => { s.quaternion.copy(camera.quaternion); s.rotation.set(0, Math.atan2(camera.position.x - (shafts.position.x + s.position.x), camera.position.z - (shafts.position.z + s.position.z)), 0.22); s.material.opacity = 0.1 + 0.08 * Math.sin(t * 0.8 + s.userData.ph * 1.7); });
    }
    shoreT += dt;
    if (world && shoreT > 1) { shoreT = 0; const sg = shoreSignature(); if (sg !== shoreSig) { shoreSig = sg; buildShore(); } }
  }
  function setUnderwater(b) {
    if (b === under) return; under = b;
    if (b) { scene.background = C.deep; scene.fog.color.copy(C.deep); scene.fog.near = 0.5; scene.fog.far = 34; }
    else { scene.background = C.fog; scene.fog.color.copy(C.fog); scene.fog.near = 60; scene.fog.far = 330; }
    sky.visible = outer.visible = !b; shafts.visible = b; flakeMat.uniforms.uUnder.value = b ? 1 : 0;
    hemi.intensity = b ? 0.9 : 1.15;
  }
  function resize(w, h) { renderer.setSize(w, h); }
  function render(camera) { renderer.render(scene, camera); }
  return { update, setUnderwater, followTarget, water, sun, hemi, sky, render, resize, get underwater() { return under; } };
}

function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
