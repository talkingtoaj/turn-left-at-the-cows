// Roadside dressing between towns (#107, SPEC 9t, src/world/roadsideDressing.js):
// - both regions get reflector posts at bends and at both ends of each intact
//   road bridge, SPEED LIMIT 35 and 55 at each town's paved edges, and mile
//   markers on the main highway
// - nothing in a lane, a field, a forest, a drive or other pad, a building, near
//   a junction, a fallen tree, a mailbox, sign, pole or tree, or on top of
//   another roadside thing
// - the collider has a solid circle for every item, and none with ?roadside=off
// - the same plan every call; a changed world (a mailbox on a spot) changes it
//
//   npm run check:roadside     exits 1 on any problem

import { setRegion, REGION_IDS } from '../src/world/world.js';
import { generateScenery, makePads } from '../src/drive/layout.js';
import { Collider } from '../src/drive/collider.js';
import { pointInPolygon, distToPolygonEdge, distToPolyline, polylineCrossings } from '../src/drive/geom.js';
import { roadGap } from '../src/world/roadside.js';
import { planRoadside, roadsideSolids, setRoadsideEnabled, ROADSIDE } from '../src/world/roadsideDressing.js';

const problems = [];
const bad = (m) => problems.push(m);
const kinds = (plan) => plan.reduce((o, i) => ((o[i.kind] = (o[i.kind] || 0) + 1), o), {});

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

for (const id of REGION_IDS) {
  const W = setRegion(id);
  const S = generateScenery(W);
  setRoadsideEnabled(true);
  const plan = planRoadside(W, S);
  const k = kinds(plan);
  if (!plan.length) { bad(id + ': empty plan'); continue; }
  // Same plan twice, and from fresh scenery (same world).
  if (JSON.stringify(planRoadside(W, S)) !== JSON.stringify(plan)) bad(id + ': plan changed between calls');
  if (JSON.stringify(planRoadside(W, generateScenery(W))) !== JSON.stringify(plan)) bad(id + ': plan differs with freshly made scenery');

  // What each region must have.
  const bends = plan.filter((i) => i.kind === 'reflector' && !(W.bridges || []).some((b) => Math.hypot(i.x - b.x, i.y - b.y) < b.length / 2 + 8));
  if (bends.length < 3) bad(id + ': only ' + bends.length + ' reflector posts at bends');
  for (const b of W.bridges || []) {
    const near = plan.filter((i) => i.kind === 'reflector' && Math.hypot(i.x - b.x, i.y - b.y) < b.length / 2 + 8);
    const want = b.intact && b.kind === 'bridge' ? 4 : 0;
    // A bridge end may lose a post to something in the way, never all four.
    if (want && near.length < 2) bad(id + '/' + b.id + ': ' + near.length + ' posts at the bridge ends');
    if (!want && near.length) bad(id + '/' + b.id + ': posts at a ford or a washed-out bridge');
    if (want) {
      const ends = new Set(near.map((i) => Math.sign((i.x - b.x) * Math.sin(b.angle * Math.PI / 180) - (i.y - b.y) * Math.cos(b.angle * Math.PI / 180))));
      if (ends.size < 2) bad(id + '/' + b.id + ': posts at one end only');
    }
  }
  for (const t of W.towns) {
    if (!ROADSIDE.townKinds.includes(t.kind)) continue;
    const s35 = plan.filter((i) => i.kind === 'speed' && i.value === 35 && Math.abs(Math.hypot(i.x - t.x, i.y - t.y) - ROADSIDE.townIn) < 30);
    if (!s35.length) {
      // A town whose paved roads all end inside it has no edge to mark.
      const crosses = W.roads.some((r) => r.type === 'paved' && r.points.some((p, i) => i && (Math.hypot(p[0] - t.x, p[1] - t.y) > ROADSIDE.townIn) !== (Math.hypot(r.points[i - 1][0] - t.x, r.points[i - 1][1] - t.y) > ROADSIDE.townIn)));
      if (crosses) bad(id + '/' + t.id + ': no SPEED LIMIT 35 at the town edge');
    }
  }
  if (!plan.some((i) => i.kind === 'speed' && i.value === 55)) bad(id + ': no SPEED LIMIT 55');
  if (!plan.some((i) => i.kind === 'mile')) bad(id + ': no mile markers');
  for (const i of plan) if (i.kind === 'speed' && ![35, 55].includes(i.value)) bad(id + ': odd speed ' + i.value);

  // Keep-clear rules, checked on their own from the world's data.
  const pads = makePads(W);
  const junctions = [];
  for (let a = 0; a < W.roads.length; a++) for (let b = a + 1; b < W.roads.length; b++) for (const c of polylineCrossings(W.roads[a].points, W.roads[b].points)) junctions.push([c.x, c.y]);
  const dots = [];
  for (const m of W.mailboxes || []) dots.push([m.x, m.y, 2]);
  for (const s of W.signs || []) dots.push([s.x, s.y, 4]);
  for (const l of W.powerLines || []) for (const p of l.poles) dots.push([p.x, p.y, 1.5]);
  for (const t of S.trees) dots.push([t.x, t.y, 1.5]);
  for (const f of S.fallen || []) dots.push([f.x, f.y, ROADSIDE.fallen - 1]);
  for (const i of plan) {
    const at = id + ' ' + i.id + ' (' + i.x + ', ' + i.y + ')';
    const bridgePost = i.kind === 'reflector' && (W.bridges || []).some((b) => Math.hypot(i.x - b.x, i.y - b.y) < b.length / 2 + 8);
    if (roadGap(i.x, i.y, W.roads) < 0.8) bad(at + ': in a lane or on the shoulder edge');
    for (const f of [...(W.fields || []), ...(W.forests || []), ...(W.lakes || [])]) {
      if (pointInPolygon(i.x, i.y, f.polygon) || distToPolygonEdge(i.x, i.y, f.polygon) < 0.8) bad(at + ': in a field, forest or lake');
    }
    for (const p of pads) if (rectDist(p, i.x, i.y) < 1) bad(at + ': on a pad or drive (' + p.kind + ')');
    for (const b of W.buildings) if (rectDist({ ...b, angle: b.angle || 0 }, i.x, i.y) < 1.5) bad(at + ': at a building ' + b.id);
    for (const j of junctions) if (Math.hypot(i.x - j[0], i.y - j[1]) < ROADSIDE.junction - 0.5) bad(at + ': in a junction sight line');
    for (const d of dots) if (Math.hypot(i.x - d[0], i.y - d[1]) < d[2]) bad(at + ': on top of something at ' + d[0].toFixed(0) + ', ' + d[1].toFixed(0));
    for (const c of W.creeks || []) if (distToPolyline(i.x, i.y, c.points) < c.width / 2) bad(at + ': in a creek');
    if (!bridgePost) for (const b of W.bridges || []) if (Math.hypot(i.x - b.x, i.y - b.y) < b.length / 2) bad(at + ': on a bridge');
    for (const o of plan) if (o !== i && Math.hypot(i.x - o.x, i.y - o.y) < ROADSIDE.spacing - 0.01) bad(at + ': too close to ' + o.id);
  }

  // The collider has a solid for each item, and the posts block a car-sized circle.
  const col = new Collider(W, S);
  for (const i of plan) if (!col.circleBlocked(i.x, i.y, 0.2)) bad(id + ' ' + i.id + ': not solid in the collider');
  const solids = roadsideSolids(W, S);
  if (solids.circles.length !== plan.length) bad(id + ': ' + solids.circles.length + ' solids for ' + plan.length + ' items');

  // A changed world changes the plan: a mailbox on a spot takes that item away.
  const hit = plan[Math.floor(plan.length / 2)];
  const moved = { ...W, mailboxes: [...(W.mailboxes || []), { x: hit.x, y: hit.y }] };
  const plan2 = planRoadside(moved, S);
  if (plan2.some((i) => i.id === hit.id && i.x === hit.x && i.y === hit.y)) bad(id + ': an item stayed where a mailbox now stands');
  if (JSON.stringify(plan2) === JSON.stringify(plan)) bad(id + ': the plan ignores a changed world');
  if (JSON.stringify(planRoadside(W, S)) !== JSON.stringify(plan)) bad(id + ': the original plan did not come back');

  // ?roadside=off: nothing planned, nothing solid.
  setRoadsideEnabled(false);
  if (planRoadside(W, S).length) bad(id + ': a plan with roadside off');
  if (roadsideSolids(W, S).circles.length) bad(id + ': solids with roadside off');
  const off = new Collider(W, S);
  const blocked = plan.filter((i) => off.circleBlocked(i.x, i.y, 0.2)).length;
  if (blocked === plan.length) bad(id + ': the collider still has the posts with roadside off');
  setRoadsideEnabled(true);
  console.log(id + ': ' + plan.length + ' items ' + JSON.stringify(k) + ' (' + blocked + ' spots still blocked by other things with roadside off)');
}

if (problems.length) {
  console.error('check:roadside: ' + problems.length + ' problem(s)');
  for (const p of problems.slice(0, 40)) console.error(' - ' + p);
  process.exit(1);
}
console.log('check:roadside: ok');
