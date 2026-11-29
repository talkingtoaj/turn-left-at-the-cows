// Millbrook's feed mill (#108): a wooden mill with a loading dock under a
// canopy, the tall elevator "leg" with a peaked cupola, a covered conveyor
// across to three round steel bins, a loading spout, and weathered paint.
// Everything goes into the shared batch (no draw call added). Footprints come
// from src/drive/layout.js (FEEDMILL): what you see matches what you hit. No
// painted words. Our own design, for a 1987 farm town.

import * as THREE from 'three';
import { makeRng, hashString } from '../../src/drive/geom.js';
import { FEEDMILL as F } from '../../src/drive/layout.js';
import { box, cyl, cone, gable, pyramid, strut } from './shapes.js';
import { objMatrix } from './batch.js';
import { stand } from './ruins3d.js';
import { face, framed, ladder, streak } from './elevator3d.js';

const FOUND = 1.5;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const at = (m, x, y, z) => m.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z));
const rotY = (t) => new THREE.Matrix4().makeRotationY(t);
const PAINT = [0x8a4a38, 0x7f4332, 0x93503c]; // faded barn red, a few boards repainted
const CREAM = 0x93503c; // the leg house: dark weathered red, so it holds against haze far off
const TRIM = 0xe0d9c6;
const TIN = 0x6e6a64;
const RUSTY = 0x74462a;
const GALV = 0x9aa0a3;
const DARK = 0x4b4f52;
const GLASS = 0x1c1f22;
const DOCK = 0x6b5a46;

// Total height to the cupola's point (m above the ground), for the checks.
export function feedmillHeight() {
  return 0.8 + F.legH + 2 + 2.8 + 1.8;
}

export function buildFeedmill(world, terrain, batch, l) {
  const a = l.angle || 0;
  const A = batch.audit;
  const rng = makeRng(hashString(l.id) + 108);
  const add = (geo, m, color, opts) => batch.add(geo, m, color, opts);
  const part = (p) => {
    const c = { x: 0, y: 0 };
    const cos = Math.cos((a * Math.PI) / 180);
    const sin = Math.sin((a * Math.PI) / 180);
    c.x = l.x + p.lx * cos - p.ly * sin;
    c.y = l.y + p.lx * sin + p.ly * cos;
    return c;
  };

  // ----- the mill -----
  const m = F.mill;
  const mc = part(m);
  const ms = stand(terrain, batch, mc.x, mc.y, m.w, m.h, a);
  if (A) A.rect(l.id, 'feedmill', mc.x, mc.y, m.w, m.h, a, ms.bottom, ms.base);
  const MP = (geo, lx, ly, up, color, opts) => batch.place(geo, mc.x, mc.y, ms.base, a, lx, ly, up, color, opts);
  const MM = objMatrix(mc.x, mc.y, ms.base, a);
  const top = 0.8 + F.wallH; // eave height
  MP(box(m.w + 0.4, 0.8 + FOUND, m.h + 0.4), 0, 0, ms.bottom - ms.base, 0xa9a69c);
  MP(box(m.w, F.wallH, m.h), 0, 0, 0.8, PAINT[0]);
  // Boards: a darker plank band and a few repainted ones, as proud slats.
  for (let i = 0; i < 9; i++) {
    const k = [0, 1, 2, 3][Math.floor(rng() * 4)];
    const Fc = face(MM, m.w / 2, m.h / 2, k);
    const len = k % 2 ? m.h : m.w;
    add(box(0.9 + rng() * 0.6, F.wallH - 1.2, 0.06), at(Fc, (rng() - 0.5) * (len - 2), 1.2, -0.03), PAINT[1 + (i % 2)], { cast: false });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) MP(box(0.34, F.wallH, 0.34), sx * m.w / 2, sz * m.h / 2, 0.8, TRIM);
  MP(box(m.w + 0.16, 0.2, m.h + 0.16), 0, 0, 2.4, TRIM, { cast: false }); // sill band
  MP(box(m.w + 0.5, 0.35, m.h + 0.5), 0, 0, top - 0.35, TRIM); // fascia
  MP(gable(m.w + 1, m.h + 1, 3.2), 0, 0, top, TIN);
  MP(box(m.w * 0.55, 0.28, 0.5), 0, 0, top + 3.15, DARK, { cast: false }); // ridge vent
  MP(cyl(0.22, 2.4, 6), 3.5, 1.6, top + 0.9, DARK); // stove pipe
  MP(cone(0.38, 0.4, 6), 3.5, 1.6, top + 3.3, DARK);
  // Windows (south, west), a door in the west, the big door on the dock.
  const S = face(MM, m.w / 2, m.h / 2, 2);
  for (const u of [-5.5, -1.8, 1.8, 5.5]) framed(add, S, u, 2.7, 1.0, 1.3, GLASS, TRIM);
  const W = face(MM, m.w / 2, m.h / 2, 1);
  framed(add, W, 2.4, 1.0, 1.1, 2.3, 0x3e3a34, TRIM, 0.16, false);
  framed(add, W, -2.4, 2.7, 1.0, 1.3, GLASS, TRIM);
  const N = face(MM, m.w / 2, m.h / 2, 0);
  const dockUp = 1.15;
  framed(add, N, -2, dockUp + 0.1, 3.0, 3.2, 0x2f2a25, TRIM, 0.2, false); // sliding door, open dark
  add(box(3.6, 0.16, 0.16), at(N, -2, dockUp + 3.6, -0.3), DARK, { cast: false }); // its track
  add(box(1.5, 3.0, 0.1), at(N, -3.2, dockUp + 0.15, -0.28), PAINT[2], { cast: false }); // door leaf, half closed
  framed(add, N, 5.3, 2.7, 1.0, 1.3, GLASS, TRIM);
  framed(add, N, -6.3, 2.7, 1.0, 1.3, GLASS, TRIM);
  // Loading dock: a plank deck on posts, bumpers, steps, a canopy on posts.
  const d = F.dock;
  const dx = d.lx;
  const dy = d.ly;
  MP(box(d.w, dockUp, d.h), dx, dy, 0, DOCK);
  MP(box(d.w + 0.2, 0.14, d.h + 0.2), dx, dy, dockUp, 0x84745c, { cast: false });
  for (const s of [-1, 1]) MP(box(0.4, 0.5, 0.2), dx + s * (d.w / 2 - 0.5), dy - d.h / 2 - 0.1, 0.3, 0x2b2b2b, { cast: false });
  for (let i = 0; i < 3; i++) MP(box(0.5, (3 - i) * 0.36, 1.6), dx + d.w / 2 + 0.35 + i * 0.5, dy, 0, DOCK, { cast: false });
  const cz = dy - d.h / 2 - 0.3;
  for (const s of [-1, 1]) MP(box(0.28, 3.6, 0.28), dx + s * (d.w / 2 - 0.2), cz, dockUp, TRIM);
  MP(gable(d.w + 0.8, d.h + 0.6, 0.9), dx, dy - 0.1, dockUp + 3.55, TIN);
  // Rust and rain streaks under the eaves.
  for (let k = 0; k < 4; k++) {
    const Fc = face(MM, m.w / 2, m.h / 2, k);
    const span = (k % 2 ? m.h : m.w) - 1;
    for (let i = 0; i < 4; i++) add(streak(0.2 + rng() * 0.3, 0.8 + rng() * 2.2), at(Fc, (rng() - 0.5) * span, top - 0.4, -0.035).multiply(rotY(Math.PI)), RUSTY, { cast: false });
  }

  // ----- the leg house -----
  const g = F.leg;
  const gc = part(g);
  const gs = stand(terrain, batch, gc.x, gc.y, g.w, g.h, a);
  if (A) A.rect(l.id, 'feedmill_leg', gc.x, gc.y, g.w, g.h, a, gs.bottom, gs.base);
  const GP = (geo, lx, ly, up, color, opts) => batch.place(geo, gc.x, gc.y, gs.base, a, lx, ly, up, color, opts);
  const GM = objMatrix(gc.x, gc.y, gs.base, a);
  const gTop = 0.8 + F.legH;
  GP(box(g.w + 0.4, 0.8 + FOUND, g.h + 0.4), 0, 0, gs.bottom - gs.base, 0xa9a69c);
  GP(box(g.w, F.legH, g.h), 0, 0, 0.8, CREAM);
  for (let k = 0; k < 4; k++) {
    const Fc = face(GM, g.w / 2, g.h / 2, k);
    for (let i = -2; i <= 2; i++) add(box(0.1, F.legH - 1.5, 0.07), at(Fc, i * 1.0, 1.2, -0.035), 0xa5604a, { cast: false }); // battens
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) GP(box(0.34, F.legH, 0.34), sx * g.w / 2, sz * g.h / 2, 0.8, TRIM);
  for (const y of [7, 14]) GP(box(g.w + 0.16, 0.2, g.h + 0.16), 0, 0, y, TRIM, { cast: false });
  GP(box(g.w + 0.5, 0.3, g.h + 0.5), 0, 0, gTop - 0.3, TRIM);
  GP(gable(g.w + 0.9, g.h + 0.9, 2.6), 0, 0, gTop, TIN);
  // Windows up the tall walls.
  for (const k of [0, 2, 3]) {
    const Fc = face(GM, g.w / 2, g.h / 2, k);
    for (const y of [5, 10, 15.5]) framed(add, Fc, 0, y, 0.7, 1.0, GLASS, TRIM);
  }
  framed(add, face(GM, g.w / 2, g.h / 2, 0), 0, 0.9, 1.3, 2.3, 0x3e3a34, TRIM, 0.16, false);
  // Cupola on the ridge: louvered sides, its own peaked roof and a finial.
  const cH = 2.8;
  const cw = 2.2;
  GP(box(cw, cH, cw), 0, 0, gTop + 1.9, CREAM);
  GP(box(cw + 0.25, 0.22, cw + 0.25), 0, 0, gTop + 1.9 + cH, TRIM);
  GP(pyramid(cw + 1.0, 1.8), 0, 0, gTop + 1.9 + cH + 0.2, 0x4a2416);
  add(strut(V(0, gTop + 4.9, 0), V(0, gTop + 6.2, 0), 0.04, 3), GM, DARK, { cast: false });
  for (let k = 0; k < 4; k++) {
    const Fc = face(GM, cw / 2, cw / 2, k);
    framed(add, Fc, 0, gTop + 2.45, 0.9, 1.6, GLASS, TRIM, 0.12);
    for (let i = 0; i < 4; i++) add(box(0.9, 0.05, 0.1), at(Fc, 0, gTop + 2.65 + i * 0.36, -0.07), TRIM, { cast: false });
  }
  // Caged ladder up the south wall, a rest landing on the roof edge.
  ladder(add, GM, -1.3, g.h / 2, 0, 1, 0.3, 1.0, gTop + 1, GALV, [3.2, gTop - 0.3], rng);
  // The spout: down the east side from a hopper, to where a truck backs in.
  const s0 = V(g.w / 2, 9, 0.2);
  const s1 = V(g.w / 2 + 3.4, 3.4, 0.2);
  add(box(1.0, 1.0, 1.0), GM.clone().multiply(new THREE.Matrix4().makeTranslation(g.w / 2 + 0.4, 9.2, 0.2)), 0x84827e);
  add(strut(s0.clone().setY(8.6), s1, 0.24, 6), GM, RUSTY);
  add(cyl(0.3, 0.6, 8).translate(s1.x, s1.y - 0.6, s1.z), GM, DARK);

  // ----- the bins -----
  const binPos = F.bins.map((b) => ({ b, c: part(b) }));
  const binTops = [];
  for (const { b, c } of binPos) {
    const bs = stand(terrain, batch, c.x, c.y, b.r * 2, b.r * 2, a);
    if (A) A.circle(l.id, 'feedmill_bin', c.x, c.y, b.r, bs.bottom, bs.base);
    const BP = (geo, up, color, opts) => batch.place(geo, c.x, c.y, bs.base, a, 0, 0, up, color, opts);
    BP(cyl(b.r + 0.4, 0.8 + FOUND, 14), bs.bottom - bs.base, 0xa9a69c);
    BP(cyl(b.r, F.binH, 14), 0.8, GALV);
    for (let y = 1.6; y < F.binH; y += 1.5) BP(cyl(b.r + 0.07, 0.12, 14), y, 0x8f918e, { cast: false });
    BP(cyl(b.r + 0.2, 0.3, 14), 0.8 + F.binH - 0.15, 0x8f918e);
    BP(cone(b.r + 0.3, 2.4, 14), 0.8 + F.binH + 0.1, 0x80868a);
    BP(cyl(0.3, 0.6, 8), 0.8 + F.binH + 2.3, DARK);
    for (let i = 0; i < 5; i++) {
      const t = rng() * Math.PI * 2;
      add(streak(0.3 + rng() * 0.3, 1 + rng() * 2.5), objMatrix(c.x, c.y, bs.base, a).multiply(new THREE.Matrix4().makeTranslation(Math.sin(t) * (b.r + 0.1), 0.8 + F.binH - 0.2, Math.cos(t) * (b.r + 0.1))).multiply(rotY(t)), RUSTY, { cast: false });
    }
    binTops.push({ x: c.x, y: c.y, base: bs.base });
  }
  // Ladder up the first bin, on its road side.
  const b0 = binPos[0];
  ladder(add, objMatrix(b0.c.x, b0.c.y, binTops[0].base, a), 0, -b0.b.r, 0, -1, 0.05, 0.8, 0.8 + F.binH, GALV, [3, F.binH]);

  // ----- the conveyor: a covered gallery from the cupola over the mill roof to
  // the bins, on a trestle off the mill ridge. In the leg's frame. -----
  const gx0 = -cw / 2;
  const gy0 = gTop + 2.4;
  const bx = (F.bins[0].lx + F.bins[1].lx) / 2 - g.lx; // the gap between the first two bins
  const gy1 = 0.8 + F.binH + 2.4 + 0.6;
  const g0 = V(gx0, gy0, 0);
  const g1 = V(bx, gy1, 0);
  add(strut(g0, g1, 0.42, 6), GM, TIN);
  add(strut(g0.clone().setY(g0.y + 0.3), g1.clone().setY(g1.y + 0.3), 0.05, 3), GM, DARK, { cast: false });
  for (const t of [0.55]) {
    const p = new THREE.Vector3().lerpVectors(g0, g1, t);
    const ground = V(p.x - 0.4, 0.8 + F.wallH + 3.2, 0);
    for (const s of [-0.5, 0.5]) add(strut(V(p.x + s - 0.4, ground.y, 0), V(p.x, p.y - 0.4, 0), 0.1, 4), GM, DARK, { cast: false });
    add(strut(V(p.x - 0.4, ground.y, -0.5), V(p.x - 0.4, ground.y, 0.5), 0.1, 4), GM, DARK, { cast: false });
  }
  // A tube across the bin tops, dropping into each one.
  const tops = F.bins.map((b) => V(b.lx - g.lx, 0.8 + F.binH + 2.4, b.ly));
  const rail = V(F.bins[0].lx - g.lx, gy1 - 0.3, F.bins[0].ly);
  add(strut(rail, V(F.bins[1].lx - g.lx, gy1 - 0.3, F.bins[1].ly), 0.18, 5), GM, TIN);
  add(strut(V(bx, gy1 - 0.3, 0), V(F.bins[2].lx - g.lx, gy1 - 0.3, F.bins[2].ly), 0.18, 5), GM, TIN);
  for (const t of tops) add(strut(V(t.x, gy1 - 0.3, t.z), V(t.x, t.y - 0.2, t.z), 0.12, 4), GM, DARK, { cast: false });
  return true;
}
