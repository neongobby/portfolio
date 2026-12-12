// Groupe électrogène diesel construit en géométries procédurales (aucun fichier 3D).
// Contrat avec le moteur d'animation : buildModel() -> { root, frame, parts, meshes, dispose }
// parts[id] = { group, explode:Vector3, anchor:Vector3, center:Vector3, mats:[], update?(k) }
// Repère : x = longueur (alternateur à gauche, radiateur à droite), y = haut, z = face avant.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// [couleur, métal, rugosité, émissif, intensité]
const DEF = {
  yellow: [0xf3b30f, .35, .42], steel: [0xb9c0c8, .92, .28], alu: [0x8f969f, .85, .4],
  dark: [0x2a2b33, .55, .5], black: [0x0e0e12, .35, .62], copper: [0xc2692a, .9, .3],
  green: [0x15846e, .25, .55], red: [0xc8372d, .3, .5], rubber: [0x1b1b20, .1, .85],
  screen: [0x07140f, .1, .3, 0x15a58a, 1.2], violet: [0x8052ff, .2, .4, 0x8052ff, 1.1],
};
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Y = V(0, 1, 0);

class Part {
  constructor(id) { this.id = id; this.mats = {}; this.items = []; this.subGroups = {}; }
  mat(kind) { // suffixe G = variante « fantôme » (transparence pilotée par update())
    if (!this.mats[kind]) {
      const d = DEF[kind.replace(/G$/, '')];
      const m = new THREE.MeshStandardMaterial({ color: d[0], metalness: d[1], roughness: d[2], emissive: d[3] || 0, emissiveIntensity: d[4] || 0 });
      m.userData.mul = 1; this.mats[kind] = m;
    }
    return this.mats[kind];
  }
  add(geo, kind, pos, rot, sub) {
    const m = new THREE.Matrix4().compose(V(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot || [0, 0, 0]))), V(1, 1, 1));
    geo.applyMatrix4(m); this.items.push({ geo, kind, sub: sub || 'main' }); return this;
  }
  box(kind, [w, h, d], pos, o = {}) { return this.add(new RoundedBoxGeometry(w, h, d, 2, o.r ?? Math.min(.05, w / 4, h / 4, d / 4)), kind, pos, o.rot, o.sub); }
  cyl(kind, r, len, axis, pos, o = {}) {
    const g = new THREE.CylinderGeometry(o.r2 ?? r, r, len, o.seg || 28, 1, !!o.open);
    if (axis === 'x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
    return this.add(g, kind, pos, o.rot, o.sub);
  }
  tor(kind, R, t, axis, pos, o = {}) {
    const g = new THREE.TorusGeometry(R, t, 12, 36);
    if (axis === 'x') g.rotateY(Math.PI / 2); else if (axis === 'y') g.rotateX(Math.PI / 2);
    return this.add(g, kind, pos, o.rot, o.sub);
  }
  ring(kind, r0, r1, len, pos, o = {}) { // couronne pleine d'axe x (laminations du stator)
    const g = new THREE.LatheGeometry([[r0, -len / 2], [r1, -len / 2], [r1, len / 2], [r0, len / 2], [r0, -len / 2]].map(p => new THREE.Vector2(...p)), 40);
    g.rotateZ(Math.PI / 2); return this.add(g, kind, pos, null, o.sub);
  }
  tube(kind, r, pts, o = {}) { // polyligne de tuyaux
    for (let i = 0; i < pts.length - 1; i++) {
      const a = V(...pts[i]), b = V(...pts[i + 1]), d = b.clone().sub(a), L = d.length();
      const g = new THREE.CylinderGeometry(r, r, L, 14);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()));
      g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      this.items.push({ geo: g, kind, sub: o.sub || 'main' });
      if (i) { const s = new THREE.SphereGeometry(r, 14, 10); s.translate(a.x, a.y, a.z); this.items.push({ geo: s, kind, sub: o.sub || 'main' }); }
    }
    return this;
  }
  build(meshes) {
    const root = new THREE.Group(); root.name = this.id; const groups = { main: root };
    const buckets = {};
    this.items.forEach(it => ((buckets[it.sub] ||= {})[it.kind] ||= []).push(it.geo));
    for (const sub in buckets) {
      if (!groups[sub]) { groups[sub] = new THREE.Group(); groups[sub].name = sub; root.add(groups[sub]); this.subGroups[sub] = groups[sub]; }
      for (const kind in buckets[sub]) {
        const flat = buckets[sub][kind].map(g => (g.index ? g.toNonIndexed() : g)); // fusion : tout non indexé
        const mesh = new THREE.Mesh(mergeGeometries(flat, false), this.mat(kind));
        mesh.userData.part = this.id; groups[sub].add(mesh); meshes.push(mesh);
        buckets[sub][kind].forEach(g => g.dispose());
      }
    }
    this.items = []; return root;
  }
}

export function buildModel() {
  const root = new THREE.Group(), meshes = [], parts = {}, all = [];
  const defs = {};

  // --- Châssis (fixe, sert de repère) : jaune Caterpillar ---
  const fr = new Part('frame');
  [-1.1, 1.1].forEach(z => fr.box('yellow', [10.4, .3, .24], [-.15, .2, z]));
  [-4.6, -3.2, -1.6, 0, 1.6, 3.2, 4.6].forEach(x => fr.box('yellow', [.22, .2, 2.3], [x, .17, 0]));
  [[-4.0, 1.1], [-4.0, -1.1], [3.9, 1.1], [3.9, -1.1]].forEach(([x, z]) => fr.box('dark', [.5, .12, .4], [x, .02, z], { r: .02 }));
  const frameGroup = fr.build(meshes); root.add(frameGroup);

  // --- 1. Réservoir et filtres ---
  let p = new Part('fuel');
  p.box('dark', [6.4, .42, 1.7], [-.1, -.26, 0], { r: .06 });
  [-2.4, -.8, .8, 2.4].forEach(x => p.box('steel', [.1, .46, 1.74], [x, -.26, 0], { r: .02 }));
  p.cyl('steel', .17, .12, 'y', [2.2, -.02, .5]);
  [.1, .62].forEach(x => { p.box('steel', [.24, .12, .3], [x, 1.2, .9], { r: .02 }); p.cyl('black', .15, .58, 'y', [x, .88, .9]); p.cyl('steel', .16, .06, 'y', [x, .56, .9]); });
  p.tube('rubber', .05, [[.1, 1.26, .9], [.1, 1.45, .9], [.5, 1.45, .55]]).tube('steel', .05, [[.1, .5, .9], [.1, 0, .9], [.1, -.05, .5]]);
  defs.fuel = { p, explode: V(0, -2.0, 0), anchor: V(.35, 1.25, .95) };

  // --- 2. Moteur V16 (60°, huit cylindres par rangée) ---
  p = new Part('engine');
  p.box('yellow', [3.9, .85, 1.0], [0, .95, 0], { r: .07 });
  p.box('yellow', [.34, .95, 1.1], [2.07, .95, 0], { r: .06 });                       // carter de distribution
  p.cyl('steel', .34, .16, 'x', [2.32, .95, 0]);                                       // amortisseur de vibrations
  [1, -1].forEach(s => {
    const th = s * Math.PI / 6, ax = V(0, Math.cos(Math.PI / 6), s * Math.sin(Math.PI / 6));
    for (let i = 0; i < 8; i++) {
      const x = -1.505 + i * .43, b = V(x, 1.1, s * .15);
      const h = b.clone().addScaledVector(ax, .45), c = b.clone().addScaledVector(ax, .8);
      p.box('yellow', [.38, .36, .46], [h.x, h.y, h.z], { rot: [th, 0, 0], r: .04 });
      p.box('yellow', [.34, .1, .42], [c.x, c.y, c.z], { rot: [th, 0, 0], r: .03 });
      p.cyl('steel', .035, .05, 'y', [c.x, c.y + .05, c.z + s * .03]);
    }
  });
  defs.engine = { p, explode: V(0, .35, 0), anchor: V(-.2, 1.85, .62) };

  // --- 3. Admission, turbo, échappement ---
  p = new Part('air');
  [-1.15, -.55, .05, .65].forEach(x => { p.cyl('black', .27, .62, 'y', [x, 2.5, 0]); p.tor('steel', .27, .02, 'y', [x, 2.3, 0]); p.cyl('steel', .09, .3, 'y', [x, 2.12, 0]); });
  p.cyl('steel', .13, 3.6, 'x', [.65, 2.0, 0]);
  [.5, -.5].forEach(z => {
    p.tube('rubber', .11, [[2.3, 2.0, 0], [2.3, 2.0, z * .5], [2.3, 1.85, z]]);
    p.cyl('steel', .27, .36, 'x', [2.58, 1.8, z], { r2: .17 });                       // compresseur
    p.cyl('dark', .12, .3, 'x', [2.92, 1.8, z]);                                      // corps central
    p.cyl('steel', .3, .34, 'x', [3.2, 1.8, z], { r2: .24 });                         // turbine
    p.cyl('steel', .1, 1.6, 'x', [.4, 1.62, z * 1.9], { rot: [0, 0, 0] });            // collecteur d'échappement
    p.tube('steel', .1, [[1.2, 1.62, z * 1.9], [2.0, 1.62, z * 1.9], [2.35, 1.8, z * 1.3], [2.62, 1.8, z * 1.05]]);
    p.cyl('steel', .17, 1.7, 'y', [3.2, 2.7, z]); [0, .2, .4].forEach(d => p.tor('alu', .18, .025, 'y', [3.2, 2.0 + d, z]));
    p.cyl('dark', .24, .06, 'y', [3.2, 3.6, z]);
  });
  defs.air = { p, explode: V(0, 2.3, 0), anchor: V(-.55, 2.9, 0) };

  // --- 4. Refroidissement ---
  p = new Part('cooling');
  p.box('alu', [.4, 1.9, 2.0], [4.35, 1.45, 0], { r: .02 });
  for (let i = 0; i < 22; i++) p.box('dark', [.42, 1.9, .018], [4.35, 1.45, -.95 + i * .09], { r: .005 });
  p.box('black', [.55, .22, 2.2], [4.35, 2.52, 0], { r: .06 }); p.box('black', [.55, .22, 2.2], [4.35, .38, 0], { r: .06 });
  [1.12, -1.12].forEach(z => p.box('yellow', [.55, 2.3, .12], [4.35, 1.45, z], { r: .03 }));
  p.cyl('steel', .12, .12, 'y', [4.35, 2.68, .5]);
  p.tor('yellow', .95, .07, 'x', [3.65, 1.45, 0]); p.cyl('dark', .17, .2, 'x', [3.65, 1.45, 0]);
  for (let i = 0; i < 8; i++) p.box('black', [.03, .7, .2], [3.65, 1.45 + Math.cos(i * Math.PI / 4) * .5, Math.sin(i * Math.PI / 4) * .5], { rot: [i * Math.PI / 4, 0, 0], r: .01 });
  p.tube('rubber', .13, [[2.5, 1.5, .55], [3.3, 2.5, .55], [4.0, 2.55, .55]]).tube('rubber', .13, [[2.3, .6, -.3], [3.5, .4, -.3], [4.05, .4, -.3]]);
  p.cyl('steel', .26, .3, 'x', [2.45, .95, -.5]);                                    // pompe à eau
  p.cyl('alu', .21, 1.1, 'x', [1.2, .62, -.78]); p.cyl('dark', .24, .12, 'x', [.6, .62, -.78]); p.cyl('dark', .24, .12, 'x', [1.8, .62, -.78]); // échangeur
  defs.cooling = { p, explode: V(2.6, 0, 0), anchor: V(4.35, 2.3, 1.12) };

  // --- 5. Graissage ---
  p = new Part('oil');
  p.box('dark', [3.6, .34, .9], [0, .4, 0], { r: .06 }); p.cyl('red', .06, .1, 'y', [-1.2, .2, 0]);
  [-.5, 0, .5].forEach(x => { p.box('steel', [.26, .1, .3], [x, 1.08, -.86], { r: .02 }); p.cyl('black', .13, .5, 'y', [x, .8, -.86]); p.cyl('steel', .14, .05, 'y', [x, .53, -.86]); });
  p.cyl('copper', .17, .9, 'x', [1.2, .98, -.82]); p.cyl('dark', .2, .1, 'x', [.7, .98, -.82]); p.cyl('dark', .2, .1, 'x', [1.7, .98, -.82]);
  p.tube('steel', .045, [[-.5, 1.13, -.86], [-.5, 1.3, -.7], [1.2, 1.3, -.7], [1.2, 1.15, -.82]]).tube('steel', .045, [[.5, .86, -.86], [.8, .6, -.62], [.8, .5, -.3]]);
  p.tube('steel', .02, [[-1.1, .95, .6], [-1.1, 1.3, .62]]); p.cyl('red', .045, .08, 'y', [-1.1, 1.34, .62]);
  defs.oil = { p, explode: V(0, -.7, -2.3), anchor: V(0, .95, -.95) };

  // --- 6. Accouplement ---
  p = new Part('coupling');
  p.cyl('yellow', .78, .6, 'x', [-2.25, 1.0, 0]); p.tor('steel', .78, .035, 'x', [-1.95, 1.0, 0]); p.tor('steel', .78, .035, 'x', [-2.55, 1.0, 0]);
  p.cyl('steel', .62, .14, 'x', [-2.62, 1.0, 0]); p.cyl('dark', .2, .3, 'x', [-2.7, 1.0, 0]);
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; p.cyl('alu', .035, .22, 'x', [-2.7, 1.0 + Math.cos(a) * .5, Math.sin(a) * .5]); }
  defs.coupling = { p, explode: V(-1.2, 0, 0), anchor: V(-2.25, 1.0, .8) };

  // --- 7. Alternateur (boîtier fantôme + organes internes) ---
  p = new Part('alternator');
  p.box('yellowG', [2.2, 1.35, 1.45], [-3.6, 1.05, 0], { r: .09 });
  p.box('yellowG', [1.4, .5, 1.15], [-3.6, 2.0, 0], { r: .07 });
  p.cyl('yellowG', .66, .5, 'x', [-4.95, 1.05, 0]); p.tor('steelG', .66, .03, 'x', [-5.2, 1.05, 0]);
  p.ring('steel', .45, .62, 1.55, [-3.6, 1.05, 0]);                                    // stator : tôles
  [-4.4, -2.8].forEach(x => p.tor('copper', .5, .09, 'x', [x, 1.05, 0]));             // têtes de bobines
  p.cyl('steel', .12, 3.2, 'x', [-3.9, 1.05, 0], { sub: 'rotor' }); p.cyl('steel', .3, 1.6, 'x', [-3.6, 1.05, 0], { sub: 'rotor' });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; p.box('copper', [1.3, .2, .2], [-3.6, 1.05 + Math.cos(a) * .36, Math.sin(a) * .36], { rot: [a, 0, 0], sub: 'rotor', r: .03 }); }
  p.cyl('alu', .38, .07, 'x', [-4.5, 1.05, 0], { sub: 'rect' });                       // pont de diodes tournantes
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; p.cyl('black', .045, .16, 'x', [-4.57, 1.05 + Math.cos(a) * .29, Math.sin(a) * .29], { sub: 'rect' }); p.cyl('steel', .03, .05, 'x', [-4.67, 1.05 + Math.cos(a) * .29, Math.sin(a) * .29], { sub: 'rect' }); }
  p.cyl('red', .05, .1, 'x', [-4.55, 1.45, .0], { sub: 'rect' });                      // varistance
  p.ring('copper', .12, .4, .3, [-4.8, 1.05, 0], { sub: 'exc' }); p.ring('steel', .4, .5, .34, [-4.8, 1.05, 0], { sub: 'exc' }); p.cyl('green', .3, .07, 'x', [-4.95, 1.05, 0], { sub: 'exc' });
  defs.alternator = { p, explode: V(-2.4, 0, 0), anchor: V(-3.6, 1.05, .76), update(k, d) {
    d.mats.yellowG.userData.mul = 1 - .9 * k; d.mats.steelG.userData.mul = 1 - .9 * k;
    d.subGroups.rect.position.x = -.9 * k; d.subGroups.exc.position.x = -1.7 * k; } };

  // --- 8. Régulateur de tension ---
  p = new Part('avr');
  p.box('green', [.6, .05, .42], [-3.6, 2.4, 0], { r: .01 }); p.box('alu', [.3, .16, .26], [-3.45, 2.5, .0], { r: .01 });
  for (let i = 0; i < 5; i++) p.box('steel', [.28, .1, .015], [-3.45, 2.62, -.1 + i * .05], { r: .003 });
  [-3.8, -3.7, -3.6].forEach(x => p.cyl('black', .05, .14, 'y', [x, 2.49, .13]));
  p.box('black', [.14, .09, .1], [-3.88, 2.46, -.1], { r: .01 }); p.box('black', [.1, .04, .1], [-3.7, 2.44, -.12], { r: .005 });
  defs.avr = { p, explode: V(-2.4, 1.7, 0), anchor: V(-3.6, 2.45, .2) };

  // --- 9. Armoire et automate ---
  p = new Part('control');
  p.box('dark', [.95, 1.35, .5], [-3.3, 1.0, -1.35], { r: .05 });
  p.box('steel', [.8, 1.2, .03], [-3.3, 1.0, -1.62], { r: .01 });
  p.box('screen', [.52, .3, .025], [-3.3, 1.28, -1.65], { r: .01 });
  [-.18, 0, .18].forEach(x => p.cyl('alu', .04, .03, 'z', [-3.3 + x, 1.0, -1.65]));
  p.cyl('yellow', .1, .03, 'z', [-3.55, .72, -1.65]); p.cyl('red', .075, .05, 'z', [-3.55, .72, -1.67]);
  [0, .12, .24].forEach(x => p.cyl(x ? 'green' : 'red', .025, .03, 'z', [-3.22 + x, .72, -1.65]));
  p.box('steel', [.05, .22, .04], [-2.95, 1.0, -1.66], { r: .01 });
  defs.control = { p, explode: V(-1.2, 0, -1.9), anchor: V(-3.3, 1.3, -1.7) };

  // --- 10. Disjoncteur et sortie vers le réseau ---
  p = new Part('breaker');
  p.box('dark', [1.15, 2.0, .75], [-3.8, .5, 3.0], { r: .05 }); p.box('steel', [1.0, 1.85, .03], [-3.8, .5, 3.4], { r: .01 });
  p.box('black', [.75, .55, .1], [-3.8, .85, 3.43], { r: .02 }); p.box('red', [.12, .2, .06], [-3.62, .88, 3.5], { r: .015 }); p.box('green', [.12, .2, .06], [-3.98, .88, 3.5], { r: .015 });
  p.box('screen', [.4, .2, .02], [-3.8, .35, 3.43], { r: .01 }); p.box('black', [.4, .15, .02], [-3.8, 0, 3.43], { r: .01 });
  [-.15, 0, .15].forEach(x => { p.box('copper', [.07, .5, .07], [-3.8 + x, 1.7, 3.0], { r: .01 }); });
  [-.15, 0, .15].forEach(x => p.tube('rubber', .055, [[-3.6 + x, 2.3, 0], [-3.6 + x, 2.75, 0], [-3.8 + x, 2.75, 3.0], [-3.8 + x, 1.95, 3.0]]));
  [-.15, 0, .15].forEach(x => p.tube('rubber', .06, [[-3.8 + x, -.4, 3.4], [-3.8 + x, -.4, 5.8]]));
  [3.9, 4.6, 5.3].forEach(z => p.add(new THREE.ConeGeometry(.17, .4, 20).rotateX(Math.PI / 2), 'violet', [-3.8, -.2, z]));
  defs.breaker = { p, explode: V(-1.2, 0, .9), anchor: V(-3.8, 1.0, 3.5) };

  for (const id in defs) {
    const d = defs[id], group = d.p.build(meshes); root.add(group);
    const center = new THREE.Box3().setFromObject(group).getCenter(V());
    parts[id] = { group, explode: d.explode, anchor: d.anchor, center, mats: Object.values(d.p.mats), update: d.update && (k => d.update(k, d.p)) };
    all.push(...parts[id].mats);
  }
  // sol : halo doux sous le modèle
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 10, 128, 128, 128);
  g.addColorStop(0, 'rgba(128,82,255,.28)'); g.addColorStop(.55, 'rgba(128,82,255,.06)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c), gm = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 14), gm); floor.rotation.x = -Math.PI / 2; floor.position.set(-.3, -.5, 1); root.add(floor);

  const fm = Object.values(fr.mats); fm.forEach(m => all.push(m));
  return {
    root, parts, meshes, frame: { mats: fm }, center: V(-.4, 1.2, .2),
    dispose() { root.traverse(o => o.geometry?.dispose()); all.forEach(m => m.dispose()); gm.dispose(); tex.dispose(); },
  };
}
