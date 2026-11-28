// Starts the 3D game in a headless browser and fails if it throws on the way
// in. check:all never loads the scene, so a crash at start-up passed it once.
//
//   npm run check:boot
//
// Starts its own Vite server. Missing private assets (assets.txt) only cause
// failed loads and undecodable sounds, which are ignored; any other uncaught
// error, console error or failed game load fails. Outside CI it also fails
// when the radio's station files don't load (the radio would be silent).

import { createServer } from 'vite';
import { launchChromium } from './browser.mjs';

const RUN_MS = 6000; // frames to run after the scene is up

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');

const browser = await launchChromium();
const errors = [];
let ok = false;
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => {
    // Private sounds absent (CI): the server answers with HTML, which won't decode.
    if (/Unable to decode audio data/.test(String(e))) return;
    errors.push(`uncaught: ${e.stack || e}`);
  });
  page.on('console', (m) => {
    const t = m.text();
    // The menu loads the game behind it and catches a failure as a warning (src3/boot.js).
    if (m.type() === 'warning' && /could not load/.test(t)) errors.push(`load failed: ${t}`);
    if (m.type() !== 'error') return;
    if (/Failed to load resource|404|net::ERR_/.test(t)) return; // private assets absent
    errors.push(`console: ${t}`);
  });
  // The radio's station files (private assets): each must come back as audio.
  // In CI they are absent on purpose, so this part only runs locally.
  const radioFiles = [];
  page.on('response', (r) => {
    if (/\/radio\/[^/]+\/[^/]+\.mp3$/.test(new URL(r.url()).pathname)) {
      radioFiles.push({ path: new URL(r.url()).pathname, audio: r.ok() && /audio\//.test(r.headers()['content-type'] || '') });
    }
  });
  // Mission 1 with its weather opening, as a new player sees it.
  await page.goto(`${base}/three.html`);
  await page.waitForSelector('button', { timeout: 60000 });
  await page.keyboard.press('Enter');
  // Mission 1 with the key start: Darlene's note, then the mission card, open on
  // the start screen first; closing the card turns the key and starts the game.
  for (const id of ['#intro-card', '#mission-card']) {
    await page.waitForSelector(id, { timeout: 60000 });
    await page.waitForTimeout(400); // the cards ignore keys for their first 300 ms
    await page.keyboard.press('Enter');
  }
  // Wait for the scene, but stop as soon as an error shows up.
  const until = Date.now() + 180000;
  while (!(await page.evaluate(() => !!(window.__three && window.__state)))) {
    if (errors.length) throw new Error('error before the scene came up');
    if (Date.now() > until) throw new Error('scene not up after 180 s');
    await page.waitForTimeout(500);
  }
  const startFrame = await page.evaluate(() => window.__three.renderer.info.render.frame);
  await page.waitForFunction(() => !document.querySelector('.sp-keysvg'), null, { timeout: 120000 }); // the key turned and the fly-out ended
  if (await page.$('#mission-card')) errors.push('the mission card opened again in the game (the start screen already showed it)');
  await page.waitForTimeout(RUN_MS);
  const frames = (await page.evaluate(() => window.__three.renderer.info.render.frame)) - startFrame;
  if (frames < 2) errors.push(`only ${frames} frames drawn in ${RUN_MS / 1000} s`);
  // The radio is on when you set off, at 75% (#87). A fresh browser has no saved volume.
  const radio = await page.evaluate(() => ({ on: window.__radio.state.on, volume: window.__radio.volume }));
  if (!radio.on) errors.push('the radio is off at the start (it should start on, #87)');
  if (radio.volume !== 0.75) errors.push(`the radio starts at ${radio.volume * 100}% (should be 75%, #87)`);
  // The radio actually plays: its station files load as audio (not the web
  // page a missing file gets). Locally only; CI has no private assets.
  if (process.env.CI) console.log('check:boot: CI, radio files not checked (private assets)');
  else {
    const bad = radioFiles.filter((f) => !f.audio);
    const dead = await page.evaluate(() => window.__radio.state.dead);
    if (!radioFiles.length) errors.push('the radio asked for no station files in the first seconds');
    else if (bad.length || dead) errors.push(`the radio is silent: ${bad.length ? bad.map((f) => f.path).join(', ') + ' did not load as audio' : 'its station is marked dead'}. Run \`npm run assets\` to pull the private files.`);
  }
  ok = errors.length === 0;
  console.log(`check:boot: scene up, ${frames} frames drawn`);
} catch (e) {
  errors.push(String(e));
} finally {
  await browser.close();
  await server.close();
}
if (!ok) {
  console.error('check:boot FAILED');
  for (const e of errors) console.error(' ', e);
  process.exit(1);
}
console.log('check:boot: ok, no errors');
