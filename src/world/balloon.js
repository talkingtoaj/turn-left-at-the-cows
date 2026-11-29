// The hot-air balloon (SPEC 9s item, #101). Engine-free.
//
// A balloon hangs off to the east in mission 2's warm afternoon, ahead of the
// car once it turns onto Ridge Road (owner moved it from mission 1, 29 Nov).
// It is there from the start, rises slowly at first, then drifts with the
// wind for the rest of the mission. Now and then the burner flares and the
// envelope lifts a little after it. Everything is a pure function of the
// seconds since it appeared, so it is the same every time.
//
//   balloonAt(t, windDeg?, out?) -> { visible, x, y, alt, burner, lift, spin }
//     x east, y south (metres), alt metres above sea of the map's zero (the
//     3D side adds the ground height under it), burner 0..1 flame strength,
//     lift metres the envelope has gained from flares, spin radians.

export const BALLOON = {
  // WHERE: all of these are meant to be moved by a human.
  start: { x: 4200, y: 150 }, // metres. North of Ridge Road near the covered bridge, about 1.3 km ahead of the car on Ridge Road's first rise; it drifts back toward the car on the west-northwest wind
  seenFrom: { x: 2914, y: 251 }, // Ridge Road point the player looks east from early in mission 2 (tools/check-balloon.mjs measures from here)
  startAlt: 170, // metres above the ground when it appears
  cruiseAlt: 340, // metres above the ground once it has finished rising
  riseSec: 300, // seconds it takes to rise from startAlt to cruiseAlt (slow at first, then eases)
  speed: 2, // m/s of drift with the wind
  windFallback: 290, // degrees the wind blows toward when the world has no windBase (Fenwick: the ambient wind is 260 to 320)
  flareEvery: 38, // seconds between burner flares
  flareFirst: 6, // seconds after it appears that the first flare happens
  flareLen: 2.4, // seconds a flare lasts
  flareLift: 7, // metres the envelope gains from one flare
  liftDecay: 14, // seconds the lift takes to sink back to about a third
};

const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

// Strength of the flame at time t: 0 outside a flare, a quick rise and a slow fall inside one.
export function burnerAt(t) {
  const B = BALLOON;
  if (!(t >= B.flareFirst)) return 0;
  const u = ((t - B.flareFirst) % B.flareEvery) / B.flareLen;
  if (u >= 1) return 0;
  return Math.min(1, u * 8) * (1 - smooth((u - 0.6) / 0.4));
}

// Lift gained so far: each flare adds flareLift over its length, and what
// there is sinks back between flares (so it saw-tooths a few metres).
function liftAt(t) {
  const B = BALLOON;
  if (!(t >= B.flareFirst)) return 0;
  const n = Math.floor((t - B.flareFirst) / B.flareEvery);
  // The lift just before this flare began, then this flare's gain so far.
  const decay = (s) => Math.exp(-s / B.liftDecay);
  let before = 0;
  for (let k = 0; k < n; k++) before = (before + B.flareLift) * decay(B.flareEvery);
  const u = Math.min(1, ((t - B.flareFirst) % B.flareEvery) / B.flareLen);
  const s = ((t - B.flareFirst) % B.flareEvery);
  const gained = B.flareLift * smooth(u);
  return (before * decay(s)) + gained * decay(Math.max(0, s - B.flareLen));
}

export function balloonAt(t, windDeg = BALLOON.windFallback, out = {}) {
  const B = BALLOON;
  if (!(t >= 0)) {
    out.visible = false;
    out.burner = 0;
    return out;
  }
  const w = (windDeg * Math.PI) / 180;
  const rise = smooth(t / B.riseSec);
  out.visible = true;
  out.x = B.start.x + Math.sin(w) * B.speed * t;
  out.y = B.start.y - Math.cos(w) * B.speed * t;
  out.lift = liftAt(t);
  out.alt = B.startAlt + (B.cruiseAlt - B.startAlt) * rise + out.lift;
  out.burner = burnerAt(t);
  out.spin = 0.02 * t;
  return out;
}
