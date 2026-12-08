// The context tip on screen (round 12): a small paper tag pinned at the top
// left, written in pencil (Caveat), in the "paper on the dash" look. Which
// tip and when is src/game/tips.js; this only draws it.
//   const view = createTipsView(ui); view.show(tip | null, spot) every frame.
// A tip with onMap goes on a second tag over the map (the HUD is hidden
// then), its top middle at spot { x, y } (CSS px) when given.

const CSS = `
.tip-tag { position: absolute; left: 18px; top: 22px; max-width: min(360px, calc(100% - 36px));
  padding: 8px 14px 9px 16px; background: #f1ead6; color: #3a3128; border-radius: 3px;
  font: 22px/1.15 Caveat, "Segoe Print", "Comic Sans MS", cursive; box-shadow: 0 4px 10px rgba(0,0,0,0.3);
  transform: rotate(-1.2deg) translateY(-8px); opacity: 0; transition: opacity 0.35s, transform 0.35s; pointer-events: none; z-index: 5; }
.tip-tag.tip-on { opacity: 1; transform: rotate(-1.2deg); }
.tip-tag::before { content: ''; position: absolute; left: 50%; top: -7px; width: 46px; height: 14px; margin-left: -23px;
  background: rgba(217,180,90,0.75); transform: rotate(2deg); }
.tip-tag::after { content: 'tip'; position: absolute; right: 8px; top: -15px; font: 11px Oswald, "Arial Narrow", sans-serif;
  letter-spacing: 0.12em; text-transform: uppercase; color: #e6b450; }
.tip-tag.tip-map { position: fixed; left: 0; top: 0; z-index: 51; margin-left: -150px; width: 300px; max-width: none; }
@media (prefers-reduced-motion: reduce) { .tip-tag { transition: none; } }
`;

export function createTipsView(root) {
  const style = document.createElement('style');
  style.dataset.owner = 'tips';
  style.textContent = CSS;
  document.head.appendChild(style);
  const make = (parent) => {
    const t = document.createElement('div');
    t.className = 'tip-tag';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    parent.appendChild(t);
    return t;
  };
  const tag = make(root.querySelector('.hud-root') || root);
  // Over the map overlay (z-index 50), so not inside the HUD, which hides.
  const mapTag = make(root);
  mapTag.classList.add('tip-map');
  let shown = null;
  return {
    show(tip, spot) {
      const id = tip ? tip.id : null;
      if (tip && tip.onMap && spot) {
        // Right under the Notebook button, but never off either edge.
        const x = Math.max(160, Math.min(spot.x, window.innerWidth - 160));
        mapTag.style.left = Math.round(x) + 'px';
        mapTag.style.top = Math.round(spot.y + 14) + 'px';
      }
      if (id === shown) return;
      shown = id;
      const onMap = !!(tip && tip.onMap);
      if (tip) (onMap ? mapTag : tag).textContent = tip.text;
      tag.classList.toggle('tip-on', !!tip && !onMap);
      mapTag.classList.toggle('tip-on', onMap);
    },
    get current() {
      return shown;
    },
  };
}
