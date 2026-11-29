// Millbrook's feed mill (#108, SPEC 9t): placed by data, solid, clear of roads,
// verges, water, fields and buildings, no topic or alias, not a shift, and
// ?feedmill=off removes it.
//   - feedmillOff / withoutFeedmill (src/world/feedmill.js) are pure; checked
//     across several calls with changing input.
//   - On the Fenwick world: the landmark exists near Millbrook and Creek
//     Road, every solid is clear of the rest of the map.

import { setRegion } from '../src/world/world.js';
import { landmarkSolids, FEEDMILL } from '../src/drive/layout.js';
import { distToPolyline, pointInPolygon, distToPolygonEdge } from '../src/drive/geom.js';
import { feedmillOff, withoutFeedmill } from '../src/world/feedmill.js';
import { TOPICS } from '../src/world/topics.js';

let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };

// 1. The flag, on made-up input, several calls.
for (const [q, want] of [['?feedmill=off', true], ['', false], ['?feedmill=on', false], ['?x=1&feedmill=off', true], ['?feedmill=', false]]) {
  if (feedmillOff(q) !== want) fail('feedmillOff(' + JSON.stringify(q) + ') should be ' + want);
}
const lm = [{ id: 'a', kind: 'church' }, { id: 'f', kind: 'feed_mill' }];
if (withoutFeedmill(lm, true).length !== 1 || withoutFeedmill(lm, true)[0].id !== 'a') fail('off keeps only the church');
if (withoutFeedmill(lm, false).length !== 2) fail('on keeps both');
if (withoutFeedmill([{ id: 'z', kind: 'church' }], true).length !== 1) fail('off drops nothing else');

// 2. The real world.
const W = setRegion('fenwick');
const l = W.landmarks.find((q) => q.kind === 'feed_mill');
if (!l) { fail('no feed_mill landmark in fenwick'); process.exit(1); }
const mb = W.towns.find((t) => t.id === 'millbrook');
if (Math.hypot(l.x - mb.x, l.y - mb.y) > 260) fail('the mill is not at Millbrook');
const creek = W.roads.find((r) => r.id === 'creek_rd');
if (distToPolyline(l.x, l.y, creek.points) > 90) fail('the mill is not by Creek Road');
if (l.printed !== false) fail('the mill must be printed:false (not a shift, off the maps)');
if (FEEDMILL.legH < 20) fail('the leg is too short to see from far off');
for (const t of TOPICS) {
  const hit = (t.ref && t.ref.id === l.id) || (t.aliases || []).some((a) => /feed|mill/i.test(a) && t.ref && t.ref.id === l.id);
  if (hit) fail('topic ' + t.id + ' points at the feed mill: no topic for now');
}
if (JSON.stringify(W.printedMaps).includes(l.id)) fail('a printed map mentions the mill');

const { rects, circles } = landmarkSolids(l, W);
if (rects.length < 3 || circles.length < 3) fail('expected mill, dock, leg and bins as solids, got ' + rects.length + ' rects and ' + circles.length + ' circles');
const pts = []; // every solid, as sample points with a radius
for (const r of rects) {
  const c = Math.cos(((r.angle || 0) * Math.PI) / 180), s = Math.sin(((r.angle || 0) * Math.PI) / 180);
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const dx = (u * r.w) / 2, dy = (v * r.h) / 2;
    pts.push({ x: r.x + dx * c - dy * s, y: r.y + dx * s + dy * c, r: 0 });
  }
}
for (const c of circles) pts.push({ x: c.x, y: c.y, r: c.r });
const VERGE = 10; // metres past the road's edge
for (const p of pts) {
  for (const rd of W.roads) {
    const d = distToPolyline(p.x, p.y, rd.points) - rd.width / 2 - p.r;
    if (d < VERGE) fail('solid at ' + p.x.toFixed(0) + ',' + p.y.toFixed(0) + ' is ' + d.toFixed(1) + ' m from the edge of ' + rd.id + ' (want ' + VERGE + ')');
  }
  for (const cr of [...W.creeks, ...(W.lakes || [])]) {
    if (cr.points && distToPolyline(p.x, p.y, cr.points) - (cr.width || 0) / 2 < 15) fail('solid too near water ' + cr.id);
    if (cr.polygon && (pointInPolygon(p.x, p.y, cr.polygon) || distToPolygonEdge(p.x, p.y, cr.polygon) < 15)) fail('solid too near lake ' + cr.id);
  }
  for (const f of W.fields) {
    if (pointInPolygon(p.x, p.y, f.polygon) || distToPolygonEdge(p.x, p.y, f.polygon) < 4) fail('solid in or at field ' + f.id);
  }
  for (const b of W.buildings) {
    if (Math.hypot(p.x - b.x, p.y - b.y) < Math.max(b.w, b.h) / 2 + 12) fail('solid within 12 m of building ' + b.id);
  }
  for (const s of [...W.signs, ...(W.mailboxes || [])]) {
    if (Math.hypot(p.x - s.x, p.y - s.y) < 6) fail('solid within 6 m of ' + (s.id || 'a mailbox'));
  }
}
console.log(fails ? 'check:feedmill: ' + fails + ' failed' : 'check:feedmill: OK (' + rects.length + ' rects, ' + circles.length + ' circles)');
process.exit(fails ? 1 : 0);
