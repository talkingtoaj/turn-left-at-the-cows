// The Millbrook feed mill's dev switch (#108): three.html?feedmill=off leaves
// it out of the world (no model, no solids). Pure helpers, so the check can
// call them with made-up input.

export const FEEDMILL_KIND = 'feed_mill';

// search: a query string such as '?feedmill=off'.
export function feedmillOff(search) {
  return new URLSearchParams(search || '').get('feedmill') === 'off';
}

export function withoutFeedmill(landmarks, off) {
  return off ? landmarks.filter((l) => l.kind !== FEEDMILL_KIND) : landmarks;
}
