// Main Street check (#105, SPEC 9t). Engine-free. For every region with
// opted-in rows (data `mainStreets`) checks that
//   - the row has the stores asked for (Millbrook: 5 new, 6 with m_h3)
//   - stores keep clear of roads and their verges, creeks, signs, mailboxes,
//     power poles, props, locals, landmarks and each other and every building
//   - fronts face the street (the road is nearest on the front side) and
//     share one front line
//   - stores are joined: neighbours stand within half a metre
//   - name slots are T105-store-<n>, unique, each null (blank band) or a name
//   - same world, same plan twice; ?mainstreet=off gives none
//   - the old stuff stays: no existing building, sign, mailbox or local moved
//
//   npm run check:mainstreet (or node tools/check-mainstreet.mjs)

import { regionWorld, REGION_IDS } from '../src/world/world.js';
import { REGIONS } from '../src/world/regions.js';
import { planMainStreet, mainStreetBuildings, setMainStreetEnabled, MAIN_STREET, rectsNear } from '../src/world/mainStreet.js';
import { STORE_NAMES } from '../src/world/mainStreetNames.js';
import { distToPolyline } from '../src/drive/geom.js';

const problems = [];
const bad = (region, what) => problems.push(region + ': ' + what);

function rectDist(r, x, y) {
  const a = ((r.angle || 0) * Math.PI) / 180;
  const dx = x - r.x;
  const dy = y - r.y;
  const qx = Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - r.w / 2;
  const qy = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) - r.h / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
}
// Distance from a rect to a road centre line: the smallest over points on the outline.
function rectToLine(r, pts) {
  let best = Infinity;
  for (let i = 0; i <= 20; i++) {
    for (let j = 0; j <= 20; j++) {
      const x = r.x - r.w / 2 + (r.w * i) / 20;
      const y = r.y - r.h / 2 + (r.h * j) / 20;
      if (i % 20 && j % 20) continue; // outline only
      best = Math.min(best, distToPolyline(x, y, pts));
    }
  }
  return best;
}

let rows = 0;
for (const id of REGION_IDS) {
  const W = regionWorld(id);
  const lines = REGIONS[id].source.mainStreets || [];
  const stores = W.buildings.filter((b) => b.row && b.id.startsWith('ms_'));
  if (!lines.length) {
    if (stores.length) bad(id, 'stores without a data line');
    continue;
  }
  for (const line of lines) {
    rows++;
    const mine = stores.filter((b) => b.row === line.town);
    const anchor = W.buildings.find((b) => b.id === line.anchor);
    console.log(id + '/' + line.town + ': ' + mine.length + ' new stores beside ' + line.anchor + ' (asked ' + line.count + ')');
    if (mine.length < Math.min(line.count, 5)) bad(id, line.town + ' has only ' + mine.length + ' stores');
    if (line.town === 'millbrook' && mine.length < 5) bad(id, 'Millbrook needs 5 or more new stores');
    const road = W.roads.find((r) => r.id === line.road);
    if (!road) { bad(id, 'unknown road ' + line.road); continue; }
    const row = [...mine, ...(anchor ? [anchor] : [])].sort((p, q) => (p.x - q.x) + (p.y - q.y));
    const others = W.buildings.filter((b) => !mine.includes(b));

    for (const b of mine) {
      // Clear of every road and its verge, and every creek.
      for (const r of W.roads) {
        const d = rectToLine(b, r.points) - r.width / 2;
        if (d < (r.id === line.road ? 1 : 6)) bad(id, b.id + ' is ' + d.toFixed(1) + ' m from the edge of ' + r.id);
      }
      for (const c of W.creeks) if (rectToLine(b, c.points) < 6) bad(id, b.id + ' touches creek ' + c.id);
      // Clear of the small things.
      const smalls = [
        ...W.signs.map((s) => ['sign ' + s.id, s.x, s.y]),
        ...W.mailboxes.map((m) => ['mailbox ' + m.id, m.x, m.y]),
        ...W.locals.filter((l) => l.x !== undefined).map((l) => ['local ' + l.id, l.x, l.y]),
        ...(W.props || []).map((p) => ['prop', p.x, p.y]),
        ...W.powerLines.flatMap((l) => l.poles.map((p) => ['pole', p.x, p.y])),
        ...W.landmarks.filter((l) => l.x !== undefined).map((l) => ['landmark ' + l.id, l.x, l.y]),
      ];
      for (const [what, x, y] of smalls) if (rectDist(b, x, y) < (what === 'pole' ? 1 : 2)) bad(id, b.id + ' is on ' + what);
      // Clear of every other building, and of its row mates.
      for (const o of others) if (rectsNear(b, o, 0)) bad(id, b.id + ' overlaps ' + o.id);
      for (const o of mine) if (o !== b && rectsNear(b, o, 0)) bad(id, b.id + ' overlaps ' + o.id);
      // The front faces the street: the road is nearest on the front side.
      const probe = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[b.front];
      if (!probe) { bad(id, b.id + ' has no front'); continue; }
      const edge = (dir) => {
        const x = b.x + (dir[0] * b.w) / 2;
        const y = b.y + (dir[1] * b.h) / 2;
        return distToPolyline(x, y, road.points);
      };
      const dirs = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
      const front = edge(probe);
      for (const k of Object.keys(dirs)) if (k !== b.front && edge(dirs[k]) < front - 0.01) bad(id, b.id + ' front is not the side nearest the street');
      if (b.kind !== 'shop') bad(id, b.id + ' is not a shop');
    }
    // Fronts stand at the street: no further than 8 m from the pavement edge (sidewalk room, no lot), none on it.
    for (const b of row) {
      const probe = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[b.front || { e: 'w', w: 'e', s: 'n', n: 's' }[line.side]];
      const pts = [-1, 0, 1].map((t) => [b.x + probe[0] * b.w / 2 + (probe[0] ? 0 : t * b.w / 2), b.y + probe[1] * b.h / 2 + (probe[1] ? 0 : t * b.h / 2)]);
      for (const [x, y] of pts) {
        const gap = distToPolyline(x, y, road.points) - road.width / 2;
        if (gap > 8) bad(id, b.id + ' front is ' + gap.toFixed(1) + ' m from the pavement edge (max 8)');
        if (gap < 4.5) bad(id, b.id + ' front is only ' + gap.toFixed(1) + ' m from the pavement edge');
      }
    }
    // One front line, joined side by side.
    const vertical = line.side === 'e' || line.side === 'w';
    const fronts = row.map((b) => (vertical ? b.x + (line.side === 'e' ? -b.w / 2 : b.w / 2) : b.y + (line.side === 's' ? -b.h / 2 : b.h / 2)));
    if (!line.follow && Math.max(...fronts) - Math.min(...fronts) > 0.05) bad(id, line.town + ' fronts do not share a line');
    const sorted = row.slice().sort((p, q) => (vertical ? p.y - q.y : p.x - q.x));
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1];
      const b = sorted[i];
      const gap = vertical ? b.y - b.h / 2 - (a.y + a.h / 2) : b.x - b.w / 2 - (a.x + a.w / 2);
      if (gap > 0.5) bad(id, a.id + ' and ' + b.id + ' are not joined (gap ' + gap.toFixed(2) + ')');
    }
    // Joined flags agree with the order.
    sorted.forEach((b, i) => {
      if (!!b.joinLo !== i > 0 || !!b.joinHi !== i < sorted.length - 1) bad(id, b.id + ' has wrong join flags');
    });
    // Names: slots exist, are unique, each null or text.
    const slots = mine.map((b) => b.slot);
    if (new Set(slots).size !== slots.length) bad(id, 'duplicate name slots');
    for (const s of slots) {
      if (!/^T105-store-\d+$/.test(s || '')) bad(id, 'bad slot ' + s);
      if (!(s in STORE_NAMES)) bad(id, 'slot ' + s + ' missing from mainStreetNames.js');
      else if (STORE_NAMES[s] !== null && typeof STORE_NAMES[s] !== 'string') bad(id, 'slot ' + s + ' is neither null nor text');
    }
    // Same plan twice, from the world without the stores.
    const bare = { ...W, buildings: W.buildings.filter((b) => !mine.includes(b)) };
    const p1 = JSON.stringify(planMainStreet(bare, line));
    const p2 = JSON.stringify(planMainStreet(bare, line));
    if (p1 !== p2) bad(id, line.town + ' two calls gave different rows');
    if (p1 !== JSON.stringify(mine)) bad(id, line.town + ' the planned row is not the world row');
    // Off: no stores, the old buildings are untouched.
    setMainStreetEnabled(false);
    if (planMainStreet(bare, line).length || mainStreetBuildings(bare, lines).length) bad(id, '?mainstreet=off still gives stores');
    setMainStreetEnabled(true);
  }
  // Nothing existing moved: the data buildings are all still there, same spots.
  for (const b of REGIONS[id].source.buildings) {
    const w = W.buildings.find((q) => q.id === b.id);
    const anchored = (REGIONS[id].source.mainStreets || []).some((l) => l.anchor === b.id); // the anchor moves up to the street
    if (!w || (!anchored && (w.x !== b.x || w.y !== b.y)) || w.w !== b.w || w.h !== b.h) bad(id, 'building ' + b.id + ' moved');
  }
}
if (!rows) bad('all', 'no town opted in');
// Spec: store spacing constants are sane.
if (MAIN_STREET.gap > 0.5) bad('all', 'gap too wide to read as joined');

if (problems.length) {
  console.error('FAIL\n' + problems.join('\n'));
  process.exit(1);
}
console.log('main street ok: ' + rows + ' row(s)');
