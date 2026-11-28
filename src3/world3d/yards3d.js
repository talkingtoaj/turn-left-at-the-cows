// Yard fences (#85): a post-and-rail fence along one side of some lots
// (src/world/yards.js picks where; the collider has the same posts). Drawn
// like the field rail fences (fields3d.js, fences3d.js): capped square posts,
// three rails that bend over bumps, the odd broken board. Raw triangles into
// the shared batch, one geometry per colour for all of them: no draw calls
// of their own.

import * as THREE from 'three';
import { yardFenceRuns } from '../../src/world/yards.js';
import { Tris, railLegs } from './fields3d.js';
import { addBrokenRail, postCap } from './fences3d.js';

const I = new THREE.Matrix4();
const POST = 0x5a4630;
const RAIL = 0x8a6c4a;
const PICKET = 0xe3ded0; // painted white
const PICKET_GAP = 0.36; // metres from one picket to the next

// A white picket fence along one run: a square post at each point, two rails
// between, and a picket every PICKET_GAP metres between the posts. All into one
// Tris set (one colour).
function picketRun(T, id, pts, hs, H, A) {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    T.beam([p.x, hs[i] - 0.2, p.y], [p.x, hs[i] + 1.1, p.y], 0.16, 0.16);
    postCap(T, p.x, hs[i] + 1.1, p.y, 0.16, 0.05);
    if (A) A.circle(id, 'fence_post', p.x, p.y, 0.08, hs[i] - 0.2);
    const q = pts[i + 1];
    if (!q) continue;
    for (const up of [0.3, 0.75]) T.beam([p.x, hs[i] + up, p.y], [q.x, hs[i + 1] + up, q.y], 0.07, 0.04);
    if (A) A.span({ id, kind: 'fence_rail', a: [p.x, hs[i] + 0.3, p.y], b: [q.x, hs[i + 1] + 0.3, q.y], clear: 0.2 });
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const m = Math.max(1, Math.round(len / PICKET_GAP));
    for (let k = 1; k < m; k++) {
      const x = p.x + ((q.x - p.x) * k) / m;
      const y = p.y + ((q.y - p.y) * k) / m;
      const h = H(x, y);
      T.beam([x, h - 0.05, y], [x, h + 0.92, y], 0.07, 0.05);
    }
  }
}

export function buildYardFences(world, terrain, batch, scenery) {
  const H = (x, y) => terrain.heightAt(x, y);
  const A = batch.audit;
  for (const f of yardFenceRuns(world, scenery ? scenery.trees : [])) {
    const posts = new Tris();
    const rails = new Tris();
    f.runs.forEach((pts, r) => {
      const hs = pts.map((p) => H(p.x, p.y));
      if (f.style === 'picket') {
        picketRun(posts, f.id, pts, hs, H, A);
        return;
      }
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const h0 = hs[i];
        const top = h0 + 1.35;
        posts.beam([p.x, h0 - 0.25, p.y], [p.x, top, p.y], 0.18, 0.18);
        postCap(posts, p.x, top, p.y, 0.18, 0.05);
        if (A) A.circle(f.id, 'fence_post', p.x, p.y, 0.09, h0 - 0.25);
        const q = pts[i + 1];
        if (!q) continue;
        const h1 = hs[i + 1];
        const ups = [0.45, 0.85, 1.22];
        const broken = ups.map((up, k) => addBrokenRail(rails, f.id, r, i, k, p, h0, q, h1, up, H));
        for (const [ax, ay, ah, bx, by, bh] of railLegs(H, p.x, p.y, h0, q.x, q.y, h1)) {
          if (A && !broken[0]) A.span({ id: f.id, kind: 'fence_rail', a: [ax, ay, ah + 0.38], b: [bx, by, bh + 0.38], clear: 0.2 });
          ups.forEach((up, k) => {
            if (!broken[k]) rails.beam([ax, ah + up, ay], [bx, bh + up, by], 0.14, 0.05);
          });
        }
      }
    });
    for (const [t, color] of f.style === 'picket' ? [[posts, PICKET]] : [[posts, POST], [rails, RAIL]]) {
      const g = t.geometry();
      if (g) batch.add(g, I, color, { cast: true });
    }
  }
}
