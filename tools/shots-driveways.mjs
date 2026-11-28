// Dev tool (#103): shots of driveways and yard fences, plus draw calls and
// triangles from ?stats. Needs a running dev server.
//
//   node tools/shots-driveways.mjs <url> <outDir> <prefix> [view,view]
//   SHOTS_QUERY='driveways=off' for the same views without driveways and extra fences
//
// Views pin the camera, so before and after shots show the same thing.
// cam and look are [x, up, y] (up is metres above the ground).

import fs from 'fs';
import path from 'path';
import { launchChromium } from './browser.mjs';

const [, , base = 'http://localhost:5199', outDir = '.', prefix = 'dw', only = ''] = process.argv;
fs.mkdirSync(outDir, { recursive: true });

const VIEWS = [
  // Gus's store, Dunmore (3380, 260).
  { name: 'gus_road', car: { x: 3320, y: 290, heading: 90 }, cam: [3342, 1.7, 291], look: [3372, 2, 268] },
  { name: 'gus_air', car: { x: 3320, y: 290, heading: 90 }, cam: [3412, 34, 320], look: [3374, 0, 268] },
  // The Calder diner (4650, 1132).
  { name: 'diner_road', car: { x: 4610, y: 1162, heading: 90 }, cam: [4628, 1.7, 1163], look: [4655, 2, 1135] },
  { name: 'diner_air', car: { x: 4610, y: 1162, heading: 90 }, cam: [4690, 34, 1190], look: [4654, 0, 1140] },
  // Earl's gas station, Ashford (715, 2435).
  { name: 'earl_road', car: { x: 650, y: 2378, heading: 90 }, cam: [668, 1.7, 2381], look: [705, 1.5, 2425] },
  { name: 'earl_air', car: { x: 650, y: 2378, heading: 90 }, cam: [752, 36, 2390], look: [708, 0, 2428] },
  // Frame cost: the chase view in Ashford and in Calder (same car spots, no pinned camera).
  { name: 'stats_ashford', car: { x: 680, y: 2380, heading: 90 } },
  { name: 'stats_calder', car: { x: 4640, y: 1162, heading: 90 } },
];

const browser = await launchChromium();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(base + '/three.html?stats&res=1&' + (process.env.SHOTS_QUERY || 'opening=off'));
await page.waitForSelector('button');
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__three && window.__state, null, { timeout: 120000 });
await page.waitForTimeout(1500);
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
async function dismissCards() {
  for (let k = 0; k < 3; k++) {
    const btn = page.locator('button:visible', { hasText: /^(Start|Okay)$/ });
    if (!(await btn.count())) break;
    await btn.first().click();
    await page.waitForTimeout(800);
  }
}
await dismissCards();

for (const v of VIEWS.filter((w) => !only || only.split(',').includes(w.name))) {
  await page.evaluate((v) => {
    const st = window.__state;
    st.car.x = v.car.x;
    st.car.y = v.car.y;
    st.car.heading = v.car.heading;
    st.car.speed = 0;
    const { renderer, world3d } = window.__three;
    if (!renderer.__orig) renderer.__orig = renderer.render.bind(renderer);
    const H = (x, y) => world3d.terrain.heightAt(x, y);
    renderer.render = (s, c) => {
      if (v.cam) {
        c.position.set(v.cam[0], H(v.cam[0], v.cam[2]) + v.cam[1], v.cam[2]);
        c.up.set(0, 1, 0);
        c.lookAt(v.look[0], H(v.look[0], v.look[2]) + v.look[1], v.look[2]);
        c.updateMatrixWorld();
      }
      renderer.__orig(s, c);
    };
  }, v);
  await page.waitForTimeout(3500);
  await dismissCards();
  const file = path.join(outDir, prefix + '_' + v.name + '.png');
  await page.screenshot({ path: file });
  const stat = await page.evaluate(() => {
    const el = [...document.querySelectorAll('div')].find((d) => /calls \d+/.test(d.textContent) && d.style.position === 'fixed');
    return el ? el.textContent.split('\n').filter((l) => /calls/.test(l)).join(' | ') : null;
  });
  console.log(v.name, stat);
}
console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
