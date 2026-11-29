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
import { PAVED_LIFT } from './ground.js';
import { createTraffic3D } from './traffic3d.js';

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
// The parking strip: 6 cm over the tar. Lower, the road's tar patches and
// crack seal (verge3d.js, up to 1.6 cm over the tar) drew over it further off.
const STRIP_LIFT = PAVED_LIFT + 0.06;
// The sidewalk top: a curb's height above the tar (the tar itself sits
// PAVED_LIFT above the ground). At ground + curbH it was 2 cm over the road,
// and further off the road drew over it.
const WALK_TOP = PAVED_LIFT + STREET.curbH;
// Parked cars use the traffic bodies (traffic3d.js: lofted, and the fine
// body up close). The traffic type comes from the id's number (carkit.js
// TYPE_OF), so each kind gets an id on one of its slots.
const SLOT = { sedan: 0, wagon: 1, pickup: 2 };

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
    // The strip sits just above the road's gravel shoulder (SHOULDER_LIFT):
    // below it, the two fought for the same pixels further off.
    const top = g + (flat ? STRIP_LIFT : WALK_TOP);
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
  return {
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

export function createStreetDress3D(scene, { world, scenery, terrain, surfaceAt, env = null }) {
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
    const lift = onWalk(t.x, t.y) ? WALK_TOP : 0;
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

  // Parked cars: standing traffic, drawn by the traffic bodies.
  const cars = plan.cars.map((c, i) => ({ id: `park${i * 10 + SLOT[c.kind]}`, x: c.x, y: c.y, heading: c.heading, color: c.color, speed: 0, lift: c.strip ? STRIP_LIFT : 0 }));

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
  const traffic = cars.length ? createTraffic3D(group, { env, max: cars.length }) : null;
  const ground = surfaceAt || ((x, y) => terrain.heightAt(x, y));
  const nearAll = () => true;
  let on = null;
  return {
    group,
    plan,
    update(t, focus) {
      if (traffic && focus) traffic.update(cars, focus, ground, nearAll);
      if (!lensMat) return;
      const now = flasherOn(t);
      if (now === on) return;
      on = now;
      lensMat.color.setHex(now ? LENS_ON : LENS_OFF);
    },
  };
}
