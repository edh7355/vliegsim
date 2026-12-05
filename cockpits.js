// 3D cockpits, drawn with three.js on a see-through canvas over the Cesium world.
// Units are metres. Origin: the pilot's eye. Axes as the flight model's body: x right, y up, -z forward.
// One builder per cockpit type. Own drawing after the real aircraft: no brand names or logos.
(() => {
'use strict';
const T = THREE, V = (x, y, z) => new T.Vector3(x, y, z);
const RED = '#e8322b', AMBER = '#f2b400';

// ---------- small helpers ----------
const mats = new Map();
let grain = null; // fine noise, used as a bump map so panels look matte instead of plastic
function grainTex() {
  if (grain) return grain;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), img = g.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) { const v = 110 + Math.random() * 40; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0);
  grain = new T.CanvasTexture(c); grain.wrapS = grain.wrapT = T.RepeatWrapping; grain.repeat.set(6, 6);
  return grain;
}
let envNow = 0.5; // how strongly the soft room reflections light the cockpit: less at dusk and night
function mat(hex, rough = 0.8, metal = 0.05, bump = false) {
  const key = [hex, rough, metal, bump].join();
  if (!mats.has(key)) {
    mats.set(key, new T.MeshStandardMaterial({
      color: new T.Color(hex).convertSRGBToLinear(), roughness: rough, metalness: metal, envMapIntensity: envNow,
      ...(bump ? {bumpMap: grainTex(), bumpScale: 0.0006} : {}),
    }));
  }
  return mats.get(key);
}
function add(p, geo, m, x = 0, y = 0, z = 0) { const o = new T.Mesh(geo, m); o.position.set(x, y, z); p.add(o); return o; }
const box = (p, w, h, d, m, x, y, z) => add(p, new T.BoxGeometry(w, h, d), m, x, y, z);
const rbox = (p, w, h, d, r, m, x, y, z) => add(p, new T.RoundedBoxGeometry(w, h, d, 3, r), m, x, y, z);
const cylZ = (p, r, len, m, x, y, z) => add(p, new T.CylinderGeometry(r, r, len, 20).rotateX(Math.PI / 2), m, x, y, z); // axis along z
function beam(p, a, b, w, d, m) { // a bar from point a to point b, w by d thick
  const o = add(p, new T.BoxGeometry(w, a.distanceTo(b), d), m);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  return o;
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  if (draw) draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8;
  return t;
}
function screen(p, map, w, h, x, y, z) { // a display: lit by itself, not by the sun
  const o = add(p, new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({map, toneMapped: false}), x, y, z);
  o.userData.lit = true; return o;
}
function roundedPath(path, pts, r) { // closed polygon with rounded corners, pts as [u, v]
  const n = pts.length, P = pts.map(([u, v]) => new T.Vector2(u, v));
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n];
    const p1 = b.clone().add(a.clone().sub(b).setLength(r)), p2 = b.clone().add(c.clone().sub(b).setLength(r));
    i ? path.lineTo(p1.x, p1.y) : path.moveTo(p1.x, p1.y);
    path.quadraticCurveTo(b.x, b.y, p2.x, p2.y);
  }
  path.closePath(); return path;
}
function label(g, text, x, y, px, col, wt = 800) { g.font = `${wt} ${px}px Figtree, system-ui`; g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y); }
// printed white labels on a panel, w by h metres. items: {u, v, t, s} text or {u, v, to: [u2, v2]} line, in metres
// from the label's centre (u right, v up). Returns the mesh; its material glows when the panel lights are on.
function placard(p, w, h, items) {
  const k = 6000, t = canvasTex(Math.round(w * k), Math.round(h * k), g => {
    g.strokeStyle = '#c9cdd1'; g.lineWidth = 3; g.lineCap = 'round';
    for (const it of items) {
      const X = (it.u + w / 2) * k, Y = (h / 2 - it.v) * k;
      if (it.to) { g.beginPath(); g.moveTo(X, Y); g.lineTo((it.to[0] + w / 2) * k, (h / 2 - it.to[1]) * k); g.stroke(); }
      else label(g, it.t, X, Y, (it.s || 0.0042) * k, it.dim ? '#a9aeb3' : '#e6e8ea', 700);
    }
  });
  const m = new T.MeshStandardMaterial({map: t, transparent: true, roughness: 0.9, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0, depthWrite: false});
  const o = add(p, new T.PlaneGeometry(w, h), m); o.userData.lit = true;
  return o;
}
// an invisible box the mouse can hit: bigger than the small switch it belongs to, so it is easy to click
const hitM = new T.MeshBasicMaterial();
function hitBox(p, list, w, h, d, x, y, z, pick, tip) {
  const o = box(p, w, h, d, hitM, x, y, z); o.visible = false; o.userData = {pick, tip, lit: true}; list.push(o); return o;
}
function lampFace(text, col, on) {
  return canvasTex(256, 112, (g, w, h) => {
    g.fillStyle = on ? col : '#17191c'; g.fillRect(0, 0, w, h);
    if (on) { const gr = g.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w / 1.5); gr.addColorStop(0, 'rgba(255,255,255,.4)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
    g.strokeStyle = '#000'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
    label(g, text, w / 2, h / 2 + 3, 46, on ? (col === RED ? '#fff' : '#2a1d00') : '#41464d');
  });
}

// ---------- the layer: renderer, camera that turns with the pilot's head, sunlight ----------
class Layer {
  constructor(canvas, screens) {
    const r = this.renderer = new T.WebGLRenderer({canvas, alpha: true, antialias: true});
    r.setClearColor(0x000000, 0); r.outputEncoding = T.sRGBEncoding;
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(50, 1, 0.02, 20);
    const pm = new T.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture;
    this.hemi = new T.HemisphereLight(0xdfe8f5, 0x3a352f, 0.45); this.scene.add(this.hemi);
    const sun = this.sun = new T.DirectionalLight(0xfff3e0, 1.7);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.015;
    Object.assign(sun.shadow.camera, {left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 0.2, far: 9});
    this.scene.add(sun, sun.target);
    // the screens' pictures come from 2D canvases the page draws on; both PFDs show the same picture
    this.tex = {};
    for (const k in screens) {
      const t = this.tex[k] = new T.CanvasTexture(screens[k]);
      t.encoding = T.sRGBEncoding; t.anisotropy = r.capabilities.getMaxAnisotropy();
    }
    this.ray = new T.Raycaster(); this.cp = null;
  }
  use(type) {
    if (this.cp && this.cp.type === type) return this.cp;
    if (this.cp) this.scene.remove(this.cp.group);
    const cp = this.cp = BUILDERS[type](this.tex); cp.type = type;
    cp.group.traverse(o => { if (o.isMesh && !o.userData.lit) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(cp.group);
    return cp;
  }
  // v: head {yaw, pitch}, vfov (rad), sun and sky up in body axes, plus whatever the cockpit moves
  render(v) {
    const r = this.renderer, c = r.domElement, dpr = Math.min(devicePixelRatio, 2);
    if (r.getPixelRatio() !== dpr) r.setPixelRatio(dpr);
    if (c.width !== Math.round(c.clientWidth * dpr) || c.height !== Math.round(c.clientHeight * dpr)) r.setSize(c.clientWidth, c.clientHeight, false);
    const cam = this.camera;
    cam.aspect = c.clientWidth / Math.max(1, c.clientHeight); cam.fov = v.vfov * 180 / Math.PI; cam.updateProjectionMatrix();
    cam.quaternion.setFromEuler(new T.Euler(v.pitch, v.yaw, 0, 'YXZ'));
    this.hemi.position.copy(v.skyUp);
    this.sun.target.position.set(0.36, -0.4, -0.4);
    this.sun.position.copy(v.sun).multiplyScalar(4).add(this.sun.target.position);
    // daylight fades as the sun sets, so at dusk and night the panel lights matter
    const elev = v.sun.dot(v.skyUp), day = Math.min(1, Math.max(0, (elev + 0.08) / 0.2));
    this.sun.intensity = 1.7 * Math.min(1, Math.max(0, (elev + 0.03) / 0.1));
    this.hemi.intensity = 0.03 + 0.42 * day;
    const env = 0.06 + 0.44 * day;
    if (Math.abs(env - envNow) > 0.01) { envNow = env; for (const m of mats.values()) m.envMapIntensity = env; }
    for (const k of v.dirty) this.tex[k].needsUpdate = true;
    this.cp.update(v);
    r.render(this.scene, cam);
  }
  pick(x, y) { // the clickable part of the cockpit under the mouse: {pick: its id, tip: its name}, or null
    const c = this.renderer.domElement;
    if (!this.cp || !c.clientWidth) return null;
    this.ray.setFromCamera({x: x / c.clientWidth * 2 - 1, y: -(y / c.clientHeight) * 2 + 1}, this.camera);
    const hit = this.ray.intersectObjects(this.cp.pickable, false)[0];
    return hit ? hit.object.userData : null;
  }
}

// ---------- King Air 350-style cockpit with three glass screens (for the propeller plane) ----------
function kingAir(tex) {
  const G = new T.Group(), C = 0.36; // the pilot sits 0.36 m left of the centreline
  const panelM = mat('#2b2e33', 0.85, 0.05, true), shieldM = mat('#121315', 0.95, 0, true), wallM = mat('#77746e', 0.9, 0, true);
  const roofM = mat('#a39f98', 0.9, 0, true), trimM = mat('#4a4d51', 0.7, 0.1), bezelM = mat('#1c1f23', 0.55, 0.15);
  const keyM = mat('#3a3f46', 0.5, 0.1), knobM = mat('#24272b', 0.45, 0.3), blackM = mat('#0b0c0d', 0.6, 0.1);
  const leatherM = mat('#6e5139', 0.65, 0, true), carpetM = mat('#26272a', 1, 0, true), metalM = mat('#b9bec4', 0.3, 0.9);
  const pickable = [];

  // side walls with their windows (u = forward from the eye, v = up), the same shape on both sides
  const wall = roundedPath(new T.Shape(), [[-0.65, -1.08], [1.1, -1.08], [1.1, -0.1], [0.985, -0.1], [0.6, 0.31], [0.56, 0.37], [-0.65, 0.37]], 0.02);
  wall.holes.push(roundedPath(new T.Path(), [[0.08, -0.075], [0.875, -0.075], [0.6, 0.235], [0.08, 0.235]], 0.05));
  wall.holes.push(roundedPath(new T.Path(), [[-0.58, -0.07], [-0.02, -0.07], [-0.02, 0.22], [-0.58, 0.22]], 0.06));
  const wallG = new T.ExtrudeGeometry(wall, {depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2});
  for (const x of [-0.378, 1.068]) { const w = add(G, wallG, wallM, x, 0, 0); w.rotation.y = Math.PI / 2; }
  box(G, 1.48, 0.03, 1.25, roofM, C, 0.385, 0.03);                       // headliner
  box(G, 1.48, 0.03, 1.8, carpetM, C, -1.08, -0.1);                        // floor
  // overhead panel with a row of light switches
  rbox(G, 0.42, 0.05, 0.3, 0.01, panelM, C, 0.345, -0.41);
  for (let i = 0; i < 7; i++) { const s = cylZ(G, 0.0035, 0.025, metalM, C - 0.15 + i * 0.05, 0.318, -0.41); s.rotation.set(0.3, 0, 0); }

  // windscreen frame: header, centre post, side posts, sill
  beam(G, V(-0.35, 0.34, -0.59), V(1.07, 0.34, -0.59), 0.05, 0.06, trimM);
  beam(G, V(C, -0.1, -1.1), V(C, 0.34, -0.6), 0.045, 0.035, trimM);
  for (const x of [-0.33, 1.05]) beam(G, V(x, -0.1, -0.985), V(x, 0.31, -0.6), 0.06, 0.05, trimM);
  beam(G, V(-0.34, -0.098, -0.985), V(C, -0.098, -1.1), 0.02, 0.04, trimM);
  beam(G, V(C, -0.098, -1.1), V(1.06, -0.098, -0.985), 0.02, 0.04, trimM);

  // glareshield: a dark hood over the panel, its front edge following the windscreen
  const hood = roundedPath(new T.Shape(), [[-0.34, 0.758], [1.06, 0.758], [1.06, 0.985], [C, 1.1], [-0.34, 0.985]], 0.03);
  const hoodM = add(G, new T.ExtrudeGeometry(hood, {depth: 0.034, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3}), shieldM, 0, -0.137, 0);
  hoodM.rotation.x = -Math.PI / 2;
  // on its lip: the master warning and caution lamps in front of each pilot, the autopilot keys in the middle
  const lamps = [];
  for (const [x, kind] of [[-0.035, 'w'], [0.025, 'c'], [0.695, 'w'], [0.755, 'c']]) {
    const off = lampFace(kind === 'w' ? 'ALARM' : 'OPGELET', kind === 'w' ? RED : AMBER, false);
    const on = lampFace(kind === 'w' ? 'ALARM' : 'OPGELET', kind === 'w' ? RED : AMBER, true);
    const m = screen(G, off, 0.052, 0.023, x, -0.12, -0.7485);
    Object.assign(m.userData, {pick: kind === 'w' ? 'mw' : 'mc', tip: kind === 'w' ? 'Hoofdalarm (klik om te bevestigen)' : 'Hoofdwaarschuwing (klik om te bevestigen)', kind, on, off});
    lamps.push(m); pickable.push(m);
  }
  const apFace = canvasTex(1024, 128, (g, w, h) => {
    g.fillStyle = '#0d0e10'; g.fillRect(0, 0, w, h);
    ['HDG', 'NAV', 'APR', 'VS', 'FLC', 'ALT', '', 'YD', 'AP', '', 'UP', 'DN'].forEach((k, i) => {
      if (!k) return; const x = 18 + i * 84;
      const gr = g.createLinearGradient(0, 24, 0, 104); gr.addColorStop(0, '#454b53'); gr.addColorStop(1, '#262a2f');
      g.fillStyle = gr; g.fillRect(x, 24, 70, 80); g.fillStyle = '#0a0b0c'; g.fillRect(x, 100, 70, 5);
      label(g, k, x + 35, 62, 26, '#d5dade', 700);
    });
  });
  rbox(G, 0.34, 0.044, 0.02, 0.004, bezelM, C, -0.12, -0.757);
  screen(G, apFace, 0.33, 0.038, C, -0.12, -0.7465).userData.lit = false;

  // instrument panel and the space under it
  box(G, 1.42, 0.455, 0.05, panelM, C, -0.3725, -0.8);
  box(G, 1.42, 0.48, 0.05, panelM, C, -0.84, -0.9);
  // three displays in bezels, with softkeys under the glass and knobs at the sides
  const display = (x, y, w, h, map) => {
    const bw = w + 0.06, bh = h + 0.065;
    rbox(G, bw, bh, 0.022, 0.009, bezelM, x, y - 0.012, -0.764);
    const s = screen(G, map, w, h, x, y, -0.7525);
    for (let i = 0; i < 12; i++) rbox(G, 0.016, 0.008, 0.006, 0.002, keyM, x - w / 2 + w * (i + 0.5) / 12, y - h / 2 - 0.022, -0.751);
    for (const sx of [-1, 1]) for (const dy of [0.07, 0, -0.07]) cylZ(G, 0.0085, 0.014, knobM, x + sx * (bw / 2 - 0.015), y + dy * h / 0.19, -0.746);
    return s;
  };
  const glass = [display(0, -0.345, 0.25, 0.1875, tex.pfd), display(C, -0.335, 0.30, 0.225, tex.mfd), display(0.72, -0.345, 0.25, 0.1875, tex.pfd)];
  rbox(G, 0.112, 0.112, 0.02, 0.008, bezelM, -0.245, -0.3, -0.765);       // standby instrument, on its own battery
  screen(G, tex.stby, 0.09, 0.09, -0.245, -0.3, -0.7545);
  // annunciator panel under the middle screen, three rows, redrawn when a lamp changes
  const ann = canvasTex(600, 150), annCtx = ann.image.getContext('2d');
  rbox(G, 0.25, 0.069, 0.012, 0.004, bezelM, 0.41, -0.555, -0.77);
  screen(G, ann, 0.24, 0.06, 0.41, -0.555, -0.7635);

  // toggle switches with printed names: up is on. Every one clicks; the page decides which ones do something.
  const sws = [], placards = [];
  const toggle = (x, y, id, tip) => {
    rbox(G, 0.022, 0.03, 0.006, 0.002, blackM, x, y, -0.773);
    const pv = new T.Group(); pv.position.set(x, y, -0.77); G.add(pv);
    cylZ(pv, 0.0026, 0.02, metalM, 0, 0, 0.01);
    add(pv, new T.SphereGeometry(0.0038, 12, 8), metalM, 0, 0, 0.02);
    hitBox(G, pickable, 0.028, 0.042, 0.04, x, y, -0.76, id, tip);
    sws.push({id, pv});
  };
  // two blocks of five, left of the pilot and right of the copilot: [id, printed name, full name]
  const block = (cx, rows) => {
    const items = [];
    rows.forEach(([head, list], r) => {
      const y = -0.435 - r * 0.09;
      items.push({u: 0, v: y + 0.042 + 0.4875, t: head, s: 0.0036, dim: true});
      list.forEach(([id, name, tip], i) => {
        const x = cx - 0.06 + i * 0.03; toggle(x, y, id, tip);
        items.push({u: x - cx, v: y + 0.024 + 0.4875, t: name, s: 0.0032});
      });
    });
    return items;
  };
  const left = block(-0.265, [
    ['ELEKTRISCH', [['bat', 'BAT', 'Batterij'], ['genL', 'GEN L', 'Generator links'], ['genR', 'GEN R', 'Generator rechts'], ['avn', 'AVIONICA', 'Avionica (de schermen)'], ['panel', 'PANEEL', 'Paneelverlichting']]],
    ['BUITENLICHTEN', [['land', 'LANDING', 'Landingslichten'], ['taxi', 'TAXI', 'Taxilicht'], ['nav', 'NAV', 'Navigatielichten'], ['beacon', 'BAKEN', 'Zwaailicht (baken)'], ['strobe', 'STROBE', 'Flitslichten (strobe)']]],
  ]);
  left.push({u: -0.045, v: -0.1035, t: 'PARKEERREM', s: 0.0032});
  const right = block(0.965, [
    ['IJSBESCHERMING', [['pitotL', 'PITOT L', 'Pitotverwarming links'], ['pitotR', 'PITOT R', 'Pitotverwarming rechts'], ['ruitL', 'RUIT L', 'Ruitverwarming links'], ['ruitR', 'RUIT R', 'Ruitverwarming rechts'], ['inlaat', 'INLAAT', 'Inlaatverwarming motoren']]],
    ['CABINE', [['gordels', 'GORDELS', 'Gordelteken in de cabine'], ['cabine', 'LICHT', 'Cabineverlichting'], ['airco', 'AIRCO', 'Airco'], ['vent', 'VENT', 'Ventilator'], ['druk', 'DRUK', 'Cabinedruk']]],
  ]);
  for (const [cx, items] of [[-0.265, left], [0.965, right]]) {
    const p = placard(G, 0.165, 0.215, items); p.position.set(cx, -0.4875, -0.7745); placards.push(p.material);
  }
  // parking brake: a T-handle under the switches, pulled out when set
  const park = new T.Group(); park.position.set(-0.31, -0.572, -0.775); G.add(park);
  cylZ(park, 0.0035, 0.034, metalM, 0, 0, 0.017);
  rbox(park, 0.046, 0.011, 0.011, 0.004, mat('#7a1c17', 0.5), 0, 0, 0.036);
  hitBox(G, pickable, 0.06, 0.03, 0.06, -0.31, -0.572, -0.75, 'park', 'Parkeerrem');

  // landing gear handle with a wheel-shaped knob (lit red while the gear moves) and three green lamps above it
  rbox(G, 0.05, 0.1, 0.006, 0.002, blackM, 0.232, -0.548, -0.773);
  box(G, 0.01, 0.06, 0.002, mat('#050505', 1), 0.232, -0.553, -0.7695);
  const gearPv = new T.Group(); gearPv.position.set(0.232, -0.575, -0.77); G.add(gearPv);
  box(gearPv, 0.007, 0.007, 0.045, metalM, 0, 0, 0.022);
  const gearKnobM = new T.MeshStandardMaterial({color: '#dcdfe1', roughness: 0.45, emissive: '#ff1e10', emissiveIntensity: 0});
  add(gearPv, new T.CylinderGeometry(0.014, 0.014, 0.014, 22).rotateZ(Math.PI / 2), gearKnobM, 0, 0, 0.05);
  const gearLampM = new T.MeshBasicMaterial({color: '#0d2414', toneMapped: false});
  for (const x of [0.217, 0.232, 0.247]) { const o = rbox(G, 0.011, 0.011, 0.004, 0.0015, gearLampM, x, -0.507, -0.7695); o.userData.lit = true; }
  const gearPl = placard(G, 0.024, 0.07, [{u: 0, v: 0.024, t: 'IN', s: 0.0036}, {u: 0, v: -0.022, t: 'UIT', s: 0.0036}]);
  gearPl.position.set(0.27, -0.553, -0.7745); placards.push(gearPl.material);
  hitBox(G, pickable, 0.05, 0.11, 0.06, 0.232, -0.55, -0.75, 'gear', 'Landingsgestel');
  // circuit breakers on the right side wall
  rbox(G, 0.02, 0.2, 0.5, 0.006, panelM, 1.058, -0.32, -0.35);
  const cb = new T.InstancedMesh(new T.CylinderGeometry(0.0055, 0.0055, 0.014, 12).rotateZ(Math.PI / 2), blackM, 48);
  for (let i = 0; i < 48; i++) cb.setMatrixAt(i, new T.Matrix4().makeTranslation(1.045, -0.25 - Math.floor(i / 12) * 0.045, -0.56 + (i % 12) * 0.038));
  G.add(cb);
  // armrest on the left wall
  rbox(G, 0.09, 0.05, 0.85, 0.02, leatherM, -0.31, -0.37, 0.02);

  // yokes: a ram's horn on a column that slides in and out of the panel
  const hornG = new T.TubeGeometry(new T.CatmullRomCurve3([V(0.03, 0, 0), V(0.09, 0, 0.004), V(0.132, 0.018, 0.01), V(0.148, 0.055, 0.015), V(0.15, 0.1, 0.02)]), 28, 0.011, 10);
  const yokes = [], clocks = [];
  for (const x of [0, 0.72]) {
    const col = new T.Group(); col.position.set(x, -0.52, -0.775); G.add(col);
    cylZ(col, 0.017, 0.24, trimM, 0, 0, 0.1);
    const yk = new T.Group(); yk.position.z = 0.22; col.add(yk);
    rbox(yk, 0.12, 0.065, 0.045, 0.012, knobM, 0, 0, 0);
    for (const s of [1, -1]) {
      add(yk, hornG, knobM).scale.x = s;
      add(yk, new T.CylinderGeometry(0.0165, 0.0165, 0.065, 14), blackM, s * 0.151, 0.075, 0.018);
      add(yk, new T.CylinderGeometry(0.006, 0.006, 0.006, 12), mat('#b3261e', 0.5), s * 0.151, 0.11, 0.019);
    }
    const ck = canvasTex(160, 56); clocks.push(ck);
    screen(yk, ck, 0.052, 0.018, 0, 0.004, 0.0232);
    yokes.push({col, yk});
  }
  // pedestal between the seats with power (grey), propeller (blue) and fuel (red) levers
  const ped = new T.Group(); ped.position.set(C, -0.6, -0.76); ped.rotation.x = 0.335; G.add(ped);
  box(ped, 0.27, 0.6, 0.5, panelM, 0, -0.3, 0.25);
  for (const x of [-0.07, 0, 0.07]) box(ped, 0.008, 0.002, 0.3, blackM, x, 0.001, 0.2);
  const lever = (x, knob) => {
    const pv = new T.Group(); pv.position.set(x, -0.01, 0.22); ped.add(pv);
    box(pv, 0.008, 0.13, 0.012, metalM, 0, 0.065, 0); knob(pv); return pv;
  };
  const power = [-0.085, -0.055].map(x => lever(x, p => rbox(p, 0.028, 0.026, 0.034, 0.008, mat('#5a6168', 0.5, 0.2), 0, 0.135, 0)));
  const prop = [-0.015, 0.015].map(x => lever(x, p => rbox(p, 0.026, 0.03, 0.03, 0.01, mat('#2d66c9', 0.45, 0.1), 0, 0.135, 0)));
  const cond = [0.055, 0.085].map(x => lever(x, p => rbox(p, 0.026, 0.03, 0.03, 0.01, mat('#b8342a', 0.45, 0.1), 0, 0.135, 0)));
  prop.forEach(l => { l.rotation.x = -0.4; });
  const flapLever = lever(0.115, p => rbox(p, 0.036, 0.011, 0.022, 0.005, mat('#d6d8da', 0.5), 0, 0.135, 0));
  box(ped, 0.008, 0.002, 0.3, blackM, 0.115, 0.001, 0.2);
  hitBox(ped, pickable, 0.06, 0.17, 0.08, 0.07, 0.09, 0.22, 'cond', 'Brandstofhendels (motor)');
  hitBox(ped, pickable, 0.032, 0.17, 0.08, 0.12, 0.09, 0.22, 'flaps', 'Flaps');
  const pedPl = placard(ped, 0.26, 0.05, [
    {u: -0.07, v: 0, t: 'VERMOGEN', s: 0.0036}, {u: 0, v: 0, t: 'PROP', s: 0.0036},
    {u: 0.07, v: 0, t: 'BRANDSTOF', s: 0.0036}, {u: 0.115, v: 0.012, t: 'FLAPS', s: 0.0036}]);
  pedPl.rotation.x = -Math.PI / 2; pedPl.position.set(0, 0.0025, 0.375); placards.push(pedPl.material);
  // flap position indicator next to the handle: UP, APPROACH, DOWN
  const flapTex = canvasTex(160, 160), flapCtx = flapTex.image.getContext('2d');
  const flapDial = screen(ped, flapTex, 0.042, 0.042, 0.105, 0.003, 0.465); flapDial.rotation.x = -Math.PI / 2;
  // elevator trim wheel, half sunk into the left side of the pedestal
  const wheel = add(ped, new T.CylinderGeometry(0.08, 0.08, 0.022, 48).rotateZ(Math.PI / 2), mat('#141516', 0.7), -0.14, -0.05, 0.3);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; box(wheel, 0.024, 0.004, 0.012, mat('#2a2c2e', 0.6), 0, Math.cos(a) * 0.079, Math.sin(a) * 0.079).rotation.x = -a; }
  box(wheel, 0.023, 0.03, 0.004, mat('#e8e8e8', 0.6), 0, 0.066, 0);

  // rudder pedals in front of both seats, moving with the rudder
  const pedals = [];
  for (const x0 of [0, 0.72]) for (const s of [-1, 1]) {
    const pg = new T.Group(); pg.position.set(x0 + s * 0.105, -0.95, -0.8); G.add(pg);
    const plate = rbox(pg, 0.07, 0.12, 0.014, 0.005, knobM, 0, 0, 0); plate.rotation.x = -0.5;
    for (let i = 0; i < 4; i++) box(plate, 0.06, 0.004, 0.004, blackM, 0, -0.04 + i * 0.027, 0.008);
    beam(pg, V(0, 0.05, -0.03), V(0, 0.2, -0.09), 0.012, 0.012, trimM);
    pedals.push({pg, s});
  }
  // magnetic compass on top of the glareshield, by the centre post
  rbox(G, 0.07, 0.045, 0.05, 0.008, blackM, C, -0.068, -0.86);
  const compTex = canvasTex(256, 112), compCtx = compTex.image.getContext('2d');
  screen(G, compTex, 0.05, 0.022, C, -0.066, -0.8345).material.color.setScalar(0.85);
  // windscreen glass: barely there, with a faint reflection
  const glassM = new T.MeshStandardMaterial({color: '#c4d8e4', transparent: true, opacity: 0.06, roughness: 0.04, metalness: 0, envMapIntensity: envNow, side: T.DoubleSide, depthWrite: false});
  mats.set('windscreen', glassM);
  const pane = pts => { const g = new T.BufferGeometry().setFromPoints(pts); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); const o = add(G, g, glassM); o.userData.lit = true; };
  pane([V(-0.34, -0.098, -0.985), V(C, -0.098, -1.1), V(C, 0.34, -0.6), V(-0.35, 0.34, -0.59)]);
  pane([V(C, -0.098, -1.1), V(1.06, -0.098, -0.985), V(1.07, 0.34, -0.59), V(C, 0.34, -0.6)]);
  // warm flood light over the panel, for the panel-lights switch
  const flood = new T.PointLight(0xffd6a6, 0, 1.6, 2); flood.position.set(C, 0.22, -0.45); G.add(flood);
  // seats
  for (const x of [0, 0.72]) {
    rbox(G, 0.48, 0.11, 0.5, 0.04, leatherM, x, -0.68, 0.16);
    const back = rbox(G, 0.48, 0.66, 0.11, 0.05, leatherM, x, -0.3, 0.44); back.rotation.x = 0.16;
    rbox(G, 0.26, 0.16, 0.09, 0.04, leatherM, x, 0.1, 0.52);
  }

  let annKey = '', clockText = '', flapShown = -1, compShown = -1;
  return {
    group: G, seat: -C, pickable,
    update(v) {
      const blink = v.time % 1 < 0.6;
      for (const m of lamps) { const on = (m.userData.kind === 'w' ? v.flashW : v.flashC) && blink; const map = on ? m.userData.on : m.userData.off; if (m.material.map !== map) { m.material.map = map; m.material.needsUpdate = true; } }
      for (const {col, yk} of yokes) { col.position.z = -0.775 + v.ctlP * 0.06; yk.rotation.z = v.ctlR * 0.6; }
      power.forEach(l => { l.rotation.x = 0.45 - v.thr * 0.9; });
      cond.forEach(l => { l.rotation.x = v.engineOn ? -0.35 : 0.45; });
      flapLever.rotation.x = [-0.35, 0, 0.35][v.sw.flaps];
      for (const {pg, s} of pedals) pg.position.z = -0.8 + s * 0.035 * v.ctlY;
      // switches, handles and lamps
      for (const {id, pv} of sws) pv.rotation.x = v.sw[id] ? -0.6 : 0.6;
      park.position.z = -0.775 + (v.sw.park ? 0.04 : 0);
      gearPv.position.y = v.sw.gear ? -0.575 : -0.53;
      gearLampM.color.set(v.gearGreen ? '#46ff73' : '#0d2414');
      gearKnobM.emissiveIntensity = v.gearRed ? 1.4 : 0; gearKnobM.color.set(v.gearRed ? '#ff6a5a' : '#dcdfe1');
      for (const s of glass) s.material.color.setScalar(v.avionics ? 1 : 0); // a dead screen is black
      const lit = v.power && v.sw.panel;
      for (const m of placards) m.emissiveIntensity = lit ? 0.9 : 0;
      flood.intensity = lit ? 0.8 : 0;
      if (Math.abs(v.flap - flapShown) > 0.005) {
        flapShown = v.flap; const g = flapCtx;
        g.fillStyle = '#0b0c0d'; g.fillRect(0, 0, 160, 160);
        [['OP', 0], ['NAD', 0.5], ['LAND', 1]].forEach(([t, f]) => { const a = -2.2 + f * 2.2; label(g, t, 80 + Math.cos(a) * 52, 92 + Math.sin(a) * 52, 19, '#e6e8ea', 700); });
        const a = -2.2 + v.flap * 2.2; g.strokeStyle = '#f5f5f5'; g.lineWidth = 7; g.lineCap = 'round';
        g.beginPath(); g.moveTo(80, 92); g.lineTo(80 + Math.cos(a) * 34, 92 + Math.sin(a) * 34); g.stroke();
        flapTex.needsUpdate = true;
      }
      if (Math.abs(v.hdg - compShown) > 0.4) { // the compass card, seen through its little window
        compShown = v.hdg; const g = compCtx;
        g.fillStyle = '#101112'; g.fillRect(0, 0, 256, 112);
        g.strokeStyle = '#e8e8e8'; g.lineWidth = 3;
        for (let d = Math.ceil((v.hdg - 45) / 5) * 5; d <= v.hdg + 45; d += 5) {
          const x = 128 + (d - v.hdg) * 3, h = d % 10 ? 12 : 22;
          g.beginPath(); g.moveTo(x, 112); g.lineTo(x, 112 - h); g.stroke();
          const n = ((d % 360) + 360) % 360;
          if (n % 30 === 0) label(g, {0: 'N', 90: 'O', 180: 'Z', 270: 'W'}[n] || String(n / 10), x, 46, 34, '#f2f2f2', 700);
        }
        g.fillStyle = '#ff8a1f'; g.fillRect(126, 0, 4, 112);
        compTex.needsUpdate = true;
      }
      const key = Object.entries(v.lamps).map(([k, on]) => on ? k : '').join();
      if (key !== annKey) {
        annKey = key; const g = annCtx;
        g.fillStyle = '#0a0b0c'; g.fillRect(0, 0, 600, 150);
        [['oilL', 'L OLIEDRUK', RED], ['oilR', 'R OLIEDRUK', RED], ['stall', 'OVERTREK', RED],
         ['gear', 'LANDINGSGESTEL', RED], ['genL', 'L GENERATOR', AMBER], ['genR', 'R GENERATOR', AMBER],
         ['bat', 'BATTERIJ UIT', AMBER], ['park', 'PARKEERREM', AMBER], ['brake', 'REMMEN', AMBER]]
          .forEach(([k, t, col], i) => {
            const x = 5 + (i % 3) * 197, y = 5 + Math.floor(i / 3) * 48, on = v.lamps[k];
            g.fillStyle = on ? col : '#17191c'; g.fillRect(x, y, 193, 43);
            label(g, t, x + 96, y + 23, 20, on ? (col === RED ? '#fff' : '#2a1d00') : '#41464d');
          });
        ann.needsUpdate = true;
      }
      const t = new Date().toTimeString().slice(0, 5);
      if (t !== clockText) {
        clockText = t;
        for (const ck of clocks) { const g = ck.image.getContext('2d'); g.fillStyle = '#050505'; g.fillRect(0, 0, 160, 56); label(g, t, 80, 30, 40, '#ffb02e', 700); ck.needsUpdate = true; }
      }
    },
  };
}

const BUILDERS = {kingair: kingAir};
window.Cockpit = {create: (canvas, screens) => new Layer(canvas, screens), types: Object.keys(BUILDERS)};
})();
