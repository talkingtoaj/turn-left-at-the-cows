// Roadside dressing between towns (#107, SPEC 9t): the things a 1992 county
// road has, lighter than in town. Pure data and math, no engine code, same
// output every run (no random numbers, only the roads, bridges and towns).
// The 3D side draws it (src3/world3d/roadside3d.js), the collider takes the
// posts as solids, tools/check-roadside.mjs checks the plan.
//
//   planRoadside(world, scenery) -> [{ id, kind, x, y, heading, r, roadId, value? }]
//
//   reflector  a white post with an amber reflector on both faces: on the
//              outside of each sharp bend, and beside each end of an intact
//              road bridge (past the guardrail run)
//   speed      SPEED LIMIT 35 (value 35) facing traffic coming into a town,
//              SPEED LIMIT 55 (value 55) facing traffic leaving it, and a few
//              55s along the open highway
//   mile       a green mile marker beside the main highway of each region
//              (Highway 9, Route 40), the number counted from the road's start
//
// (x, y) is the foot of the post, heading the way traffic that sees the face
// is driving (deg, 0 north, clockwise); the face looks back at it. r is the
// solid radius. Nothing goes in a lane, a field, a forest, water, a driveway
// or other pad, a building or landmark, near a junction, a bridge (other than
// its own end posts), a fallen tree, a mailbox, sign, pole, prop, local or
// tree, or inside a town's core (that is #106's ground).
//
// ?roadside=off (setRoadsideEnabled(false)) gives an empty plan.

import {
  distToPolyline, distToPolygonEdge, pointInPolygon, bbox, measurePolyline, pointAlong, polylineCrossings, headingOf,
} from '../drive/geom.js';
import { roadGap } from './roadside.js';
import { makePads } from '../drive/layout.js';
import { vergeFor } from './verge.js';

// The numbers a human may want to move.
export const ROADSIDE = {
  step: 3, // m between samples along a road
  bendTurn: 9, // degrees a road must turn over 2 x bendSpan to count as a bend (these roads are very straight: the sharpest turn about 23)
  bendSpan: 15, // m each side of the apex the turn is measured over
  bendGap: 70, // m: no second bend marked this close on the same road
  bendPosts: [-9, 0, 9], // m along the road from the apex: where the posts stand
  reflectorOff: { paved: 2.0, dirt: 1.5 }, // m from the road's edge
  bridgeAlong: 3.6, // m past the bridge end (beyond its guardrail's first post); the guardrail's run is 14 m
  bridgeOff: 1.4, // m beyond the bridge's side edge
  signOff: { paved: 2.8, dirt: 2.2 }, // m from the road's edge to a speed sign's post
  townIn: 165, // m from a town's centre: where SPEED LIMIT 35 stands
  townOut: 210, // m: where SPEED LIMIT 55 stands (leaving)
  townKinds: ['town'], // hamlets get no speed signs
  core: { town: 160, hamlet: 100 }, // m: no reflectors, miles or highway signs inside this
  mileEvery: 1609, // m between mile markers
  mileOff: 3.2,
  mileRoads: ['hwy9', 'rt40'],
  mileFirst: 600, // m of road before the first marker
  openEvery: 2400, // m between open-highway speed signs (per paved through road)
  openFirst: 1300,
  openFromTown: 320, // m: open-highway signs stay this far from a town centre
  junction: 28, // m clear round a junction (sight line)
  fallen: 32, // m clear round a fallen tree (its way past)
  spacing: 3, // m between any two items
  r: { reflector: 0.3, speed: 0.3, mile: 0.3 }, // solid radius of each kind
};

let enabled = true;
export function setRoadsideEnabled(on) {
  enabled = !!on;
}
export function roadsideEnabled() {
  return enabled;
}

function rectDist(r, x, y) {
  const a = ((r.angle || 0) * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const dx = x - r.x;
  const dy = y - r.y;
  const qx = Math.abs(dx * c + dy * s) - r.w / 2;
  const qy = Math.abs(-dx * s + dy * c) - r.h / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
}

// Heading (deg) of a road's direction at d, and the turn between d - span and d + span.
const frameAt = (R, d) => {
  const p = pointAlong(R.pts, R.cum, Math.max(0, Math.min(R.len, d)));
  return p;
};

function junctionsOf(world) {
  const out = [];
  const roads = world.roads;
  for (let i = 0; i < roads.length; i++) {
    for (let j = i + 1; j < roads.length; j++) for (const c of polylineCrossings(roads[i].points, roads[j].points)) out.push([c.x, c.y]);
    for (const end of [roads[i].points[0], roads[i].points[roads[i].points.length - 1]]) {
      for (let j = 0; j < roads.length; j++) {
        if (j !== i && distToPolyline(end[0], end[1], roads[j].points) < roads[j].width / 2 + 3) out.push([end[0], end[1]]);
      }
    }
  }
  return out;
}

function planFor(world, scenery) {
  const C = ROADSIDE;
  const roads = world.roads.map((r) => {
    const cum = measurePolyline(r.points);
    return { road: r, pts: r.points, cum, len: cum[cum.length - 1], paved: r.type === 'paved', half: r.width / 2 };
  });
  const polys = (list) => (list || []).map((f) => ({ poly: f.polygon, bb: bbox(f.polygon) }));
  const fields = polys(world.fields);
  const forests = polys(world.forests);
  const lakes = polys(world.lakes);
  const inPoly = (list, x, y, m) => {
    for (const f of list) {
      if (x < f.bb.minX - m || x > f.bb.maxX + m || y < f.bb.minY - m || y > f.bb.maxY + m) continue;
      if (pointInPolygon(x, y, f.poly) || distToPolygonEdge(x, y, f.poly) < m) return true;
    }
    return false;
  };
  const pads = makePads(world);
  const buildings = world.buildings.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h, angle: b.angle || 0 }));
  const discs = [];
  const lines = [];
  for (const l of world.landmarks || []) {
    if (l.points) lines.push({ pts: l.points, r: 6 });
    else discs.push({ x: l.x, y: l.y, r: l.clearR || l.r || 20 });
  }
  const dots = [];
  const dot = (x, y, r) => dots.push({ x, y, r });
  for (const m of world.mailboxes || []) dot(m.x, m.y, 3);
  for (const s of world.signs || []) dot(s.x, s.y, 6);
  for (const p of world.props || []) dot(p.x, p.y, (p.r || 1) + 2);
  for (const p of world.dressing || []) dot(p.x, p.y, (p.r || 2) + 2);
  for (const l of world.powerLines || []) for (const p of l.poles) dot(p.x, p.y, 3);
  for (const l of world.locals || []) dot(l.x, l.y, 3);
  for (const t of (scenery && scenery.trees) || []) dot(t.x, t.y, 2.2);
  for (const f of (scenery && scenery.fallen) || []) dot(f.x, f.y, C.fallen);
  const V = vergeFor(world);
  for (const c of V.culverts || []) {
    dot(c.x, c.y, 4);
    dot(c.x2, c.y2, 4);
  }
  for (const p of V.posts || []) dot(p.x, p.y, 1.5);
  const junctions = junctionsOf(world);
  const bridges = (world.bridges || []).map((b) => ({ x: b.x, y: b.y, reach: (b.length || 20) / 2 + 5 }));
  const places = [...(world.towns || [])];

  const out = [];
  const near = (x, y, list, k) => list.some((d) => Math.abs(x - d.x) < d.r + k && Math.abs(y - d.y) < d.r + k && Math.hypot(x - d.x, y - d.y) < d.r + k);

  // Is (x, y) a fine spot for a post? opts.bridge: this is a bridge's own end post.
  const ok = (x, y, opts = {}) => {
    if (x < 8 || y < 8 || x > world.size.w - 8 || y > world.size.h - 8) return false;
    const minGap = opts.gap ?? 1.0;
    if (roadGap(x, y, world.roads) < minGap) return false;
    if (inPoly(fields, x, y, 1.5) || inPoly(forests, x, y, 1) || inPoly(lakes, x, y, 3)) return false;
    for (const c of world.creeks || []) if (distToPolyline(x, y, c.points) < c.width / 2 + 2.5) return false;
    for (const p of pads) {
      if (Math.abs(x - p.x) > p.w + p.h + 6 || Math.abs(y - p.y) > p.w + p.h + 6) continue;
      if (rectDist(p, x, y) < 1.8) return false;
    }
    for (const b of buildings) {
      if (Math.abs(x - b.x) > b.w + b.h + 10 || Math.abs(y - b.y) > b.w + b.h + 10) continue;
      if (rectDist(b, x, y) < 3) return false;
    }
    for (const d of discs) if (Math.hypot(x - d.x, y - d.y) < d.r) return false;
    for (const l of lines) if (distToPolyline(x, y, l.pts) < l.r) return false;
    if (near(x, y, dots, 0)) return false;
    for (const j of junctions) if (Math.hypot(x - j[0], y - j[1]) < C.junction) return false;
    if (!opts.bridge) for (const b of bridges) if (Math.hypot(x - b.x, y - b.y) < b.reach) return false;
    for (const q of out) if (Math.hypot(x - q.x, y - q.y) < C.spacing) return false;
    return true;
  };
  const inCore = (x, y) => places.some((t) => Math.hypot(x - t.x, y - t.y) < (C.core[t.kind] ?? C.core.town));
  const nearTown = (x, y, r) => places.some((t) => Math.hypot(x - t.x, y - t.y) < r);
  const push = (it) => {
    it.id = it.kind + ':' + it.roadId + ':' + out.length;
    it.r = C.r[it.kind];
    out.push(it);
  };
  // The point beside a road at distance d along it, off metres out from its
  // edge on the right (+) or left (-) of the way it runs.
  const beside = (R, d, side, off) => {
    const p = frameAt(R, d);
    const m = R.half + off;
    return { x: p.x + -p.dy * m * side, y: p.y + p.dx * m * side, tx: p.dx, ty: p.dy };
  };

  // ---- reflector posts at sharp bends
  for (const R of roads) {
    const bends = [];
    for (let d = C.bendSpan; d < R.len - C.bendSpan; d += C.step) {
      const a = frameAt(R, d - C.bendSpan);
      const b = frameAt(R, d + C.bendSpan);
      let turn = (headingOf(b.dx, b.dy) - headingOf(a.dx, a.dy) + 540) % 360 - 180;
      if (Math.abs(turn) >= C.bendTurn) bends.push({ d, turn });
    }
    // Strongest turn of each group of neighbours becomes the apex.
    const apexes = [];
    let group = [];
    const flush = () => {
      if (!group.length) return;
      let best = group[0];
      for (const g of group) if (Math.abs(g.turn) > Math.abs(best.turn)) best = g;
      apexes.push(best);
      group = [];
    };
    for (const b of bends) {
      if (group.length && b.d - group[group.length - 1].d > C.bendSpan * 2) flush();
      group.push(b);
    }
    flush();
    let lastD = -Infinity;
    for (const ap of apexes) {
      if (ap.d - lastD < C.bendGap) continue;
      // The outside of a turn to the right is the left side.
      const side = ap.turn > 0 ? -1 : 1;
      const off = R.paved ? C.reflectorOff.paved : C.reflectorOff.dirt;
      let placed = 0;
      for (const along of C.bendPosts) {
        const q = beside(R, ap.d + along, side, off);
        if (inCore(q.x, q.y) || !ok(q.x, q.y)) continue;
        push({ kind: 'reflector', x: q.x, y: q.y, heading: headingOf(q.tx, q.ty), roadId: R.road.id });
        placed++;
      }
      if (placed) lastD = ap.d;
    }
  }

  // ---- reflector posts at the ends of each intact road bridge
  for (const b of world.bridges || []) {
    if (!b.intact || b.kind !== 'bridge') continue;
    const R = roads.find((r) => r.road.id === b.roadId);
    if (!R) continue;
    // The bridge's own place along its road.
    let best = { d: 0, g: Infinity };
    for (let d = 0; d <= R.len; d += 1) {
      const p = frameAt(R, d);
      const g = Math.hypot(p.x - b.x, p.y - b.y);
      if (g < best.g) best = { d, g };
    }
    for (const e of [-1, 1]) {
      const d = best.d + e * (b.length / 2 + C.bridgeAlong);
      if (d < 1 || d > R.len - 1) continue;
      for (const side of [-1, 1]) {
        const q = beside(R, d, side, C.bridgeOff + (b.width - R.road.width) / 2);
        if (!ok(q.x, q.y, { bridge: true })) continue;
        // Face the traffic coming off the bridge end side: travel toward the bridge.
        const h = headingOf(q.tx * -e, q.ty * -e);
        push({ kind: 'reflector', x: q.x, y: q.y, heading: h, roadId: R.road.id });
      }
    }
  }

  // ---- speed limit signs at town edges (35 in, 55 out)
  for (const t of world.towns || []) {
    if (!C.townKinds.includes(t.kind)) continue;
    for (const R of roads) {
      if (!R.paved) continue;
      for (const [radius, value, inbound] of [[C.townIn, 35, true], [C.townOut, 55, false]]) {
        let prev = null;
        for (let d = 0; d <= R.len; d += 1) {
          const p = frameAt(R, d);
          const f = Math.hypot(p.x - t.x, p.y - t.y) - radius;
          if (prev && (prev.f > 0) !== (f > 0)) {
            // Increasing d is going inward when f turns negative.
            const toward = f < 0 ? 1 : -1;
            const travel = inbound ? toward : -toward;
            // Try a few metres either way for a clear spot.
            for (const slide of [0, 6, -6, 12, -12, 20, -20]) {
              const dd = d + slide * (travel > 0 ? 1 : -1) * 1;
              if (dd < 1 || dd > R.len - 1) continue;
              const pp = frameAt(R, dd);
              // Right of the travel direction.
              const tx = pp.dx * travel;
              const ty = pp.dy * travel;
              const m = R.half + C.signOff.paved;
              const x = pp.x + -ty * m;
              const y = pp.y + tx * m;
              if (!ok(x, y, { gap: 1.8 })) continue;
              push({ kind: 'speed', value, x, y, heading: headingOf(tx, ty), roadId: R.road.id });
              break;
            }
          }
          prev = { f };
        }
      }
    }
  }

  // ---- mile markers and a few 55s on the open highway
  for (const R of roads) {
    if (!R.paved || !C.mileRoads.includes(R.road.id)) continue;
    let n = 0;
    for (let d = C.mileFirst; d < R.len - 50; d += C.mileEvery) {
      n++;
      for (const slide of [0, 8, -8, 16, -16, 30, -30]) {
        const q = beside(R, d + slide, 1, C.mileOff);
        if (inCore(q.x, q.y) || nearTown(q.x, q.y, C.openFromTown * 0.5) || !ok(q.x, q.y, { gap: 1.8 })) continue;
        push({ kind: 'mile', value: n, x: q.x, y: q.y, heading: headingOf(q.tx, q.ty), roadId: R.road.id });
        break;
      }
    }
    let i = 0;
    for (let d = C.openFirst; d < R.len - 50; d += C.openEvery, i++) {
      // Every other sign faces the other way, on that way's right-hand side.
      const dir = i % 2 === 0 ? 1 : -1;
      for (const slide of [0, 12, -12, 25, -25, 40, -40]) {
        const pp = frameAt(R, d + slide);
        const tx = pp.dx * dir;
        const ty = pp.dy * dir;
        const m = R.half + C.signOff.paved;
        const x = pp.x + -ty * m;
        const y = pp.y + tx * m;
        if (nearTown(x, y, C.openFromTown) || !ok(x, y, { gap: 1.8 })) continue;
        push({ kind: 'speed', value: 55, x, y, heading: headingOf(tx, ty), roadId: R.road.id });
        break;
      }
    }
  }
  return out.map((it) => ({ ...it, x: Math.round(it.x * 100) / 100, y: Math.round(it.y * 100) / 100, heading: Math.round(it.heading * 10) / 10 }));
}

const cache = new WeakMap();

// The plan for a world and its scenery (generateScenery: the trees and fallen
// trees to keep clear of). Cached per scenery.
export function planRoadside(world, scenery) {
  if (!enabled) return [];
  const key = scenery || world;
  let hit = cache.get(key);
  if (!hit || hit.world !== world) {
    hit = { world, plan: planFor(world, scenery) };
    cache.set(key, hit);
  }
  return hit.plan;
}

// The posts as solids for the collider, like fence posts (layout.js fenceSolids).
export function roadsideSolids(world, scenery) {
  return { rects: [], circles: planRoadside(world, scenery).map((p) => ({ x: p.x, y: p.y, r: p.r })) };
}
