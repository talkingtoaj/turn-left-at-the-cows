// Town street dressing (#106, SPEC 9t): what makes a town read as a town from
// the car. Sidewalks with a curb, cobra-head streetlights, a flashing yellow
// light over the main junction, a bench, newspaper box, blue mailbox and
// trash can at the shops, and pickups and cars parked nose-in in front of
// them (in a Main Street row's front, a parking strip at the road edge with
// cars parked parallel, then the sidewalk behind it). Pure data, no three.js: src3/world3d/streetDress3d.js draws it, the
// collider adds its solids, and tools/check-street-dress.mjs checks the plan.
//
// It reads the roads and the buildings generically (every shop, store, diner
// and gas station in world.buildings), so the Main Street row (#105) picks it
// up after merge with no change here. Dense at a town's center, thinning to
// nothing at its edge (the zone is a fraction of the town's ambienceR). The
// hamlets get no sidewalks or lights, only a few things and a pickup.
//
// Never in a lane, a driveway (#103), a junction, on a bridge or in water, and
// never touching another solid thing. Same world, same plan, every run.
// `?streetdress=off` gives an empty plan (setStreetDressEnabled).
//
//   planStreetDress(world, scenery) -> {
//     strips:   [{ id, town, roadId, side, pts: [{ x, y, nx, ny, w }] }]  parking strip in front of a Main Street row, from the road edge
//     walks:    [{ id, town, roadId, side, pts: [{ x, y, nx, ny, w }] }]  inner edge point, unit normal out, width
//     lights:   [{ id, town, x, y, heading, arm }]       heading: the way the arm reaches (over the road)
//     flashers: [{ id, town, x, y, jx, jy, heading }]    pole at (x, y), head over the junction (jx, jy)
//     things:   [{ id, town, kind, x, y, heading }]      kind: bench | newsbox | mailbox | trash
//     cars:     [{ id, town, kind, x, y, heading, color }]  kind: pickup | sedan | wagon
//   }
//   streetDressSolids(plan) -> { rects, circles }  for the collider
//   flasherOn(t) -> bool   the flashing light at time t seconds

import {
  buildingSolids, landmarkSolids, fenceSolids, makePads, partRect, POLE_R, TREE_HIT_R, LOCAL_HIT_R,
} from '../drive/layout.js';
import {
  distToPolyline, nearestOnPolyline, hashString, makeRng, polylineCrossings, pointInPolygon, distToPolygonEdge,
  measurePolyline, pointAlong, headingOf,
} from '../drive/geom.js';
import { yardFenceSolids, rectDist } from './yards.js';
import { parkedIn, parkedSolids } from './parked.js';
import { dogFenceSolids } from './farmDog.js';

// The numbers a human may want to move (metres unless said).
export const STREET = {
  walkW: 1.8, // sidewalk width
  curbH: 0.15, // curb height above the road
  curbGap: 0.1, // between the road edge and the curb
  stripW: 2.4, // paved parking strip at the road edge in front of a Main Street row (#105): parallel spots
  stripSpot: 6.0, // m along the street per parallel spot
  stripGap: 0.4, // a parked car keeps this far from the travel lane's edge
  step: 1.5, // sampling step along a street
  minRun: 6, // a sidewalk piece shorter than this is dropped
  walkR: 0.7, // sidewalks, lights and the flasher stay within this fraction of ambienceR
  coreR: 0.4, // inside this fraction of ambienceR a street has a sidewalk even with no building beside it
  frontR: 60, // a building this close to the road edge gets a sidewalk in front
  lightSpacing: 34, // streetlights, alternating sides
  lightSetback: 0.55, // from the sidewalk's outer edge to the pole
  lightArm: 2.4, // the arm over the road
  lightH: 7.6, // pole height
  junctionClear: 11, // nothing but sidewalk this close to a junction center
  cornerGap: 12, // two streets' sidewalk ends closer than this at a junction get joined round the corner
  carW: 1.9,
  carLen: 4.7,
  carSlot: 3.1, // along the street between nose-in spots
  carMargin: 0.7, // clear space round a parked car
  carP: 0.85, // chance of a car in a spot at the center, falling to 0 at carEdge of the town radius
  carEdge: 0.8,
  newsboxGap: 30, // m between news boxes
  thingEdge: 0.85, // street things stay within this fraction of ambienceR
  flasherH: 7.2, // flasher pole height
  flasherHead: 5.3, // height the head hangs at
  flashPeriod: 1.0, // seconds for one on and off
};

const SHOP_KINDS = new Set(['shop', 'store', 'diner', 'gas']);
const CAR_KINDS = ['pickup', 'sedan', 'wagon', 'pickup'];
const CAR_COLORS = [0x8c2f2a, 0x2f4f7a, 0xc9c4b4, 0x3d5a40, 0x2a2a2e, 0xa8782c, 0x6b7378, 0x7a2c4a];

let enabled = true;
export function setStreetDressEnabled(on) {
  enabled = !!on;
}
export function streetDressEnabled() {
  return enabled;
}

// The flashing light: on for half the period, off for half.
export function flasherOn(t) {
  const p = STREET.flashPeriod;
  return ((t % p) + p) % p < p / 2;
}

const EMPTY = () => ({ strips: [], walks: [], lights: [], flashers: [], things: [], cars: [] });
const hash01 = (s) => makeRng(hashString(s))();
const cache = new WeakMap();

export function planStreetDress(world, scenery = null) {
  if (!enabled) return EMPTY();
  const hit = cache.get(world);
  if (hit && hit.scenery === scenery) return hit.plan;
  const plan = buildStreetDress(world, scenery);
  cache.set(world, { scenery, plan });
  return plan;
}

export function streetDressSolids(plan) {
  const rects = [];
  const circles = [];
  for (const l of plan.lights) circles.push({ x: l.x, y: l.y, r: 0.3, kind: 'pole' });
  for (const f of plan.flashers) circles.push({ x: f.x, y: f.y, r: 0.3, kind: 'pole' });
  for (const t of plan.things) {
    if (t.kind === 'bench') {
      rects.push({ ...partRect(t.x, t.y, t.heading, { lx: 0, ly: 0, w: 1.7, h: 0.6 }), kind: 'prop' });
    } else {
      circles.push({ x: t.x, y: t.y, r: t.kind === 'mailbox' ? 0.35 : 0.4, kind: 'prop' });
    }
  }
  for (const c of plan.cars) rects.push({ ...partRect(c.x, c.y, c.heading, { lx: 0, ly: 0, w: STREET.carW, h: STREET.carLen }), kind: 'parked' });
  return { rects, circles };
}

// ---- the world as obstacles, near the towns only ----

// The plan without the cache or the switch (the check builds it twice).
export function buildStreetDress(world, scenery = null) {
  const towns = (world.towns || []).filter((t) => t.kind === 'town' || t.kind === 'hamlet');
  const plan = EMPTY();
  if (!towns.length) return plan;
  const reach = (p, pad = 0) => towns.some((t) => Math.hypot(p.x - t.x, p.y - t.y) < (t.ambienceR || 150) + 80 + pad);
  const rects = [];
  const circles = [];
  const addSolids = (s) => {
    for (const r of s.rects) if (reach(r, 20)) rects.push(r);
    for (const c of s.circles) if (reach(c, 20)) circles.push(c);
  };
  for (const b of world.buildings) addSolids(buildingSolids(b));
  for (const l of world.landmarks || []) addSolids(landmarkSolids(l, world));
  addSolids(fenceSolids(world));
  addSolids(yardFenceSolids(world, (scenery && scenery.trees) || []));
  addSolids(dogFenceSolids(world));
  for (const p of parkedIn(world.regionId)) addSolids(parkedSolids(p));
  for (const t of (scenery && scenery.trees) || []) if (reach(t)) circles.push({ x: t.x, y: t.y, r: TREE_HIT_R });
  for (const p of world.props || []) if (reach(p)) circles.push({ x: p.x, y: p.y, r: p.r || 0.5 });
  for (const p of world.dressing || []) if (p.r && reach(p)) circles.push({ x: p.x, y: p.y, r: p.r });
  for (const l of world.powerLines || []) for (const p of l.poles) if (reach(p)) circles.push({ x: p.x, y: p.y, r: POLE_R });
  for (const l of world.locals || []) if (reach(l)) circles.push({ x: l.x, y: l.y, r: LOCAL_HIT_R + 0.7 });
  for (const m of world.mailboxes || []) if (Number.isFinite(m.x) && reach(m)) circles.push({ x: m.x, y: m.y, r: 0.9 });
  for (const s of world.signs || []) if (Number.isFinite(s.x) && reach(s)) circles.push({ x: s.x, y: s.y, r: 1.0 });
  const drives = []; // driveways: a curb cut, never a car
  const noPark = []; // ground that is a yard, a field or a track: no cars or things
  for (const p of makePads(world)) {
    if (!reach(p, 20)) continue;
    if (p.drive) drives.push(p);
    else if (p.kind === 'yard' || p.kind === 'field' || p.kind === 'track') noPark.push(p);
  }
  const bridges = (world.bridges || []).map((b) => ({ x: b.x, y: b.y, w: b.width + 2, h: b.length + 6, angle: b.angle || 0 }));
  const roads = world.roads;
  const junctions = findJunctions(roads).filter((j) => reach(j));

  const ob = { rects, circles, drives, noPark, bridges, roads, world, junctions };
  for (const town of towns) planTown(plan, town, ob);
  return plan;
}

// Where roads cross or one road ends on another: [{ x, y, a, b }].
export function findJunctions(roads) {
  const out = [];
  for (let i = 0; i < roads.length; i++) {
    for (let j = i + 1; j < roads.length; j++) {
      for (const c of polylineCrossings(roads[i].points, roads[j].points)) out.push({ x: c.x, y: c.y, a: roads[i], b: roads[j] });
    }
  }
  for (const a of roads) {
    for (const end of [a.points[0], a.points[a.points.length - 1]]) {
      for (const b of roads) {
        if (b === a) continue;
        const q = nearestOnPolyline(end[0], end[1], b.points);
        if (q && q.d < b.width / 2 + 1.5 && !out.some((j) => Math.hypot(j.x - q.x, j.y - q.y) < 6)) out.push({ x: q.x, y: q.y, a, b });
      }
    }
  }
  return out;
}

// Is a disc of radius r at (x, y) clear of every solid thing, road, water and
// bridge? opts.skipRoad: a road the spot is meant to sit beside (sidewalks);
// opts.ground: also keep off driveways and yards (cars and things).
function clear(ob, x, y, r, opts = {}) {
  for (const q of ob.rects) if (rectDist(q, x, y) < r) return false;
  for (const c of ob.circles) if (Math.hypot(c.x - x, c.y - y) < r + c.r) return false;
  for (const d of ob.drives) if (rectDist(d, x, y) < r + 0.3) return false;
  for (const b of ob.bridges) if (rectDist(b, x, y) < r) return false;
  for (const rd of ob.roads) {
    if (rd === opts.skipRoad) continue;
    if (distToPolyline(x, y, rd.points) < rd.width / 2 + r) return false;
  }
  const w = ob.world;
  for (const c of w.creeks || []) if (distToPolyline(x, y, c.points) < c.width / 2 + r + 1.5) return false;
  for (const l of w.lakes || []) if (pointInPolygon(x, y, l.polygon) || distToPolygonEdge(x, y, l.polygon) < r + 1.5) return false;
  if (opts.ground) for (const p of ob.noPark) if (rectDist(p, x, y) < r) return false;
  return true;
}

const nearJunction = (ob, x, y, d) => ob.junctions.some((j) => Math.hypot(j.x - x, j.y - y) < d);

// ---- one town ----

function planTown(plan, town, ob) {
  const R = town.ambienceR || 150;
  const isTown = town.kind === 'town';
  const dist = (x, y) => Math.hypot(x - town.x, y - town.y);
  const S = STREET;
  const slots = []; // street frontage of each shop: for things and cars

  // Frontage of each shop-like building: the nearest road, and where the front is.
  for (const b of ob.world.buildings) {
    if (!SHOP_KINDS.has(b.kind) || dist(b.x, b.y) > R * S.thingEdge) continue;
    let best = null;
    for (const rd of ob.roads) {
      const q = nearestOnPolyline(b.x, b.y, rd.points);
      const gap = q.d - rd.width / 2;
      if (!best || gap < best.gap) best = { rd, q, gap };
    }
    if (!best || best.gap > 70) continue;
    const { rd, q } = best;
    const side = Math.sign((b.x - q.x) * -q.dy + (b.y - q.y) * q.dx) || 1; // +1: the right of the road's direction
    const nx = -q.dy * side; // unit normal pointing at the building
    const ny = q.dx * side;
    const a = ((b.angle || 0) * Math.PI) / 180;
    const ext = (b.w / 2) * Math.abs(q.dx * Math.cos(a) + q.dy * Math.sin(a)) + (b.h / 2) * Math.abs(-q.dx * Math.sin(a) + q.dy * Math.cos(a));
    slots.push({ b, rd, q, nx, ny, tx: q.dx, ty: q.dy, ext, half: rd.width / 2 });
  }

  // 1. Sidewalks along the town's paved streets, and the streetlights on them.
  if (isTown) {
    for (const rd of ob.roads) {
      if (rd.type !== 'paved') continue;
      const cum = measurePolyline(rd.points);
      const total = cum[cum.length - 1];
      for (const side of [1, -1]) {
        const steps = [];
        for (let s = 0; s <= total; s += S.step) {
          const p = pointAlong(rd.points, cum, s);
          const nx = -p.dy * side;
          const ny = p.dx * side;
          const inRow = rowFront(ob, p, nx, ny, rd.width / 2, town.id); // a Main Street row stands here: strip, then the sidewalk behind it
          // The strip runs right up to the corner (cars keep off the junction,
          // parkAlong). Where it can't, the sidewalk comes out to the curb
          // instead, so there is never a bare gap between the two.
          let strip = false;
          if (inRow) {
            const e0 = rd.width / 2 + 0.05;
            strip = [e0 + 0.1, e0 + S.stripW / 2, e0 + S.stripW - 0.15].every((o) => clear(ob, p.x + nx * o, p.y + ny * o, 0.3, { skipRoad: rd }));
          }
          const widen = inRow && !strip ? S.stripW : 0;
          const d0 = rd.width / 2 + S.curbGap + (inRow ? S.stripW : 0) - widen;
          const sx = p.x + nx * d0;
          const sy = p.y + ny * d0;
          let w = 0;
          if (dist(p.x, p.y) <= R * S.walkR && (dist(p.x, p.y) <= R * S.coreR || hasFront(ob, sx, sy, nx, ny))) {
            for (const tryW of [S.walkW + widen, S.walkW, 1.3]) {
              const pts = [d0 + 0.1, d0 + tryW / 2, d0 + tryW + 0.1];
              // Clear of everything, and not over this street's own bend or fork either.
              if (pts.every((o) => clear(ob, p.x + nx * o, p.y + ny * o, 0.35, { skipRoad: rd }) && distToPolyline(p.x + nx * o, p.y + ny * o, rd.points) > rd.width / 2 + 0.05)) { w = tryW; break; }
            }
          }
          steps.push({ s, x: sx, y: sy, nx, ny, w, rx: p.x, ry: p.y, tx: p.dx, ty: p.dy, row: inRow, strip });
        }
        let run = [];
        let idx = 0;
        const flush = () => {
          if (run.length * S.step >= S.minRun) {
            plan.walks.push({ id: `walk_${town.id}_${rd.id}_${side > 0 ? 'r' : 'l'}${idx++}`, town: town.id, roadId: rd.id, side, pts: run.map((r) => ({ x: r.x, y: r.y, nx: r.nx, ny: r.ny, w: r.w })) });
            lightsAlong(plan, town, rd, side, run, ob, plan.walks[plan.walks.length - 1].id);
          }
          run = [];
        };
        for (const st of steps) {
          if (run.length && run[0].row !== st.row) flush(); // the offset changes where a row starts or ends
          if (st.w > 0) run.push(st);
          else flush();
        }
        flush();
        stripsAlong(plan, town, rd, side, steps, ob, dist, R, isTown);
      }
    }
    joinCorners(plan, town, ob);
    flasherAt(plan, town, ob);
  }

  // 2. Street things beside each shop, and cars nose-in in front of it.
  for (const sl of slots) {
    const { b, rd, q, nx, ny, tx, ty, ext, half } = sl;
    const heading = (hd) => headingOf(hd[0], hd[1]);
    const toRoad = heading([-nx, -ny]);
    const off = half + S.curbGap + (b.row ? S.stripW : 0) + S.walkW * 0.55; // thing line: on the sidewalk, or the shoulder
    const at = (s, o) => ({ x: q.x + tx * s + nx * o, y: q.y + ty * s + ny * o });
    const things = isTown
      ? [['bench', -ext * 0.55], ['trash', ext * 0.8], ['newsbox', -ext * 0.9], ['mailbox', ext * 0.45]]
      : [['newsbox', -ext * 0.7], ['trash', ext * 0.6]];
    things.forEach(([kind, s], i) => {
      if (kind === 'mailbox' && hash01(`${b.id}:mb`) < 0.4) return;
      const p = at(s, off);
      const r = kind === 'bench' ? 1.0 : 0.55;
      if (dist(p.x, p.y) > R * S.thingEdge || nearJunction(ob, p.x, p.y, S.junctionClear)) return;
      if (!clear(ob, p.x, p.y, r, { ground: true })) return;
      if (plan.things.some((t) => Math.hypot(t.x - p.x, t.y - p.y) < 1.8)) return;
      // A town has one blue mailbox, and news boxes stand well apart: one
      // per store reads as a row of clutter on a Main Street (#105).
      if (kind === 'mailbox' && plan.things.some((t) => t.kind === 'mailbox' && t.town === town.id)) return;
      if (kind === 'newsbox' && plan.things.some((t) => t.kind === 'newsbox' && Math.hypot(t.x - p.x, t.y - p.y) < S.newsboxGap)) return;
      plan.things.push({ id: `thing_${b.id}_${kind}${i}`, town: town.id, kind, x: p.x, y: p.y, heading: toRoad });
    });
    // Cars: nose toward the building, behind the sidewalk. (A Main Street store gets parallel spots in its strip instead.)
    if (b.row) continue;
    const carO = half + S.curbGap + S.walkW + 0.5 + S.carLen / 2;
    const carHeading = heading([nx, ny]);
    let k = 0;
    for (let s = -ext + 1.2; s <= ext - 1.2 + 1e-6; s += S.carSlot) {
      const p = at(s, carO);
      const d = dist(p.x, p.y);
      const prob = S.carP * Math.max(0, 1 - d / (R * S.carEdge)) * (isTown ? 1 : 0.4);
      const id = `car_${b.id}_${k++}`;
      if (hash01(id) >= prob) continue;
      if (nearJunction(ob, p.x, p.y, S.junctionClear)) continue;
      if (!carClear(ob, p.x, p.y, carHeading)) continue;
      if (plan.cars.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < S.carW + 0.6)) continue;
      const h = hashString(id);
      plan.cars.push({ id, town: town.id, kind: CAR_KINDS[h % CAR_KINDS.length], x: p.x, y: p.y, heading: carHeading, color: CAR_COLORS[(h >>> 8) % CAR_COLORS.length] });
    }
  }
}

// Corners: where two streets' sidewalks stop short of each other at a
// junction, a piece joins their ends with a cut corner, so the sidewalk turns
// the corner instead of leaving a bare gap. Nearest pairs first; each end is
// used once, and the piece must keep off every road.
function joinCorners(plan, town, ob) {
  const S = STREET;
  const ends = [];
  for (const w of plan.walks) {
    if (w.town !== town.id) continue;
    ends.push({ w, p: w.pts[0] }, { w, p: w.pts[w.pts.length - 1] });
  }
  const pairs = [];
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i].p;
      const b = ends[j].p;
      if (ends[i].w.roadId === ends[j].w.roadId) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < S.cornerGap && nearJunction(ob, (a.x + b.x) / 2, (a.y + b.y) / 2, 25)) pairs.push({ i, j, d });
    }
  }
  pairs.sort((u, v) => u.d - v.d);
  const used = new Set();
  let k = 0;
  for (const { i, j } of pairs) {
    if (used.has(i) || used.has(j)) continue;
    const a = ends[i].p;
    const b = ends[j].p;
    const ok = [0.25, 0.5, 0.75].every((t) => {
      const ix = a.x + (b.x - a.x) * t;
      const iy = a.y + (b.y - a.y) * t;
      const ox = a.x + a.nx * a.w + (b.x + b.nx * b.w - a.x - a.nx * a.w) * t;
      const oy = a.y + a.ny * a.w + (b.y + b.ny * b.w - a.y - a.ny * a.w) * t;
      return clear(ob, ix, iy, 0.05) && clear(ob, (ix + ox) / 2, (iy + oy) / 2, 0.3);
    });
    if (!ok) continue;
    used.add(i);
    used.add(j);
    plan.walks.push({ id: `corner_${town.id}_${k++}`, town: town.id, roadId: ends[i].w.roadId, side: 0, corner: true, pts: [a, b] });
  }
}

// Does a Main Street store (#105) stand in front of this road point, on the side the normal points?
function rowFront(ob, p, nx, ny, half, townId) {
  const x = p.x + nx * (half + STREET.stripW + STREET.curbGap + STREET.walkW * 0.6);
  const y = p.y + ny * (half + STREET.stripW + STREET.curbGap + STREET.walkW * 0.6);
  for (const b of ob.world.buildings) {
    if (b.row === townId && rectDist({ x: b.x, y: b.y, w: b.w, h: b.h, angle: b.angle || 0 }, x, y) < 3.2) return true;
  }
  return false;
}

// Parking strips in front of a row, and cars parked parallel in them: heading
// along the street (the way traffic goes on that side), about a spot every
// stripSpot metres, the same chance rules as the nose-in cars. Never in the lane.
function stripsAlong(plan, town, rd, side, steps, ob, dist, R, isTown) {
  const S = STREET;
  let run = [];
  let idx = 0;
  const flush = () => {
    if (run.length * S.step >= S.minRun) {
      const id = `strip_${town.id}_${rd.id}_${side > 0 ? 'r' : 'l'}${idx++}`;
      plan.strips.push({ id, town: town.id, roadId: rd.id, side, pts: run.map((r) => ({ x: r.rx + r.nx * (rd.width / 2 + 0.05), y: r.ry + r.ny * (rd.width / 2 + 0.05), nx: r.nx, ny: r.ny, w: S.stripW - 0.05 })) });
      parkAlong(plan, town, rd, side, run, id, ob, dist, R, isTown);
    }
    run = [];
  };
  for (const st of steps) {
    if (st.strip) run.push(st);
    else flush();
  }
  flush();
}

function parkAlong(plan, town, rd, side, run, id, ob, dist, R, isTown) {
  const S = STREET;
  const mine = [];
  const o = rd.width / 2 + S.stripGap + S.carW / 2;
  const heading = headingOf(run[0].tx * side, run[0].ty * side);
  let k = 0;
  const first = run[0].s;
  const last = run[run.length - 1].s;
  for (let s = first + S.stripSpot / 2; s <= last - S.stripSpot / 2 + 1e-6; s += S.stripSpot) {
    const st = run.reduce((a, b) => (Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a));
    const x = st.rx + st.nx * o;
    const y = st.ry + st.ny * o;
    const h = headingOf(st.tx * side, st.ty * side);
    const cid = `${id}_car${k++}`;
    const ok = !nearJunction(ob, x, y, S.junctionClear) && stripCarClear(ob, x, y, h, rd) && !plan.cars.some((c) => Math.hypot(c.x - x, c.y - y) < S.carLen + 0.3);
    mine.push({ cid, x, y, h, ok, d: dist(x, y) });
  }
  void heading;
  let placed = 0;
  const put = (m) => {
    const hh = hashString(m.cid);
    plan.cars.push({ id: m.cid, town: town.id, kind: CAR_KINDS[hh % CAR_KINDS.length], x: m.x, y: m.y, heading: m.h, color: CAR_COLORS[(hh >>> 8) % CAR_COLORS.length], strip: true });
    placed++;
  };
  for (const m of mine) {
    if (!m.ok) continue;
    const prob = S.carP * Math.max(0, 1 - m.d / (R * S.carEdge)) * (isTown ? 1 : 0.4);
    if (hash01(m.cid) < prob) put(m);
  }
  // A Main Street with no car at all reads as abandoned: the spot nearest the center always gets one.
  if (!placed) {
    const best = mine.filter((m) => m.ok).sort((a, b) => a.d - b.d)[0];
    if (best) put(best);
  }
}

// A car parked in a strip: its footprint clear of everything, and off the travel lane.
function stripCarClear(ob, x, y, heading, rd) {
  const a = (heading * Math.PI) / 180;
  const fx = Math.sin(a);
  const fy = -Math.cos(a);
  const rx = Math.cos(a);
  const ry = Math.sin(a);
  for (let i = -1; i <= 1; i += 2) {
    for (let j = -3; j <= 3; j++) {
      const px = x + rx * i * (STREET.carW / 2) + fx * j * (STREET.carLen / 6);
      const py = y + ry * i * (STREET.carW / 2) + fy * j * (STREET.carLen / 6);
      if (!clear(ob, px, py, 0.2, { ground: true, skipRoad: rd })) return false;
      if (distToPolyline(px, py, rd.points) < rd.width / 2 + 0.35) return false;
    }
  }
  return !clear(ob, x, y, 0.2, { ground: true, skipRoad: rd }) ? false : true;
}

// Is there a house, shop or the like within frontR of the point, on the side the sidewalk is on?
function hasFront(ob, x, y, nx, ny) {
  for (const b of ob.world.buildings) {
    if (b.kind === 'barn' || b.kind === 'shed') continue;
    const d = rectDist({ x: b.x, y: b.y, w: b.w, h: b.h, angle: b.angle || 0 }, x, y);
    if (d > STREET.frontR) continue;
    if ((b.x - x) * nx + (b.y - y) * ny > -2) return true; // on that side of the road
  }
  return false;
}

// A parked car's footprint (and a margin round it) clear of everything.
function carClear(ob, x, y, heading) {
  const a = (heading * Math.PI) / 180;
  const fx = Math.sin(a);
  const fy = -Math.cos(a);
  const rx = Math.cos(a);
  const ry = Math.sin(a);
  for (let i = -1; i <= 1; i++) {
    for (let j = -3; j <= 3; j++) {
      const lx = i * (STREET.carW / 2);
      const ly = j * (STREET.carLen / 6);
      if (!clear(ob, x + rx * lx + fx * ly, y + ry * lx + fy * ly, STREET.carMargin, { ground: true })) return false;
    }
  }
  return true;
}

// Streetlights every lightSpacing along a sidewalk run, on the grass behind it.
function lightsAlong(plan, town, rd, side, run, ob, walkId) {
  const S = STREET;
  const phase = (rd.id.length + (side > 0 ? 0 : 1)) % 2; // alternate sides along the street
  let last = -1e9;
  for (const st of run) {
    const k = Math.round(st.s / (S.lightSpacing / 2));
    if (Math.abs(st.s - k * (S.lightSpacing / 2)) > S.step / 2 || (k + phase) % 2) continue;
    if (st.s - last < S.lightSpacing * 0.8) continue;
    const o = S.walkW + S.lightSetback + 0.1;
    const x = st.x + st.nx * o;
    const y = st.y + st.ny * o;
    if (nearJunction(ob, x, y, S.junctionClear) || !clear(ob, x, y, 0.8, { skipRoad: rd })) continue;
    if (plan.lights.some((l) => Math.hypot(l.x - x, l.y - y) < 12)) continue;
    last = st.s;
    plan.lights.push({ id: `light_${town.id}_${rd.id}_${plan.lights.length}`, town: town.id, x, y, heading: headingOf(-st.nx, -st.ny), arm: S.lightArm, walk: walkId });
  }
}

// The flashing yellow light: a pole on a corner of the town's main junction,
// its arm reaching over the middle. The main junction is the one nearest the
// center that joins a paved road to another road.
function flasherAt(plan, town, ob) {
  const S = STREET;
  const R = town.ambienceR || 150;
  let best = null;
  for (const j of ob.junctions) {
    if (j.a.type !== 'paved' && j.b.type !== 'paved') continue;
    const d = Math.hypot(j.x - town.x, j.y - town.y);
    if (d > R * 0.6) continue;
    if (!best || d < best.d) best = { j, d };
  }
  if (!best) return;
  const { j } = best;
  const A = j.a.width >= j.b.width ? j.a : j.b;
  const B = A === j.a ? j.b : j.a;
  const qa = nearestOnPolyline(j.x, j.y, A.points);
  const qb = nearestOnPolyline(j.x, j.y, B.points);
  const ta = [qa.dx, qa.dy];
  const na = [-qa.dy, qa.dx];
  const aOut = B.width / 2 + 4; // along A, past B's edge
  const bOut = A.width / 2 + 4; // across A, past A's edge
  void qb;
  for (const [sa, sb] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const x = j.x + ta[0] * sa * aOut + na[0] * sb * bOut;
    const y = j.y + ta[1] * sa * aOut + na[1] * sb * bOut;
    if (!clear(ob, x, y, 0.9, { ground: true })) continue;
    plan.flashers.push({ id: `flasher_${town.id}`, town: town.id, x, y, jx: j.x, jy: j.y, heading: headingOf(j.x - x, j.y - y) });
    return;
  }
}
