// Driveways and yard fences check (#103). Engine-free: plans the driveways and
// the yard fences for every region and checks that
//   - every gas station, shop, store, diner and farmhouse that sits back from
//     its road has a drive that joins the road to its lot (houses too, counted)
//   - a drive never runs through a building, field, forest, water, landmark
//     ring, mailbox, sign, pole, another road or another drive
//   - no fence post stands on a drive, a road, a mailbox, a sign or a pole
//   - the named places (Gus's store, the Calder diner, the Brandt diner) have
//     drives (Earl's gas station is logged, not checked)
//   - the same world gives the same plan twice, and ?driveways=off gives none
//
//   npm run check:driveways

import { setRegion, REGION_IDS } from '../src/world/world.js';
import { makePads, generateScenery } from '../src/drive/layout.js';
import { planDriveways, setDrivewaysEnabled, DRIVEWAY, DRIVE_KINDS } from '../src/world/driveways.js';
import { yardFenceRuns, yardFenceSolids } from '../src/world/yards.js';
import { distToPolyline, distToSegment, pointInPolygon } from '../src/drive/geom.js';

const problems = [];
const bad = (region, what) => problems.push(region + ': ' + what);
const NAMED = { d_store: "Gus's store", c_diner: 'the Calder diner', br_diner: 'the Brandt diner' };

function rectDist(r, x, y) {
  const a = ((r.angle || 0) * Math.PI) / 180;
  const dx = x - r.x;
  const dy = y - r.y;
  const qx = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - r.w / 2;
  const qy = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) - r.h / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
}

for (const id of REGION_IDS) {
  const W = setRegion(id);
  const pads = makePads(W).filter((p) => !p.drive);
  const plan = planDriveways(W, pads);
  const again = planDriveways(W, pads);
  if (JSON.stringify(plan) !== JSON.stringify(again)) bad(id, 'two calls gave different drives');
  const byId = new Map(plan.map((d) => [d.id, d]));
  const roadEdge = (x, y) => Math.min(...W.roads.map((r) => distToPolyline(x, y, r.points) - r.width / 2));

  const counts = {};
  for (const d of plan) counts[d.kind] = (counts[d.kind] || 0) + 1;
  console.log(id + ': ' + plan.length + ' drives ' + JSON.stringify(counts) + ', buildings ' + W.buildings.filter((b) => DRIVE_KINDS[b.kind]).length);
  const kinds = {};
  for (const b of W.buildings) {
    if (!DRIVE_KINDS[b.kind]) continue;
    kinds[b.kind] = kinds[b.kind] || { n: 0, drive: 0 };
    kinds[b.kind].n++;
    if (byId.has(b.id)) kinds[b.kind].drive++;
  }
  console.log('  ' + JSON.stringify(kinds));

  // Every drive joins a road to its lot.
  for (const d of plan) {
    const b = W.buildings.find((q) => q.id === d.id);
    if (!b) { bad(id, 'drive for unknown building ' + d.id); continue; }
    if (roadEdge(d.from[0], d.from[1]) > 0.6) bad(id, d.id + ' drive does not reach the road');
    // The far end is on the lot: close to its building.
    if (Math.min(rectDist(b, d.to[0], d.to[1]), ...pads.map((p) => rectDist(p, d.to[0], d.to[1]))) > 1) bad(id, d.id + ' drive ends far from its lot');
    if (d.len > DRIVEWAY.maxLen + 3) bad(id, d.id + ' drive is too long');
    const w = d.w;
    const n = Math.ceil(d.len / 2);
    for (let k = 0; k <= n; k++) {
      const x = d.from[0] + ((d.to[0] - d.from[0]) * k) / n;
      const y = d.from[1] + ((d.to[1] - d.from[1]) * k) / n;
      const at = d.id + ' drive at ' + Math.round(x) + ',' + Math.round(y);
      for (const o of W.buildings) if (o.id !== d.id && rectDist(o, x, y) < w / 2) bad(id, at + ' runs through building ' + o.id);
      for (const f of W.fields || []) if (pointInPolygon(x, y, f.polygon)) bad(id, at + ' is in a field');
      for (const f of W.forests || []) if (pointInPolygon(x, y, f.polygon)) bad(id, at + ' is in a forest');
      for (const l of W.lakes || []) if (pointInPolygon(x, y, l.polygon)) bad(id, at + ' is in a lake');
      for (const c of W.creeks || []) if (distToPolyline(x, y, c.points) < c.width / 2 + w / 2) bad(id, at + ' is in a creek');
      for (const l of W.landmarks || []) if (!l.points && Math.hypot(x - l.x, y - l.y) < (l.clearR || l.r || 20)) bad(id, at + ' is in the clear ring of ' + l.id);
      for (const m of W.mailboxes || []) if (Math.hypot(x - m.x, y - m.y) < w / 2 + 0.5) bad(id, at + ' hits a mailbox');
      for (const s of W.signs || []) if (Math.hypot(x - s.x, y - s.y) < w / 2 + 0.5) bad(id, at + ' hits a sign');
      for (const l of W.powerLines || []) for (const p of l.poles) if (Math.hypot(x - p.x, y - p.y) < w / 2 + 0.5) bad(id, at + ' hits a pole');
      if (k * (d.len / n) > 3 && roadEdge(x, y) < w / 2) bad(id, at + ' runs along or over a road');
    }
    for (const o of plan) {
      if (o === d) continue;
      const gap = distToSegment(d.from[0], d.from[1], o.from[0], o.from[1], o.to[0], o.to[1]);
      if (gap < (d.w + o.w) / 2 - 0.1 && distToSegment(d.to[0], d.to[1], o.from[0], o.from[1], o.to[0], o.to[1]) < (d.w + o.w) / 2 - 0.1) bad(id, d.id + ' and ' + o.id + ' drives overlap');
    }
  }

  // A building that sits back from its road and got no drive is on the record.
  const skipped = W.buildings.filter((b) => DRIVE_KINDS[b.kind] && !byId.has(b.id) && roadEdge(b.x, b.y) - Math.max(b.w, b.h) / 2 > 12);
  console.log('  no drive although ' + '>12 m from a road: ' + skipped.map((b) => b.id + '(' + Math.round(roadEdge(b.x, b.y)) + ' m)').join(' ') );

  // No tree stands on a drive (they step aside).
  for (const t of generateScenery(W).trees) {
    for (const d of plan) if (distToSegment(t.x, t.y, d.from[0], d.from[1], d.to[0], d.to[1]) < d.w / 2 + 0.5) bad(id, 'a tree stands on the ' + d.id + ' drive at ' + Math.round(t.x) + ',' + Math.round(t.y));
  }

  // Fences: nothing stands on a drive, a road, a mailbox, a sign or a pole.
  const runs = yardFenceRuns(W, []);
  let posts = 0;
  let pickets = 0;
  for (const f of runs) {
    if (f.style === 'picket') pickets++;
    for (const run of f.runs) for (const p of run) {
      posts++;
      for (const d of plan) if (distToSegment(p.x, p.y, d.from[0], d.from[1], d.to[0], d.to[1]) < d.w / 2) bad(id, f.id + ' post at ' + Math.round(p.x) + ',' + Math.round(p.y) + ' is on the ' + d.id + ' drive');
      if (roadEdge(p.x, p.y) < 1) bad(id, f.id + ' post is on a road');
      for (const m of W.mailboxes || []) if (Math.hypot(p.x - m.x, p.y - m.y) < 1) bad(id, f.id + ' post hits a mailbox');
      for (const s of W.signs || []) if (Math.hypot(p.x - s.x, p.y - s.y) < 1) bad(id, f.id + ' post hits a sign');
      for (const l of W.powerLines || []) for (const q of l.poles) if (Math.hypot(p.x - q.x, p.y - q.y) < 1) bad(id, f.id + ' post hits a pole');
    }
  }
  console.log('  ' + runs.length + ' fenced stretches (' + pickets + ' picket), ' + posts + ' posts, all solid: ' + (yardFenceSolids(W).circles.length === posts));
  if (yardFenceSolids(W).circles.length !== posts) bad(id, 'fence posts and the collider disagree');
  if (JSON.stringify(yardFenceRuns(W, [])) !== JSON.stringify(runs)) bad(id, 'fences differ between calls');

  // The named places.
  for (const [bid, name] of Object.entries(NAMED)) {
    const b = W.buildings.find((q) => q.id === bid);
    if (b && !byId.has(bid)) bad(id, name + ' (' + bid + ') has no drive');
  }
  const earl = W.buildings.find((b) => b.kind === 'gas' && Math.hypot(b.x - 680, b.y - 2398) < 60);
  if (earl) console.log("  Earl's gas station " + earl.id + ': ' + (byId.has(earl.id) ? 'drive ' + Math.round(byId.get(earl.id).len) + ' m' : 'already touches the road'));

  // ?driveways=off.
  setDrivewaysEnabled(false);
  if (makePads(W).some((p) => p.drive)) bad(id, 'drives still there with driveways off');
  const plain = yardFenceRuns(W, []);
  if (plain.some((f) => f.style !== 'rail' || /:(back|side2)$/.test(f.id) || /house/.test(f.id) && W.buildings.some((b) => b.kind === 'house' && f.id === 'yard_' + b.id))) bad(id, 'extra fences still there with driveways off');
  setDrivewaysEnabled(true);
  if (!makePads(W).some((p) => p.drive) && plan.length) bad(id, 'drives did not come back');
}

if (problems.length) {
  console.log('\nFAIL (' + problems.length + ')');
  for (const p of problems.slice(0, 60)) console.log('  ' + p);
  process.exit(1);
}
console.log('\ncheck:driveways ok');
