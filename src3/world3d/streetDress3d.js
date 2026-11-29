// Town street dressing drawn (#106, SPEC 9t): sidewalks with a curb, cobra-head
// streetlights, the flashing yellow light, street things and parked cars.
// The plan is src/world/streetDress.js (pure data); this only builds meshes.
//
// Everything goes into one Batcher with `share`, so a whole town is one or two
// merged meshes (a handful of draw calls at most). The flashing lenses are one
// small extra mesh whose colour is switched each frame (flasherOn).
//
//   const sd = createStreetDress3D(scene, { world, scenery, terrain })
//   sd.update(timeSeconds)

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Batcher } from './batch.js';
import { box, cyl, strut } from './shapes.js';
import { DEG } from '../../src/drive/geom.js';
import { planStreetDress, STREET, flasherOn } from '../../src/world/streetDress.js';

const CONCRETE = 0xbab6ab;
const CURB = 0xa29e94;
const SIDE = 0x8d8a82;
const STRIP = 0x5f6164; // the parking strip: paved, a little lighter than the travel lane
const STEEL = 0x6c7177;
const DARK = 0x23262b;
const GLASS = 0x2b3a44;
const LAMP = 0xd8d4c4;
const LENS_ON = 0xffd83a;
const LENS_OFF = 0x4f4012;

const I = new THREE.Matrix4();

// One sidewalk run: a flat top slab a curb high, its road-side face and its far face.
function walkGeometry(walk, terrain, flat = false) {
  const pos = [];
  const col = [];
  const c1 = new THREE.Color(flat ? STRIP : CONCRETE);
  const c2 = new THREE.Color(CURB);
  const c3 = new THREE.Color(SIDE);
  const quad = (a, b, c, d, color) => {
    for (const p of [a, b, c, a, c, d]) {
      pos.push(p[0], p[1], p[2]);
      col.push(color.r, color.g, color.b);
    }
  };
  const P = walk.pts;
  const rows = P.map((p) => {
    const g = terrain.heightAt(p.x, p.y);
    const top = g + (flat ? 0.03 : STREET.curbH);
    const ox = p.x + p.nx * p.w;
    const oy = p.y + p.ny * p.w;
    return { ix: p.x, iy: p.y, ox, oy, top, g, go: terrain.heightAt(ox, oy) };
  });
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i];
    const b = rows[i + 1];
    quad([a.ix, a.top, a.iy], [a.ox, a.top, a.oy], [b.ox, b.top, b.oy], [b.ix, b.top, b.iy], c1);
    quad([a.ix, a.g - 0.05, a.iy], [a.ix, a.top, a.iy], [b.ix, b.top, b.iy], [b.ix, b.g - 0.05, b.iy], c2); // the curb face
    quad([a.ox, a.go - 0.1, a.oy], [b.ox, b.go - 0.1, b.oy], [b.ox, b.top, b.oy], [a.ox, a.top, a.oy], c3);
  }
  for (const r of [rows[0], rows[rows.length - 1]]) {
    quad([r.ix, r.g - 0.05, r.iy], [r.ox, r.go - 0.1, r.oy], [r.ox, r.top, r.oy], [r.ix, r.top, r.iy], c3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function partsLibrary() {
  const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10).rotateZ(Math.PI / 2).translate(0, 0.34, 0);
  return {
    wheel,
    // streetlight
    pole: cyl(0.12, STREET.lightH, 8, 0.08),
    foot: cyl(0.17, 0.5, 8, 0.12),
    head: box(0.42, 0.16, 0.95),
    lens: box(0.34, 0.03, 0.8),
    // flasher
    fpole: cyl(0.16, STREET.flasherH, 8, 0.12),
    // things
    slat: box(1.6, 0.05, 0.42),
    back: box(1.6, 0.3, 0.04),
    leg: box(0.06, 0.45, 0.4),
    news: box(0.46, 1.0, 0.46),
    newsWin: box(0.3, 0.3, 0.02),
    boxBody: box(0.55, 0.95, 0.5),
    boxTop: cyl(0.25, 0.55, 10).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.9, 1),
    can: cyl(0.27, 0.8, 8, 0.29),
    lid: cyl(0.3, 0.06, 8),
  };
}

function addCar(batch, L, terrain, car) {
  const { x, y, heading: a } = car;
  const g = terrain.groundRange({ rect: { x, y, w: STREET.carW, h: STREET.carLen, angle: a } });
  const base = (g.min + g.max) / 2;
  const P = (geo, lx, ly, up, color, opts = {}) => batch.place(geo, x, y, base, a, lx, ly, up, color, { share: true, ...opts });
  const PAINT = car.color;
  for (const [lx, ly] of [[-0.84, -1.4], [0.84, -1.4], [-0.84, 1.4], [0.84, 1.4]]) P(L.wheel, lx, ly, 0, 0x1c1c1c);
  const lampBox = box(0.3, 0.14, 0.05);
  const bumper = box(1.9, 0.14, 0.14);
  if (car.kind === 'pickup') {
    // Front is local -y. Hood, cab, and an open bed behind.
    P(box(1.84, 0.5, 1.5), 0, -1.45, 0.34, PAINT); // hood and fenders
    P(box(1.8, 0.62, 1.4), 0, -0.1, 0.34, PAINT); // cab base
    P(box(1.7, 0.52, 1.15), 0, 0.0, 0.96, PAINT); // cab roof block
    P(box(1.74, 0.34, 1.0), 0, -0.02, 1.0, GLASS, { cast: false });
    P(box(1.84, 0.1, 1.95), 0, 1.45, 0.4, PAINT); // bed floor
    for (const s of [-1, 1]) P(box(0.08, 0.42, 1.95), s * 0.9, 1.45, 0.45, PAINT);
    P(box(1.84, 0.42, 0.08), 0, 2.38, 0.45, PAINT);
    P(box(1.84, 0.42, 0.08), 0, 0.5, 0.45, PAINT);
    P(bumper, 0, -2.3, 0.3, 0xc4c4c0);
    P(bumper, 0, 2.4, 0.3, 0xc4c4c0);
  } else if (car.kind === 'wagon') {
    P(box(1.8, 0.62, 4.6), 0, 0, 0.3, PAINT);
    P(box(1.7, 0.55, 3.3), 0, 0.5, 0.92, PAINT);
    P(box(1.74, 0.36, 3.0), 0, 0.5, 0.98, GLASS, { cast: false });
    P(box(1.5, 0.06, 3.1), 0, 0.5, 1.47, PAINT);
    P(bumper, 0, -2.3, 0.35, 0xc4c4c0);
    P(bumper, 0, 2.3, 0.35, 0xc4c4c0);
  } else {
    P(box(1.8, 0.58, 4.6), 0, 0, 0.3, PAINT);
    P(box(1.66, 0.5, 2.3), 0, 0.2, 0.9, PAINT);
    P(box(1.7, 0.34, 2.0), 0, 0.2, 0.94, GLASS, { cast: false });
    P(box(1.5, 0.06, 2.3), 0, 0.2, 1.38, PAINT);
    P(bumper, 0, -2.3, 0.35, 0xc4c4c0);
    P(bumper, 0, 2.3, 0.35, 0xc4c4c0);
  }
  for (const s of [-1, 1]) P(lampBox, s * 0.6, -2.31, 0.62, 0xfff3d0, { cast: false });
  for (const s of [-1, 1]) P(lampBox, s * 0.6, 2.3, 0.6, 0x9a2a26, { cast: false });
}

export function createStreetDress3D(scene, { world, scenery, terrain }) {
  const plan = planStreetDress(world, scenery);
  const batch = new Batcher();
  const L = partsLibrary();
  const S = STREET;
  const none = { group: null, update() {}, plan, stats: { walks: 0, lights: 0, flashers: 0, things: 0, cars: 0 } };
  const total = plan.strips.length + plan.walks.length + plan.lights.length + plan.flashers.length + plan.things.length + plan.cars.length;
  if (!total) return none;
  const T = (x, y) => terrain.heightAt(x, y);
  const onWalk = (x, y) => plan.walks.some((w) => w.pts.some((p) => Math.hypot(p.x + p.nx * p.w * 0.5 - x, p.y + p.ny * p.w * 0.5 - y) < p.w * 0.6));

  // Sidewalks: ground level, no shadow.
  for (const w of plan.strips) batch.add(walkGeometry(w, terrain, true), I, 0xffffff, { keepColors: true, cast: false, share: true }); // parking strips (#105): the same shared batch
  for (const w of plan.walks) batch.add(walkGeometry(w, terrain), I, 0xffffff, { keepColors: true, cast: false, share: true });

  // Streetlights.
  for (const l of plan.lights) {
    const base = T(l.x, l.y);
    const P = (geo, lx, ly, up, color, opts = {}) => batch.place(geo, l.x, l.y, base, l.heading, lx, ly, up, color, { share: true, cast: false, ...opts });
    P(L.foot, 0, 0, 0, STEEL);
    P(L.pole, 0, 0, 0, STEEL);
    // The arm rises a little, then the cobra head hangs level at its end.
    const arm = strut(new THREE.Vector3(0, S.lightH - 0.35, 0), new THREE.Vector3(0, S.lightH + 0.12, -S.lightArm + 0.3), 0.045, 5);
    batch.place(arm, l.x, l.y, base, l.heading, 0, 0, 0, STEEL, { share: true, cast: false });
    P(L.head, 0, -S.lightArm, S.lightH + 0.0, 0x8b9096);
    P(L.lens, 0, -S.lightArm, S.lightH - 0.01, LAMP, { cast: false });
  }

  // The flasher: a pole on the corner, an arm over the junction, the head hanging at its end.
  const lenses = [];
  for (const f of plan.flashers) {
    const base = T(f.x, f.y);
    const dx = f.jx - f.x;
    const dz = f.jy - f.y;
    const len = Math.hypot(dx, dz);
    const P = (geo, color, opts = {}) => batch.add(geo, new THREE.Matrix4().makeTranslation(f.x, base, f.y), color, { share: true, cast: false, ...opts });
    P(L.fpole, STEEL);
    P(strut(new THREE.Vector3(0, S.flasherH, 0), new THREE.Vector3(dx, S.flasherH + 0.02, dz), 0.06, 5), STEEL);
    P(strut(new THREE.Vector3(dx * 0.55, S.flasherH - 0.05, dz * 0.55), new THREE.Vector3(0, S.flasherH - 1.6, 0), 0.025, 4), STEEL); // brace
    // Hanger and the head: a dark box with a lens on each of its four faces.
    const hx = dx;
    const hz = dz;
    P(strut(new THREE.Vector3(hx, S.flasherH, hz), new THREE.Vector3(hx, S.flasherHead + 0.45, hz), 0.03, 4), STEEL);
    const yaw = Math.atan2(dx, dz); // face the lenses along and across the arm
    P(box(0.4, 0.9, 0.4).rotateY(yaw).translate(hx, S.flasherHead - 0.45, hz), DARK);
    const rot = new THREE.Matrix4().makeRotationY(yaw);
    for (const [ox, oz, ry] of [[0, 0.21, 0], [0, -0.21, Math.PI], [0.21, 0, Math.PI / 2], [-0.21, 0, -Math.PI / 2]]) {
      const g = new THREE.CircleGeometry(0.13, 10).rotateY(ry).translate(ox, 0, oz).applyMatrix4(rot).translate(hx + f.x, S.flasherHead - 0.05 + base, hz + f.y);
      lenses.push(g);
    }
    void len;
  }

  // Street things.
  for (const t of plan.things) {
    const lift = onWalk(t.x, t.y) ? S.curbH : 0;
    const base = T(t.x, t.y) + lift;
    const P = (geo, lx, ly, up, color, opts = {}) => batch.place(geo, t.x, t.y, base, t.heading, lx, ly, up, color, { share: true, cast: false, ...opts });
    if (t.kind === 'bench') {
      P(L.slat, 0, 0, 0.44, 0x7a5a36);
      P(L.back, 0, 0.2, 0.62, 0x7a5a36); // the back is away from the road (+ly is back)
      for (const s of [-1, 1]) P(L.leg, s * 0.72, 0, 0, 0x2f3236);
    } else if (t.kind === 'newsbox') {
      const color = [0x2a5aa8, 0xb02a24, 0xd0a020][Math.abs(Math.round(t.x * 7 + t.y * 3)) % 3];
      P(L.news, 0, 0, 0.3, color);
      P(cyl(0.03, 0.3, 4), -0.18, 0, 0, STEEL);
      P(cyl(0.03, 0.3, 4), 0.18, 0, 0, STEEL);
      P(L.newsWin, 0, -0.24, 0.85, GLASS);
    } else if (t.kind === 'mailbox') {
      P(L.boxBody, 0, 0, 0.1, 0x1f4a8a);
      P(L.boxTop, 0, 0, 0.98, 0x1f4a8a);
      P(box(0.4, 0.08, 0.04), 0, -0.27, 0.45, 0xe8e4d8, { cast: false });
      for (const s of [-1, 1]) P(box(0.06, 0.12, 0.06), s * 0.2, 0, 0, STEEL);
    } else {
      P(L.can, 0, 0, 0, 0x3c4d3f);
      P(L.lid, 0, 0, 0.8, 0x2c362e);
    }
  }

  // Parked cars cast a shadow: they are the biggest things on the street.
  for (const c of plan.cars) addCar(batch, L, terrain, c);

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const group = batch.build({ lambert: mat });
  group.name = 'streetdress';
  let lensMat = null;
  if (lenses.length) {
    lensMat = new THREE.MeshBasicMaterial({ color: LENS_ON, side: THREE.DoubleSide, fog: true });
    const m = new THREE.Mesh(mergeGeometries(lenses, false), lensMat);
    m.frustumCulled = false;
    group.add(m);
  }
  scene.add(group);
  let on = null;
  return {
    group,
    plan,
    update(t) {
      if (!lensMat) return;
      const now = flasherOn(t);
      if (now === on) return;
      on = now;
      lensMat.color.setHex(now ? LENS_ON : LENS_OFF);
    },
  };
}
