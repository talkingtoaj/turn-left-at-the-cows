// Store names for the Main Street rows (#105, SPEC 9t). One slot per
// storefront, the anchor store included, keyed T105-store-<n> in street order
// (see mainStreet.js). A name is painted on the sign band only when it is set;
// null leaves the band blank. Every name needs owner line review first
// (CLAUDE.md, SPEC 9o). The comment beside each name is its line id on the
// review page, which is not always the slot id.
export const STORE_NAMES = {
  // Millbrook, Church Street, north to south
  'T105-store-1': "ED'S BARBER SHOP", // T105-store-3
  'T105-store-2': 'MILLBROOK STATE BANK', // T105-store-4 (m_h3, the two-story brick block)
  'T105-store-3': 'LINDQVIST HARDWARE', // T105-store-1
  'T105-store-4': 'MILLBROOK CAFE', // T105-store-2
  'T105-store-5': "BAKER'S VARIETY", // T105-store-5
  'T105-store-6': 'MILLER INSURANCE', // T105-store-6
  // Calder, Route 40, west to east
  'T105-store-7': 'CALDER 5 & 10', // T105-calder-5
  'T105-store-8': 'ELLISON DRUG', // T105-calder-1
  'T105-store-9': 'COIN LAUNDRY', // T105-calder-3
  'T105-store-10': 'CALDER LOCKER', // T105-calder-2
  'T105-store-11': null, // c_feed, the feed store: no name line
  'T105-store-12': 'V.F.W. POST 4317', // T105-calder-4
  // Brandt, Route 40, west to east
  'T105-store-13': 'OLSEN IMPLEMENT', // T105-brandt-1
  'T105-store-14': 'AMES TV & APPLIANCE', // T105-brandt-2
  'T105-store-15': 'LINDGREN BAKERY', // T105-brandt-3
  'T105-store-16': "PIKE'S TAVERN", // T105-brandt-4
  'T105-store-17': 'COUNTY ABSTRACT & TITLE', // T105-brandt-5
};
