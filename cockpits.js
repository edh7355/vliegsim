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
function mat(hex, rough = 0.8, metal = 0.05, bump = false) {
  const key = [hex, rough, metal, bump].join();
  if (!mats.has(key)) {
    mats.set(key, new T.MeshStandardMaterial({
      color: new T.Color(hex).convertSRGBToLinear(), roughness: rough, metalness: metal, envMapIntensity: 0.5,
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
    this.sun.intensity = v.sun.y > -0.05 ? 1.7 : 0;
    for (const k of v.dirty) this.tex[k].needsUpdate = true;
    this.cp.update(v);
    r.render(this.scene, cam);
  }
  pick(x, y) { // what part of the cockpit is under the mouse (for the master lamps)
    const c = this.renderer.domElement;
    this.ray.setFromCamera({x: x / c.clientWidth * 2 - 1, y: -(y / c.clientHeight) * 2 + 1}, this.camera);
    const hit = this.ray.intersectObjects(this.cp.pickable, false)[0];
    return hit ? hit.object.userData.pick : null;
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
    Object.assign(m.userData, {pick: kind === 'w' ? 'mw' : 'mc', kind, on, off}); lamps.push(m); pickable.push(m);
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
    screen(G, map, w, h, x, y, -0.7525);
    for (let i = 0; i < 12; i++) rbox(G, 0.016, 0.008, 0.006, 0.002, keyM, x - w / 2 + w * (i + 0.5) / 12, y - h / 2 - 0.022, -0.751);
    for (const sx of [-1, 1]) for (const dy of [0.07, 0, -0.07]) cylZ(G, 0.0085, 0.014, knobM, x + sx * (bw / 2 - 0.015), y + dy * h / 0.19, -0.746);
  };
  display(0, -0.345, 0.25, 0.1875, tex.pfd);
  display(C, -0.335, 0.30, 0.225, tex.mfd);
  display(0.72, -0.345, 0.25, 0.1875, tex.pfd);
  rbox(G, 0.112, 0.112, 0.02, 0.008, bezelM, -0.245, -0.3, -0.765);       // standby instrument
  screen(G, tex.stby, 0.09, 0.09, -0.245, -0.3, -0.7545);
  // annunciator strip under the middle screen, redrawn when a lamp changes
  const ann = canvasTex(600, 100), annCtx = ann.image.getContext('2d');
  rbox(G, 0.31, 0.058, 0.012, 0.004, bezelM, C, -0.548, -0.77);
  screen(G, ann, 0.3, 0.05, C, -0.548, -0.7635);
  // toggle switches either side
  const toggles = (x0, y, n) => { for (let i = 0; i < n; i++) {
    const x = x0 + i * 0.032; rbox(G, 0.022, 0.03, 0.006, 0.002, blackM, x, y, -0.773);
    const s = cylZ(G, 0.003, 0.022, metalM, x, y + 0.004, -0.762); s.rotation.x = Math.PI / 2 - 0.35;
  } };
  toggles(-0.31, -0.42, 4); toggles(-0.31, -0.5, 4); toggles(0.9, -0.42, 5); toggles(0.9, -0.5, 5);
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
  // seats
  for (const x of [0, 0.72]) {
    rbox(G, 0.48, 0.11, 0.5, 0.04, leatherM, x, -0.68, 0.16);
    const back = rbox(G, 0.48, 0.66, 0.11, 0.05, leatherM, x, -0.3, 0.44); back.rotation.x = 0.16;
    rbox(G, 0.26, 0.16, 0.09, 0.04, leatherM, x, 0.1, 0.52);
  }

  let annKey = '', clockText = '';
  return {
    group: G, seat: -C, pickable,
    update(v) {
      const blink = v.time % 1 < 0.6;
      for (const m of lamps) { const on = (m.userData.kind === 'w' ? v.flashW : v.flashC) && blink; const map = on ? m.userData.on : m.userData.off; if (m.material.map !== map) { m.material.map = map; m.material.needsUpdate = true; } }
      for (const {col, yk} of yokes) { col.position.z = -0.775 + v.ctlP * 0.06; yk.rotation.z = v.ctlR * 0.6; }
      power.forEach(l => { l.rotation.x = 0.45 - v.thr * 0.9; });
      cond.forEach(l => { l.rotation.x = v.engineOn ? -0.35 : 0.45; });
      const key = Object.entries(v.lamps).map(([k, on]) => on ? k : '').join();
      if (key !== annKey) {
        annKey = key; const g = annCtx;
        g.fillStyle = '#0a0b0c'; g.fillRect(0, 0, 600, 100);
        [['oilL', 'L OLIEDRUK', RED], ['oilR', 'R OLIEDRUK', RED], ['stall', 'OVERTREK', RED], ['genL', 'L GENERATOR', AMBER], ['genR', 'R GENERATOR', AMBER], ['brake', 'REMMEN', AMBER]]
          .forEach(([k, t, col], i) => {
            const x = 6 + (i % 3) * 198, y = 6 + Math.floor(i / 3) * 46, on = v.lamps[k];
            g.fillStyle = on ? col : '#17191c'; g.fillRect(x, y, 190, 40);
            label(g, t, x + 95, y + 21, 21, on ? (col === RED ? '#fff' : '#2a1d00') : '#41464d');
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
