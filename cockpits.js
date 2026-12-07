// 3D cockpits, drawn with three.js on a see-through canvas over the Cesium world.
// Units are metres. Origin: the pilot's eye. Axes as the flight model's body: x right, y up, -z forward.
// One builder per cockpit type. Own drawing after the real aircraft: no brand names or logos.
(() => {
'use strict';
const T = THREE, V = (x, y, z) => new T.Vector3(x, y, z);
const RED = '#e8322b', AMBER = '#f2b400';
const SUN_AT = V(0.36, -0.4, -0.4); // where the sun's shadow box is centred, unless a builder says otherwise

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
const keep = (key, m) => { m.envMapIntensity = envNow; mats.set(key, m); return m; }; // a material of its own that still dims at night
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
    sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.015;
    Object.assign(sun.shadow.camera, {left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 0.2, far: 9});
    this.scene.add(sun, sun.target);
    // the screens' pictures come from 2D canvases the page draws on; both PFDs show the same picture
    this.tex = {};
    for (const k in screens) {
      const t = this.tex[k] = new T.CanvasTexture(screens[k]);
      t.encoding = T.sRGBEncoding; t.anisotropy = r.capabilities.getMaxAnisotropy();
    }
    this.ray = new T.Raycaster(); this.cp = null; this.built = new Map();
  }
  // type: a builder name, with an optional variant after a colon, e.g. 'kingair' or 'cabin:a320'. Built once, then kept.
  use(type) {
    if (this.cp && this.cp.type === type) return this.cp;
    if (this.cp) this.scene.remove(this.cp.group);
    let cp = this.built.get(type);
    if (!cp) {
      const [b, variant] = type.split(':');
      cp = BUILDERS[b](this.tex, variant); cp.type = type; this.built.set(type, cp);
      cp.group.traverse(o => { if (o.isMesh && !o.userData.lit) { o.castShadow = true; o.receiveShadow = true; } });
    }
    this.cp = cp; this.scene.add(cp.group);
    // the sun's shadow box sits around the part of the cockpit or cabin that is in view
    const sc = this.sun.shadow.camera, s = cp.shadow || 1.7;
    if (sc.right !== s) { Object.assign(sc, {left: -s, right: s, top: s, bottom: -s}); sc.updateProjectionMatrix(); }
    return cp;
  }
  press(id) { if (this.cp && this.cp.press) this.cp.press(id); }
  // v: head {yaw, pitch}, vfov (rad), sun and sky up in body axes, plus whatever the cockpit moves
  render(v) {
    const r = this.renderer, c = r.domElement, dpr = Math.min(devicePixelRatio, 2);
    if (r.getPixelRatio() !== dpr) r.setPixelRatio(dpr);
    if (c.width !== Math.round(c.clientWidth * dpr) || c.height !== Math.round(c.clientHeight * dpr)) r.setSize(c.clientWidth, c.clientHeight, false);
    const cam = this.camera;
    cam.aspect = c.clientWidth / Math.max(1, c.clientHeight); cam.fov = v.vfov * 180 / Math.PI; cam.updateProjectionMatrix();
    cam.quaternion.setFromEuler(new T.Euler(v.pitch, v.yaw, 0, 'YXZ'));
    this.hemi.position.copy(v.skyUp);
    this.sun.target.position.copy(this.cp.sunAt || SUN_AT);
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

// ---------- passenger cabins: one builder, with each type's real cabin width and seat layout ----------
// Origin: the eye of a passenger in the left window seat. Neutral colours: no airline.
// w, ch: cabin width and height (m); eyeH: eye above the floor; layout: seats per block; pitch: row spacing;
// rows: first and last row built (0 = the passenger's); win: window width and height; bins: 0 none, 1 sides, 2 sides and middle;
// dim: electrochromic windows (787) instead of shades; mood: the colour of the cove lights.
const CABINS = {
  kingair: {w: 1.37, ch: 1.45, eyeH: 1.12, layout: [1, 1], seatW: 0.56, aisle: 0.25, pitch: 1.0, rows: [-3, 2], win: [0.32, 0.27], winPitch: 1.0, winY: -0.02, bins: 0, ife: false, leather: true},
  a220: {w: 3.28, ch: 2.13, eyeH: 1.15, layout: [2, 3], seatW: 0.47, aisle: 0.5, pitch: 0.79, rows: [-10, 8], win: [0.28, 0.42], winPitch: 0.53, winY: -0.02, bins: 1, ife: true},
  a320: {w: 3.7, ch: 2.15, eyeH: 1.15, layout: [3, 3], seatW: 0.46, aisle: 0.5, pitch: 0.79, rows: [-10, 8], win: [0.24, 0.33], winPitch: 0.53, winY: -0.02, bins: 1, ife: true},
  a350: {w: 5.61, ch: 2.45, eyeH: 1.15, layout: [3, 3, 3], seatW: 0.46, aisle: 0.5, pitch: 0.81, rows: [-10, 8], win: [0.28, 0.46], winPitch: 0.53, winY: 0, bins: 2, ife: true, mood: '#fff4e6'},
  b787: {w: 5.49, ch: 2.4, eyeH: 1.15, layout: [3, 3, 3], seatW: 0.44, aisle: 0.47, pitch: 0.81, rows: [-10, 8], win: [0.27, 0.47], winPitch: 0.53, winY: 0.02, bins: 2, ife: true, dim: true, mood: '#dde8ff'},
  a380: {w: 6.5, ch: 2.55, eyeH: 1.15, layout: [3, 4, 3], seatW: 0.47, aisle: 0.5, pitch: 0.81, rows: [-10, 8], win: [0.26, 0.38], winPitch: 0.53, winY: 0, bins: 2, ife: true, mood: '#ffe9c9'},
};
function noiseTex(base, draw, rep) { // small tiling canvas texture for fabric and carpet
  const t = canvasTex(128, 128, (g, w, h) => { g.fillStyle = base; g.fillRect(0, 0, w, h); draw(g, w, h); });
  t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep, rep); return t;
}
const fabricTex = noiseTex.bind(null, '#e4e4e4', (g, w, h) => { // woven threads with a soft fleck
  for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(255,255,255,${0.1 + Math.random() * 0.1})`; g.fillRect(0, y, w, 1); }
  for (let x = 0; x < w; x += 2) { g.fillStyle = `rgba(0,0,0,${0.06 + Math.random() * 0.06})`; g.fillRect(x, 0, 1, h); }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.25})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
});
const carpetTex = noiseTex.bind(null, '#d8d8d8', (g, w, h) => { // short pile with a small repeating dot
  for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.18})`; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
  g.fillStyle = 'rgba(255,255,255,.35)'; for (let x = 16; x < w; x += 32) for (let y = 16; y < h; y += 32) g.fillRect(x - 2, y - 2, 4, 4);
});

function cabin(tex, variant) {
  const P = CABINS[variant] || CABINS.a320, G = new T.Group(), pickable = [];
  const y0 = -P.eyeH, sw = P.seatW, hw = P.w / 2;
  // seat centres across the cabin; the passenger's own seat (the left window seat) is at x = 0
  const xs = []; let x = 0;
  P.layout.forEach((n, b) => { for (let i = 0; i < n; i++) { xs.push({x, b, last: i === n - 1}); x += sw; } x += P.aisle; });
  const cx = (x - P.aisle) / 2 - sw / 2; // the centreline
  const aisles = []; for (let b = 0; b < P.layout.length - 1; b++) { const s = xs.filter(q => q.b === b).pop(); aisles.push(s.x + sw / 2 + P.aisle / 2); }
  const rows = []; for (let r = P.rows[0]; r <= P.rows[1]; r++) rows.push(r * P.pitch);
  const zF = rows[0] - 0.7, zB = rows[rows.length - 1] + 0.75, L = zB - zF, zc = (zF + zB) / 2;

  const wallM = mat('#ebe9e4', 0.55, 0), dadoM = mat('#d3cfc8', 0.75, 0, true), binM = mat('#f0efeb', 0.42, 0);
  const seamM = mat('#9f9c96', 0.6), ceilM = mat('#f3f2ef', 0.7), psuM = mat('#dddbd6', 0.5), darkM = mat('#2a2b2d', 0.5);
  const fabric = (key, hex, rough) => { const t = fabricTex(3); return keep(key, new T.MeshStandardMaterial({color: new T.Color(hex).convertSRGBToLinear(), map: t, bumpMap: t, bumpScale: 0.08, roughness: rough})); };
  const seatM = P.leather ? mat('#7d5c40', 0.6, 0, true) : fabric('cab-seat', '#2c3a56', 0.95);
  const headM = P.leather ? mat('#6f5139', 0.6, 0, true) : fabric('cab-head', '#e6e3dc', 0.95);
  const curtainM = fabric('cab-curtain', '#33405e', 0.95);
  const shellM = mat('#9ba1a8', 0.4, 0.05), trayM = mat('#c4c8cc', 0.45), armM = mat('#6d7279', 0.5, 0.1), legM = mat('#8f959c', 0.35, 0.7);
  const carpetM = keep('cab-carpet', new T.MeshStandardMaterial({color: new T.Color('#3b404c').convertSRGBToLinear(), map: carpetTex(10), roughness: 1}));

  box(G, P.w + 0.1, 0.02, L, carpetM, cx, y0 - 0.01, zc);
  // ---- one side wall (left), later mirrored for the right: x here is measured from the centreline ----
  const side = new T.Group(); side.position.x = cx; G.add(side);
  const th = 0.12, dadoH = P.bins ? 0.6 : 0.45, panelH = P.bins ? 1.0 : 0.75; // the window panel leans in at the top
  box(side, 0.04, dadoH, L, dadoM, -hw - 0.02, y0 + dadoH / 2, zc);
  const pg = new T.Group(); pg.position.set(-hw, y0 + dadoH, 0); pg.rotation.z = -th; side.add(pg);
  const pl = new T.Group(); pl.rotation.y = -Math.PI / 2; pg.add(pl); // in here: u = z, v = up the panel, depth = outwards
  const [ww, wh] = P.win, wv = (P.winY - y0 - dadoH) / Math.cos(th), rr = Math.min(ww, wh) * 0.45;
  const wins = [];
  for (let k = Math.ceil((zF + 0.5 + 0.28) / P.winPitch); -0.28 + k * P.winPitch < zB - 0.5; k++) wins.push(-0.28 + k * P.winPitch);
  const winPath = (p, u, v, w, h, r) => roundedPath(p, [[u - w / 2, v - h / 2], [u + w / 2, v - h / 2], [u + w / 2, v + h / 2], [u - w / 2, v + h / 2]], r);
  const panel = new T.Shape([new T.Vector2(zF, 0), new T.Vector2(zB, 0), new T.Vector2(zB, panelH), new T.Vector2(zF, panelH)]);
  for (const u of wins) panel.holes.push(winPath(new T.Path(), u, wv, ww, wh, rr));
  add(pl, new T.ExtrudeGeometry(panel, {depth: 0.1, bevelEnabled: false, curveSegments: 8}), wallM); // deep window wells
  // a raised frame around each window, and the window shades: most open, some half or fully down
  const ring = winPath(new T.Shape(), 0, 0, ww + 0.08, wh + 0.08, rr + 0.04); ring.holes.push(winPath(new T.Path(), 0, 0, ww, wh, rr));
  const rings = new T.InstancedMesh(new T.ExtrudeGeometry(ring, {depth: 0.012, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2, curveSegments: 8}), mat('#f5f4f1', 0.35), wins.length);
  wins.forEach((u, i) => rings.setMatrixAt(i, new T.Matrix4().makeTranslation(u, wv, -0.02)));
  pl.add(rings);
  const seams = wins.filter((u, i) => i % 2).map(u => u + P.winPitch / 2); // the lining is made of panels, two windows each
  const seamI = new T.InstancedMesh(new T.BoxGeometry(0.005, panelH, 0.004), seamM, seams.length);
  seams.forEach((u, i) => seamI.setMatrixAt(i, new T.Matrix4().makeTranslation(u, panelH / 2, -0.001))); pl.add(seamI);
  const own = [wins.findIndex(u => Math.abs(u + 0.28) < 0.01), wins.findIndex(u => Math.abs(u + 0.28 - P.winPitch) < 0.01)].filter(i => i >= 0);
  const shadeF = wins.map((u, i) => own.includes(i) ? 0 : [0, 0, 0.4, 0, 1, 0, 0, 0.7, 0, 0.2, 0, 0][i % 12]), shadeT = shadeF.slice();
  let placeShade;
  if (P.dim) { // 787: no shade; the glass itself darkens to blue in five steps, with two buttons under each window
    const tint = o => new T.MeshBasicMaterial({color: '#0f2a55', transparent: true, opacity: o, depthWrite: false});
    const steps = [0, 0.35, 0.6, 0.82, 0.96].map(tint), panes = [];
    const paneG = new T.PlaneGeometry(ww * 0.98, wh * 0.98).rotateY(Math.PI);
    wins.forEach((u, i) => { const m = add(pl, paneG, own.includes(i) ? tint(0) : steps[0], u, wv, 0.06); m.userData.lit = true; panes.push(m); });
    const btnI = new T.InstancedMesh(new T.BoxGeometry(0.016, 0.03, 0.006), darkM, wins.length * 2);
    wins.forEach((u, i) => [-1, 1].forEach(k => btnI.setMatrixAt(i * 2 + (k > 0), new T.Matrix4().makeTranslation(u + k * 0.012, wv - wh / 2 - 0.07, -0.003)))); pl.add(btnI);
    placeShade = i => { const f = shadeF[i]; if (own.includes(i)) { panes[i].material.opacity = 0.96 * f; panes[i].visible = f > 0.01; } else { panes[i].material = steps[Math.round(f * 4)]; panes[i].visible = f > 0.01; } };
    for (const i of own) hitBox(pl, pickable, ww + 0.08, wh + 0.2, 0.08, wins[i], wv - 0.05, -0.02, 'shade:' + i, 'Raam dimmen (klik: een stap donkerder)');
  } else {
    const shadeG = new T.PlaneGeometry(ww * 0.98, 1).translate(0, -0.5, 0).rotateY(Math.PI); // hangs from its top edge, faces the cabin
    const shades = new T.InstancedMesh(shadeG, mat('#e9e8e3', 0.6), wins.length); pl.add(shades);
    placeShade = i => { shades.setMatrixAt(i, new T.Matrix4().compose(V(wins[i], wv + wh / 2, 0.06), new T.Quaternion(), V(1, Math.max(0.001, shadeF[i] * wh), 1))); shades.instanceMatrix.needsUpdate = true; };
    for (const i of own) hitBox(pl, pickable, ww + 0.08, wh + 0.08, 0.08, wins[i], wv, -0.02, 'shade:' + i, 'Raamluik (klik: open of dicht)');
  }
  wins.forEach((u, i) => placeShade(i));

  // overhead bins with their door seams, the service panel under them, and the ceiling
  const coveM = new T.MeshBasicMaterial({color: '#fff1d8', toneMapped: false}), signs = [], reading = [];
  let ownLamp = null;
  const ceilY = y0 + P.ch;
  if (P.bins) {
    const yb = y0 + dadoH + panelH * Math.cos(th) + 0.04, xt = -hw + panelH * Math.sin(th), bd = 0.56;
    rbox(side, bd, 0.42, L, 0.04, binM, xt + bd / 2 - 0.01, yb + 0.21, zc);
    for (let z = zF + 0.8; z < zB; z += 1.6) {
      box(side, 0.004, 0.38, 0.006, seamM, xt + bd - 0.008, yb + 0.21, z);
      box(side, 0.008, 0.025, 0.1, darkM, xt + bd - 0.008, yb + 0.37, z + 0.8);
    }
    box(side, bd - 0.04, 0.014, L, psuM, xt + bd / 2, yb - 0.006, zc);
    box(side, 0.09, 0.06, L, wallM, xt + 0.025, yb - 0.03, zc);                            // closes the gap between the window panel and the bin
    box(side, 0.014, 0.012, L, coveM, xt + 0.078, yb - 0.012, zc).userData.lit = true;     // wash light over the windows
    box(side, 0.02, 0.012, L, coveM, xt + bd - 0.04, yb + 0.43, zc).userData.lit = true;   // cove light on top of the bins
    beam(side, V(xt + bd - 0.02, yb + 0.42, zc), V(-hw + bd + 0.3, ceilY, zc), 0.025, L, ceilM);
    // reading lights and the seatbelt sign, one set per row of the left block
    const left = xs.filter(q => q.b === 0);
    for (const z of rows) {
      for (const q of left) reading.push(V(q.x - cx, yb - 0.014, z - 0.4));
      signs.push(V(left[Math.floor(left.length / 2)].x - cx, yb - 0.014, z - 0.6));
    }
  } else { // small cabin: the wall curves straight into the ceiling
    const yt = y0 + dadoH + panelH * Math.cos(th), xt = -hw + panelH * Math.sin(th);
    beam(side, V(xt, yt, zc), V(-hw + 0.32, ceilY, zc), 0.03, L, wallM);
    box(side, 0.014, 0.012, L, coveM, -hw + 0.32, ceilY - 0.02, zc).userData.lit = true;
    for (const z of rows) reading.push(V(-hw + 0.3, ceilY - 0.03, z - 0.2));
  }
  const ceilW = P.bins ? P.w - 2 * (P.bins ? 0.86 : 0.3) : P.w - 0.6;
  box(G, ceilW, 0.03, L, ceilM, cx, ceilY, zc);
  // middle bins on wide bodies, over the middle block of seats
  if (P.bins === 2) {
    const mid = xs.filter(q => q.b === 1), x0 = mid[0].x - sw / 2 + 0.05, x1 = mid[mid.length - 1].x + sw / 2 - 0.05;
    const yb = y0 + 1.72;
    rbox(G, x1 - x0, 0.46, L, 0.04, binM, (x0 + x1) / 2, yb + 0.23, zc);
    box(G, x1 - x0 - 0.04, 0.014, L, psuM, (x0 + x1) / 2, yb - 0.006, zc);
    for (const s of [-1, 1]) for (let z = zF + 0.8; z < zB; z += 1.6) box(G, 0.004, 0.4, 0.006, seamM, (x0 + x1) / 2 + s * (x1 - x0) / 2, yb + 0.23, z);
    box(G, x1 - x0 - 0.3, 0.01, L, coveM, (x0 + x1) / 2, yb + 0.47, zc).userData.lit = true;
  }
  // the right wall is the left one mirrored
  const sideR = side.clone(); sideR.scale.x = -1; G.add(sideR);

  // reading lights (the passenger's own can be switched) and seatbelt signs
  const lampG = new T.CylinderGeometry(0.022, 0.022, 0.006, 16);
  const lamps = new T.InstancedMesh(lampG, mat('#bdbbb6', 0.3, 0.3), reading.length);
  reading.forEach((p, i) => lamps.setMatrixAt(i, new T.Matrix4().makeTranslation(p.x, p.y, p.z))); side.add(lamps); sideR.add(lamps.clone());
  const mine = reading.findIndex(p => Math.abs(p.x - (0 - cx)) < 0.01 && Math.abs(p.z + 0.4) < 0.01 || (!P.bins && Math.abs(p.z + 0.2) < 0.01));
  const lampOnM = new T.MeshBasicMaterial({color: '#fff3dc', toneMapped: false});
  if (mine >= 0) {
    const p = reading[mine]; ownLamp = add(side, lampG, lampOnM, p.x, p.y - 0.001, p.z); ownLamp.visible = false;
    hitBox(side, pickable, 0.08, 0.05, 0.08, p.x, p.y, p.z, 'read', 'Leeslampje');
  }
  const spot = new T.SpotLight(0xfff0d6, 0, 2.2, 0.45, 0.6, 2);
  if (mine >= 0) { const p = reading[mine]; spot.position.set(p.x + cx, p.y - 0.02, p.z); spot.target.position.set(0, y0 + 0.5, -0.25); G.add(spot, spot.target); }
  const signTex = canvasTex(128, 64, (g, w, h) => { // fasten seatbelt sign: a buckled belt
    g.fillStyle = '#1b1c1e'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#f4f1e8'; g.lineWidth = 7; g.lineCap = 'round';
    g.beginPath(); g.moveTo(24, 22); g.quadraticCurveTo(40, 46, 56, 34); g.moveTo(104, 22); g.quadraticCurveTo(88, 46, 72, 34); g.stroke();
    g.strokeRect(54, 26, 20, 16);
  });
  const signM = new T.MeshStandardMaterial({map: signTex, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0, roughness: 0.5});
  if (signs.length) {
    const sg = new T.PlaneGeometry(0.11, 0.055).rotateX(Math.PI / 2);
    const si = new T.InstancedMesh(sg, signM, signs.length); signs.forEach((p, i) => si.setMatrixAt(i, new T.Matrix4().makeTranslation(p.x, p.y - 0.001, p.z)));
    side.add(si); sideR.add(si.clone()); // shortcut: the clone in the mirrored side shares the material, so both light together
  }

  // ---- seats, all instanced: shaped cushion and backrest, headrest with wings and a cover, the hard back with pocket, tray and screen ----
  const seats = []; for (const z of rows) for (const q of xs) seats.push({x: q.x, z, last: q.last});
  const inst = (geo, m, list, fn) => { const im = new T.InstancedMesh(geo, m, list.length); list.forEach((p, i) => im.setMatrixAt(i, fn(p))); G.add(im); return im; };
  const tilt = new T.Matrix4().makeRotationX(0.15), tmpM = new T.Matrix4();
  const at = (dx, dy, dz) => p => new T.Matrix4().makeTranslation(p.x + dx, y0 + dy, p.z + dz);
  const back = (dx, dy, dz, ry = 0) => p => new T.Matrix4().makeTranslation(p.x, y0 + 0.78, p.z + 0.16).multiply(tilt).multiply(tmpM.makeTranslation(dx, dy, dz)).multiply(new T.Matrix4().makeRotationY(ry));
  const rb = (w, h, d, r) => new T.RoundedBoxGeometry(w, h, d, 3, r);
  const across = (sh, w, bev) => new T.ExtrudeGeometry(sh, {depth: w - 2 * bev, bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: 3, curveSegments: 10})
    .rotateY(-Math.PI / 2).translate((w - 2 * bev) / 2, 0, 0); // a side profile (x = rearwards, y = up) made as wide as the seat
  const shape = (start, f) => { const p = new T.Shape(); p.moveTo(...start); f(p); p.closePath(); return p; };
  const cushion = shape([-0.32, 0.33], p => { p.lineTo(0.09, 0.33); p.lineTo(0.11, 0.41); p.quadraticCurveTo(-0.1, 0.43, -0.29, 0.425); p.quadraticCurveTo(-0.345, 0.42, -0.33, 0.36); });
  const backrest = shape([0.03, -0.29], p => { p.lineTo(-0.03, -0.29); p.quadraticCurveTo(-0.085, -0.16, -0.048, -0.04); p.quadraticCurveTo(-0.028, 0.12, -0.042, 0.29); p.quadraticCurveTo(0, 0.325, 0.035, 0.3); });
  const shell = shape([0.042, -0.33], p => { p.quadraticCurveTo(0.085, -0.05, 0.062, 0.32); p.lineTo(0.048, 0.325); p.quadraticCurveTo(0.068, -0.05, 0.028, -0.33); });
  inst(across(cushion, sw - 0.07, 0.018), seatM, seats, at(0, 0, 0));
  inst(across(backrest, sw - 0.06, 0.02), seatM, seats, back(0, 0, 0));
  inst(rb(sw - 0.13, 0.2, 0.09, 0.04), headM, seats, back(0, 0.215, -0.02));                   // headrest under its cloth cover
  inst(rb(0.06, 0.17, 0.08, 0.03), seatM, seats, back(-(sw / 2 - 0.07), 0.215, -0.035, -0.35));  // and its wings
  inst(rb(0.06, 0.17, 0.08, 0.03), seatM, seats, back(sw / 2 - 0.07, 0.215, -0.035, 0.35));
  inst(across(shell, sw - 0.03, 0.006), P.leather ? seatM : shellM, seats, back(0, 0, 0));       // leather all round in a business plane
  if (!P.leather) {
    inst(rb(sw - 0.14, 0.26, 0.014, 0.005), trayM, seats, back(0, -0.07, 0.08));
    inst(new T.BoxGeometry(0.045, 0.012, 0.012), darkM, seats, back(0, 0.07, 0.083));          // the tray's latch
    inst(rb(sw - 0.12, 0.1, 0.014, 0.006), fabric('cab-pocket', '#25282d', 1), seats, back(0, -0.255, 0.068)); // the seat pocket
  }
  if (P.ife) {
    const ife = canvasTex(512, 320);
    seats.ife = ife;
    inst(new T.PlaneGeometry(0.19, 0.12), new T.MeshBasicMaterial({map: ife, toneMapped: false}), seats, back(0, 0.17, 0.0835)).userData.lit = true; // just in front of its bezel
    inst(rb(0.21, 0.14, 0.008, 0.003), darkM, seats, back(0, 0.17, 0.078));
  }
  const arms = []; for (const s of seats) { arms.push({x: s.x - sw / 2, z: s.z}); if (s.last) arms.push({x: s.x + sw / 2, z: s.z}); }
  inst(rb(0.05, 0.05, 0.44, 0.02), armM, arms, at(0, 0.64, -0.08));
  inst(new T.BoxGeometry(0.03, 0.2, 0.04), armM, arms, at(0, 0.52, -0.24));                     // the arm's front support
  inst(new T.BoxGeometry(sw - 0.1, 0.035, 0.035), legM, seats, at(0, 0.2, -0.26));
  inst(new T.BoxGeometry(sw - 0.1, 0.035, 0.035), legM, seats, at(0, 0.2, 0.1));
  inst(new T.BoxGeometry(0.03, 0.34, 0.03), legM, seats, at(-sw / 2 + 0.07, 0.17, -0.26));
  inst(new T.BoxGeometry(0.03, 0.34, 0.03), legM, seats, at(sw / 2 - 0.07, 0.17, -0.26));
  P.layout.forEach((n, bi) => { // the floor tracks the seats are bolted to
    const blk = xs.filter(q => q.b === bi);
    for (const x of [blk[0].x - sw / 2 + 0.07, blk[blk.length - 1].x + sw / 2 - 0.07]) box(G, 0.03, 0.01, L, legM, x, y0 + 0.005, zc);
  });
  const shadowTex = canvasTex(64, 64, (g, w, h) => { // soft dark patch: the floor under a seat gets little light
    const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  inst(new T.PlaneGeometry(sw * 1.1, 0.75).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({map: shadowTex, transparent: true, depthWrite: false}), seats, at(0, 0.004, -0.08)).userData.lit = true;
  for (const ax of (aisles.length ? aisles : [cx])) // the emergency path lights along each aisle
    for (const s of [-1, 1]) box(G, 0.012, 0.004, L, coveM, ax + s * (P.aisle / 2 - 0.03), y0 + 0.003, zc).userData.lit = true;

  // front and back walls, with a curtain in each aisle and an exit sign over the front
  const exitTex = canvasTex(256, 96, (g, w, h) => { g.fillStyle = '#0f7a3c'; g.fillRect(0, 0, w, h); label(g, 'UITGANG', w / 2, h / 2 + 2, 46, '#f4fff6', 800); });
  for (const [z, s] of [[zF, 1], [zB, -1]]) {
    box(G, P.w, P.ch, 0.06, wallM, cx, y0 + P.ch / 2, z);
    for (const ax of (aisles.length ? aisles : [cx])) {
      const c = box(G, Math.max(0.3, P.aisle - 0.06), P.ch - 0.35, 0.03, curtainM, ax, y0 + (P.ch - 0.35) / 2, z + s * 0.05);
      if (s === 1) { screen(G, exitTex, 0.24, 0.09, ax, y0 + P.ch - 0.17, z + 0.035); }
      c.userData.curtain = true;
    }
  }
  // warm ceiling lights, for the cabin-lights switch in the cockpit
  const lights = [-1.6, 1.4].map(z => { const l = new T.PointLight(0xffe9cc, 0, 5, 2); l.position.set(cx, ceilY - 0.15, z); G.add(l); return l; });

  // ---- the seatback screens: flight information, as on a real flight ----
  function drawIfe(v) {
    const g = seats.ife.image.getContext('2d'), W = 512, H = 320, nl = n => Math.round(n).toLocaleString('nl-BE');
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#0c2140'); gr.addColorStop(1, '#16406f');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // map: north up, the plane in the middle, the nearest airport as a dot
    const mx = 140, my = 168, R = 112;
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 2;
    for (const r of [R / 2, R]) { g.beginPath(); g.arc(mx, my, r, 0, 7); g.stroke(); }
    if (v.near) {
      const k = Math.min(1, v.near.dist / 40) * R, a = v.near.brg / 57.2958;
      const ax = mx + Math.sin(a) * k, ay = my - Math.cos(a) * k;
      g.setLineDash([6, 6]); g.beginPath(); g.moveTo(mx, my); g.lineTo(ax, ay); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#ffd25a'; g.beginPath(); g.arc(ax, ay, 7, 0, 7); g.fill();
    }
    g.save(); g.translate(mx, my); g.rotate(v.hdg / 57.2958); g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(0, -18); g.lineTo(4, -4); g.lineTo(18, 4); g.lineTo(18, 8); g.lineTo(4, 4); g.lineTo(3, 14); g.lineTo(8, 18); g.lineTo(-8, 18); g.lineTo(-3, 14); g.lineTo(-4, 4); g.lineTo(-18, 8); g.lineTo(-18, 4); g.lineTo(-4, -4); g.closePath(); g.fill();
    g.restore();
    g.font = '600 22px Figtree, system-ui'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgba(255,255,255,.65)'; g.fillText('VLUCHTINFORMATIE', 24, 40);
    const m = Math.max(0, v.ft * 0.3048), rows2 = [['Hoogte', nl(Math.round(m / 10) * 10) + ' m'],
      ['Snelheid', nl(Math.round(v.gs * 1.852 / 5) * 5) + ' km/u'], ['Buiten', Math.round(8 - 6.5 * m / 1000) + ' °C'],
      ['Naar', v.near ? v.near.a.name : '–'], ['Afstand', v.near ? nl(v.near.dist * 1.852) + ' km' : '–']];
    rows2.forEach(([k, val], i) => {
      const y = 92 + i * 48;
      g.fillStyle = 'rgba(255,255,255,.6)'; g.font = '500 18px Figtree, system-ui'; g.fillText(k, 286, y);
      g.fillStyle = '#ffffff'; g.font = '700 ' + (val.length > 14 ? 19 : 26) + 'px Figtree, system-ui'; g.fillText(val, 286, y + 26);
    });
    seats.ife.needsUpdate = true;
  }

  let last = 0, readOn = false;
  return {
    group: G, seat: -cx, pickable, sunAt: V(cx * 0.6, y0 + 0.7, -0.3), shadow: 3.4,
    press(id) {
      if (id === 'read') readOn = !readOn;
      else if (id.startsWith('shade:')) { const i = +id.slice(6); shadeT[i] = P.dim ? (Math.round(shadeT[i] * 4) + 1) % 5 / 4 : shadeT[i] > 0.5 ? 0 : 1; }
    },
    update(v) {
      const dt = Math.min(0.1, v.time - last); last = v.time;
      const rate = P.dim ? 0.25 : 1.4; // the 787's glass takes a few seconds per step
      for (const i of own) if (shadeF[i] !== shadeT[i]) { shadeF[i] += Math.max(-dt * rate, Math.min(dt * rate, shadeT[i] - shadeF[i])); placeShade(i); }
      const on = v.power && v.sw.cabine;
      coveM.color.set(on ? P.mood || '#fff1d8' : '#3e3d3b');
      for (const l of lights) l.intensity = on ? 0.55 : 0;
      signM.emissiveIntensity = v.power && v.sw.gordels ? 1.1 : 0;
      if (ownLamp) ownLamp.visible = readOn && v.power;
      spot.intensity = readOn && v.power ? 1.6 : 0;
      if (seats.ife && v.ife) drawIfe(v);
    },
  };
}

// ---------- Airbus cockpits: one builder, each type with its own screens, colours and levers ----------
// Origin: the captain's eye (left seat), x right, y up, -z forward. C = how far the centreline is to the right.
// screens: [kind, x, y, w, h] on the main panel; kinds: pfd, nd, ewd, sd, ois. eng: thrust levers. mcdu: pedestal keypads.
const AIRBUS = {
  a220: {C: 0.58, panel: '#33373c', eng: 2, mcdu: 2, name: 'A220', screens: [['pfd', -0.08, -0.37, 0.3, 0.21], ['nd', 0.25, -0.37, 0.3, 0.21], ['ewd', 0.58, -0.37, 0.3, 0.21], ['nd', 0.91, -0.37, 0.3, 0.21], ['pfd', 1.24, -0.37, 0.3, 0.21]]},
  a320: {C: 0.53, panel: '#5d6a76', eng: 2, mcdu: 2, name: 'A320', screens: [['pfd', -0.1, -0.37, 0.19, 0.19], ['nd', 0.13, -0.37, 0.19, 0.19], ['ewd', 0.53, -0.33, 0.19, 0.19], ['sd', 0.53, -0.555, 0.19, 0.19], ['nd', 0.93, -0.37, 0.19, 0.19], ['pfd', 1.16, -0.37, 0.19, 0.19]]},
  a350: {C: 0.62, panel: '#3d4650', eng: 2, mcdu: 0, du: 1, name: 'A350', screens: [['pfd', -0.1, -0.37, 0.31, 0.233], ['nd', 0.26, -0.37, 0.31, 0.233], ['ewd', 0.62, -0.37, 0.31, 0.233], ['nd', 0.98, -0.37, 0.31, 0.233], ['pfd', 1.34, -0.37, 0.31, 0.233], ['sd', 0.62, -0.6, 0.31, 0.233]]},
  a380: {C: 0.62, panel: '#55606b', eng: 4, mcdu: 0, du: 1, fuel: 182400, zfw: 361000, name: 'A380', screens: [['pfd', -0.1, -0.34, 0.16, 0.21], ['nd', 0.12, -0.34, 0.16, 0.21], ['ewd', 0.62, -0.34, 0.16, 0.21], ['nd', 1.12, -0.34, 0.16, 0.21], ['pfd', 1.34, -0.34, 0.16, 0.21], ['mfd', 0.36, -0.575, 0.16, 0.21], ['sd', 0.62, -0.575, 0.16, 0.21], ['mfd', 0.88, -0.575, 0.16, 0.21]]},
};
// ---------- Airbus display units (A350 style), drawn from the flight data the page passes in (v.fd) ----------
// Colours after the real Airbus screens: green = actual values, cyan = selected or units, white = scales, amber = caution
const DU = {g: '#3cf06e', c: '#3fe8ff', a: '#ffa31a', m: '#ff4cf2', y: '#ffe933', w: '#f4f6f8', tape: '#4c5259', line: '#8a9096'};
const RAD = Math.PI / 180;
function duT(g, s, x, y, px, col, al = 'center', wt = 600) {
  g.font = `${wt} ${px}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`; g.fillStyle = col; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(s, x, y);
}
function duL(g, pts, col, w = 2) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); }
const duClear = c => { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); const k = c.width / (c.width > c.height ? 1024 : 768); g.setTransform(k, 0, 0, k, 0, 0); g.lineCap = 'butt'; g.lineJoin = 'miter'; return g; };
const isaT = ft => Math.max(-56.5, 15 - 1.98 * ft / 1000);
const mach = (kn, ft) => kn / (661.5 * Math.sqrt((isaT(ft) + 273.15) / 288.15));
const psi = ft => 14.696 * Math.pow(Math.max(0.1, 1 - 6.8756e-6 * ft), 5.2559);
const n1pct = v => v.engineOn ? 19 + Math.max(0, (v.n1 - 0.62) / 0.39) * 80 : Math.max(0, v.n1 / 0.62) * 19; // turbofan: idle ~19%

// PFD in the upper part of the outer screens, the onboard information system (OIS) below it, as on the A350
function duPFD(c, d, v) {
  const g = duClear(c), cx = 450, cy = 290, ppd = 7.5;
  // flight mode annunciator: five columns
  for (const x of [200, 380, 560, 740]) duL(g, [[x, 8], [x, 66]], DU.line, 2);
  const air = d.ft > 30;
  [[v.engineOn ? 'SPEED' : '', DU.g, 100], [air ? (Math.abs(d.vs) > 300 ? 'V/S' : 'ALT') : '', DU.g, 290], [air ? 'HDG' : 'RWY', DU.g, 470], ['1FD2', DU.w, 880]]
    .forEach(([t, col, x]) => t && duT(g, t, x, 24, 26, col));
  if (v.engineOn) duT(g, 'A/THR', 880, 52, 24, DU.w);
  // attitude: sky and ground in a box with curved top and bottom
  g.save(); g.beginPath();
  g.moveTo(cx - 165, cy - 150); g.quadraticCurveTo(cx, cy - 215, cx + 165, cy - 150); g.lineTo(cx + 165, cy + 150); g.quadraticCurveTo(cx, cy + 215, cx - 165, cy + 150); g.closePath(); g.clip();
  g.translate(cx, cy); g.rotate(d.bank); g.translate(0, d.pitch * ppd);
  g.fillStyle = '#2c93f0'; g.fillRect(-500, -2000, 1000, 2000); g.fillStyle = '#7b4518'; g.fillRect(-500, 0, 1000, 2000);
  duL(g, [[-500, 0], [500, 0]], DU.w, 3);
  for (let p = -30; p <= 30; p += 2.5) {
    if (!p) continue; const y = -p * ppd, hw = p % 10 === 0 ? 55 : p % 5 === 0 ? 30 : 12;
    duL(g, [[-hw, y], [hw, y]], DU.w, 2.5);
    if (p % 10 === 0) { duT(g, String(Math.abs(p)), -hw - 22, y, 22, DU.w); duT(g, String(Math.abs(p)), hw + 22, y, 22, DU.w); }
  }
  g.restore();
  // roll scale turns with the horizon; the yellow index and the sideslip trapezoid stay at the top
  g.save(); g.translate(cx, cy); g.rotate(d.bank);
  for (const a of [-45, -30, -20, -10, 10, 20, 30, 45]) { g.save(); g.rotate(a * RAD); duL(g, [[0, -205], [0, Math.abs(a) % 30 === 0 || Math.abs(a) === 45 ? -228 : -218]], DU.w, 3); g.restore(); }
  g.fillStyle = DU.w; g.beginPath(); g.moveTo(0, -207); g.lineTo(-10, -226); g.lineTo(10, -226); g.fill();
  g.restore();
  g.fillStyle = DU.y; g.beginPath(); g.moveTo(cx, cy - 203); g.lineTo(cx - 11, cy - 186); g.lineTo(cx + 11, cy - 186); g.fill();
  const sl = Math.max(-1, Math.min(1, d.slip || 0)) * 22; g.fillRect(cx - 13 + sl, cy - 183, 26, 6);
  // the aircraft symbol: yellow with a black edge
  const sym = (x, y, w, h) => { g.fillStyle = '#000'; g.fillRect(x - 3, y - 3, w + 6, h + 6); g.fillStyle = DU.y; g.fillRect(x, y, w, h); };
  sym(cx - 150, cy - 4, 80, 8); sym(cx - 78, cy - 4, 8, 26); sym(cx + 70, cy - 4, 80, 8); sym(cx + 70, cy - 4, 8, 26); sym(cx - 6, cy - 6, 12, 12);
  // speed tape
  const sx = 40, sw = 110, ppk = 4.6, kn = Math.max(30, d.kn);
  g.save(); g.beginPath(); g.rect(sx, cy - 200, sw, 400); g.clip(); g.fillStyle = DU.tape; g.fillRect(sx, cy - 200, sw, 400);
  for (let s = Math.floor((kn - 50) / 10) * 10; s <= kn + 50; s += 10) {
    if (s < 30) continue; const y = cy - (s - kn) * ppk;
    duL(g, [[sx + sw - 18, y], [sx + sw, y]], DU.w, 2.5);
    if (s % 20 === 0) duT(g, String(s).padStart(3, '0'), sx + sw - 30, y, 26, DU.w, 'right');
  }
  if (kn + 45 > 340) { const y = cy - (340 - kn) * ppk; for (let k = 0; y - k * 16 > cy - 210; k++) { g.fillStyle = k % 2 ? '#000' : '#e2332b'; g.fillRect(sx + sw - 10, y - (k + 1) * 16, 10, 16); } }
  g.restore();
  duL(g, [[sx - 6, cy], [sx + sw + 14, cy]], DU.y, 4);
  g.fillStyle = DU.y; g.beginPath(); g.moveTo(sx + sw + 2, cy); g.lineTo(sx + sw + 18, cy - 10); g.lineTo(sx + sw + 18, cy + 10); g.fill();
  const M = mach(d.kn, d.ft); if (M > 0.5) duT(g, '.' + String(Math.round(M * 100)).padStart(2, '0'), sx + 30, cy + 228, 26, DU.g);
  // altitude tape with the readout window, and the vertical speed scale beside it
  const ax = 690, aw = 92, ppf = 0.34, ft = d.ft;
  g.save(); g.beginPath(); g.rect(ax, cy - 200, aw, 400); g.clip(); g.fillStyle = DU.tape; g.fillRect(ax, cy - 200, aw, 400);
  for (let a = Math.floor((ft - 700) / 100) * 100; a <= ft + 700; a += 100) {
    const y = cy - (a - ft) * ppf; duL(g, [[ax, y], [ax + 14, y]], DU.w, 2.5);
    if (a % 500 === 0) duT(g, String(Math.round(a / 100)).padStart(3, '0'), ax + 22, y, 24, DU.w, 'left');
  }
  g.restore();
  g.fillStyle = '#000'; g.fillRect(ax + 8, cy - 28, 112, 56); g.strokeStyle = DU.y; g.lineWidth = 3; g.strokeRect(ax + 8, cy - 28, 112, 56);
  const a100 = Math.floor(Math.max(0, ft) / 100), a20 = Math.floor((Math.max(0, ft) % 100) / 20) * 20;
  duT(g, String(a100), ax + 84, cy + 1, 36, DU.g, 'right'); duT(g, String(a20).padStart(2, '0'), ax + 88, cy + 1, 26, DU.g, 'left');
  duT(g, 'QNH', ax + 18, cy + 228, 24, DU.c, 'left'); duT(g, '1013', ax + 76, cy + 228, 26, DU.c, 'left');
  const vx = 830, vsY = vs => { const a = Math.min(6000, Math.abs(vs)), y = a <= 1000 ? a * 0.07 : a <= 2000 ? 70 + (a - 1000) * 0.05 : 120 + (a - 2000) * 0.0125; return cy - Math.sign(vs) * y; };
  g.fillStyle = DU.tape; g.beginPath(); g.moveTo(vx, cy - 175); g.lineTo(vx + 40, cy - 175); g.lineTo(vx + 60, cy - 60); g.lineTo(vx + 60, cy + 60); g.lineTo(vx + 40, cy + 175); g.lineTo(vx, cy + 175); g.fill();
  for (const s of [-6000, -2000, -1000, -500, 500, 1000, 2000, 6000]) {
    const y = vsY(s); duL(g, [[vx, y], [vx + (Math.abs(s) === 500 ? 8 : 14), y]], DU.w, 2.5);
    if (Math.abs(s) >= 1000) duT(g, String(Math.abs(s) / 1000), vx + 24, y, 20, DU.w);
  }
  duL(g, [[vx, cy], [vx + 18, cy]], DU.y, 3);
  const vy = vsY(d.vs), vcol = Math.abs(d.vs) > 6000 ? DU.a : DU.g;
  duL(g, [[vx + 95, cy], [vx + 4, vy]], vcol, 4);
  if (Math.abs(d.vs) > 200) { const s = String(Math.round(Math.abs(d.vs) / 100)); g.fillStyle = '#000'; g.fillRect(vx + 2, vy + (d.vs > 0 ? -34 : 6), 40, 28); duT(g, s, vx + 22, vy + (d.vs > 0 ? -20 : 20), 22, vcol); }
  // heading tape under the attitude
  const hy = 520, pxd = 7;
  g.save(); g.beginPath(); g.rect(cx - 165, hy - 26, 330, 52); g.clip(); g.fillStyle = DU.tape; g.fillRect(cx - 165, hy - 26, 330, 52);
  for (let a = Math.floor((d.hdg - 30) / 5) * 5; a <= d.hdg + 30; a += 5) {
    const x = cx + (a - d.hdg) * pxd, n = ((a % 360) + 360) % 360;
    duL(g, [[x, hy - 26], [x, hy - 26 + (n % 10 ? 9 : 16)]], DU.w, 2.5);
    if (n % 10 === 0) duT(g, String(n / 10).padStart(2, '0'), x, hy + 6, n % 30 ? 22 : 28, DU.w);
  }
  let dt = ((d.trk - d.hdg + 540) % 360) - 180; dt = Math.max(-22, Math.min(22, dt));
  g.fillStyle = DU.g; const tx = cx + dt * pxd; g.beginPath(); g.moveTo(tx, hy - 24); g.lineTo(tx - 7, hy - 14); g.lineTo(tx, hy - 4); g.lineTo(tx + 7, hy - 14); g.fill();
  g.restore();
  duL(g, [[cx, hy - 40], [cx, hy - 14]], DU.y, 4);
  // OIS: tabs and the nearest airport
  g.fillStyle = '#0f1317'; g.fillRect(0, 580, 1024, 188); duL(g, [[0, 580], [1024, 580]], '#2c343c', 3);
  ['MENU', 'FLT OPS', 'AIRPORT', 'ACFT STATUS', 'MAILBOX'].forEach((t, i) => {
    const x = 20 + i * 200; g.fillStyle = i === 2 ? '#2e5f86' : '#222a32'; g.fillRect(x, 596, 184, 46); duT(g, t, x + 92, 619, 22, DU.w, 'center', 500);
  });
  if (d.near) {
    duT(g, d.near.a.id + '  ' + d.near.a.name, 30, 676, 26, DU.w, 'left', 500);
    duT(g, 'RWY ' + d.near.a.rwy + '   ' + d.near.dist.toFixed(1) + ' NM   ' + String(Math.round(d.near.brg) % 360).padStart(3, '0') + '°   ELEV ' + d.near.a.ft + ' FT', 30, 720, 24, '#aeb6be', 'left', 500);
  }
}

// navigation display, ARC mode: compass arc, the route to the nearest airport, other airports around
function duND(c, d) {
  const g = duClear(c), cx = 512, cy = 670, Rr = 520, rng = 40, ppn = Rr / rng, h = d.hdg * RAD, sh = Math.sin(h), ch = Math.cos(h);
  const toMap = (lat, lon) => { const n = (lat - d.lat) * 60, e = (lon - d.lon) * 60 * d.coslat; return [cx + (e * ch - n * sh) * ppn, cy - (e * sh + n * ch) * ppn]; };
  g.save(); g.beginPath(); g.rect(0, 70, 1024, 698); g.clip();
  g.setLineDash([12, 14]); g.strokeStyle = DU.w; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, Rr / 2, Math.PI * 1.17, Math.PI * 1.83); g.stroke(); g.setLineDash([]);
  duT(g, String(rng / 2), cx - Rr / 2 * 0.86 - 22, cy - Rr / 4 - 10, 24, DU.c);
  for (const a of (d.airports || [])) {   // other airports: magenta stars
    const [x, y] = toMap(a.lat, a.lon); if (Math.hypot(x - cx, y - cy) > Rr + 20 || (d.near && a === d.near.a)) continue;
    g.fillStyle = DU.m; g.beginPath(); for (let k = 0; k < 8; k++) { const r = k % 2 ? 4 : 13, an = k * Math.PI / 4; g.lineTo(x + Math.sin(an) * r, y - Math.cos(an) * r); } g.fill();
    duT(g, a.id, x + 18, y + 2, 22, DU.m, 'left');
  }
  if (d.near) {   // the active leg in green, to a white waypoint with its runway
    const a = d.near.a, [x, y] = toMap(a.lat, a.lon);
    duL(g, [[cx, cy], [x, y]], DU.g, 4);
    if (a.end) { const [ex, ey] = toMap(a.end[0], a.end[1]); duL(g, [[x, y], [ex, ey]], DU.w, 7); }
    g.strokeStyle = DU.w; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 12, y); g.lineTo(x, y + 12); g.lineTo(x - 12, y); g.closePath(); g.stroke();
    duT(g, a.id, x + 20, y - 16, 26, DU.w, 'left');
  }
  // the compass arc and its scale
  duL(g, [], DU.w); g.strokeStyle = DU.w; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, Rr, Math.PI * 1.2, Math.PI * 1.8); g.stroke();
  for (let a = Math.floor((d.hdg - 60) / 5) * 5; a <= d.hdg + 60; a += 5) {
    const r = (a - d.hdg) * RAD; if (Math.abs(r) > 0.32 * Math.PI) continue;
    const n = ((a % 360) + 360) % 360; g.save(); g.translate(cx, cy); g.rotate(r);
    duL(g, [[0, -Rr], [0, -Rr + (n % 10 ? 12 : 22)]], DU.w, 3);
    if (n % 10 === 0) duT(g, String(n / 10), 0, -Rr + (n % 30 ? 40 : 44), n % 30 ? 24 : 32, DU.w);
    g.restore();
  }
  let dt = ((d.trk - d.hdg + 540) % 360) - 180; dt = Math.max(-55, Math.min(55, dt)) * RAD;
  g.save(); g.translate(cx, cy); g.rotate(dt); g.strokeStyle = DU.g; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -Rr + 4); g.lineTo(8, -Rr + 18); g.lineTo(0, -Rr + 32); g.lineTo(-8, -Rr + 18); g.closePath(); g.stroke(); g.restore();
  g.restore();
  duL(g, [[cx, cy - Rr - 30], [cx, cy - Rr + 8]], DU.y, 5);
  duT(g, String(Math.round(d.hdg) % 360).padStart(3, '0'), cx, cy - Rr - 50, 30, DU.w);   // no box: the A350 shows it plain above the lubber line
  // the aircraft
  g.fillStyle = DU.y; g.fillRect(cx - 3, cy - 30, 6, 52); g.fillRect(cx - 34, cy - 10, 68, 6); g.fillRect(cx - 13, cy + 16, 26, 5);
  // ground speed and true airspeed, wind; and the next waypoint, its bearing, distance and time
  duT(g, 'GS', 20, 26, 24, DU.w, 'left'); duT(g, String(Math.round(d.gs)), 62, 26, 32, DU.g, 'left');
  duT(g, 'TAS', 140, 26, 24, DU.w, 'left'); duT(g, String(Math.round(d.kn)), 190, 26, 32, DU.g, 'left');
  duT(g, '---/---', 20, 62, 26, DU.g, 'left');
  if (d.near) {
    const a = d.near.a, s = d.gs > 30 ? d.near.dist / d.gs * 3600 : 0, t = new Date(Date.now() + s * 1000);
    duT(g, a.id, 1004, 26, 30, DU.w, 'right');
    duT(g, String(Math.round(d.near.brg) % 360).padStart(3, '0') + '°', 870, 26, 30, DU.g, 'right');
    duT(g, d.near.dist.toFixed(1), 950, 62, 30, DU.g, 'right'); duT(g, 'NM', 1004, 62, 24, DU.c, 'right');
    if (s) duT(g, String(t.getUTCHours()).padStart(2, '0') + ':' + String(t.getUTCMinutes()).padStart(2, '0'), 1004, 98, 30, DU.g, 'right');
  }
  duT(g, 'GPS PRIMARY', 512, 740, 24, DU.w);
}

// engine and warning display: N1 and EGT dials, N2 and fuel flow, flaps, fuel on board, memos
function duEWD(c, v, st) {
  const g = duClear(c), n1 = n1pct(v), run = v.engineOn ? Math.max(0, (v.n1 - 0.62) / 0.39) : 0;
  const egt = v.engineOn ? 420 + run * 430 : 20 + Math.max(0, v.n1 / 0.62) * 120, n2 = v.engineOn ? 62 + run * 36 : Math.max(0, v.n1 / 0.62) * 62;
  const ff = v.engineOn ? 700 + run * 5600 : 0;
  const dial = (cx, cy, r, val, max, red, txt, cmd) => {
    const a0 = Math.PI * 0.83, a1 = Math.PI * 2, A = t => a0 + (a1 - a0) * Math.max(0, Math.min(1, t / max));
    g.strokeStyle = DU.w; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, r, a0, A(red)); g.stroke();
    g.strokeStyle = '#e2332b'; g.lineWidth = 7; g.beginPath(); g.arc(cx, cy, r, A(red), a1); g.stroke();
    for (const t of [0.5, 1]) { const a = A(max * t / 1.1); duL(g, [[cx + Math.cos(a) * r, cy + Math.sin(a) * r], [cx + Math.cos(a) * (r - 16), cy + Math.sin(a) * (r - 16)]], DU.w, 3); duT(g, t === 1 ? '10' : '5', cx + Math.cos(a) * (r - 32), cy + Math.sin(a) * (r - 32), 22, DU.w); }
    if (cmd != null) { const a = A(cmd); g.strokeStyle = DU.c; g.lineWidth = 3; g.beginPath(); g.arc(cx + Math.cos(a) * (r + 11), cy + Math.sin(a) * (r + 11), 7, 0, 7); g.stroke(); }
    const a = A(val), col = val > red ? DU.a : DU.g;
    g.fillStyle = 'rgba(60,240,110,0.12)'; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r - 3, a0, a); g.fill();
    duL(g, [[cx, cy], [cx + Math.cos(a) * (r + 6), cy + Math.sin(a) * (r + 6)]], col, 5);
    g.strokeStyle = '#7d858d'; g.lineWidth = 2; g.strokeRect(cx + 6, cy + 10, r * 0.95, 46 * k); duT(g, txt, cx + 6 + r * 0.9, cy + 10 + 24 * k, 38 * k, col, 'right');
  };
  const four = st.eng === 4, k = four ? 0.7 : 1, lx = four ? 410 : 450;
  (four ? [95, 268, 552, 725] : [250, 650]).forEach((cx, i) => {
    duT(g, String(i + 1), cx, 40, 26, DU.w);
    dial(cx, 175, 115 * k, n1, 110, 101, n1.toFixed(1), v.engineOn ? 19 + v.thr * 80 : null);
    dial(cx, 400, 78 * k, egt, 1100, 1000, String(Math.round(egt)));
    duT(g, n2.toFixed(1), cx + 40, 512, 32, DU.g, 'right'); duT(g, String(Math.round(ff / 10) * 10), cx + 40, 572, 32, DU.g, 'right');
  });
  [['N1', '%', 175], ['EGT', '°C', 400], ['N2', '%', 512], ['FF', 'KG/H', 572]].forEach(([l, u, y]) => { duT(g, l, lx, y - 13, 24, DU.w); duT(g, u, lx, y + 13, 20, DU.c); });
  // thrust limit, fuel, flaps and slats on the right
  const mode = v.thr > 0.92 ? 'TOGA' : v.thr > 0.75 ? 'MCT' : 'CLB';
  duT(g, mode, 1004, 34, 30, DU.c, 'right'); duT(g, (19 + Math.max(v.thr, 0.88) * 80).toFixed(1), 950, 74, 30, DU.g, 'right'); duT(g, '%', 1004, 74, 24, DU.c, 'right');
  duT(g, 'FOB', 830, 150, 24, DU.w, 'left'); duT(g, String(Math.round(st.fob / 100) * 100), 960, 150, 30, DU.g, 'right'); duT(g, 'KG', 1004, 150, 22, DU.c, 'right');
  const f = v.flap || 0, conf = ['', '1', '1+F', '2', '3', 'FULL'][Math.round(f * 5)];
  duT(g, 'S', 840, 240, 22, DU.w); duT(g, 'F', 990, 240, 22, DU.w);
  for (let k = 0; k <= 3; k++) { g.fillStyle = '#7d858d'; g.fillRect(860 - k * 14, 258 + k * 7, 5, 5); g.fillRect(944 + k * 14, 258 + k * 7, 5, 5); }
  g.fillStyle = DU.g; g.beginPath(); const sxp = 870 - f * 48, fxp = 940 + f * 52, yy = 262 + f * 25;
  g.moveTo(880, 254); g.lineTo(sxp, yy); g.lineTo(sxp + 6, yy + 10); g.lineTo(886, 262); g.fill();
  g.beginPath(); g.moveTo(926, 254); g.lineTo(fxp, yy); g.lineTo(fxp - 6, yy + 10); g.lineTo(920, 262); g.fill();
  g.fillStyle = DU.w; g.fillRect(886, 250, 34, 8);
  if (conf) duT(g, conf, 903, 304, 28, DU.g);
  // memo: the green reminders of what is switched on
  duL(g, [[20, 610], [1004, 610]], DU.w, 2); duL(g, [[650, 620], [650, 760]], DU.w, 2);
  const memo = []; if (v.sw.park) memo.push('PARK BRK'); if (v.sw.gordels) memo.push('SEATBELTS'); if (v.sw.land) memo.push('LDG LT'); if (v.sw.strobe === false && v.fd.ft > 30) memo.push('STROBE LT OFF');
  memo.slice(0, 4).forEach((t, i) => duT(g, t, 40, 640 + i * 32, 26, DU.g, 'left'));
  if (!v.engineOn) duT(g, 'ENG MASTERS OFF', 670, 640, 24, DU.w, 'left');
  else if (v.fd.ft < 30) duT(g, 'T.O INHIBIT', 670, 640, 26, DU.m, 'left');
}

// portrait screens (A380): the landscape picture is drawn off-screen, then folded into the tall screen,
// with what the real tall screens add below it: an airport chart under the PFD, the vertical profile under the ND
function duFold(dst, src, kind, d) {
  const g = duClear(dst), k = src.width / 1024, cut = (sy, sh, dy) => g.drawImage(src, 0, sy * k, 1024 * k, sh * k, 0, dy, 768, sh * 0.75);
  if (kind === 'pfd') {
    cut(0, 580, 0); cut(580, 188, 883);
    if (!d.near || !d.near.a.end) return;   // the OIS airport page: the nearest runway, north up, and where the plane is
    const a = d.near.a, k = 60 * 1852, cx = 384, cy = 660, lon = x => (x - a.lon) * k * d.coslat, lat = y => (y - a.lat) * k;
    const ex = lon(a.end[1]), ey = lat(a.end[0]), sc = 300 / Math.max(1, Math.hypot(ex, ey)), X = x => cx - ex * sc / 2 + x * sc, Y = y => cy + ey * sc / 2 - y * sc;
    g.fillStyle = '#0f1317'; g.fillRect(0, 445, 768, 430);
    duT(g, a.id + '  AIRPORT MAP', 24, 470, 22, DU.w, 'left', 500);
    g.save(); g.translate(X(0), Y(0)); g.rotate(Math.atan2(-ey, ex)); const L = Math.hypot(ex, ey) * sc;
    g.fillStyle = '#5a6068'; g.fillRect(0, -9, L, 18); g.setLineDash([10, 10]); duL(g, [[12, 0], [L - 12, 0]], DU.w, 2); g.setLineDash([]); g.restore();
    duT(g, a.rwy, X(0) - (ex > 0 ? 30 : -30), Y(0), 22, DU.w);
    const px = X(lon(d.lon)), py = Y(lat(d.lat));
    if (px > 10 && px < 758 && py > 490 && py < 870) { g.fillStyle = DU.y; g.beginPath(); g.arc(px, py, 7, 0, 7); g.fill(); }
  } else if (kind === 'nd') {
    cut(0, 768, 0);
    // vertical display: altitude against distance along the track, 0 to 40 NM, with the airport's height as ground
    const x0 = 70, x1 = 740, y0 = 640, y1 = 980, top = Math.max(5000, Math.ceil(Math.max(0, d.ft) / 5000) * 5000 + 5000);
    const X = nm => x0 + (x1 - x0) * nm / 40, Y = ft => y1 - (y1 - y0) * ft / top;
    duL(g, [[x0, y0 - 20], [x0, y1], [x1, y1]], DU.w, 2);
    for (let f = 0; f <= top; f += top / 4) duT(g, f ? String(f / 100).padStart(3, '0') : '0', x0 - 10, Y(f), 20, DU.w, 'right');
    for (let n = 10; n <= 40; n += 10) { duL(g, [[X(n), y1], [X(n), y1 + 8]], DU.w, 2); duT(g, String(n), X(n), y1 + 24, 20, DU.c); }
    const gnd = d.near ? d.near.a.ft : 0; g.fillStyle = '#6b3d14'; g.fillRect(x0 + 1, Y(gnd), x1 - x0, y1 - Y(gnd));
    if (d.near && d.near.dist < 40) {   // a 3° path down to the airport, in green
      const dx = d.near.dist, alt = Math.max(0, d.ft); duL(g, [[X(0), Y(alt)], [X(Math.max(0, dx - (alt - gnd) / 318)), Y(alt)], [X(dx), Y(gnd)]], DU.g, 3);
      duT(g, d.near.a.id, X(dx), Y(gnd) - 18, 20, DU.w);
    }
    g.fillStyle = DU.y; g.beginPath(); const ay = Y(Math.max(0, d.ft)); g.moveTo(X(0) + 24, ay); g.lineTo(X(0), ay - 9); g.lineTo(X(0), ay + 9); g.fill();
  } else if (kind === 'ewd') { cut(0, 610, 0); duL(g, [[15, 470], [753, 470]], DU.w, 2); cut(620, 148, 480); }
  else if (kind === 'sd') { cut(0, 656, 0); cut(662, 106, 944); }
  else { cut(0, 615, 0); cut(615, 153, 909); }
}

// multifunction display: the active flight plan (F-PLN), the next airports on the way as its waypoints
function duMFD(c, d) {
  const g = duClear(c);
  g.fillStyle = '#1b2026'; g.fillRect(0, 0, 1024, 70);
  ['FPLN', 'POSITION', 'SEC INDEX', 'DATA'].forEach((t, i) => { g.fillStyle = i ? '#2a3038' : '#3a4048'; g.fillRect(12 + i * 252, 12, 240, 46); duT(g, t, 132 + i * 252, 35, 26, i ? '#aeb6be' : DU.w, 'center', 500); });
  duT(g, 'ACTIVE / F-PLN', 30, 110, 30, DU.w, 'left');
  [['WPT', 60], ['UTC', 420], ['SPD', 600], ['ALT', 800], ['DIST', 990]].forEach(([t, x], i) => duT(g, t, x, 160, 22, '#aeb6be', i ? 'right' : 'left', 500));
  duL(g, [[20, 178], [1004, 178]], '#59616a', 2);
  const aps = (d.airports || []).map(a => {
    const n = (a.lat - d.lat) * 60, e = (a.lon - d.lon) * 60 * d.coslat; return {a, dist: Math.hypot(n, e)};
  }).sort((x, y) => x.dist - y.dist).slice(0, 6);
  const fl = Math.max(0, d.ft), now = Date.now();
  aps.forEach(({a, dist}, i) => {
    const y = 220 + i * 62, s = d.gs > 30 ? dist / d.gs * 3600 : 0, t = new Date(now + s * 1000), col = i ? DU.g : DU.w;
    if (!i) { g.fillStyle = '#16303a'; g.fillRect(20, y - 28, 984, 56); }
    duT(g, a.id, 60, y, 32, col, 'left');
    duT(g, s ? String(t.getUTCHours()).padStart(2, '0') + ':' + String(t.getUTCMinutes()).padStart(2, '0') : '--:--', 420, y, 30, col, 'right');
    duT(g, i ? (fl > 10000 ? '.84' : '250') : String(Math.round(d.kn)), 600, y, 30, DU.c, 'right');
    duT(g, i ? (fl > 10000 ? 'FL' + Math.round(fl / 1000) * 10 : String(a.ft)) : String(Math.round(fl / 10) * 10), 800, y, 30, DU.c, 'right');
    duT(g, String(Math.round(dist)), 990, y, 30, col, 'right');
  });
  duL(g, [[20, 620], [1004, 620]], '#59616a', 2);
  if (aps[0]) { duT(g, 'DEST', 30, 660, 24, '#aeb6be', 'left', 500); duT(g, aps[0].a.id + '  ' + aps[0].a.rwy, 130, 660, 30, DU.w, 'left'); duT(g, aps[0].dist.toFixed(1) + ' NM', 990, 660, 30, DU.g, 'right'); }
  duT(g, 'EFOB', 30, 720, 24, '#aeb6be', 'left', 500); duT(g, 'GPS PRIMARY', 990, 720, 24, DU.w, 'right', 500);
}

// system display, the cruise page: engine and cabin values, cabin temperatures, and the permanent data line
function duSD(c, v, st) {
  const g = duClear(c), d = v.fd, run = v.engineOn ? Math.max(0, (v.n1 - 0.62) / 0.39) : 0;
  duT(g, 'CRUISE', 30, 34, 32, DU.w, 'left'); duL(g, [[30, 54], [146, 54]], DU.w, 2);
  duT(g, 'ENG', 330, 90, 28, DU.w, 'left');
  [['F.USED', String(Math.round(st.used / st.eng / 10) * 10), 'KG', 140], ['OIL', (18.6 - run * 1.2).toFixed(1), 'QT', 190], ['VIB N1', (0.2 + run * 0.4).toFixed(1), '', 240], ['     N2', (0.3 + run * 0.5).toFixed(1), '', 285]]
    .forEach(([l, val, u, y]) => { duT(g, val, 300, y, 30, DU.g, 'right'); duT(g, l, 450, y, 24, DU.w); duT(g, val, 670, y, 30, DU.g, 'right'); if (u) duT(g, u, 450, y + 22, 18, DU.c); });
  duL(g, [[30, 320], [994, 320]], '#59616a', 2);
  const cab = Math.min(8000, Math.max(0, d.ft) * 0.2), dp = psi(cab) - psi(Math.max(0, d.ft));
  duT(g, 'AIR', 30, 350, 28, DU.w, 'left');
  [['LDG ELEV', 'AUTO', '', 400], ['CAB V/S', String(Math.round(d.vs * 0.2 / 50) * 50), 'FT/MIN', 450], ['CAB ALT', String(Math.round(cab / 50) * 50), 'FT', 500], ['ΔP', dp.toFixed(1), 'PSI', 550]]
    .forEach(([l, val, u, y]) => { duT(g, l, 30, y, 24, DU.w, 'left'); duT(g, val, 300, y, 30, DU.g, 'right'); duT(g, u, 312, y, 20, DU.c, 'left'); });
  // the cabin from above, with the temperature of each zone
  g.strokeStyle = DU.w; g.lineWidth = 2; g.beginPath(); g.moveTo(520, 470); g.quadraticCurveTo(540, 420, 600, 420); g.lineTo(980, 420); g.lineTo(980, 520); g.lineTo(600, 520); g.quadraticCurveTo(540, 520, 520, 470); g.stroke();
  for (const x of [640, 810]) duL(g, [[x, 420], [x, 520]], DU.w, 2);
  [['CKPT', '22', 585], ['FWD', '23', 725], ['AFT', '22', 895]].forEach(([l, t, x]) => { duT(g, l, x, 450, 20, DU.w); duT(g, t, x, 488, 30, DU.g); });
  duT(g, '°C', 990, 395, 20, DU.c, 'right');
  // permanent data at the bottom
  duL(g, [[0, 660], [1024, 660]], DU.w, 2); for (const x of [340, 680]) duL(g, [[x, 660], [x, 768]], DU.w, 2);
  const sat = isaT(Math.max(0, d.ft)), M = mach(d.kn, d.ft), tat = (sat + 273.15) * (1 + 0.2 * M * M) - 273.15, sg = x => (x >= 0 ? '+' : '') + Math.round(x);
  duT(g, 'TAT', 30, 694, 24, DU.w, 'left'); duT(g, sg(tat), 160, 694, 30, DU.g, 'right'); duT(g, '°C', 172, 694, 20, DU.c, 'left');
  duT(g, 'SAT', 30, 736, 24, DU.w, 'left'); duT(g, sg(sat), 160, 736, 30, DU.g, 'right'); duT(g, '°C', 172, 736, 20, DU.c, 'left');
  const t = new Date(); duT(g, String(t.getUTCHours()).padStart(2, '0'), 470, 714, 36, DU.g, 'right'); duT(g, 'H', 490, 714, 22, DU.c); duT(g, String(t.getUTCMinutes()).padStart(2, '0'), 510, 714, 30, DU.g, 'left');
  duT(g, 'GW', 700, 714, 24, DU.w, 'left'); duT(g, String(Math.round((st.fob + st.zfw) / 100) * 100), 940, 714, 32, DU.g, 'right'); duT(g, 'KG', 994, 714, 20, DU.c, 'right');
}

function airbus(tex, variant) {
  const P = AIRBUS[variant] || AIRBUS.a320, C = P.C, R = 2 * C, G = new T.Group(), pickable = [];
  const panelM = mat(P.panel, 0.8, 0.05, true), shieldM = mat('#16181b', 0.95, 0, true), wallM = mat('#8b8f93', 0.9, 0, true);
  const roofM = mat('#a7aaad', 0.9, 0, true), trimM = mat('#3c4147', 0.7, 0.1), bezelM = mat('#17191c', 0.5, 0.2), blackM = mat('#0b0c0d', 0.6, 0.1);
  const seatM = mat('#2e3338', 0.95, 0, true), carpetM = mat('#2a2d31', 1, 0, true), metalM = mat('#b9bec4', 0.3, 0.9), gripM = mat('#1d1f22', 0.6, 0.05);
  const ZP = -0.82, L = -0.5, Rt = R + 0.5; // the main panel's face, and the side walls

  // side walls with the sliding window and a small one behind it
  const wall = roundedPath(new T.Shape(), [[-0.95, -1.12], [1.1, -1.12], [1.1, -0.1], [0.66, 0.38], [-0.95, 0.42]], 0.02);
  wall.holes.push(roundedPath(new T.Path(), [[0.02, -0.1], [0.92, -0.1], [0.6, 0.27], [0.02, 0.27]], 0.05));
  wall.holes.push(roundedPath(new T.Path(), [[-0.8, -0.08], [-0.12, -0.08], [-0.12, 0.24], [-0.8, 0.24]], 0.06));
  const wallG = new T.ExtrudeGeometry(wall, {depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2});
  for (const x of [L - 0.02, Rt + 0.02]) { const w = add(G, wallG, wallM, x, 0, 0); w.rotation.y = Math.PI / 2; }
  box(G, Rt - L + 0.1, 0.03, 1.5, roofM, C, 0.43, 0.15);   // headliner
  box(G, Rt - L + 0.1, 0.03, 2.0, carpetM, C, -1.1, -0.1); // floor

  // windscreen: two big front panes and the frame around them
  const topZ = -0.64, botZ = -1.06, midZ = -1.2;
  beam(G, V(L, 0.38, topZ + 0.02), V(Rt, 0.38, topZ + 0.02), 0.06, 0.06, trimM);
  beam(G, V(C, -0.1, midZ), V(C, 0.38, topZ - 0.04), 0.05, 0.04, trimM);
  for (const x of [L + 0.02, Rt - 0.02]) beam(G, V(x, -0.1, botZ), V(x, 0.36, topZ), 0.07, 0.05, trimM);
  beam(G, V(L, -0.098, botZ), V(C, -0.098, midZ), 0.02, 0.04, trimM);
  beam(G, V(C, -0.098, midZ), V(Rt, -0.098, botZ), 0.02, 0.04, trimM);
  const glassM = new T.MeshStandardMaterial({color: '#c4d8e4', transparent: true, opacity: 0.06, roughness: 0.04, metalness: 0, envMapIntensity: envNow, side: T.DoubleSide, depthWrite: false});
  const pane = pts => { const g = new T.BufferGeometry().setFromPoints(pts); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); add(G, g, glassM).userData.lit = true; };
  pane([V(L, -0.098, botZ), V(C, -0.098, midZ), V(C, 0.38, topZ - 0.04), V(L, 0.38, topZ)]);
  pane([V(C, -0.098, midZ), V(Rt, -0.098, botZ), V(Rt, 0.38, topZ), V(C, 0.38, topZ - 0.04)]);

  // glareshield with the autopilot panel (FCU) in the middle and the master lamps in front of each pilot
  const hood = roundedPath(new T.Shape(), [[L + 0.03, 0.8], [Rt - 0.03, 0.8], [Rt - 0.03, 1.02], [C, 1.16], [L + 0.03, 1.02]], 0.03);
  const hoodM = add(G, new T.ExtrudeGeometry(hood, {depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3}), shieldM, 0, -0.135, 0);
  hoodM.rotation.x = -Math.PI / 2;
  box(G, Rt - L - 0.06, 0.06, 0.03, shieldM, C, -0.16, ZP + 0.035); // its lip, where the FCU sits
  const fcuCtx = document.createElement('canvas'); fcuCtx.width = 1024; fcuCtx.height = 96;
  const fcuTex = new T.CanvasTexture(fcuCtx); fcuTex.encoding = T.sRGBEncoding;
  rbox(G, 0.62, 0.05, 0.012, 0.004, mat('#4a525b', 0.7, 0.1), C, -0.16, ZP + 0.052);
  const fcu = screen(G, fcuTex, 0.58, 0.036, C, -0.16, ZP + 0.0595);
  const lamps = [];
  for (const [x, kind] of [[-0.3, 'w'], [-0.24, 'c'], [R + 0.24, 'w'], [R + 0.3, 'c']]) {
    const off = lampFace(kind === 'w' ? 'ALARM' : 'OPGELET', kind === 'w' ? RED : AMBER, false);
    const m = screen(G, off, 0.05, 0.022, x, -0.16, ZP + 0.0515);
    m.userData = {kind, off, on: lampFace(kind === 'w' ? 'ALARM' : 'OPGELET', kind === 'w' ? RED : AMBER, true), lit: true};
    lamps.push(m);
    hitBox(G, pickable, 0.06, 0.035, 0.03, x, -0.16, ZP + 0.05, 'm' + kind, kind === 'w' ? 'Alarm (klik: gezien)' : 'Opgelet (klik: gezien)');
  }

  // the main panel and its screens
  box(G, Rt - L - 0.06, 0.47, 0.03, panelM, C, -0.41, ZP);
  const glass = [], shown = [], ndUV = [0.29, 0, 1, 0.933]; // the map part of the moving-map picture
  // P.du: own Airbus-style pictures for every screen, drawn here from the flight data (see duPFD and the others)
  const tall = !!P.du && P.screens[0][4] > P.screens[0][3], DUK = 2, duW = (tall ? 768 : 1024) * DUK, duH = (tall ? 1024 : 768) * DUK; // drawn in 1024x768 units, at twice that for sharp text up close
  const du = P.du ? {pfd: canvasTex(duW, duH), nd: canvasTex(duW, duH), ewd: canvasTex(duW, duH), sd: canvasTex(duW, duH), mfd: canvasTex(duW, duH)} : null;
  const duOff = tall ? Object.assign(document.createElement('canvas'), {width: 1024 * DUK, height: 768 * DUK}) : null;
  const duDraw = (kind, d, fn) => { const t = du[kind]; if (tall) { fn(duOff); duFold(t.image, duOff, kind, d); } else fn(t.image); t.needsUpdate = true; };
  const duSt = {fob: P.fuel || 98300, used: 0, t: 0, at: 0, frame: 0, eng: P.eng, zfw: P.zfw || 141000};
  const pic = (kind, w, h) => { // [texture, aspect, uv] for a screen kind
    if (du && du[kind]) return [du[kind], duW / duH];
    if (kind === 'pfd') return [tex.pfd, 4 / 3];
    if (kind === 'nd') return [tex.mfd, 284 / 280, ndUV];
    return [own[kind], 4 / 3];
  };
  const own = {};
  const ownCanvas = (kind, draw) => { own[kind] = canvasTex(800, 600, draw); return own[kind]; };
  const mono = (g, lines) => { // text pages: [text, x, y, colour, size]
    g.fillStyle = '#000'; g.fillRect(0, 0, 800, 600); g.textAlign = 'left'; g.textBaseline = 'middle';
    for (const [t, x, y, c, s] of lines) { g.font = `600 ${s || 34}px ui-monospace, Menlo, monospace`; g.fillStyle = c; g.fillText(t, x, y); }
  };
  ownCanvas('ewd'); ownCanvas('sd', g => mono(g, [['CRUISE', 330, 40, '#e8e8e8', 40], ['MOTOR', 60, 120, '#e8e8e8'], ['OLIE', 60, 190, '#9ad'], ['15', 300, 190, '#4f4'], ['15', 520, 190, '#4f4'],
    ['TRILLING', 60, 260, '#9ad'], ['0.2', 300, 260, '#4f4'], ['0.2', 520, 260, '#4f4'], ['CABINE', 60, 350, '#e8e8e8'], ['TEMP', 60, 420, '#9ad'], ['22°C', 300, 420, '#4f4'], ['DRUK', 60, 490, '#9ad'], ['NORMAAL', 300, 490, '#4f4']]));
  ownCanvas('ois', g => mono(g, [['OIS', 40, 50, '#e8e8e8', 44], ['> VLUCHTDOSSIER', 40, 140, '#5cf'], ['> WEERKAART', 40, 210, '#5cf'], ['> PRESTATIES', 40, 280, '#5cf'], ['> CHECKLISTS', 40, 350, '#5cf'], ['> HANDBOEK', 40, 420, '#5cf']]));
  for (const [kind, x, y, w, h] of P.screens) {
    rbox(G, w + 0.03, h + 0.03, 0.02, 0.006, bezelM, x, y, ZP + 0.02);
    const back = screen(G, canvasTex(4, 4, g => { g.fillStyle = '#000'; g.fillRect(0, 0, 4, 4); }), w, h, x, y, ZP + 0.031);
    const [map, asp, uv] = pic(kind), sw = Math.min(w, h * asp), sh = sw / asp;
    const s = screen(G, map, sw, sh, x, kind === 'pfd' && h > w ? y + (h - sh) / 2 : y, ZP + 0.032);
    if (uv) { const a = s.geometry.attributes.uv; for (let i = 0; i < 4; i++) a.setXY(i, uv[0] + a.getX(i) * (uv[2] - uv[0]), uv[1] + a.getY(i) * (uv[3] - uv[1])); }
    glass.push(s); back.userData.dark = true; shown.push({back, pic: s});
  }

  // landing gear lever with its three green lamps, right of the middle screens
  const gx = C + (variant === 'a220' ? 0.16 : variant === 'a350' ? 0.22 : 0.17), gy = variant === 'a220' || variant === 'a350' ? -0.56 : -0.47;
  const gearPv = new T.Group(); gearPv.position.set(gx, gy, ZP + 0.03); G.add(gearPv);
  cylZ(gearPv, 0.005, 0.05, metalM, 0, 0, 0.025);
  add(gearPv, new T.CylinderGeometry(0.018, 0.018, 0.012, 20).rotateX(Math.PI / 2), mat('#e9ebed', 0.5), 0, 0, 0.055); // the wheel-shaped knob
  const gearLampM = new T.MeshBasicMaterial({color: '#0d2414'});
  for (let i = 0; i < 3; i++) add(G, new T.CircleGeometry(0.007, 3), gearLampM, gx - 0.06 + (i % 2) * 0.02 - (i === 2 ? 0.01 : 0), gy + 0.06 - (i === 2 ? 0.02 : 0), ZP + 0.017).rotation.z = -Math.PI / 2;
  hitBox(G, pickable, 0.05, 0.1, 0.08, gx, gy, ZP + 0.05, 'gear', 'Landingsgestel');

  // overhead panel: two rows of push buttons that light up, the rest dark
  const ov = new T.Group(); ov.position.set(C, 0.36, -0.28); ov.rotation.x = -0.32; G.add(ov);
  rbox(ov, 0.86, 0.04, 0.62, 0.01, panelM, 0, 0, 0);
  const glassCap = variant === 'a350'; // the built deck has real push buttons: the face is only their glass cap
  const btn = (name, on) => glassCap ? canvasTex(128, 128, g => {
    const sh = g.createLinearGradient(0, 0, 128, 128); sh.addColorStop(0, '#22262b'); sh.addColorStop(0.5, '#111316'); sh.addColorStop(1, '#0b0c0e');
    g.fillStyle = sh; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#2c3035'; g.fillRect(14, 63, 100, 2);
    label(g, 'FAULT', 64, 36, 22, '#5a4012', 700);
    if (on) { g.shadowColor = '#3fb4ff'; g.shadowBlur = 14; label(g, 'ON', 64, 94, 30, '#62c4ff', 800); g.shadowBlur = 0; }
    else { g.strokeStyle = '#eef1f4'; g.lineWidth = 3; g.strokeRect(28, 76, 72, 36); label(g, 'OFF', 64, 94, 26, '#eef1f4', 800); }
    g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(0, 0, 128, 30); // the glass catches the light at the top
  }) : canvasTex(128, 112, g => {
    g.fillStyle = '#202326'; g.fillRect(0, 0, 128, 112); g.strokeStyle = '#000'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 106);
    label(g, name, 64, 34, name.length > 6 ? 19 : 24, '#d7dadd', 700);
    g.fillStyle = on ? '#103a1a' : '#2a2d30'; g.fillRect(20, 62, 88, 36);
    label(g, on ? 'ON' : 'OFF', 64, 81, 24, on ? '#4dff7a' : '#f2f2f2', 800);
  });
  const sws = [];
  [[['bat', 'BAT', 'Batterij'], ['genL', 'GEN 1', 'Generator 1'], ['genR', 'GEN 2', 'Generator 2'], ['avn', 'AVIONICA', 'Avionica (de schermen)'], ['panel', 'PANEEL', 'Paneelverlichting'], ['gordels', 'GORDELS', 'Gordels-lampje in de cabine']],
   [['land', 'LAND', 'Landingslichten'], ['taxi', 'TAXI', 'Taxilicht'], ['nav', 'NAV', 'Navigatielichten'], ['beacon', 'BEACON', 'Zwaailicht'], ['strobe', 'STROBE', 'Flitslichten'], ['ruitL', 'RUIT', 'Ruitverwarming']]]
    .forEach((row, r) => row.forEach(([id, name, tip], i) => {
      const x = -0.3 + i * 0.12, z = -0.26 + r * 0.09, on = btn(name, true), off = btn(name, false);
      const f = add(ov, glassCap ? new T.PlaneGeometry(0.026, 0.026) : new T.PlaneGeometry(0.05, 0.044), new T.MeshBasicMaterial({map: off, toneMapped: false}), x, glassCap ? -0.0295 : -0.021, z);
      f.rotation.x = Math.PI / 2; f.userData.lit = true;
      hitBox(ov, pickable, 0.06, 0.03, 0.055, x, -0.02, z, id, tip);
      sws.push({id, f, on, off});
    }));
  for (let i = 0; i < 40; i++) box(ov, 0.028, 0.004, 0.022, blackM, -0.36 + (i % 10) * 0.08, -0.021, 0.0 + Math.floor(i / 10) * 0.07); // the rest of the panel

  // pedestal between the seats: keypads or screens in front, thrust levers, flaps, engine switches, parking brake
  const ped = new T.Group(); ped.position.set(C, -0.66, -0.45); ped.rotation.x = 0.12; G.add(ped);
  const pw = P.eng === 4 ? 0.5 : 0.42;
  box(ped, pw, 0.03, 0.75, panelM, 0, 0, 0); box(ped, pw, 0.5, 0.75, trimM, 0, -0.26, 0.02);
  if (P.mcdu) for (const s of [-1, 1]) { // the flight computers' keypads, with their green text
    const k = canvasTex(320, 380, g => {
      g.fillStyle = '#26292c'; g.fillRect(0, 0, 320, 380); g.fillStyle = '#000'; g.fillRect(30, 18, 260, 150);
      g.font = '600 18px ui-monospace, Menlo, monospace'; g.textAlign = 'left';
      [['    INIT', '#eee'], ['VAN/NAAR', '#9ad'], ['VLIEGSIM', '#3f3'], ['KRUISHOOGTE', '#9ad'], ['FL350', '#3f3']].forEach(([t, c], i) => { g.fillStyle = c; g.fillText(t, 42, 42 + i * 27); });
      for (let i = 0; i < 30; i++) { g.fillStyle = '#4a4f55'; g.fillRect(36 + (i % 6) * 42, 190 + Math.floor(i / 6) * 36, 34, 26); }
    });
    const m = add(ped, new T.PlaneGeometry(0.15, 0.178), new T.MeshStandardMaterial({map: k, emissive: 0xffffff, emissiveMap: k, emissiveIntensity: 0.35, roughness: 0.7}), s * 0.105, 0.016, -0.25);
    m.rotation.x = -Math.PI / 2;
  } else { // keyboard and cursor control units
    for (const s of [-1, 1]) { rbox(ped, 0.17, 0.02, 0.12, 0.006, gripM, s * 0.12, 0.022, -0.27); box(ped, 0.03, 0.012, 0.03, mat('#5a5f66', 0.4), s * 0.12 + s * 0.05, 0.035, -0.24); }
  }
  const lever = (x, len, knob) => { const pv = new T.Group(); pv.position.set(x, 0.02, -0.02); ped.add(pv); beam(pv, V(0, 0, 0), V(0, len, 0), 0.012, 0.012, metalM); knob(pv); return pv; };
  const thrust = [];
  for (let i = 0; i < P.eng; i++) {
    const x = (i - (P.eng - 1) / 2) * (P.eng === 4 ? 0.055 : 0.07);
    thrust.push(lever(x, 0.13, p => rbox(p, P.eng === 4 ? 0.038 : 0.045, 0.03, 0.035, 0.008, gripM, 0, 0.14, 0)));
  }
  hitBox(ped, pickable, P.eng * 0.07, 0.2, 0.12, 0, 0.1, -0.02, 'thr', 'Gashendels (W en S)');
  const flapLever = lever(pw / 2 - 0.05, 0.1, p => rbox(p, 0.04, 0.014, 0.025, 0.005, mat('#d6d8da', 0.5), 0, 0.105, 0));
  hitBox(ped, pickable, 0.05, 0.14, 0.1, pw / 2 - 0.05, 0.07, -0.02, 'flaps', 'Flaps');
  lever(-pw / 2 + 0.05, 0.08, p => rbox(p, 0.03, 0.012, 0.03, 0.005, mat('#7a7f86', 0.5), 0, 0.085, 0)); // speed brake
  const masters = [];
  for (let i = 0; i < Math.min(P.eng, 4); i++) {
    const x = (i - (P.eng - 1) / 2) * 0.05, pv = new T.Group(); pv.position.set(x, 0.02, 0.14); ped.add(pv);
    beam(pv, V(0, 0, 0), V(0, 0.035, 0), 0.008, 0.008, metalM); rbox(pv, 0.018, 0.016, 0.018, 0.004, mat('#d0d3d6', 0.5), 0, 0.04, 0);
    masters.push(pv);
  }
  hitBox(ped, pickable, P.eng * 0.05 + 0.03, 0.07, 0.06, 0, 0.04, 0.14, 'cond', 'Motoren aan/uit (ENG MASTER)');
  const park = new T.Group(); park.position.set(0, 0.02, 0.26); ped.add(park);
  add(park, new T.CylinderGeometry(0.018, 0.018, 0.022, 16), mat('#c9ccd0', 0.5), 0, 0.011, 0);
  hitBox(ped, pickable, 0.06, 0.05, 0.06, 0, 0.02, 0.26, 'park', 'Parkeerrem');

  // side consoles with a sidestick each (no yoke), and the nose-wheel tiller by the captain
  const sticks = [];
  for (const sx of [L + 0.11, Rt - 0.11]) {
    box(G, 0.17, 0.5, 0.75, trimM, sx, -0.86, -0.3); box(G, 0.17, 0.02, 0.75, panelM, sx, -0.6, -0.3);
    const st = new T.Group(); st.position.set(sx, -0.59, -0.34); G.add(st);
    add(st, new T.CylinderGeometry(0.022, 0.026, 0.02, 16), blackM, 0, 0.01, 0);
    const grip = add(st, new T.CylinderGeometry(0.017, 0.015, 0.1, 14), gripM, 0, 0.07, 0); grip.rotation.x = -0.15;
    add(st, new T.SphereGeometry(0.019, 14, 10), gripM, 0, 0.12, -0.008);
    sticks.push(st);
  }
  add(G, new T.TorusGeometry(0.035, 0.008, 8, 20).rotateX(Math.PI / 2), gripM, L + 0.11, -0.585, -0.6); // tiller

  // rudder pedals, seats, panel flood light
  const pedals = [];
  box(G, Rt - L - 0.06, 0.5, 0.03, trimM, C, -0.88, ZP - 0.2); // the wall behind the pedals, under the panel
  for (const cx of [0, R]) for (const s of [-1, 1]) {
    const pg = new T.Group(); pg.position.set(cx + s * 0.1, -1.0, -0.85); G.add(pg);
    const p = rbox(pg, 0.08, 0.16, 0.02, 0.008, gripM, 0, 0, 0); p.rotation.x = -0.4;
    pedals.push({pg, s});
  }
  for (const x of [0, R]) {
    rbox(G, 0.52, 0.12, 0.52, 0.04, seatM, x, -0.7, 0.18);
    const back = rbox(G, 0.52, 0.72, 0.12, 0.05, seatM, x, -0.28, 0.48); back.rotation.x = 0.14;
    rbox(G, 0.28, 0.17, 0.1, 0.04, seatM, x, 0.15, 0.56);
  }
  const flood = new T.PointLight(0xffe2bd, 0, 2.2, 2); flood.position.set(C, 0.2, -0.5); G.add(flood);

  // the engine page: one arc gauge per engine for N1 (fan speed), with flaps and fuel below
  const ewdG = own.ewd.image.getContext('2d');
  const drawEWD = v => {
    const g = ewdG, n = P.eng, n1 = v.engineOn ? Math.max(0.2, v.n1 || 0) * 100 : (v.n1 || 0) * 100;
    g.fillStyle = '#000'; g.fillRect(0, 0, 800, 600); g.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const cx = 800 / (n + 1) * (i + 1), cy = 190, r = n === 4 ? 70 : 105, a0 = Math.PI * 0.8, a1 = Math.PI * 2.05, a = a0 + (a1 - a0) * Math.min(n1, 104) / 110;
      g.strokeStyle = '#e8e8e8'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
      g.strokeStyle = '#e03030'; g.beginPath(); g.arc(cx, cy, r, a0 + (a1 - a0) * 101 / 110, a1); g.stroke();
      g.strokeStyle = '#3f3'; g.lineWidth = 7; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8)); g.stroke();
      label(g, n1.toFixed(1), cx + r * 0.35, cy + r * 0.55, n === 4 ? 30 : 40, '#3f3', 700);
      label(g, String(i + 1), cx, cy - r - 22, 26, '#e8e8e8', 700);
    }
    label(g, 'N1 %', 400, 330, 30, '#9ad', 700);
    label(g, 'FLAP ' + ['0', '1', '2', '3', 'VOL'][Math.round(v.flap * 4)], 400, 400, 34, '#e8e8e8', 700);
    label(g, 'BRANDSTOF  ' + (variant === 'a380' ? '182 400' : variant === 'a350' ? '98 300' : '14 200') + ' KG', 400, 470, 30, '#3f3', 700);
    if (!v.engineOn) label(g, 'MOTOREN UIT', 400, 540, 34, AMBER, 800);
    own.ewd.needsUpdate = true;
  };

  let shownHdg = -1, ewdAt = 0;
  return {
    group: G, seat: -C, pickable, shown, shadow: 2.3, sunAt: V(C, -0.45, -0.5), fcu, ov, lamps, gearLampM, ovFaces: sws.map(s => s.f),
    update(v) {
      const blink = v.time % 1 < 0.6;
      for (const m of lamps) { const on = (m.userData.kind === 'w' ? v.flashW : v.flashC) && blink; const map = on ? m.userData.on : m.userData.off; if (m.material.map !== map) { m.material.map = map; m.material.needsUpdate = true; } }
      for (const st of sticks) st.rotation.set(v.ctlP * 0.28, 0, v.ctlR * 0.28);
      for (const t of thrust) t.rotation.x = 0.4 - v.thr * 0.8;
      for (const m of masters) m.rotation.x = v.engineOn ? -0.5 : 0.5;
      flapLever.rotation.x = [-0.35, 0, 0.35][v.sw.flaps];
      for (const {pg, s} of pedals) pg.position.z = -0.85 + s * 0.035 * v.ctlY;
      for (const {id, f, on, off} of sws) { const map = v.sw[id] ? on : off; if (f.material.map !== map) { f.material.map = map; f.material.needsUpdate = true; } }
      park.rotation.y = v.sw.park ? Math.PI / 2 : 0;
      gearPv.position.y = v.sw.gear ? gy - 0.025 : gy + 0.025;
      gearLampM.color.set(v.gearGreen ? '#46ff73' : v.gearRed ? '#ff4a3a' : '#0d2414');
      for (const s of glass) s.material.color.setScalar(v.avionics ? 1 : 0);
      flood.intensity = v.power && v.sw.panel ? 1.1 : 0;
      if (du) {
        const dt = duSt.t ? Math.min(1, v.time - duSt.t) : 0, ff = v.engineOn ? 700 + Math.max(0, (v.n1 - 0.62) / 0.39) * 5600 : 0;
        duSt.t = v.time; duSt.used += ff * P.eng * dt / 3600; duSt.fob = (P.fuel || 98300) - duSt.used;
        if (v.avionics && v.fd) {
          const d = v.fd; duDraw('pfd', d, c => duPFD(c, d, v));
          if (duSt.frame++ % 3 === 0) { duDraw('nd', d, c => duND(c, d)); if (duSt.frame % 30 === 1) duDraw('mfd', d, c => duMFD(c, d)); }
          if (v.time - duSt.at > 0.25) { duSt.at = v.time; duDraw('ewd', d, c => duEWD(c, v, duSt)); duDraw('sd', d, c => duSD(c, v, duSt)); }
        }
      } else if (v.avionics && v.time - ewdAt > 0.25) { ewdAt = v.time; drawEWD(v); }
      if (Math.round(v.hdg) !== shownHdg) { // the autopilot panel: speed and altitude managed (dashes), the heading you fly
        shownHdg = Math.round(v.hdg); const g = fcuCtx.getContext('2d');
        g.fillStyle = '#050505'; g.fillRect(0, 0, 1024, 96);
        [['SPD', '---•', 110], ['HDG', String(shownHdg % 360).padStart(3, '0'), 370], ['ALT', '05000•', 650], ['V/S', '-----', 900]].forEach(([k, val, x]) => {
          label(g, k, x - 70, 48, 26, '#c9cdd1', 700); label(g, val, x + 30, 50, 46, '#ffb02e', 700);
        });
        fcuTex.needsUpdate = true;
      }
    },
  };
}

// ---------- Boeing 787-style cockpit: yokes, two head-up displays, four big screens and a lower one ----------
// Same origin and axes as the Airbus cockpits. Own drawing after the real aircraft, no logos.
function boeing(tex, o = {}) { // o.hud: where the head-up glass hangs, if not the drawn default
  const C = 0.6, R = 2 * C, G = new T.Group(), pickable = [];
  const panelM = mat('#454b52', 0.8, 0.05, true), shieldM = mat('#15171a', 0.95, 0, true), wallM = mat('#8f9296', 0.9, 0, true);
  const roofM = mat('#b0b2b4', 0.9, 0, true), trimM = mat('#383d43', 0.7, 0.1), bezelM = mat('#141619', 0.5, 0.2), blackM = mat('#0b0c0d', 0.6, 0.1);
  const seatM = mat('#5f4f40', 0.7, 0, true), carpetM = mat('#2b2e32', 1, 0, true), metalM = mat('#b9bec4', 0.3, 0.9), gripM = mat('#1b1d20', 0.55, 0.05);
  const ZP = -0.82, L = -0.5, Rt = R + 0.5;

  // side walls with their windows, headliner and floor
  const wall = roundedPath(new T.Shape(), [[-0.95, -1.12], [1.1, -1.12], [1.1, -0.1], [0.66, 0.38], [-0.95, 0.42]], 0.02);
  wall.holes.push(roundedPath(new T.Path(), [[0.02, -0.12], [0.94, -0.12], [0.62, 0.28], [0.02, 0.28]], 0.06));
  wall.holes.push(roundedPath(new T.Path(), [[-0.8, -0.08], [-0.12, -0.08], [-0.12, 0.24], [-0.8, 0.24]], 0.06));
  const wallG = new T.ExtrudeGeometry(wall, {depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2});
  for (const x of [L - 0.02, Rt + 0.02]) { const w = add(G, wallG, wallM, x, 0, 0); w.rotation.y = Math.PI / 2; }
  box(G, Rt - L + 0.1, 0.03, 1.5, roofM, C, 0.43, 0.15);
  box(G, Rt - L + 0.1, 0.03, 2.0, carpetM, C, -1.1, -0.1);

  // windscreen: the 787's two big front panes, thin posts
  const topZ = -0.64, botZ = -1.06, midZ = -1.2;
  beam(G, V(L, 0.38, topZ + 0.02), V(Rt, 0.38, topZ + 0.02), 0.06, 0.06, trimM);
  beam(G, V(C, -0.1, midZ), V(C, 0.38, topZ - 0.04), 0.04, 0.035, trimM);
  for (const x of [L + 0.02, Rt - 0.02]) beam(G, V(x, -0.1, botZ), V(x, 0.36, topZ), 0.06, 0.05, trimM);
  beam(G, V(L, -0.098, botZ), V(C, -0.098, midZ), 0.02, 0.04, trimM);
  beam(G, V(C, -0.098, midZ), V(Rt, -0.098, botZ), 0.02, 0.04, trimM);
  const glassM = new T.MeshStandardMaterial({color: '#c4d8e4', transparent: true, opacity: 0.06, roughness: 0.04, metalness: 0, envMapIntensity: envNow, side: T.DoubleSide, depthWrite: false});
  const pane = pts => { const g = new T.BufferGeometry().setFromPoints(pts); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); add(G, g, glassM).userData.lit = true; };
  pane([V(L, -0.098, botZ), V(C, -0.098, midZ), V(C, 0.38, topZ - 0.04), V(L, 0.38, topZ)]);
  pane([V(C, -0.098, midZ), V(Rt, -0.098, botZ), V(Rt, 0.38, topZ), V(C, 0.38, topZ - 0.04)]);

  // glareshield: mode control panel (autopilot) in the middle, EFIS panels and master lamps at each side
  const hood = roundedPath(new T.Shape(), [[L + 0.03, 0.8], [Rt - 0.03, 0.8], [Rt - 0.03, 1.02], [C, 1.16], [L + 0.03, 1.02]], 0.03);
  const hoodM = add(G, new T.ExtrudeGeometry(hood, {depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3}), shieldM, 0, -0.135, 0);
  hoodM.rotation.x = -Math.PI / 2;
  box(G, Rt - L - 0.06, 0.07, 0.03, shieldM, C, -0.165, ZP + 0.035);
  const mcpC = document.createElement('canvas'); mcpC.width = 1400; mcpC.height = 120;
  const mcpTex = new T.CanvasTexture(mcpC); mcpTex.encoding = T.sRGBEncoding;
  rbox(G, 0.72, 0.062, 0.014, 0.004, mat('#5b636b', 0.7, 0.1), C, -0.165, ZP + 0.052);
  screen(G, mcpTex, 0.7, 0.06, C, -0.165, ZP + 0.0605);
  for (const x of [0.07, R - 0.07]) { // EFIS control panels: two knobs and a row of keys
    rbox(G, 0.16, 0.055, 0.012, 0.004, mat('#5b636b', 0.7, 0.1), x, -0.165, ZP + 0.052);
    for (const dx of [-0.05, 0.05]) cylZ(G, 0.011, 0.016, blackM, x + dx, -0.165, ZP + 0.065);
    for (let i = 0; i < 4; i++) box(G, 0.014, 0.008, 0.006, mat('#d8dadc', 0.6), x - 0.021 + i * 0.014, -0.15, ZP + 0.06);
  }
  const lamps = [];
  for (const [x, kind] of [[-0.3, 'w'], [-0.24, 'c'], [R + 0.24, 'w'], [R + 0.3, 'c']]) {
    const off = lampFace(kind === 'w' ? 'ALARM' : 'OPGELET', kind === 'w' ? RED : AMBER, false);
    const m = screen(G, off, 0.05, 0.022, x, -0.165, ZP + 0.0515);
    m.userData = {kind, off, on: lampFace(kind === 'w' ? 'ALARM' : 'OPGELET', kind === 'w' ? RED : AMBER, true), lit: true};
    lamps.push(m);
    hitBox(G, pickable, 0.06, 0.035, 0.03, x, -0.165, ZP + 0.05, 'm' + kind, kind === 'w' ? 'Alarm (klik: gezien)' : 'Opgelet (klik: gezien)');
  }

  // main panel: four big landscape screens (PFD outside, map inside), standby in the middle, lower centre screen
  box(G, Rt - L - 0.06, 0.47, 0.03, panelM, C, -0.41, ZP);
  const glass = [], shown = [], own = {eicas: canvasTex(800, 600)}; // shown: the live pictures, in du order
  const du = (map, asp, x, y, w, h, uv, parent = G, z = ZP) => {
    rbox(parent, w + 0.028, h + 0.028, 0.02, 0.006, bezelM, x, y, z + 0.02);
    screen(parent, canvasTex(4, 4, g => { g.fillStyle = '#000'; g.fillRect(0, 0, 4, 4); }), w, h, x, y, z + 0.031).userData.dark = true;
    const sw = Math.min(w, h * asp), s = screen(parent, map, sw, sw / asp, x, y, z + 0.032);
    if (uv) { const a = s.geometry.attributes.uv; for (let i = 0; i < 4; i++) a.setXY(i, uv[0] + a.getX(i) * (uv[2] - uv[0]), uv[1] + a.getY(i) * (uv[3] - uv[1])); }
    glass.push(s); shown.push(s);
  };
  const W = 0.3, H = 0.225, ndUV = [0.29, 0, 1, 0.933];
  du(tex.pfd, 4 / 3, -0.16, -0.37, W, H); du(tex.mfd, 284 / 280, 0.17, -0.37, W, H, ndUV);
  du(tex.mfd, 284 / 280, R - 0.17, -0.37, W, H, ndUV); du(tex.pfd, 4 / 3, R + 0.16, -0.37, W, H);
  du(tex.stby, 1, C - 0.13, -0.3, 0.09, 0.09);
  const lc = new T.Group(); lc.position.set(C, -0.53, ZP + 0.06); lc.rotation.x = -0.25; G.add(lc);
  du(own.eicas, 4 / 3, 0, 0, W, H, null, lc, -0.03); // engines and flaps (EICAS)

  // landing gear lever right of the standby, with three green lamps
  const gx = C + 0.17, gy = -0.33;
  const gearPv = new T.Group(); gearPv.position.set(gx, gy, ZP + 0.03); G.add(gearPv);
  cylZ(gearPv, 0.005, 0.05, metalM, 0, 0, 0.025);
  add(gearPv, new T.CylinderGeometry(0.018, 0.018, 0.012, 20).rotateX(Math.PI / 2), mat('#e9ebed', 0.5), 0, 0, 0.055);
  const gearLampM = new T.MeshBasicMaterial({color: '#0d2414'});
  for (let i = 0; i < 3; i++) add(G, new T.CircleGeometry(0.007, 3), gearLampM, gx - 0.06 + (i % 2) * 0.02 - (i === 2 ? 0.01 : 0), gy + 0.06 - (i === 2 ? 0.02 : 0), ZP + 0.017).rotation.z = -Math.PI / 2;
  hitBox(G, pickable, 0.05, 0.1, 0.08, gx, gy, ZP + 0.05, 'gear', 'Landingsgestel');
  cylZ(G, 0.016, 0.02, blackM, C + 0.02, -0.32, ZP + 0.025); // autobrake selector

  // head-up displays: a glass plate in front of each pilot's eyes, hanging from a box in the ceiling
  const hud = o.hud || {xs: [0, R], y: 0, d: 0.32, w: 0.17, h: 0.13}, hudD = hud.d, hudW = hud.w, hudH = hud.h, hudPics = [];
  const hudC = document.createElement('canvas'); hudC.height = 384; hudC.width = Math.round(384 * hudW / hudH);
  const hudTex = new T.CanvasTexture(hudC), hudPPD = hudC.height / (2 * Math.atan(hudH / 2 / hudD) * 180 / Math.PI);
  const hudM = new T.MeshBasicMaterial({map: hudTex, transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false});
  const combM = new T.MeshStandardMaterial({color: '#bfe6cf', transparent: true, opacity: 0.08, roughness: 0.05, side: T.DoubleSide, depthWrite: false});
  for (const x of hud.xs) {
    const h = new T.Group(); h.position.y = hud.y; G.add(h);
    rbox(h, 0.2, 0.08, 0.26, 0.015, trimM, x, 0.38, -0.12);                // the projector in the ceiling
    for (const s of [-1, 1]) beam(h, V(x + s * (hudW / 2 + 0.006), 0.36, -0.22), V(x + s * (hudW / 2 + 0.006), hudH / 2 + 0.01, -hudD), 0.008, 0.008, trimM);
    add(h, new T.PlaneGeometry(hudW, hudH), combM, x, 0, -hudD).userData.lit = true;
    beam(h, V(x - hudW / 2 - 0.006, hudH / 2, -hudD), V(x + hudW / 2 + 0.006, hudH / 2, -hudD), 0.012, 0.012, blackM); // frame top
    const pic = add(h, new T.PlaneGeometry(hudW, hudH), hudM, x, 0, -hudD + 0.002); pic.userData.lit = true; hudPics.push(pic);
    hitBox(h, pickable, hudW, 0.03, 0.02, x, hudH / 2, -hudD, 'hud', 'Head-up display');
  }
  const drawHUD = d => { // conformal: the horizon lies where the real one is, seen through the glass
    const g = hudC.getContext('2d'), w = hudC.width, h = hudC.height, P = hudPPD, grn = '#4dff7a';
    g.clearRect(0, 0, w, h); g.strokeStyle = g.fillStyle = grn; g.lineWidth = 2.5; g.font = '600 20px ui-monospace, Menlo, monospace'; g.textBaseline = 'middle';
    g.save(); g.beginPath(); g.rect(40, 30, w - 80, h - 70); g.clip();
    g.translate(w / 2, h / 2); g.rotate(d.bank); g.translate(0, d.pitch * P);
    g.beginPath(); g.moveTo(-400, 0); g.lineTo(-40, 0); g.moveTo(40, 0); g.lineTo(400, 0); g.stroke();
    for (let p = -20; p <= 20; p += 5) {
      if (!p) continue;
      const y = -p * P; g.setLineDash(p < 0 ? [10, 7] : []);
      g.beginPath(); g.moveTo(-90, y + (p > 0 ? 8 : -8)); g.lineTo(-90, y); g.lineTo(-35, y); g.moveTo(35, y); g.lineTo(90, y); g.lineTo(90, y + (p > 0 ? 8 : -8)); g.stroke();
      g.setLineDash([]); g.textAlign = 'right'; g.fillText(Math.abs(p), -98, y); g.textAlign = 'left'; g.fillText(Math.abs(p), 98, y);
    }
    g.restore();
    g.beginPath(); g.arc(w / 2, h / 2, 8, 0, 7); g.moveTo(w / 2 - 30, h / 2); g.lineTo(w / 2 - 8, h / 2); g.moveTo(w / 2 + 8, h / 2); g.lineTo(w / 2 + 30, h / 2); g.moveTo(w / 2, h / 2 - 8); g.lineTo(w / 2, h / 2 - 18); g.stroke();
    g.strokeRect(14, h / 2 - 16, 70, 32); g.strokeRect(w - 98, h / 2 - 16, 84, 32);
    g.textAlign = 'center'; g.fillText(Math.round(d.kn), 49, h / 2); g.fillText(Math.round(d.ft), w - 56, h / 2);
    g.fillText(String(Math.round(d.hdg) % 360).padStart(3, '0'), w / 2, h - 18); g.strokeRect(w / 2 - 30, h - 32, 60, 28);
    g.fillText((d.vs >= 0 ? '+' : '') + Math.round(d.vs / 10) * 10, w - 56, h / 2 + 34);
    hudTex.needsUpdate = true;
  };

  // overhead panel: push buttons with ON / OFF bars
  const ov = new T.Group(); ov.position.set(C, 0.36, -0.28); ov.rotation.x = -0.32; G.add(ov);
  rbox(ov, 0.8, 0.04, 0.62, 0.01, panelM, 0, 0, 0);
  const btn = (name, on) => canvasTex(128, 112, g => {
    g.fillStyle = '#3d4248'; g.fillRect(0, 0, 128, 112); label(g, name, 64, 22, name.length > 6 ? 18 : 22, '#e6e8ea', 700);
    g.fillStyle = '#16181b'; g.fillRect(18, 44, 92, 58); g.strokeStyle = '#000'; g.lineWidth = 4; g.strokeRect(18, 44, 92, 58);
    label(g, on ? 'ON' : 'OFF', 64, 73, 24, on ? '#e8f2ff' : '#f2b400', 800);
  });
  const sws = [];
  [[['bat', 'BAT', 'Batterij'], ['genL', 'GEN L', 'Generator links'], ['genR', 'GEN R', 'Generator rechts'], ['avn', 'DISPLAYS', 'Avionica (de schermen)'], ['panel', 'PANEL', 'Paneelverlichting'], ['gordels', 'SEATBELT', 'Gordels-lampje in de cabine']],
   [['land', 'LANDING', 'Landingslichten'], ['taxi', 'TAXI', 'Taxilicht'], ['nav', 'NAV', 'Navigatielichten'], ['beacon', 'BEACON', 'Zwaailicht'], ['strobe', 'STROBE', 'Flitslichten'], ['ruitL', 'WINDOW', 'Ruitverwarming']]]
    .forEach((row, r) => row.forEach(([id, name, tip], i) => {
      const x = -0.3 + i * 0.12, z = -0.26 + r * 0.09, on = btn(name, true), off = btn(name, false);
      const f = add(ov, new T.PlaneGeometry(0.05, 0.044), new T.MeshBasicMaterial({map: off, toneMapped: false}), x, -0.021, z);
      f.rotation.x = Math.PI / 2; f.userData.lit = true;
      hitBox(ov, pickable, 0.06, 0.03, 0.055, x, -0.02, z, id, tip);
      sws.push({id, f, on, off});
    }));
  for (let i = 0; i < 30; i++) box(ov, 0.03, 0.004, 0.024, blackM, -0.33 + (i % 10) * 0.073, -0.021, 0.02 + Math.floor(i / 10) * 0.075);

  // pedestal: keypads and cursor pads, two thrust levers, speed brake, flaps, fuel switches, parking brake
  const ped = new T.Group(); ped.position.set(C, -0.66, -0.45); ped.rotation.x = 0.12; G.add(ped);
  const pw = 0.42;
  box(ped, pw, 0.03, 0.75, panelM, 0, 0, 0); box(ped, pw, 0.5, 0.75, trimM, 0, -0.26, 0.02);
  for (const s of [-1, 1]) {
    const k = canvasTex(256, 200, g => { // multifunction keypad: letters and numbers
      g.fillStyle = '#3a3f45'; g.fillRect(0, 0, 256, 200);
      for (let i = 0; i < 40; i++) { g.fillStyle = '#20232a'; g.fillRect(10 + (i % 8) * 30, 12 + Math.floor(i / 8) * 37, 26, 30); }
    });
    const m = add(ped, new T.PlaneGeometry(0.15, 0.115), new T.MeshStandardMaterial({map: k, roughness: 0.7}), s * 0.105, 0.016, -0.28); m.rotation.x = -Math.PI / 2;
    rbox(ped, 0.1, 0.03, 0.1, 0.012, gripM, s * 0.13, 0.025, 0.27);          // cursor control: a palm rest
    box(ped, 0.06, 0.003, 0.045, mat('#2c3036', 0.3, 0.2), s * 0.13, 0.041, 0.26); // and its touch pad
  }
  const lever = (x, len, knob) => { const pv = new T.Group(); pv.position.set(x, 0.02, -0.04); ped.add(pv); beam(pv, V(0, 0, 0), V(0, len, 0), 0.012, 0.012, metalM); knob(pv); return pv; };
  const thrust = [-0.045, 0.045].map(x => lever(x, 0.15, p => { rbox(p, 0.05, 0.03, 0.04, 0.01, gripM, 0, 0.16, 0); box(p, 0.012, 0.01, 0.008, mat('#c9ccd0', 0.5), 0, 0.17, 0.02); }));
  hitBox(ped, pickable, 0.16, 0.2, 0.12, 0, 0.1, -0.04, 'thr', 'Gashendels (W en S)');
  const flapLever = lever(pw / 2 - 0.05, 0.1, p => { const k = rbox(p, 0.05, 0.016, 0.03, 0.006, mat('#e2e4e6', 0.5), 0, 0.105, 0); k.rotation.z = 0.15; });
  hitBox(ped, pickable, 0.06, 0.14, 0.1, pw / 2 - 0.05, 0.07, -0.04, 'flaps', 'Flaps');
  lever(-pw / 2 + 0.05, 0.09, p => rbox(p, 0.03, 0.03, 0.03, 0.006, mat('#7a7f86', 0.5), 0, 0.095, 0)); // speed brake
  const masters = [];
  for (const x of [-0.03, 0.03]) {
    const pv = new T.Group(); pv.position.set(x, 0.02, 0.12); ped.add(pv);
    beam(pv, V(0, 0, 0), V(0, 0.035, 0), 0.008, 0.008, metalM); rbox(pv, 0.016, 0.022, 0.016, 0.004, mat('#d6d8da', 0.5), 0, 0.042, 0);
    masters.push(pv);
  }
  hitBox(ped, pickable, 0.1, 0.07, 0.06, 0, 0.04, 0.12, 'cond', 'Brandstofkranen (motoren aan/uit)');
  const park = new T.Group(); park.position.set(-pw / 2 + 0.05, 0.02, 0.15); ped.add(park);
  beam(park, V(0, 0, 0), V(0, 0.04, 0), 0.01, 0.01, metalM); rbox(park, 0.035, 0.012, 0.02, 0.004, mat('#c8302a', 0.6), 0, 0.045, 0);
  hitBox(ped, pickable, 0.06, 0.06, 0.06, -pw / 2 + 0.05, 0.03, 0.15, 'park', 'Parkeerrem');

  // control columns with Boeing-style yokes, side consoles with a tablet (EFB) and the tiller
  const cols = [];
  for (const x of [0, R]) {
    const col = new T.Group(); col.position.set(x, -1.08, -0.56); G.add(col);
    beam(col, V(0, 0, 0), V(0, 0.5, 0.02), 0.06, 0.06, trimM);
    const yoke = new T.Group(); yoke.position.set(0, 0.52, 0.05); col.add(yoke);
    rbox(yoke, 0.09, 0.07, 0.05, 0.015, trimM, 0, 0, 0);                      // the hub
    beam(yoke, V(-0.13, 0, 0.01), V(0.13, 0, 0.01), 0.026, 0.024, gripM);       // the bar
    for (const s of [-1, 1]) beam(yoke, V(s * 0.13, -0.005, 0.01), V(s * 0.15, 0.11, 0.01), 0.032, 0.03, gripM); // the horns
    box(yoke, 0.05, 0.03, 0.006, mat('#d6d8da', 0.5), 0, 0.005, 0.03);           // the clip for the checklist
    cols.push({col, yoke});
  }
  for (const sx of [L + 0.11, Rt - 0.11]) {
    box(G, 0.17, 0.5, 0.75, trimM, sx, -0.86, -0.3); box(G, 0.17, 0.02, 0.75, panelM, sx, -0.6, -0.3);
  }
  add(G, new T.TorusGeometry(0.035, 0.008, 8, 20).rotateX(Math.PI / 2), gripM, L + 0.11, -0.585, -0.55);
  const efb = canvasTex(400, 300, g => { // a taxi chart on the tablet by the side window
    g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, 400, 300); g.strokeStyle = '#2b2b2b'; g.lineWidth = 14;
    g.beginPath(); g.moveTo(30, 230); g.lineTo(370, 120); g.moveTo(60, 60); g.lineTo(330, 270); g.stroke();
    g.strokeStyle = '#e8c14a'; g.lineWidth = 3; g.beginPath(); g.moveTo(20, 170); g.lineTo(380, 170); g.moveTo(200, 20); g.lineTo(200, 290); g.stroke();
    label(g, 'TAXIKAART', 90, 22, 20, '#2b2b2b', 700);
  });
  for (const [x, ry] of [[L + 0.04, Math.PI / 2], [Rt - 0.04, -Math.PI / 2]]) {
    rbox(G, 0.012, 0.17, 0.22, 0.008, bezelM, x, -0.3, -0.25);
    const e = screen(G, efb, 0.2, 0.15, x + (ry > 0 ? 0.007 : -0.007), -0.3, -0.25); e.rotation.y = ry; glass.push(e);
  }

  // rudder pedals, seats, panel flood light
  const pedals = [];
  box(G, Rt - L - 0.06, 0.5, 0.03, trimM, C, -0.88, ZP - 0.2);
  for (const cx of [0, R]) for (const s of [-1, 1]) {
    const pg = new T.Group(); pg.position.set(cx + s * 0.1, -1.0, -0.85); G.add(pg);
    const p = rbox(pg, 0.08, 0.16, 0.02, 0.008, gripM, 0, 0, 0); p.rotation.x = -0.4;
    pedals.push({pg, s});
  }
  for (const x of [0, R]) {
    rbox(G, 0.52, 0.12, 0.52, 0.04, seatM, x, -0.7, 0.18);
    const back = rbox(G, 0.52, 0.72, 0.12, 0.05, seatM, x, -0.28, 0.48); back.rotation.x = 0.14;
    rbox(G, 0.28, 0.17, 0.1, 0.04, seatM, x, 0.15, 0.56);
  }
  const flood = new T.PointLight(0xffe2bd, 0, 2.2, 2); flood.position.set(C, 0.2, -0.5); G.add(flood);

  // EICAS: two round N1 dials with their number in a box, flaps, gear and fuel beside
  const eG = own.eicas.image.getContext('2d');
  const drawEICAS = v => {
    const g = eG, n1 = (v.engineOn ? Math.max(0.2, v.n1 || 0) : v.n1 || 0) * 100;
    g.fillStyle = '#000'; g.fillRect(0, 0, 800, 600); g.lineCap = 'round';
    for (const cx of [130, 340]) {
      const cy = 160, r = 85, a0 = Math.PI, a1 = Math.PI * 2.1, a = a0 + (a1 - a0) * Math.min(n1, 110) / 110;
      g.fillStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, r, a0, a); g.fill();
      g.strokeStyle = '#e8e8e8'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
      g.strokeStyle = '#e03030'; g.beginPath(); g.arc(cx, cy, r, a0 + (a1 - a0) * 104 / 110, a1); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.stroke();
      g.strokeStyle = '#e8e8e8'; g.lineWidth = 3; g.strokeRect(cx - 50, cy + 18, 100, 44); label(g, n1.toFixed(1), cx, cy + 41, 34, '#fff', 700);
    }
    label(g, 'N1', 235, 330, 30, '#5cf', 700);
    label(g, 'FLAPS ' + ['OP', '5', '15', '20', '30'][Math.round(v.flap * 4)], 640, 120, 32, '#e8e8e8', 700);
    label(g, 'GEAR', 600, 200, 30, '#5cf', 700); label(g, v.gearGreen ? 'DOWN' : v.gearRed ? 'TRANSIT' : 'UP', 700, 200, 30, v.gearGreen ? '#3f3' : v.gearRed ? AMBER : '#e8e8e8', 700);
    label(g, 'BRANDSTOF', 640, 290, 28, '#5cf', 700); label(g, '42 800 KG', 640, 335, 32, '#fff', 700);
    if (!v.engineOn) label(g, 'MOTOREN UIT', 640, 470, 32, AMBER, 800);
    own.eicas.needsUpdate = true;
  };
  const drawMCP = hdg => { // autopilot panel: speed, heading, vertical speed and altitude windows, mode keys
    const g = mcpC.getContext('2d');
    g.fillStyle = '#5b636b'; g.fillRect(0, 0, 1400, 120);
    [['IAS/MACH', '250', 150], ['HEADING', String(hdg % 360).padStart(3, '0'), 560], ['VERT SPD', '    ', 900], ['ALTITUDE', '5000', 1230]].forEach(([k, val, x]) => {
      label(g, k, x, 22, 18, '#eef0f2', 700); g.fillStyle = '#050505'; g.fillRect(x - 70, 38, 140, 52); label(g, val, x, 66, 40, '#f0f4f8', 600);
    });
    ['A/T', 'LNAV', 'VNAV', 'FLCH'].forEach((t, i) => { g.fillStyle = '#2a2e33'; g.fillRect(250 + i * 62, 50, 54, 36); label(g, t, 277 + i * 62, 68, 15, '#e6e8ea', 700); });
    ['LOC', 'APP', 'A/P'].forEach((t, i) => { g.fillStyle = '#2a2e33'; g.fillRect(670 + i * 62, 50, 54, 36); label(g, t, 697 + i * 62, 68, 15, '#e6e8ea', 700); });
    mcpTex.needsUpdate = true;
  };

  let shownHdg = -1, eicasAt = 0;
  return {
    group: G, seat: -C, pickable, shown, hudPics, lamps, ov, ovFaces: sws.map(s => s.f), shadow: 2.3, sunAt: V(C, -0.45, -0.5),
    update(v) {
      const blink = v.time % 1 < 0.6;
      for (const m of lamps) { const on = (m.userData.kind === 'w' ? v.flashW : v.flashC) && blink; const map = on ? m.userData.on : m.userData.off; if (m.material.map !== map) { m.material.map = map; m.material.needsUpdate = true; } }
      for (const {col, yoke} of cols) { col.rotation.x = v.ctlP * 0.18; yoke.rotation.z = v.ctlR * 1.2; }
      for (const t of thrust) t.rotation.x = 0.4 - v.thr * 0.8;
      for (const m of masters) m.rotation.x = v.engineOn ? -0.5 : 0.5;
      flapLever.rotation.x = [-0.35, 0, 0.35][v.sw.flaps];
      for (const {pg, s} of pedals) pg.position.z = -0.85 + s * 0.035 * v.ctlY;
      for (const {id, f, on, off} of sws) { const map = v.sw[id] ? on : off; if (f.material.map !== map) { f.material.map = map; f.material.needsUpdate = true; } }
      park.rotation.x = v.sw.park ? 0.6 : -0.2;
      gearPv.position.y = v.sw.gear ? gy - 0.025 : gy + 0.025;
      gearLampM.color.set(v.gearGreen ? '#46ff73' : v.gearRed ? '#ff4a3a' : '#0d2414');
      for (const s of glass) s.material.color.setScalar(v.avionics ? 1 : 0);
      flood.intensity = v.power && v.sw.panel ? 1.1 : 0;
      const hudOn = v.avionics && v.sw.hud !== 0 && v.fd;
      hudM.visible = !!hudOn; if (hudOn) drawHUD(v.fd);
      if (v.avionics && v.time - eicasAt > 0.25) { eicasAt = v.time; drawEICAS(v); }
      if (Math.round(v.hdg) !== shownHdg) { shownHdg = Math.round(v.hdg); drawMCP(shownHdg); }
    },
  };
}

// ---------- A320 with a real flight deck: "A320 Cockpit 2" by davidmarton1987 (sketchfab.com, CC BY 4.0) ----------
// models/A320-cockpit.glb is that model (a whole A320 at 1:4.1) cut down to the flight deck and Draco-compressed.
// The drawn A320 cockpit shows until it has loaded; after that only its live screens and click areas stay.
const A320 = {S: 4.1, eye: V(-0.125, 0.175, 0.6), // model units to metres; the captain's eye in model units
  n: V(0, 0.28, 0.96), d: 0.4098, // the plane all six screens lie on (n·p = d), a little behind the panel's face
  screens: [[-0.1504, 0.0827], [-0.0962, 0.0827], [0.0029, 0.0823], [0.0026, 0.0371], [0.0949, 0.0827], [0.1491, 0.0827]], // x, y of each centre, in AIRBUS.a320 order
  sticks: ['Object_61', 'Object_63']};
function a320(tex) {
  const cp = airbus(tex, 'a320'), sticks = [];
  const loader = new T.GLTFLoader(), draco = new T.DRACOLoader();
  draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/libs/draco/gltf/'); loader.setDRACOLoader(draco);
  loader.load('models/A320-cockpit.glb', g => {
    const stay = new Set(cp.shown.flatMap(s => [s.back, s.pic]));
    cp.group.traverse(o => { if (o.isMesh && o.visible && !stay.has(o)) o.visible = false; });
    const m = g.scene, S = A320.S; m.scale.setScalar(S); m.position.copy(A320.eye).multiplyScalar(-S);
    let i = 0; m.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; keep('a320-' + i++, o.material); } });
    cp.group.add(m); cp.group.updateMatrixWorld(true);
    const tilt = -Math.atan2(A320.n.y, A320.n.z);
    cp.shown.forEach(({back, pic}, k) => { // onto the model's screens; the bigger black back fills the recess, the panel hides the rest
      const [x, y] = A320.screens[k], c = V(x, y, (A320.d - A320.n.y * y) / A320.n.z).sub(A320.eye).multiplyScalar(S);
      back.position.copy(c).addScaledVector(A320.n, 0.0012).addScaledVector(V(0, A320.n.z, -A320.n.y), -0.01); back.scale.set(1.1, 1.3, 1);
      pic.position.copy(c).addScaledVector(A320.n, 0.0025);
      back.rotation.x = pic.rotation.x = tilt;
    });
    for (const name of A320.sticks) { // turn about the bottom of each sidestick
      const o = m.getObjectByName(name); if (!o) continue;
      const b = new T.Box3().setFromObject(o), p = new T.Group(); o.parent.add(p);
      p.position.copy(o.parent.worldToLocal(V((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2))); p.attach(o); sticks.push(p);
    }
  });
  const update = cp.update;
  cp.update = v => { update(v); for (const p of sticks) p.rotation.set(v.ctlP * 0.28, 0, v.ctlR * 0.28); };
  return cp;
}

// ---------- 787 with a real flight deck: "Boeing 787 Dreamliner Cockpit" by ElijahPD7000 (sketchfab.com, CC BY 4.0) ----------
// models/B787-cockpit.glb is that model without its stray parts, SketchUp back faces and HUD print, coloured (it had no textures).
// The drawn 787 cockpit shows until it has loaded; after that only its live pictures, HUD symbols and click areas stay.
const B787 = {eye: V(-0.46, 1.24, -1.18), // the captain's eye in model metres (three.js axes), in line with his HUD glass
  n: [V(0, 0.259, 0.966), V(0, 0.94, 0.342)], // the main panel's screens, the forward pedestal's screen
  screens: [[-0.5745, 0.6895, -2.071, 0], [-0.2285, 0.6895, -2.071, 0], [0.226, 0.6895, -2.071, 0], [0.5715, 0.6895, -2.071, 0],
    [0.001, 0.769, -2.09, 0, 0.67], [-0.0035, 0.509, -1.906, 1]], // x, y, z of each centre, plane, scale; in boeing()'s du order
  hud: {xs: [0, 0.92], y: 0, d: 0.415, w: 0.31, h: 0.18},
  picks: {thr: [0, 1.57, 0.6], flaps: [0.085, 1.5, 0.555], cond: [-0.012, 1.485, 0.52], park: [-0.165, 1.516, 0.48], gear: [0.025, 2.07, 0.63]}, // Blender axes (x, fwd, up)
  lamps: [[-0.8, 2.02, 0.86], [-0.74, 2.02, 0.86], [0.74, 2.02, 0.86], [0.8, 2.02, 0.86]]}; // master warning / caution, both sides
const rel787 = ([x, y, z]) => V(x, z, -y).sub(B787.eye); // a point in the model's Blender axes, in cockpit axes
function b787(tex) {
  const cp = boeing(tex, {hud: B787.hud}), turn = [];
  const loader = new T.GLTFLoader(), draco = new T.DRACOLoader();
  draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/libs/draco/gltf/'); loader.setDRACOLoader(draco);
  loader.load('models/B787-cockpit.glb', g => {
    const stay = new Set([...cp.shown, ...cp.hudPics, ...cp.lamps, ...cp.ovFaces]);
    cp.group.traverse(o => { if (o.isMesh && o.visible && !stay.has(o)) o.visible = false; });
    const m = g.scene; m.position.copy(B787.eye).negate();
    let i = 0; m.traverse(o => {
      if (!o.isMesh) return;
      const glass = o.material.transparent; o.castShadow = !glass; o.receiveShadow = true; if (glass) o.material.depthWrite = false;
      keep('b787-' + i++, o.material);
    });
    cp.group.add(m); cp.group.updateMatrixWorld(true);
    cp.shown.forEach((s, k) => { // onto the model's screens
      const [x, y, z, p, sc = 1.03] = B787.screens[k], n = B787.n[p];
      cp.group.add(s); s.position.set(x, y, z).sub(B787.eye).addScaledVector(n, 0.003);
      s.rotation.set(-Math.atan2(n.y, n.z), 0, 0); s.scale.setScalar(sc);
    });
    for (const o of cp.pickable) { const p = B787.picks[o.userData.pick]; if (p) { cp.group.add(o); o.position.copy(rel787(p)); o.rotation.set(0, 0, 0); } }
    const lampHits = cp.pickable.filter(o => /^m[wc]$/.test(o.userData.pick)); // made right after each lamp, so in the same order
    cp.lamps.forEach((m, k) => { for (const o of [m, lampHits[k]]) { cp.group.add(o); o.position.copy(rel787(B787.lamps[k])); o.rotation.set(-0.3, 0, 0); } });
    cp.ov.position.set(0.46, 0.256, 0.117); cp.ov.rotation.set(-0.512, 0, 0); // the light and power buttons onto the front of the model's overhead panel
    for (const side of 'LR') { // the column tilts about its foot, the wheel turns about its hub
      const col = m.getObjectByName('col' + side), yoke = m.getObjectByName('yoke' + side); if (!col || !yoke) continue;
      const cb = new T.Box3().setFromObject(col), yc = new T.Box3().setFromObject(yoke).getCenter(V()), cpv = new T.Group(), ypv = new T.Group();
      col.parent.add(cpv); cpv.position.copy(col.parent.worldToLocal(V((cb.min.x + cb.max.x) / 2, cb.min.y, (cb.min.z + cb.max.z) / 2)));
      cpv.updateMatrixWorld(true); cpv.attach(col); cpv.add(ypv); ypv.position.copy(cpv.worldToLocal(yc)); ypv.updateMatrixWorld(true); ypv.attach(yoke);
      turn.push([cpv, ypv]);
    }
  });
  const update = cp.update;
  cp.update = v => { update(v); for (const [c, y] of turn) { c.rotation.x = v.ctlP * 0.18; y.rotation.z = v.ctlR * 1.2; } };
  return cp;
}

// ---------- Own flight decks, built in Blender after the real type: models/<TYPE>-cockpit.glb (scratchpad ck/deck.py) ----------
// The model carries named markers: scr_<i> (live screens, in AIRBUS order), lamp_<k>, fcu, ov, pick_<id>, and the moving parts
// thr_<i>, flap, mast_<i>, park, gear, stick_L/R, pedal_<k>, gearlamp_<k>. Their rest pose is the drawn cockpit's zero.
function deck(tex, variant) {
  const cp = airbus(tex, variant), part = {}, glowM = [], paleM = [];
  const loader = new T.GLTFLoader(), draco = new T.DRACOLoader();
  draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/libs/draco/gltf/'); loader.setDRACOLoader(draco);
  loader.load('models/' + variant.toUpperCase() + '-cockpit.glb', g => {
    const stay = new Set([...cp.shown.map(s => s.pic), ...cp.lamps, ...cp.ovFaces, cp.fcu]);
    cp.group.traverse(o => { if (o.isMesh && o.visible && !stay.has(o)) o.visible = false; });
    const m = g.scene; cp.group.add(m); cp.group.updateMatrixWorld(true);
    let i = 0; m.traverse(o => {
      if (!o.isMesh) return;
      const glass = o.material.transparent; o.castShadow = !glass; o.receiveShadow = true; if (glass) o.material.depthWrite = false;
      keep(variant + '-' + i++, o.material);
      if (o.material.aoMap) o.material.aoMapIntensity = 1.3;   // a little deeper in the corners than the bake alone
      // the white panel lettering is lit from inside at night (integral lighting): keep its daytime glow to scale it
      if (/^(text|lcdtxt)/.test(o.material.name) && !glowM.includes(o.material)) { o.material.userData.glow = o.material.emissive.clone(); glowM.push(o.material); }
      if (/^(wall|roof)/.test(o.material.name) && !paleM.includes(o.material)) { o.material.userData.day = o.material.color.clone(); paleM.push(o.material); }
    });
    const inv = new T.Matrix4().copy(cp.group.matrixWorld).invert(), sc = V();
    const at = (name, o) => { const n = m.getObjectByName(name); if (!n || !o) return; cp.group.add(o); new T.Matrix4().multiplyMatrices(inv, n.matrixWorld).decompose(o.position, o.quaternion, sc); };
    cp.shown.forEach((s, k) => at('scr_' + k, s.pic));
    // the glass over each screen: black and added on top, so it only shows reflections of the room and the sun
    const glareM = keep(variant + '-glare', new T.MeshStandardMaterial({color: 0x000000, roughness: 0.12, metalness: 0, transparent: true, blending: T.AdditiveBlending, depthWrite: false}));
    for (const s of cp.shown) { const p = s.pic.geometry.parameters; add(s.pic, new T.PlaneGeometry(p.width, p.height), glareM, 0, 0, 0.0015); }
    if (m.getObjectByName('isis')) { // the standby instrument shows the page's standby picture
      const st = screen(cp.group, tex.stby, 0.082, 0.082, 0, 0, 0); at('isis', st); add(st, new T.PlaneGeometry(0.082, 0.082), glareM, 0, 0, 0.0015);
    }
    const lampHits = cp.pickable.filter(o => /^m[wc]$/.test(o.userData.pick)); // made right after each lamp, so in the same order
    cp.lamps.forEach((l, k) => { at('lamp_' + k, l); at('lamp_' + k, lampHits[k]); });
    at('fcu', cp.fcu); at('ov', cp.ov);
    for (const o of cp.pickable) if (m.getObjectByName('pick_' + o.userData.pick)) at('pick_' + o.userData.pick, o);
    m.traverse(o => { if (/^gearlamp_/.test(o.name) && o.isMesh) o.material = cp.gearLampM; });
    const get = n => m.getObjectByName(n), list = p => { const r = []; for (let k = 0; get(p + k); k++) r.push(get(p + k)); return r; };
    Object.assign(part, {thr: list('thr_'), mast: list('mast_'), pedal: list('pedal_'), stick: [get('stick_L'), get('stick_R')].filter(Boolean),
      flap: get('flap'), park: get('park'), gear: get('gear')});
    part.gearY = part.gear && part.gear.position.y; part.pedalZ = part.pedal.map(p => p.position.z);
  });
  const update = cp.update;
  cp.update = v => {
    update(v); if (!part.thr) return;
    // night: the lettering glows warm white while the panel lights are on
    const night = Math.min(1, Math.max(0, (0.12 - v.sun.dot(v.skyUp)) / 0.2)), lit = v.power && v.sw.panel ? night : 0;
    for (const m of paleM) m.color.copy(m.userData.day).multiplyScalar(1 - 0.8 * night); // the flood light would make the light linings glow grey in the dark
    for (const m of glowM) { const k = /^lcd/.test(m.name) ? 1 : 1 + 5 * lit; m.emissive.copy(m.userData.glow).multiplyScalar(k); }
    for (const t of part.thr) t.rotation.x = 0.4 - v.thr * 0.8;
    for (const t of part.mast) t.rotation.x = v.engineOn ? -0.5 : 0.5;
    for (const t of part.stick) t.rotation.set(v.ctlP * 0.28, 0, v.ctlR * 0.28);
    part.pedal.forEach((p, k) => { p.position.z = part.pedalZ[k] + (k % 2 ? 1 : -1) * 0.035 * v.ctlY; });
    if (part.flap) part.flap.rotation.x = [-0.35, 0, 0.35][v.sw.flaps];
    if (part.park) part.park.rotation.y = v.sw.park ? Math.PI / 2 : 0;
    if (part.gear) part.gear.position.y = part.gearY + (v.sw.gear ? -0.025 : 0.025);
  };
  return cp;
}

const BUILDERS = {kingair: kingAir, cabin, airbus, boeing, a320, b787, deck};
window.Cockpit = {create: (canvas, screens) => new Layer(canvas, screens), types: Object.keys(BUILDERS)};
})();
