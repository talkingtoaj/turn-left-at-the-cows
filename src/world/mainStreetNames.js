// Store names for the Main Street rows (#105, SPEC 9t), keyed by building id,
// so a name stays on its store when the row is re-planned. A name is painted
// on the sign band only when it is set; a store not listed gets a blank band.
// Every name needs owner line review first (CLAUDE.md, SPEC 9o); the comment
// beside each name is its line id on the review page. check:mainstreet pins
// each town's names to their order along the street.
export const STORE_NAMES = {
  // Millbrook, Church Street, north to south
  ms_millbrook_5: "ED'S BARBER SHOP", // T105-store-3
  ms_millbrook_3: 'MILLBROOK STATE BANK', // T105-store-4
  ms_millbrook_1: 'MILLBROOK CAFE', // T105-store-2
  m_h3: "NELL'S GARAGE", // T105-store-8 (the repair stop, src/game/repair.js)
  ms_millbrook_2: 'LINDQVIST HARDWARE', // T105-store-1
  ms_millbrook_4: "BAKER'S VARIETY", // T105-store-5
  // Calder, Route 40, west to east
  ms_calder_5: 'CALDER 5 & 10', // T105-calder-5
  ms_calder_3: 'COIN LAUNDRY', // T105-calder-3
  ms_calder_1: 'ELLISON DRUG', // T105-calder-1
  c_feed: 'CALDER FEED & FARM', // T105-calder-6 (the repair stop, src/game/repair.js)
  ms_calder_2: 'CALDER LOCKER', // T105-calder-2
  ms_calder_4: 'V.F.W. POST 4317', // T105-calder-4
  // Brandt, Route 40, west to east
  ms_brandt_5: 'OLSEN IMPLEMENT', // T105-brandt-1
  ms_brandt_4: 'AMES TV & APPLIANCE', // T105-brandt-2
  ms_brandt_3: 'LINDGREN BAKERY', // T105-brandt-3
  ms_brandt_2: "PIKE'S TAVERN", // T105-brandt-4
  ms_brandt_1: 'COUNTY ABSTRACT & TITLE', // T105-brandt-5
};
