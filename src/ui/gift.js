// The Christmas gift greeting (Christmas 2026). A gift card's link opens the game with
// ?gift=<code>. The gift service says whose card it is and whether it is still the Christmas
// season: in season a greeting card shows over the start screen, after it a small
// "Welcome back" line. Without a code, or offline, nothing shows.
const API = 'https://gift.talkingtoaj.info';
const GAME = 'cows';

const CSS = `
.gift { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 20px;
  background: rgba(12, 18, 14, 0.72); opacity: 0; transition: opacity 0.4s; }
.gift.on { opacity: 1; }
.gift-card { max-width: 440px; width: 100%; text-align: center; padding: 28px 26px 22px; border-radius: 10px;
  background: #f8f3e6; color: #2b2a26; font-family: Georgia, "Libre Baskerville", serif;
  border: 2px solid #b3322c; box-shadow: 0 0 0 6px #f8f3e6, 0 0 0 8px #2f6b3a, 0 18px 50px rgba(0,0,0,0.5); }
.gift-kicker { font: 700 12px/1 system-ui, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; color: #2f6b3a; }
.gift-card h2 { font-size: 30px; line-height: 1.15; color: #b3322c; margin: 10px 0 8px; }
.gift-ded { font-style: italic; color: #2f6b3a; margin: 0 0 12px; }
.gift-line { font-size: 19px; line-height: 1.45; margin: 0 0 18px; }
.gift-go { font: 700 17px system-ui, sans-serif; color: #fff; background: #b3322c; border: 0; border-radius: 26px;
  padding: 12px 38px; cursor: pointer; }
.gift-go:hover, .gift-go:focus-visible { background: #8f241f; }
.gift-sign { font-style: italic; margin: 16px 0 0; }
.gift-back { position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 1001; margin: 0; pointer-events: none;
  padding: 6px 14px; border-radius: 16px; background: rgba(0,0,0,0.55); color: #f1ead6; font: italic 15px Georgia, serif; }
`;

function el(tag, cls, parent, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  parent.appendChild(n);
  return n;
}

export function startGift() {
  const code = new URLSearchParams(location.search).get('gift');
  if (!code || !window.fetch) return;
  fetch(API + '/api/gift/' + encodeURIComponent(code))
    .then((r) => (r.ok ? r.json() : null))
    .then((g) => {
      if (!g || g.game !== GAME) return;
      const style = document.createElement('style');
      style.dataset.owner = 'gift';
      style.textContent = CSS;
      document.head.appendChild(style);
      if (g.season === 'christmas') greet(g);
      else {
        // Shows over the start screen only; goes when the start screen goes, so it never sits over the game.
        const back = el('p', 'gift-back', document.body, `Welcome back, ${g.name}!`);
        const t = setInterval(() => {
          if (!document.querySelector('.sp')) { clearInterval(t); back.remove(); }
        }, 500);
      }
    })
    .catch(() => { /* no greeting offline; the game works without it */ });
}

function greet(g) {
  const box = el('div', 'gift', document.body);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'giftHi');
  const card = el('div', 'gift-card', box);
  el('span', 'gift-kicker', card, 'A Christmas present');
  el('h2', null, card, `Merry Christmas, ${g.name}!`).id = 'giftHi';
  if (g.dedicated !== false) el('p', 'gift-ded', card, 'This game is dedicated to you.');
  if (g.line) el('p', 'gift-line', card, g.line);
  const go = el('button', 'gift-go', card, 'Start');
  go.type = 'button';
  if (g.signoff) el('p', 'gift-sign', card, g.signoff);
  const close = () => {
    box.classList.remove('on');
    setTimeout(() => box.remove(), 400);
    document.removeEventListener('keydown', onKey);
    document.getElementById('splash-start')?.focus();
  };
  const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); close(); } };
  go.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  requestAnimationFrame(() => { box.classList.add('on'); go.focus(); });
}
