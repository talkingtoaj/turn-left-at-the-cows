// A tip card: the bigger tips for a new player (src/game/tips.js, `card`)
// drop onto the screen as a pinned card, in the mission card's look
// (./missionCard.js). E, Enter or Okay closes it; so does `key` (a letter,
// optional), and then onClose gets it, so the caller can act on it (M opens
// the map). The caller pauses the game.

import { injectUiStyle, el, trapKeys } from './style.js';

// Ignore E / Enter this soon after the card opens, so a key that was
// already on its way (or held down) does not close it unread.
const OPEN_GUARD_MS = 300; // as the mission card

const CSS = `
@keyframes ui-tip-drop { from { transform: translateY(-60vh) rotate(-4deg); } 70% { transform: translateY(8px) rotate(-0.6deg); }
  to { transform: translateY(0) rotate(-1deg); } }
.ui-tip-card { width: min(460px, 100%); transform: rotate(-1deg); animation: ui-tip-drop 0.55s cubic-bezier(.3,.9,.4,1.1); }
.ui-tip-card .ui-card-brief p { font-size: 19px; }
@media (prefers-reduced-motion: reduce) { .ui-tip-card { animation: none; } }
`;

let styled = false;

// Opens the card. onClose runs once. Returns { close, open }.
export function openTipCard(text, { onClose, key = null } = {}) {
  injectUiStyle();
  if (!styled) {
    const style = document.createElement('style');
    style.dataset.owner = 'tip-card';
    style.textContent = CSS;
    document.head.appendChild(style);
    styled = true;
  }
  const shade = el('div', 'ui-shade ui-dim', document.body);
  shade.id = 'tip-card';
  const card = el('div', 'ui-card ui-tip-card', shade);
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Tip');
  el('div', 'ui-card-kicker', card, 'Tip');
  const brief = el('div', 'ui-card-brief', card);
  el('p', null, brief, text);
  const foot = el('div', 'ui-card-foot', card);
  el('span', null, foot, 'Press E or Enter to go on');
  const btn = el('button', 'ui-btn', foot, 'Okay');
  btn.type = 'button';

  const openedAt = performance.now();
  let open = true;
  const close = (by = null) => {
    if (!open) return;
    open = false;
    untrap();
    shade.remove();
    onClose?.(by);
  };
  const untrap = trapKeys((e) => {
    if (e.repeat || performance.now() - openedAt < OPEN_GUARD_MS) return;
    if (e.key === 'Enter' || e.key === 'e' || e.key === 'E') close();
    else if (key && e.key.toLowerCase() === key) close(key);
  });
  btn.addEventListener('click', () => close());
  return { close, get open() { return open; } };
}
