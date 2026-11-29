// Main Street kit (#105, SPEC 9t). Lays out a row of joined stores along a
// town's main street and returns building entries the rest of the game already
// understands (kind 'shop': collider, pads, driveways, yards, maps). Pure data,
// no three.js. A town opts in with one line in its data file:
//
// A line's setback leaves room for a parking strip, a curb and a sidewalk (streetDress.js).
// `follow: true` lets each store keep that distance from a sloping street (staggered fronts).
//   mainStreets: [{ town: 'millbrook', road: 'millbrook_st', anchor: 'm_h3', side: 'e', count: 5, firstSlot: 1 }]
//
// The row grows both ways from the anchor, an existing shop that stays where it
// is. Every store shares the anchor's front line, so the fronts line up on the
// street, and touches its neighbours (a small gap between side walls). Widths
// and depths come from a hash of the store id, so the same world gives the same
// row every run. A store that would sit on a road, creek, sign, mailbox, pole,
// prop, local, landmark or another building stops the row on that side.
//
// Streets must run north-south or east-south (axis aligned), which every
// main street here does. The block was there in 1987, so nothing here is
// drawn as new on the old map: stores are plain world buildings.
//
// Flag: ?mainstreet=off gives no stores (the planner returns an empty list).

import { hashString, distToPolyline } from '../drive/geom.js';

// The numbers a human may want to move.
export const MAIN_STREET = {
  gap: 0.3, // metres between side walls of neighbours (joined, nearly touching)
  widths: [9, 10.5, 12, 13.5], // frontage along the street, picked by hash of the id
  depths: [12, 14, 16], // how deep, picked by hash of the id
  roadClear: 9, // a store keeps this far from the edge of any other road (metres)
  ownClear: 1.5, // and this far from the edge of its own street (the sidewalk strip is in between)
  maxSetback: 8, // the front line is never further than this from the pavement (check:mainstreet)
  creekClear: 9, // and this far from a creek centre line
  poleClear: 1.0, // a power pole may stand between the street and a front wall, this close to it
  smallClear: 3.5, // and this far from a sign, mailbox, pole, prop or local
  landmarkClear: 8, // and this far from a landmark
  maxSpan: 130, // the row is never longer than this (metres)
  lineId: (n) => 'T105-store-' + n, // name slot ids (line review, CLAUDE.md)
};

let enabled = true;
if (typeof location !== 'undefined' && location.search) enabled = new URLSearchParams(location.search).get('mainstreet') !== 'off';
export function setMainStreetEnabled(on) {
  enabled = !!on;
}
export function mainStreetEnabled() {
  return enabled;
}

// Signed distance from (x, y) to a rect { x, y, w, h, angle } (negative inside).
function rectDist(r, x, y) {
  const a = ((r.angle || 0) * Math.PI) / 180;
  const dx = x - r.x;
  const dy = y - r.y;
  const qx = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - r.w / 2;
  const qy = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) - r.h / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
}

function corners(r) {
  const a = ((r.angle || 0) * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [r.x + (i * r.w * c - j * r.h * s) / 2, r.y + (i * r.w * s + j * r.h * c) / 2]);
}

// Do two rects come within `m` metres of each other (or overlap)?
export function rectsNear(a, b, m = 0) {
  const grow = (r) => ({ ...r, w: r.w + 2 * m, h: r.h + 2 * m });
  const A = grow(a);
  for (const [x, y] of corners(b)) if (rectDist(A, x, y) <= 0) return true;
  for (const [x, y] of corners(A)) if (rectDist(b, x, y) <= 0) return true;
  // Plus the centres, for a rect that crosses the other without a corner inside.
  return rectDist(A, b.x, b.y) <= 0 || rectDist(b, a.x, a.y) <= 0;
}

// Points around a rect's outline, every metre.
function outlinePoints(r) {
  const out = [];
  const a = ((r.angle || 0) * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const at = (u, v) => [r.x + u * c - v * s, r.y + u * s + v * c];
  const nu = Math.max(1, Math.ceil(r.w));
  const nv = Math.max(1, Math.ceil(r.h));
  for (let i = 0; i <= nu; i++) {
    const u = -r.w / 2 + (r.w * i) / nu;
    out.push(at(u, -r.h / 2), at(u, r.h / 2));
  }
  for (let j = 0; j <= nv; j++) {
    const v = -r.h / 2 + (r.h * j) / nv;
    out.push(at(-r.w / 2, v), at(r.w / 2, v));
  }
  return out;
}

// Why a store rect can not stand here, or null. `others` are the buildings it must clear (not the row's own anchor side: those are checked by the caller).
export function blocker(world, rect, others, own = null) {
  const pts = outlinePoints(rect);
  for (const r of world.roads || []) {
    const lim = r.width / 2 + (own && r.id === own ? MAIN_STREET.ownClear : MAIN_STREET.roadClear);
    if (pts.some(([x, y]) => distToPolyline(x, y, r.points) < lim)) return 'road ' + r.id;
  }
  for (const c of world.creeks || []) {
    if (pts.some(([x, y]) => distToPolyline(x, y, c.points) < (c.width || 6) / 2 + MAIN_STREET.creekClear)) return 'creek ' + c.id;
  }
  const small = [];
  for (const s of world.signs || []) small.push(['sign ' + s.id, s.x, s.y]);
  for (const m of world.mailboxes || []) small.push(['mailbox ' + m.id, m.x, m.y]);
  for (const l of world.locals || []) if (l.x !== undefined) small.push(['local ' + l.id, l.x, l.y]);
  for (const p of world.props || []) small.push(['prop', p.x, p.y, p.r || 0]);
  for (const p of world.dressing || []) if (p.x !== undefined) small.push(['dressing ' + p.id, p.x, p.y, p.r || 0]);
  for (const [what, x, y, r = 0] of small) if (rectDist(rect, x, y) < MAIN_STREET.smallClear + r) return what;
  for (const l of world.powerLines || []) for (const p of l.poles) if (rectDist(rect, p.x, p.y) < MAIN_STREET.poleClear) return 'pole';
  for (const l of world.landmarks || []) {
    if (l.x === undefined) continue;
    if (rectDist(rect, l.x, l.y) < MAIN_STREET.landmarkClear + (l.r || 0)) return 'landmark ' + l.id;
  }
  for (const b of others) if (rectsNear(rect, b, 0.1)) return 'building ' + b.id;
  return null;
}

// Where the street's centre line is across (x for a north-south street, y for an
// east-west one) at `along` metres on the other axis. Not the anchor's own spot,
// so planning again after the anchor moved gives the same line.
function roadAt(pts, vertical, along) {
  const [a, c] = vertical ? [1, 0] : [0, 1];
  let best = null;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1];
    const q = pts[i];
    const lo = Math.min(p[a], q[a]);
    const hi = Math.max(p[a], q[a]);
    if (along < lo || along > hi) continue;
    const t = hi === lo ? 0 : (along - p[a]) / (q[a] - p[a]);
    return p[c] + t * (q[c] - p[c]);
  }
  for (const p of pts) if (!best || Math.abs(p[a] - along) < Math.abs(best[a] - along)) best = p;
  return best[c];
}

const pick = (list, id, salt) => list[hashString(id + salt) % list.length];

// One row. line: { town, road, anchor, side, count, firstSlot }. Returns the new
// building entries, ordered along the street (low coordinate first).
export function planMainStreet(world, line) {
  if (!enabled) return [];
  // Either an existing shop (anchor) that joins the row, or no anchor: a start
  // point (line.start, a coordinate along the street) the row grows from, toward
  // line.grow ('lo' = toward lower x or y, 'hi' = higher, default both).
  const anchor = line.anchor ? (world.buildings || []).find((b) => b.id === line.anchor) : { id: null, x: line.start, y: line.start, w: 0, h: 0 };
  if (!anchor || (line.anchor === undefined && line.start === undefined)) throw new Error('mainStreet ' + line.town + ': no anchor ' + line.anchor);
  const side = line.side; // which side of the street the row stands on: 'e' | 'w' | 's' | 'n'
  const vertical = side === 'e' || side === 'w'; // street runs north-south
  const dir = side === 'e' || side === 's' ? 1 : -1; // from the street toward the stores
  const aw = vertical ? anchor.h : anchor.w; // anchor frontage along the street
  const ad = vertical ? anchor.w : anchor.h; // and its depth
  const along0 = vertical ? anchor.y : anchor.x;
  const road = world.roads.find((r) => r.id === line.road);
  let front = (vertical ? anchor.x : anchor.y) - dir * (ad / 2); // the shared front line
  if (line.setback !== undefined && line.anchor) {
    // Main Street: the front line stands `setback` metres from the pavement edge,
    // measured at the anchor, and the anchor moves up to it (its width and depth stay).
    front = roadAt(road.points, vertical, along0) + dir * (road.width / 2 + line.setback);
    const across = front + dir * (ad / 2);
    const moved = vertical ? { ...anchor, x: across } : { ...anchor, y: across };
    const why = blocker(world, moved, world.buildings.filter((b) => b !== anchor), line.road);
    if (why) throw new Error('mainStreet ' + line.town + ': anchor ' + anchor.id + ' blocked at the street by ' + why);
    if (vertical) anchor.x = round(across);
    else anchor.y = round(across);
  }
  const base = world.buildings.slice();
  const placed = [];
  if (!line.anchor) front = roadAt(road.points, vertical, along0) + dir * (road.width / 2 + line.setback);
  const edges = { lo: along0 - aw / 2, hi: along0 + aw / 2 };
  const made = { lo: [], hi: [] };
  const open = { lo: line.grow !== 'hi', hi: line.grow !== 'lo' };
  let n = 0;
  let turn = 0;
  while (n < line.count && (open.lo || open.hi)) {
    const end = turn++ % 2 === 0 ? 'lo' : 'hi';
    if (!open[end]) continue;
    const id = 'ms_' + line.town + '_' + (n + 1);
    const wd = pick(MAIN_STREET.widths, id, 'w');
    const dp = pick(MAIN_STREET.depths, id, 'd');
    const centre = end === 'hi' ? edges.hi + MAIN_STREET.gap + wd / 2 : edges.lo - MAIN_STREET.gap - wd / 2;
    const fr = line.follow ? roadAt(road.points, vertical, centre) + dir * (road.width / 2 + line.setback) : front; // follow: a sloping street, each front keeps its own distance
    const across = fr + dir * (dp / 2);
    const rect = vertical ? { x: across, y: centre, w: dp, h: wd, angle: 0 } : { x: centre, y: across, w: wd, h: dp, angle: 0 };
    const spanOk = Math.max(Math.abs(centre + (end === 'hi' ? wd / 2 : -wd / 2) - along0), 0) <= MAIN_STREET.maxSpan / 2 + aw / 2;
    if (!spanOk || blocker(world, rect, base.concat(placed), line.road)) {
      open[end] = false;
      continue;
    }
    n++;
    edges[end] = end === 'hi' ? edges.hi + MAIN_STREET.gap + wd : edges.lo - MAIN_STREET.gap - wd;
    const entry = { id, kind: 'shop', x: round(rect.x), y: round(rect.y), w: rect.w, h: rect.h, angle: 0, row: line.town, front: { e: 'w', w: 'e', s: 'n', n: 's' }[side], axis: vertical ? 'y' : 'x', along: centre };
    placed.push(entry);
    made[end].push(entry);
  }
  // Order low to high along the street, number the name slots, mark joins.
  const row = [...made.lo, ...made.hi].sort((p, q) => p.along - q.along);
  const all = [...row, ...(line.anchor ? [{ id: anchor.id, along: along0, aw }] : [])].sort((p, q) => p.along - q.along);
  // The anchor joins the row too: its model skips the side that touches a neighbour.
  if (line.anchor) Object.assign(anchor, { row: line.town, axis: vertical ? 'y' : 'x', joinLo: all[0].id !== anchor.id, joinHi: all[all.length - 1].id !== anchor.id });
  // Name slots run along the whole row, the anchor included, so every
  // storefront on the street can carry a name.
  let slot = line.firstSlot || 1;
  for (const q of all) {
    const e = row.find((r) => r.id === q.id);
    if (!e) {
      anchor.slot = MAIN_STREET.lineId(slot++);
      continue;
    }
    const i = all.indexOf(q);
    e.joinLo = i > 0;
    e.joinHi = i < all.length - 1;
    e.slot = MAIN_STREET.lineId(slot++);
    delete e.along;
  }
  return row;
}

const round = (v) => Math.round(v * 100) / 100;

// Every opted-in row of a world, in data order.
export function mainStreetBuildings(world, lines) {
  const out = [];
  if (!enabled) return out;
  const w = { ...world, buildings: world.buildings.slice() };
  for (const line of lines || []) {
    const rows = planMainStreet(w, line);
    out.push(...rows);
    w.buildings.push(...rows);
  }
  return out;
}
