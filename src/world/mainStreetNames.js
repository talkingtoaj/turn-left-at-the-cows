// Store names for the Main Street rows (#105, SPEC 9t). One slot per new store,
// keyed by its line id (T<ticket>-store-<n>). A name is painted on the sign band
// only when it is set; null leaves the band blank. Every name needs owner line
// review first (CLAUDE.md, SPEC 9o): the orchestrator fills them in after.
// Keep a slot's line id in a comment beside the name once one is set.
export const STORE_NAMES = {
  'T105-store-1': null,
  'T105-store-2': null,
  'T105-store-3': null,
  'T105-store-4': null,
  'T105-store-5': null,
  'T105-store-6': null,
  'T105-store-7': null,
  'T105-store-8': null,
  'T105-store-9': null,
  'T105-store-10': null,
  'T105-store-11': null,
  'T105-store-12': null,
  'T105-store-13': null,
  'T105-store-14': null,
  'T105-store-15': null,
};
