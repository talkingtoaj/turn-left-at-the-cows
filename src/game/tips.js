// Context tips (round 12): short prompts that turn up when they are
// useful ("Stop and press F to get out and talk"), each a few times at most,
// then never again. Engine-free; the HUD (src3/hud/tips.js) draws them and
// main.js fills the context each frame.
//
// A tip: { id, text, max (times ever shown), when(c) -> bool, secs (optional:
// how long it stays up, default SHOW_S), now (optional: skips the quiet gap
// and cuts in over a tip already up), onMap (optional: drawn over the map),
// card (optional: drops onto the screen as a card that pauses the game,
// src/ui/tipCard.js, instead of the small tag; cardKey: a key that also
// closes it and goes on to the game, so M on "Press M" opens the map) }. `c` is the
// context (see TIP_CONTEXT below). To add one, add a line to TIPS.
//
// Remembered in localStorage (`tlatc.tips.v1`: { off, n: { id: times } }),
// every access in try/catch: without storage tips still work, they just
// start afresh each visit. Turn them off in How to play (the map's Help tab), or with
// ?tips=off; ?tips=reset forgets what was shown and turns them back on.

export const TIPS_KEY = 'tlatc.tips.v1';

// What the tips can look at (main.js fills it every frame):
export const TIP_CONTEXT = {
  onFoot: false, // out of the car
  speed: 0, // the car's speed, m/s
  driveLocalD: Infinity, // metres from the car to the nearest local (driving)
  footLocalD: Infinity, // metres from you to the nearest local (on foot)
  canTalk: false, // a local is in talk range and you face them
  carD: Infinity, // metres from you to the car (on foot)
  footTime: 0, // seconds since you got out
  locked: false, // the mouse is captured (pointer lock) on foot
  planeD: Infinity, // metres to the nearest plane you can hear
  planeClue: false, // the planes are a clue in this mission
  rain: 0, // 0..1 how hard it rains
  damaged: false, // a warning light is on
  repairNear: false, // stopped at a garage while the car needs work
  namesShown: false, // a conversation has underlined names on screen
  talkedTo: 0, // locals talked to this mission
  sketchEmpty: true, // nothing drawn on the map yet
  driveTime: 0, // seconds driven this mission
  busy: false, // a dialogue, the map or a card is up (most tips wait)
  shiftAge: Infinity, // seconds since you last came on something the printed map has wrong
  radioOn: false, // the car radio is on and you're in the car
  radioSignal: 1, // 0..1, the strongest station's signal here (0: out of range, only static)
  bridgeOutAge: Infinity, // seconds since you last went by a BRIDGE OUT sign (bridgeOutStep)
  firstMission: false, // mission 1 is on (the new player's tips are for it only)
  earlTalked: false, // you have talked to Earl at Ashford's gas station this mission
  mapOpen: false, // the map is open right now
  mapOpened: false, // the map has been opened since you talked to Earl
  sketchTab: false, // the map shows the sketch tab (where the Notebook button is)
  notebookUsed: false, // the map's Notebook has been opened at least once this visit
  fisherD: Infinity, // metres to Dot, fishing on the old bridge, coming up Creek Road from the south
  fisherTalked: false, // you have talked to Dot this mission
};

// How close to Dot the fisher tip comes: where Creek Road drops to the
// creek after its last rise and the old bridge comes into view.
export const FISHER_NEAR = 60;

// How close counts as passing a BRIDGE OUT sign (#87). Signs read from about
// 15 m; a little more catches a car going by fast.
export const BRIDGE_OUT_NEAR = 25;

// Seconds since you were last within BRIDGE_OUT_NEAR of a BRIDGE OUT sign,
// so the tip stays up after you drive past. mem: { at } kept between frames
// (start with {}); d: metres to the nearest sign now; now: seconds.
export function bridgeOutStep(mem, d, now) {
  if (d < BRIDGE_OUT_NEAR) mem.at = now;
  return mem.at === undefined ? Infinity : now - mem.at;
}

export const TIPS = [
  // The owner's words (8 Dec 2026), the new player's first steps on
  // mission 1. Line ids T0-tip-earl-map, T0-tip-map-notebook, T0-tip-fisher
  // (shipped on the owner's say-so, not via the review page). `now`: the tip
  // skips the quiet gap and cuts in over a tip already up (the map one comes
  // the moment the map opens; the fisher card over bridge_out). `card`: a
  // card dropped on screen, as the owner asked. `onMap`: drawn over the map,
  // by its Notebook button.
  { id: 'earl_map', max: 1, now: true, card: true, cardKey: 'm',
    // line id: T0-tip-earl-map
    text: "Press M to open your map and update it with Earl's directions.",
    when: (c) => !c.busy && c.firstMission && c.earlTalked && !c.mapOpened },
  { id: 'map_notebook', max: 1, secs: 14, now: true, onMap: true,
    // line id: T0-tip-map-notebook
    text: 'Click Notebook to review recent conversations while you draw your map.',
    when: (c) => c.mapOpen && c.sketchTab && !c.notebookUsed && c.firstMission && c.earlTalked },
  { id: 'fisher', max: 1, now: true, card: true,
    // line id: T0-tip-fisher
    text: 'I see someone fishing from the bridge. Maybe they know which way I should go.',
    when: (c) => !c.busy && c.firstMission && !c.fisherTalked && c.fisherD < FISHER_NEAR },
  // The owner's words (#87, approved on the review page): the first time you
  // pass the BRIDGE OUT sign. First, so it wins over map_wrong just after.
  { id: 'bridge_out', max: 1, secs: 11,
    // line id: T87-bridge-out-hint
    text: "Uh oh, looks like Darlene's map is out of date. Better check if there's anyone nearby you can ask for directions.",
    when: (c) => !c.busy && c.bridgeOutAge < 14 },
  // The owner's words (15 Nov 2026). First, so it wins over the others.
  { id: 'map_wrong', max: 2, secs: 11,
    text: 'It looks like the map is wrong. Press M to view and mark changes on the map, then try to find a local to get directions from.',
    when: (c) => !c.busy && c.shiftAge < 20 },
  // The owner's words (15 Nov 2026), "each town" changed to "each county":
  // only Ashford and Brandt have stations. Line ids T21-tip-radio-weak and
  // T21-tip-radio-lost on the review page.
  { id: 'radio_weak', max: 1, secs: 10,
    text: 'The further you get from the radio tower, the weaker the signal. Each county has its own station. Can you find them all?',
    when: (c) => !c.busy && !c.onFoot && c.radioOn && c.radioSignal > 0 && c.radioSignal < 0.5 },
  { id: 'radio_lost', max: 1, secs: 8,
    text: 'Signal lost as you travel between counties.',
    when: (c) => !c.busy && !c.onFoot && c.radioOn && c.radioSignal === 0 },
  { id: 'get_out', max: 3, text: 'Stop and press F to get out and talk.',
    when: (c) => !c.onFoot && !c.busy && c.driveLocalD < 30 },
  { id: 'walk_up', max: 3, text: 'Walk up to them, face them and press E to talk.',
    when: (c) => c.onFoot && !c.busy && c.footLocalD < 12 && !c.canTalk },
  { id: 'get_in', max: 3, text: 'F to get back in the car.',
    when: (c) => c.onFoot && !c.busy && c.carD < 3 && c.footTime > 6 && c.footLocalD > 12 },
  { id: 'look_mouse', max: 2, text: 'Click to look around with the mouse. Esc lets it go.',
    when: (c) => c.onFoot && !c.busy && !c.locked && c.footTime > 1.5 },
  { id: 'plane_out', max: 2, text: 'Hear that? Stop and press F to get out and look up.',
    when: (c) => !c.onFoot && !c.busy && c.planeClue && c.planeD < 1300 },
  { id: 'plane_look', max: 2, text: 'Hold the right mouse button and move the mouse to turn your head.',
    when: (c) => !c.onFoot && !c.busy && c.planeClue && c.planeD < 900 && c.speed < 3 },
  { id: 'squint', max: 2, text: 'Hold the right mouse button to squint at something far off.',
    when: (c) => c.onFoot && !c.busy && c.planeClue && c.planeD < 1500 && c.footTime > 4 },
  { id: 'rain', max: 2, text: 'Rain: the road gets slippery. Brake early and take bends slowly.',
    when: (c) => !c.onFoot && !c.busy && c.rain > 0.3 && c.speed > 5 },
  { id: 'damage', max: 2, text: 'A warning light: amber means worn, red and blinking means bad. Go gently.',
    when: (c) => !c.busy && c.damaged },
  { id: 'repair', max: 3, text: 'Warning light on? Stop at a gas station or garage in town and press E to get the car fixed.',
    when: (c) => !c.busy && c.damaged && !c.onFoot && c.driveTime > 20 && !c.repairNear },
  { id: 'names', max: 3, text: 'Click a name to ask about it.',
    when: (c) => c.namesShown },
  { id: 'sketch', max: 2, text: 'Press M to sketch what you heard.',
    when: (c) => !c.busy && c.talkedTo > 0 && c.sketchEmpty && !c.onFoot && c.speed > 2 },
];

const SHOW_S = 6; // a tip stays up this long...
const HOLD_S = 0.8; // ...once its condition has held this long
const GAP_S = 10; // quiet between two tips
const AGAIN_S = 90; // the same tip comes back no sooner than this

function readStore(storage) {
  try {
    const raw = storage && storage.getItem(TIPS_KEY);
    const v = raw ? JSON.parse(raw) : null;
    if (v && typeof v === 'object') return { off: !!v.off, n: v.n && typeof v.n === 'object' ? v.n : {} };
  } catch (e) {
    // Blocked or broken storage: start afresh.
  }
  return { off: false, n: {} };
}

function writeStore(storage, data) {
  try {
    if (storage) storage.setItem(TIPS_KEY, JSON.stringify(data));
  } catch (e) {
    // Storage full or blocked: keep going in memory.
  }
}

function defaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch (e) {
    return null;
  }
}

// Turns tips on or off for good (How to play, ?tips=off).
export function setTipsEnabled(on, storage = defaultStorage()) {
  const d = readStore(storage);
  d.off = !on;
  writeStore(storage, d);
}

export function tipsEnabled(storage = defaultStorage()) {
  return !readStore(storage).off;
}

// Forgets which tips were shown and turns them back on (?tips=reset).
export function resetTips(storage = defaultStorage()) {
  writeStore(storage, { off: false, n: {} });
}

// The tip engine. update(c, t) every frame (t in seconds) returns the tip to
// show now ({ id, text }) or null.
export function createTips({ storage = defaultStorage(), tips = TIPS } = {}) {
  const data = readStore(storage);
  const since = new Map(); // id -> time its condition started holding
  const lastShown = new Map();
  let current = null; // { tip, until }
  let quietUntil = 0;
  return {
    get enabled() {
      return !data.off && !readStore(storage).off;
    },
    count(id) {
      return data.n[id] || 0;
    },
    update(c, t) {
      if (!this.enabled) {
        current = null;
        return null;
      }
      if (current) {
        // Gone when its time is up or it no longer fits.
        if (t >= current.until || !current.tip.when(c)) {
          current = null;
          quietUntil = t + GAP_S;
        }
      }
      for (const tip of tips) {
        if (!tip.when(c)) {
          since.delete(tip.id);
          continue;
        }
        if (!since.has(tip.id)) since.set(tip.id, t);
      }
      // Only a `now` tip may cut in over the one up, or into the quiet gap.
      const onlyNow = !!current || t < quietUntil;
      for (const tip of tips) {
        if (onlyNow && (!tip.now || (current && current.tip === tip))) continue;
        if (!since.has(tip.id) || t - since.get(tip.id) < HOLD_S) continue;
        if ((data.n[tip.id] || 0) >= tip.max) continue;
        if (lastShown.has(tip.id) && t - lastShown.get(tip.id) < AGAIN_S) continue;
        data.n[tip.id] = (data.n[tip.id] || 0) + 1;
        writeStore(storage, data);
        lastShown.set(tip.id, t);
        current = { tip, until: t + (tip.secs || SHOW_S) };
        return tip;
      }
      return current ? current.tip : null;
    },
    // The player closed it: never mind the rest of its time.
    dismiss(t) {
      if (!current) return;
      current = null;
      quietUntil = t + GAP_S;
    },
  };
}
