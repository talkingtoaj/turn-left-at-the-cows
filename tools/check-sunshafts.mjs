// Sun shafts (#102, SPEC 9s round 3): how strong they are over mission 1's
// opening. Shows in the clearing, gone in full rain and in clear sky, stays
// in range, dims a little under the rainbow, brighter facing the sun.
// Checked over many calls with changing time, not one.
//
//   npm run check:sunshafts     exits 1 on any problem

import { openingAt, OPENING } from '../src/game/opening.js';
import { WEATHER_SPEED } from '../src/game/clock.js';
import { shaftStrength, facingSun } from '../src3/world3d/sunShaftMath.js';

const bad = [];
const ok = (c, m) => { if (!c) bad.push(m); };
const S = WEATHER_SPEED / 60;

const at = (sec) => { const o = openingAt(sec * S); return o ? shaftStrength(o) : 0; };

// Walk the timeline in 0.5 s steps.
const series = [];
for (let s = 0; s < OPENING.END; s += 0.5) series.push([s, at(s)]);
ok(series.every(([, v]) => v >= 0 && v <= 1), 'strength left 0..1');
ok(at(0) === 0 && at(5) === 0 && at(12) === 0, 'shafts show in full rain');
ok(at(OPENING.SKY_CLEAR) === 0 && at(OPENING.END - 0.5) === 0, 'shafts show in a clear sky');
ok(at(OPENING.END + 10) === 0, 'shafts show after the opening');
const peak = Math.max(...series.map(([, v]) => v));
ok(peak > 0.7, 'the shafts never get strong (peak ' + peak.toFixed(2) + ')');
const peakAt = series.find(([, v]) => v === peak)[0];
ok(peakAt > OPENING.SKY_FROM && peakAt < OPENING.SKY_CLEAR, 'the peak is outside the clearing');
// Up, then down: one hump, no flicker.
let rising = true, humps = 0;
for (let i = 1; i < series.length; i++) {
  const d = series[i][1] - series[i - 1][1];
  if (rising && d < -1e-9) { rising = false; humps++; }
  else if (!rising && d > 1e-9) bad.push('strength comes back up at ' + series[i][0] + ' s');
}
ok(humps === 1, 'expected one hump, got ' + humps);
ok(series.filter(([, v]) => v > 0.05).length >= 20, 'the shafts last under 10 s');

// Weather sweep on its own: rain kills them, rainbow dims them.
ok(shaftStrength({ w: 0.5, rain: 0.62 }) === 0, 'steady rain still shows shafts');
ok(shaftStrength({ w: 0.5, rain: 0 }) > 0.95, 'a gap in dry cloud should be full strength');
const bow = shaftStrength({ w: 0.5, rain: 0, rainbow: 1 });
ok(bow < shaftStrength({ w: 0.5, rain: 0 }) && bow > 0.5, 'the rainbow should dim, not kill, the shafts');
ok(shaftStrength({}) === 0, 'default (dark cloud) should be 0');

// Facing the sun.
let last = -1;
for (const d of [-1, -0.5, 0, 0.2, 0.5, 0.8, 0.9, 1]) {
  const f = facingSun(d);
  ok(f >= 0.3 - 1e-9 && f <= 1 + 1e-9, 'facingSun(' + d + ') out of range');
  ok(f >= last - 1e-9, 'facingSun fell as the sun came ahead');
  last = f;
}
ok(facingSun(1) > 0.99 && facingSun(-1) < 0.31, 'facingSun ends are wrong');

if (bad.length) { console.error('check:sunshafts FAILED\n - ' + bad.join('\n - ')); process.exit(1); }
console.log('check:sunshafts ok (peak ' + peak.toFixed(2) + ' at ' + peakAt + ' s)');
