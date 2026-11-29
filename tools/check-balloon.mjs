// Balloon checker (#101, src/world/balloon.js): the path is a pure function of
// the seconds since it appears. It must hide before the start, begin far off
// and high, rise slowly then level off, drift downwind at a few m/s, flare the
// burner now and then (with the envelope lifting after it), stay 1 to 3 km
// from the road early on, and give the same answer every time it is asked.
//
//   node tools/check-balloon.mjs
import { BALLOON, balloonAt, burnerAt } from '../src/world/balloon.js';
import { DUSTER } from '../src/world/duster.js';
import { OPENING } from '../src/game/opening.js';

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } };

ok(!balloonAt(-1).visible, 'hidden before it appears');
ok(balloonAt(0).visible, 'visible when it appears');
ok(OPENING.SKY_CLEAR < 120, 'the storm has cleared inside the first two minutes');

// Distance from the highway point near the start: 0.6 to 3 km while it is early
// (it starts about 1.2 km off and drifts toward the road).
const r = DUSTER.road;
const dist = (s) => Math.hypot(s.x - r.x, s.y - r.y);
// Fenwick's wind rolls 260 to 320 each mission (src/ambient/ambient.js), so check the whole range.
for (const wind of [260, 290, 320]) {
  for (const t of [0, 60, 180, 300]) {
    const s = balloonAt(t, wind);
    ok(dist(s) > 600 && dist(s) < 3000, 'between 0.6 and 3 km away at ' + t + ' s, wind ' + wind + ', got ' + dist(s).toFixed(0));
  }
}
// Over the first few minutes the balloon is 150 to 400 m up, always.
for (let t = 0; t <= 1800; t += 5) {
  const s = balloonAt(t);
  ok(s.alt >= 150 && s.alt <= 400, 'altitude 150 to 400 at ' + t + ', got ' + s.alt.toFixed(0));
}

// Rises slowly first, then drifts level.
const a0 = balloonAt(0).alt, a1 = balloonAt(30).alt, a2 = balloonAt(BALLOON.riseSec).alt, a3 = balloonAt(BALLOON.riseSec + 600).alt;
ok(a1 > a0, 'rising at 30 s');
ok((a1 - a0) / 30 < 1.0, 'rises slowly (under 1 m/s)');
ok(Math.abs(a3 - a2) < BALLOON.flareLift * 1.5, 'level once it has risen');

// Drift: speed a few m/s along the wind, in any wind.
for (const wind of [0, 90, 180, 290]) {
  const p = balloonAt(600, wind), q = balloonAt(660, wind);
  const sp = Math.hypot(q.x - p.x, q.y - p.y) / 60;
  ok(sp > 1 && sp < 6, 'drifts at a few m/s, wind ' + wind + ' got ' + sp.toFixed(2));
  const h = (Math.atan2(q.x - p.x, -(q.y - p.y)) * 180 / Math.PI + 360) % 360;
  ok(Math.abs(((h - wind + 540) % 360) - 180) < 1, 'drifts toward the wind heading ' + wind + ', got ' + h.toFixed(1));
}

// The burner: off most of the time, flares now and then, the envelope lifts after one.
let on = 0, flares = 0, was = false, N = 0;
for (let t = 0; t < 600; t += 0.25) {
  const b = burnerAt(t) > 0.05;
  if (b) on++;
  if (b && !was) flares++;
  was = b;
  N++;
}
ok(flares >= 12 && flares <= 20, 'a flare every so often over 10 minutes, got ' + flares);
ok(on / N < 0.15 && on / N > 0.02, 'burner on a small part of the time, got ' + (on / N).toFixed(3));
ok(burnerAt(0) === 0 && burnerAt(BALLOON.flareFirst + BALLOON.flareLen * 0.3) > 0.5, 'first flare at the set time');
const mid = BALLOON.flareFirst + 5 * BALLOON.flareEvery; // a flare in the steady cruise
const before = balloonAt(mid - 1, 290).lift, after = balloonAt(mid + BALLOON.flareLen + 0.2, 290).lift;
ok(after > before + BALLOON.flareLift * 0.5, 'envelope lifts after a flare: ' + before.toFixed(2) + ' to ' + after.toFixed(2));
ok(balloonAt(mid + BALLOON.flareEvery - 1, 290).lift < after, 'the lift sinks back before the next flare');

// Same answer on a second call; a reused out object follows changing time.
ok(JSON.stringify(balloonAt(123.4, 290, {})) === JSON.stringify(balloonAt(123.4, 290, {})), 'same time, same state');
const o = {};
balloonAt(100, 290, o); const x1 = o.x, y1 = o.y, al1 = o.alt;
balloonAt(400, 290, o);
ok(o.x !== x1 && o.y !== y1 && o.alt !== al1, 'a reused object follows the time');
balloonAt(-5, 290, o);
ok(!o.visible && o.burner === 0, 'a reused object hides again');

console.log(fails ? fails + ' problem(s)' : 'balloon ok');
process.exit(fails ? 1 : 0);
