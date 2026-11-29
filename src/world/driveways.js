// Driveways (#103, SPEC 9s round 3): places that sit back from the road get a
// short drive joining the road to the lot. Gravel for shops, stores, diners
// and gas stations, a dirt two-track for farmhouses and houses. They are
// ground pads (painted like the quarry and lookout tracks), not roads: the car
// drives over them and the maps do not show them. Pure data, no three.js:
// makePads (src/drive/layout.js) adds them to the pads, and
// tools/check-driveways.mjs checks the plan.
//
// Each drive is one straight rect from the road edge to the nearest edge of
// the lot (the building plus its own pad or farmyard), plus a wider mouth
// where it meets the road. Where the lot's pad already touches the road there
// is no drive. A drive never runs through another building, pad, field,
// forest, water, landmark ring, small thing (mailbox, sign, pole, prop,
// local), another road, another drive or the road crew (#95). Same world,
// same drives, every run.

import { distToSegment, distToPolyline, pointInPolygon, distToPolygonEdge, bbox } from '../drive/geom.js';
import { ROAD_CREW, crewFrame, crewSolidRects } from './roadcrew.js';

// The numbers a human may want to move.
export const DRIVEWAY = {
  maxLen: 70, // metres: no drive longer than this (a lot further back keeps none)
  touch: 2.5, // a lot this close to a road edge (metres) already touches the road
  gravelW: 4.6, // gravel drive width (shops, stores, diners, gas)
  trackW: 3.2, // dirt two-track width (farmhouses, houses)
  mouthW: 4, // the mouth is this much wider than the drive
  mouthLen: 3.5, // and this long
  tries: 14, // road spots tried per lot, nearest first
};

// Which buildings get a drive, and of what.
export const DRIVE_KINDS = { gas: 'gravel', shop: 'gravel', store: 'gravel', diner: 'gravel', farmhouse: 'track', house: 'track' };

let enabled = true;
export function setDrivewaysEnabled(on) {
  enabled = !!on;
}
export function drivewaysEnabled() {
  return enabled;
}

// Signed distance from (x, y) to a rect { x, y, w, h, angle } (negative inside).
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

// The point of a rect nearest to (x, y).
function nearestOnRect(r, x, y) {
  const a = ((r.angle || 0) * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const dx = x - r.x;
  const dy = y - r.y;
  const lx = Math.max(-r.w / 2, Math.min(r.w / 2, dx * c + dy * s));
  const ly = Math.max(-r.h / 2, Math.min(r.h / 2, -dx * s + dy * c));
  return [r.x + lx * c - ly * s, r.y + lx * s + ly * c];
}

// The lot of a building: its rect grown by its own pads (gas forecourt, gravel
// parking) or, for a farmhouse, its farmyard. Returns { lot, own: Set of pads }.
function lotOf(b, pads) {
  const a = b.angle || 0;
  let lot = { x: b.x, y: b.y, w: b.w, h: b.h, angle: a };
  const own = new Set();
  const grow = (p) => {
    const x0 = Math.min(lot.x - lot.w / 2, p.x - p.w / 2);
    const x1 = Math.max(lot.x + lot.w / 2, p.x + p.w / 2);
    const y0 = Math.min(lot.y - lot.h / 2, p.y - p.h / 2);
    const y1 = Math.max(lot.y + lot.h / 2, p.y + p.h / 2);
    lot = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, angle: a };
    own.add(p);
  };
  for (const p of pads) {
    if ((p.angle || 0) !== a) continue;
    if (p.kind === 'yard' && b.kind === 'farmhouse' && rectDist(p, b.x, b.y) < 0) grow(p);
    if ((p.kind === 'concrete' || p.kind === 'gravel') && Math.hypot(p.x - b.x, p.y - b.y) < 6) grow(p);
  }
  return { lot, own };
}

// Points every ~step metres along every road: { x, y, half } (half the width).
function roadSpots(roads, step) {
  const out = [];
  for (const r of roads) {
    const pts = r.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
      for (let k = 0; k < n; k++) out.push({ x: ax + ((bx - ax) * k) / n, y: ay + ((by - ay) * k) / n, half: r.width / 2 });
    }
    const e = pts[pts.length - 1];
    out.push({ x: e[0], y: e[1], half: r.width / 2 });
  }
  return out;
}

function planFor(world, pads) {
  const roads = world.roads;
  const spots = roadSpots(roads, 5);
  const roadDist = (x, y) => {
    let best = Infinity;
    for (const r of roads) best = Math.min(best, distToPolyline(x, y, r.points) - r.width / 2);
    return best;
  };
  const fields = (world.fields || []).map((f) => ({ poly: f.polygon, bb: bbox(f.polygon) }));
  const forests = (world.forests || []).map((f) => ({ poly: f.polygon, bb: bbox(f.polygon) }));
  const lakes = (world.lakes || []).map((l) => ({ poly: l.polygon, bb: bbox(l.polygon) }));
  const inPoly = (list, x, y, m) => {
    for (const f of list) {
      if (x < f.bb.minX - m || x > f.bb.maxX + m || y < f.bb.minY - m || y > f.bb.maxY + m) continue;
      if (pointInPolygon(x, y, f.poly) || distToPolygonEdge(x, y, f.poly) < m) return true;
    }
    return false;
  };
  const discs = [];
  const lines = [];
  for (const l of world.landmarks || []) {
    if (l.points) lines.push({ pts: l.points, r: 6 });
    else discs.push({ x: l.x, y: l.y, r: l.clearR || l.r || 20 });
  }
  const dots = [];
  const dot = (x, y, r) => dots.push({ x, y, r });
  for (const m of world.mailboxes || []) dot(m.x, m.y, 2.5);
  for (const s of world.signs || []) dot(s.x, s.y, 3);
  for (const p of world.props || []) dot(p.x, p.y, (p.r || 1) + 1.5);
  for (const p of world.dressing || []) dot(p.x, p.y, (p.r || 2) + 1.5);
  for (const l of world.powerLines || []) for (const p of l.poles) dot(p.x, p.y, 2);
  for (const l of world.locals || []) dot(l.x, l.y, 2.5);
  const crew = world.regionId === ROAD_CREW.region ? crewFrame(world) : null;
  const crewRects = crew ? crewSolidRects(crew) : [];
  const buildingRects = world.buildings.map((b) => ({ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h, angle: b.angle || 0, m: b.kind === 'farmhouse' ? 5 : 2.5 }));
  const placed = [];

  // Is the straight drive s to e, w wide, clear of everything?
  const clear = (s, e, w, target, own) => {
    const len = Math.hypot(e[0] - s[0], e[1] - s[1]);
    const n = Math.max(2, Math.ceil(len / 2));
    const half = w / 2;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const x = s[0] + (e[0] - s[0]) * t;
      const y = s[1] + (e[1] - s[1]) * t;
      if (x < 6 || y < 6 || x > world.size.w - 6 || y > world.size.h - 6) return false;
      // The mouth sits on the road; past it no road may be near (a drive that
      // runs along a road or over a second road is no drive).
      if (k * (len / n) > 2.5 && roadDist(x, y) < half + 0.3) return false;
      for (const r of buildingRects) {
        if (r.id === target.id) continue;
        if (Math.abs(x - r.x) > r.w + r.h + 10 || Math.abs(y - r.y) > r.w + r.h + 10) continue;
        if (rectDist(r, x, y) < half + r.m) return false;
      }
      for (const p of pads) {
        if (own.has(p)) continue;
        if (Math.abs(x - p.x) > p.w + p.h + 10 || Math.abs(y - p.y) > p.w + p.h + 10) continue;
        if (rectDist(p, x, y) < half + 1) return false;
      }
      for (const r of crewRects) if (rectDist(r, x, y) < half + 4) return false;
      if (inPoly(fields, x, y, half + 2) || inPoly(forests, x, y, half + 1) || inPoly(lakes, x, y, half + 6)) return false;
      for (const c of world.creeks || []) if (distToPolyline(x, y, c.points) < c.width / 2 + half + 4) return false;
      for (const b of world.bridges || []) if (Math.hypot(x - b.x, y - b.y) < (b.length || 20) / 2 + half + 6) return false;
      for (const d of discs) if (Math.hypot(x - d.x, y - d.y) < d.r + half) return false;
      for (const l of lines) if (distToPolyline(x, y, l.pts) < l.r + half) return false;
      for (const d of dots) if (Math.abs(x - d.x) < d.r + half && Math.abs(y - d.y) < d.r + half && Math.hypot(x - d.x, y - d.y) < d.r + half) return false;
      for (const q of placed) if (distToSegment(x, y, q.from[0], q.from[1], q.to[0], q.to[1]) < (q.w + w) / 2 + 1.5) return false;
    }
    return true;
  };

  const out = [];
  for (const b of world.buildings) {
    const kind = DRIVE_KINDS[b.kind];
    if (!kind || b.row) continue; // a Main Street store (#105) stands at the street: no drive
    const w = kind === 'gravel' ? DRIVEWAY.gravelW : DRIVEWAY.trackW;
    const { lot, own } = lotOf(b, pads);
    // Road spots near the lot, with the gap from the road edge to the lot.
    const cands = [];
    let touches = false;
    const reach = DRIVEWAY.maxLen + Math.max(lot.w, lot.h);
    for (let i = 0; i < spots.length; i++) {
      const q = spots[i];
      if (Math.abs(q.x - lot.x) > reach || Math.abs(q.y - lot.y) > reach) continue;
      const e = nearestOnRect(lot, q.x, q.y);
      const dist = Math.hypot(e[0] - q.x, e[1] - q.y);
      const gap = dist - q.half;
      if (gap <= DRIVEWAY.touch) {
        touches = true;
        break;
      }
      if (gap <= DRIVEWAY.maxLen) cands.push({ q, e, dist, gap, i });
    }
    if (touches || !cands.length) continue;
    cands.sort((p, r) => p.gap - r.gap || p.i - r.i);
    for (const c of cands.slice(0, DRIVEWAY.tries)) {
      const ux = (c.e[0] - c.q.x) / c.dist;
      const uy = (c.e[1] - c.q.y) / c.dist;
      const from = [c.q.x + ux * (c.q.half - 0.4), c.q.y + uy * (c.q.half - 0.4)];
      const to = [c.e[0] + ux * 0.5, c.e[1] + uy * 0.5];
      if (!clear(from, to, w, b, own)) continue;
      const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const angle = (Math.atan2(-ux, uy) * 180) / Math.PI;
      const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      const mouthLen = DRIVEWAY.mouthLen;
      const drive = {
        id: b.id, kind, w, from, to, len,
        pads: [
          { kind, drive: true, x: mid[0], y: mid[1], w, h: len, angle },
          { kind, drive: true, x: from[0] + ux * mouthLen / 2, y: from[1] + uy * mouthLen / 2, w: w + DRIVEWAY.mouthW, h: mouthLen, angle },
        ],
      };
      out.push(drive);
      placed.push(drive);
      break;
    }
  }
  return out;
}

const cache = new WeakMap();

// [{ id (building), kind: 'gravel'|'track', w, from, to, len, pads }] for the
// world, given the other pads (layout.js basePads). Empty with ?driveways=off.
export function planDriveways(world, pads) {
  if (!enabled) return [];
  // The world's fields and forests are filled in while it is built, so a plan
  // made early is not kept once they change.
  const key = (world.fields || []).length + ':' + (world.forests || []).length + ':' + world.buildings.length + ':' + world.roads.length;
  const hit = cache.get(world);
  if (hit && hit.key === key) return hit.plan;
  const plan = planFor(world, pads);
  cache.set(world, { key, plan });
  return plan;
}

export function drivewayPads(world, pads) {
  const out = [];
  for (const d of planDriveways(world, pads)) out.push(...d.pads);
  return out;
}
