// Sun shafts (#102, SPEC 9s round 3): the numbers behind the beams of sunlight
// in mission 1's opening. No three.js here, so tools/check-sunshafts.mjs can
// run it in node.
//
//   shaftStrength({ w, rain, rainbow })   0..1 for the opening's weather
//   facingSun(dot)                       0.3..1, brighter looking toward the sun
//
// w is the opening's cloud (1 = dark cloud, 0 = clear sky), rain 0..0.62,
// rainbow 0..1 (src/game/opening.js, openingAt). The shafts come in as the
// cloud breaks (w under about 0.95), are fullest around w 0.5, and are gone
// by the time the sky is clear (w 0). In steady rain they are off. While the
// rainbow shows they dim a little so the two never fight.

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export const BREAK_AT = [0.97, 0.7]; // w: the cloud starts to break, and the gap is open
export const CLEAR_OUT = [0, 0.3]; // w: gone at 0, full again from 0.3 up
export const RAIN_OFF = [0.35, 0.6]; // rain: still fine below 0.35, off by 0.6
export const BOW_DIM = 0.4; // share of strength lost at full rainbow

export function shaftStrength({ w = 1, rain = 0, rainbow = 0 } = {}) {
  const open = smooth(BREAK_AT[0], BREAK_AT[1], w);
  const notClear = smooth(CLEAR_OUT[0], CLEAR_OUT[1], w);
  const dry = 1 - smooth(RAIN_OFF[0], RAIN_OFF[1], rain);
  return open * notClear * dry * (1 - BOW_DIM * clamp01(rainbow));
}

// dot: camera forward . direction to the sun (-1..1).
export function facingSun(dot) {
  return 0.3 + 0.7 * smooth(0.2, 0.9, dot);
}
