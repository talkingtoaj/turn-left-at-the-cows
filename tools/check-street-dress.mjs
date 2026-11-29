// Town street dressing (#106, SPEC 9t, src/world/streetDress.js):
// - every town has sidewalks, streetlights, a flashing light, street things and
//   parked cars (a town with no car fails); hamlets only a few things and a car, no sidewalks or lights
// - every Main Street row (#105) has a paved parking strip in front and at least
//   one car parked in it, per row; strips cover no junction or driveway; no car
//   overlaps a travel lane
// - the plan is the same when built twice, thins out toward a town's edge and
//   keeps inside it
// - nothing in a lane, a driveway, a junction, on a bridge, in water, or
//   touching another solid thing, a sign, a mailbox, a local, a STOP sign or a
//   fallen tree; sidewalks cross no other road and no driveway
// - the solids are in the collider (a car and a walker hit each post, box and
//   car), a sidewalk is not solid, and every road through a town is still
//   driveable end to end with the dressing in
// - ?streetdress=off gives no plan and no solids
// - the flashing light blinks on and off with time
//
//   npm run check:street-dress     exits 1 on any problem

import { setRegion, REGION_IDS } from '../src/world/world.js';
import { generateScenery, makePads, partRect } from '../src/drive/layout.js';
import { Collider } from '../src/drive/collider.js';
import { createAmbient } from '../src/ambient/ambient.js';
import { REGIONS } from '../src/world/regions.js';
import { distToPolyline, nearestOnPolyline, localToWorld, measurePolyline, pointAlong, makeRng } from '../src/drive/geom.js';
import { rectDist } from '../src/world/yards.js';
import {
  planStreetDress, buildStreetDress, findJunctions, streetDressSolids, setStreetDressEnabled, flasherOn, STREET,
} from '../src/world/streetDress.js';

const problems = [];
const bad = (m) => problems.push(m);
let towns = 0;

// ---- the flashing light ----
{
  const seq = [0, 0.25, 0.49, 0.5, 0.75, 0.99, 1.0, 1.3, 1.5, 2.6, -0.2, -0.7].map((t) => [t, flasherOn(t)]);
  const want = [true, true, true, false, false, false, true, true, false, false, false, false];
  // -0.2 is 0.8 into the previous second (off), -0.7 is 0.3 in (on)
  want[10] = false;
  want[11] = true;
  seq.forEach(([t, on], i) => { if (on !== want[i]) bad(`flasherOn(${t}) = ${on}, want ${want[i]}`); });
  let on = 0;
  for (let i = 0; i < 100; i++) if (flasherOn(i * 0.1)) on++;
  if (on !== 50) bad(`flasherOn: on ${on} of 100 steps, want 50`);
}

const footPoints = (o, kind) => {
  if (kind === 'car') {
    const pts = [];
    for (const lx of [-0.95, 0, 0.95]) for (const ly of [-2.35, -1.2, 0, 1.2, 2.35]) pts.push(localToWorld(o.x, o.y, o.heading, lx, ly));
    return pts;
  }
  return [{ x: o.x, y: o.y }];
};

for (const id of REGION_IDS) {
  const W = setRegion(id);
  const sc = generateScenery(W);
  setStreetDressEnabled(false);
  const off = planStreetDress(W, sc);
  const offSolids = streetDressSolids(off);
  if (off.walks.length + off.lights.length + off.flashers.length + off.things.length + off.cars.length) bad(`${id}: ?streetdress=off still plans things`);
  if (offSolids.rects.length + offSolids.circles.length) bad(`${id}: ?streetdress=off still has solids`);
  const plain = new Collider(W, sc); // the world without the dressing
  setStreetDressEnabled(true);
  const plan = planStreetDress(W, sc);
  const col = new Collider(W, sc);
  const again = buildStreetDress(W, sc);
  if (JSON.stringify(again) !== JSON.stringify(plan)) bad(`${id}: the plan changes when built twice`);

  const amb = createAmbient(W, sc);
  const pads = makePads(W);
  const drives = pads.filter((p) => p.drive);
  const fallen = (sc.fallen || []).map((f) => ({ x: f.x, y: f.y, r: (f.extent || 30) + 8 }));
  const bridges = W.bridges.map((b) => ({ x: b.x, y: b.y, w: b.width + 1, h: b.length + 4, angle: b.angle || 0 }));
  const items = [
    ...plan.lights.map((o) => ({ o, kind: 'light' })),
    ...plan.things.map((o) => ({ o, kind: o.kind })),
    ...plan.cars.map((o) => ({ o, kind: 'car' })),
  ];
  const ids = new Set();

  for (const { o, kind } of items) {
    if (ids.has(o.id)) bad(`${id}: id ${o.id} used twice`);
    ids.add(o.id);
    const town = W.towns.find((t) => t.id === o.town);
    const R = town.ambienceR;
    if (Math.hypot(o.x - town.x, o.y - town.y) > R * STREET.thingEdge + 8) bad(`${o.id}: outside the town (${Math.round(Math.hypot(o.x - town.x, o.y - town.y))} m of ${R})`);
    for (const p of footPoints(o, kind)) {
      const lane = W.roads.find((r) => distToPolyline(p.x, p.y, r.points) < r.width / 2 + 0.3);
      if (lane) bad(`${o.id}: in the lane of ${lane.id}`);
      for (const d of drives) if (rectDist(d, p.x, p.y) < 0) bad(`${o.id}: in a driveway`);
      for (const b of bridges) if (rectDist(b, p.x, p.y) < 0) bad(`${o.id}: on a bridge`);
      for (const c of W.creeks) if (distToPolyline(p.x, p.y, c.points) < c.width / 2) bad(`${o.id}: in water`);
      const hit = plain.circleHit(p.x, p.y, kind === 'car' ? 0.2 : 0.35);
      if (hit) bad(`${o.id}: touches ${typeof hit === 'string' ? hit : hit.kind || hit.type} at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}`);
    }
    // Not at a junction.
    for (const j of W.roads.flatMap((a) => W.roads.map((b) => [a, b]))) {
      void j;
    }
    for (const f of fallen) if (Math.hypot(o.x - f.x, o.y - f.y) < f.r) bad(`${o.id}: by a fallen tree`);
    for (const s of amb.stopSigns) if (Math.hypot(o.x - s.x, o.y - s.y) < (kind === 'car' ? 3.5 : 1.4)) bad(`${o.id}: on STOP sign ${s.id}`);
    for (const m of W.mailboxes || []) if (Number.isFinite(m.x) && Math.hypot(o.x - m.x, o.y - m.y) < (kind === 'car' ? 3 : 1)) bad(`${o.id}: on a mailbox`);
    for (const s of W.signs || []) if (Number.isFinite(s.x) && Math.hypot(o.x - s.x, o.y - s.y) < (kind === 'car' ? 3 : 1)) bad(`${o.id}: on a sign`);
    for (const l of W.locals) if (Math.hypot(o.x - l.x, o.y - l.y) < (kind === 'car' ? 3 : 1.2)) bad(`${o.id}: on a local`);
    // Solid in the collider.
    for (const p of footPoints(o, kind)) {
      if (!col.circleHit(p.x, p.y, 0.1)) bad(`${o.id}: not solid at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}`);
    }
  }
  // Junctions: nothing within the clear distance of one (the flasher's pole stands near it on purpose).
  const junctions = findJunctions(W.roads);
  for (const { o } of items) {
    const j = junctions.find((q) => Math.hypot(q.x - o.x, q.y - o.y) < STREET.junctionClear - 0.5);
    if (j) bad(`${o.id}: at a junction (${Math.round(j.x)}, ${Math.round(j.y)})`);
  }

  // Main Street rows: a strip and at least one car in it, per row; strips off junctions and driveways.
  for (const line of REGIONS[id].source.mainStreets || []) {
    const stores = W.buildings.filter((b) => b.row === line.town);
    const strips = plan.strips.filter((s) => s.town === line.town);
    const cars = plan.cars.filter((q) => q.town === line.town && q.strip);
    if (!strips.length) bad(`${line.town}: the row has no parking strip`);
    if (!cars.length) bad(`${line.town}: no car parked in front of the row (${stores.length} stores)`);
    for (const q of cars) {
      // Parallel to the street, and every corner outside the travel lane.
      const rd = W.roads.find((r) => r.id === line.road);
      const near = nearestOnPolyline(q.x, q.y, rd.points);
      const hd = (q.heading * Math.PI) / 180;
      const along = Math.abs(Math.sin(hd) * near.dx - Math.cos(hd) * near.dy);
      if (along < 0.95) bad(`${q.id}: not parked along the street`);
      for (const p of footPoints(q, 'car')) if (distToPolyline(p.x, p.y, rd.points) < rd.width / 2) bad(`${q.id}: sticks into the travel lane`);
    }
    for (const s of strips) {
      for (const p of s.pts) {
        const x = p.x + p.nx * p.w / 2;
        const y = p.y + p.ny * p.w / 2;
        if (findJunctions(W.roads).some((j) => Math.hypot(j.x - x, j.y - y) < STREET.junctionClear - 0.5)) bad(`${s.id}: covers a junction`);
        for (const d of drives) if (rectDist(d, x, y) < 0) bad(`${s.id}: covers a driveway`);
      }
    }
  }

  // The flasher: one per town (not hamlet), over a junction, clear of the lane.
  for (const t of W.towns) {
    towns++;
    const mine = (a) => a.filter((x) => x.town === t.id);
    const fl = mine(plan.flashers);
    if (t.kind === 'town') {
      if (fl.length !== 1) bad(`${t.id}: ${fl.length} flashers, want 1`);
      if (!mine(plan.walks).length) bad(`${t.id}: no sidewalks`);
      if (!mine(plan.lights).length) bad(`${t.id}: no streetlights`);
      if (!mine(plan.things).length) bad(`${t.id}: no street things`);
      if (!mine(plan.cars).length) bad(`${t.id}: no parked cars`);
    } else {
      if (fl.length || mine(plan.walks).length || mine(plan.lights).length) bad(`${t.id}: a hamlet got sidewalks, lights or a flasher`);
      if (!mine(plan.things).length) bad(`${t.id}: a hamlet has no street things`);
      if (!mine(plan.cars).length) bad(`${t.id}: a hamlet has no parked car`);
    }
    for (const f of fl) {
      if (Math.hypot(f.jx - t.x, f.jy - t.y) > t.ambienceR * 0.6) bad(`${f.id}: the junction is far from the center`);
      if (W.roads.some((r) => distToPolyline(f.x, f.y, r.points) < r.width / 2 + 1)) bad(`${f.id}: pole in a lane`);
    }
    // Thinning: more per area in the inner half than the outer half.
    const inner = [];
    const outer = [];
    for (const { o } of items.filter((i) => i.o.town === t.id)) (Math.hypot(o.x - t.x, o.y - t.y) < t.ambienceR * 0.5 ? inner : outer).push(o);
    if (t.kind === 'town' && inner.length && outer.length) {
      const ai = Math.PI * 0.5 * 0.5;
      const ao = Math.PI * (0.85 * 0.85 - 0.25);
      if (inner.length / ai < outer.length / ao * 0.8) bad(`${t.id}: not denser at the center (${inner.length} inside, ${outer.length} outside)`);
    }
  }

  // Sidewalks: off the other roads, driveways, bridges and water; not solid.
  for (const w of plan.walks) {
    const rd = W.roads.find((r) => r.id === w.roadId);
    for (const p of w.pts) {
      for (const f of [0.05, 0.5, 1]) {
        const x = p.x + p.nx * p.w * f;
        const y = p.y + p.ny * p.w * f;
        const other = W.roads.find((r) => r !== rd && distToPolyline(x, y, r.points) < r.width / 2);
        if (other) bad(`${w.id}: crosses ${other.id}`);
        if (distToPolyline(x, y, rd.points) < rd.width / 2 - 0.05) bad(`${w.id}: in its own road`);
        for (const d of drives) if (rectDist(d, x, y) < 0) bad(`${w.id}: over a driveway`);
        for (const b of bridges) if (rectDist(b, x, y) < 0) bad(`${w.id}: on a bridge`);
        for (const c of W.creeks) if (distToPolyline(x, y, c.points) < c.width / 2) bad(`${w.id}: in water`);
        if (f === 0.5 && plain.circleHit(x, y, 0.3)) bad(`${w.id}: runs into ${plain.circleHit(x, y, 0.3).kind || 'something solid'}`);
      }
    }
  }
  // A sidewalk is ground: the middle of one, away from any object, is not solid.
  const objs = [...plan.lights, ...plan.things, ...plan.cars, ...plan.flashers];
  let free = 0;
  for (const w of plan.walks) {
    const p = w.pts[Math.floor(w.pts.length / 2)];
    const x = p.x + p.nx * p.w * 0.5;
    const y = p.y + p.ny * p.w * 0.5;
    if (objs.some((o) => Math.hypot(o.x - x, o.y - y) < 3)) continue;
    free++;
    if (col.circleHit(x, y, 0.3)) bad(`${w.id}: the sidewalk is solid`);
  }
  void free;

  // Solids: a collider with the dressing blocks exactly where the plan says.
  const mine = streetDressSolids(plan);
  const nCol = col.circleHit.length; void nCol;
  if (mine.rects.length !== plan.cars.length + plan.things.filter((t) => t.kind === 'bench').length) bad(`${id}: solid rects do not match the plan`);
  if (mine.circles.length !== plan.lights.length + plan.flashers.length + plan.things.filter((t) => t.kind !== 'bench').length) bad(`${id}: solid circles do not match the plan`);
  for (const c of plan.cars) {
    for (const [lx, ly] of [[0, -2], [0, 0], [0, 2]]) {
      const p = localToWorld(c.x, c.y, c.heading, lx, ly);
      if (!col.carBlocked(p.x, p.y, c.heading)) bad(`${c.id}: the car can drive into it`);
    }
    const r = partRect(c.x, c.y, c.heading, { lx: 0, ly: 0, w: STREET.carW, h: STREET.carLen });
    if (rectDist(r, c.x, c.y) >= 0) bad(`${c.id}: bad footprint`);
  }

  // Every road through a town can still be driven end to end (a car-sized disc).
  for (const t of W.towns) {
    for (const r of W.roads) {
      const cum = measurePolyline(r.points);
      const total = cum[cum.length - 1];
      let blocked = 0;
      for (let s = 0; s <= total; s += 1) {
        const p = pointAlong(r.points, cum, s);
        if (Math.hypot(p.x - t.x, p.y - t.y) > t.ambienceR + 40) continue;
        if (plain.circleHit(p.x, p.y, 1.0)) continue; // already blocked without us (a bridge end, say)
        if (col.circleHit(p.x, p.y, 1.0)) blocked++;
      }
      if (blocked) bad(`${t.id}: ${r.id} is blocked ${blocked} times by the dressing`);
    }
  }
  console.log(`${id}: ${plan.walks.length} sidewalks (${Math.round(plan.walks.reduce((a, w) => a + w.pts.length * STREET.step, 0))} m), ${plan.lights.length} lights, ${plan.flashers.length} flashers, ${plan.things.length} things, ${plan.cars.length} cars`);
}
setStreetDressEnabled(true);
void makeRng;

if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const p of problems.slice(0, 60)) console.log('  ' + p);
  process.exit(1);
}
console.log(`ok: street dressing in ${towns} towns`);
