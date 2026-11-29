// Roadside dressing between towns (#107, SPEC 9t): reflector posts, speed limit
// signs and mile markers, from the plan in src/world/roadsideDressing.js.
// Everything is merged into two meshes for the whole world, so it costs two
// draw calls: the posts and boards (vertex colours), and the painted faces
// (one small canvas atlas: the amber reflector, SPEED LIMIT 35 and 55, the
// mile numbers). Plain signs and numbers only, no new words (SPEC 9r).
// Faces are slightly self-lit, like a real reflective sign.
//
//   const g = buildRoadside(world, scenery, terrain)   -> THREE.Group or null

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEG } from '../../src/drive/geom.js';
import { planRoadside } from '../../src/world/roadsideDressing.js';

const WHITE = 0xe9e7df;
const GALV = 0x8d9296;
const BOARD = 0xdedbd2;
const GREEN = 0x1f5f3a;

const TILE_W = 128;
const TILE_H = 160;
const COLS = 4;

// What a plan item is made of, in its own frame: +z looks back at the traffic
// that reads it. boxes: [w, h, d, x, y, z, color]; faces: [tile key, w, h, x, y, z, both sides].
export function partsFor(it) {
  if (it.kind === 'reflector') {
    return {
      boxes: [[0.09, 1.15, 0.09, 0, 0.425, 0, WHITE]],
      faces: [['refl', 0.08, 0.1, 0, 0.82, 0.047, true]],
    };
  }
  if (it.kind === 'mile') {
    return {
      boxes: [[0.07, 1.8, 0.07, 0, 0.6, 0, GALV], [0.3, 0.42, 0.02, 0, 1.15, 0.045, GREEN]],
      faces: [['m' + it.value, 0.28, 0.4, 0, 1.15, 0.0565, false]],
    };
  }
  // speed: a 24 by 30 inch board with its foot 1.5 m up
  return {
    boxes: [[0.06, 2.6, 0.06, 0, 1.0, 0, GALV], [0.61, 0.76, 0.02, 0, 1.9, 0.045, BOARD]],
    faces: [['s' + it.value, 0.58, 0.73, 0, 1.9, 0.0565, false]],
  };
}

function tileKeys(plan) {
  const keys = new Set(['refl']);
  for (const it of plan) for (const f of partsFor(it).faces) keys.add(f[0]);
  return [...keys];
}

function drawTile(g, key, x, y) {
  const w = TILE_W;
  const h = TILE_H;
  g.save();
  g.translate(x, y);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (key === 'refl') {
    g.fillStyle = '#e8a71c';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffd36a';
    g.fillRect(w * 0.15, h * 0.12, w * 0.7, h * 0.28);
  } else if (key[0] === 's') {
    g.fillStyle = '#f4f2ea';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#161616';
    g.lineWidth = 5;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#161616';
    g.font = 'bold 25px "Helvetica Neue", Arial, "DejaVu Sans", sans-serif';
    g.fillText('SPEED', w / 2, h * 0.17);
    g.fillText('LIMIT', w / 2, h * 0.3);
    g.font = 'bold 76px "Helvetica Neue", Arial, "DejaVu Sans", sans-serif';
    g.fillText(key.slice(1), w / 2, h * 0.62);
  } else {
    g.fillStyle = '#1f5f3a';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#f2f2ea';
    g.lineWidth = 5;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#f2f2ea';
    g.font = 'bold 84px "Helvetica Neue", Arial, "DejaVu Sans", sans-serif';
    g.fillText(key.slice(1), w / 2, h / 2 + 4);
  }
  g.restore();
}

function atlas(keys) {
  const rows = Math.ceil(keys.length / COLS);
  const cv = document.createElement('canvas');
  cv.width = TILE_W * COLS;
  cv.height = TILE_H * rows;
  const g = cv.getContext('2d');
  keys.forEach((k, i) => drawTile(g, k, (i % COLS) * TILE_W, Math.floor(i / COLS) * TILE_H));
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, rows };
}

export function buildRoadside(world, scenery, terrain) {
  const plan = planRoadside(world, scenery);
  if (!plan.length || typeof document === 'undefined') return null;
  const keys = tileKeys(plan);
  const { tex, rows } = atlas(keys);
  const posts = [];
  const faces = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const flat = (geo, keep) => {
    const n = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(n.attributes)) if (!keep.includes(k)) n.deleteAttribute(k);
    return n;
  };
  for (const it of plan) {
    // The face (+z) looks back at traffic driving along heading.
    q.setFromAxisAngle(up, -it.heading * DEG);
    m.compose(new THREE.Vector3(it.x, terrain.heightAt(it.x, it.y), it.y), q, one);
    const parts = partsFor(it);
    for (const [w, h, d, x, y, z, c] of parts.boxes) {
      const g = flat(new THREE.BoxGeometry(w, h, d), ['position', 'normal']);
      g.translate(x, y, z);
      color.set(c);
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.applyMatrix4(m);
      posts.push(g);
    }
    for (const [key, w, h, x, y, z, both] of parts.faces) {
      const i = keys.indexOf(key);
      const c = i % COLS;
      const r = Math.floor(i / COLS);
      const u0 = (c + 0.04) / COLS;
      const u1 = (c + 0.96) / COLS;
      const v1 = 1 - (r + 0.03) / rows;
      const v0 = 1 - (r + 0.97) / rows;
      for (const side of both ? [1, -1] : [1]) {
        const g = flat(new THREE.PlaneGeometry(w, h), ['position', 'normal', 'uv']);
        const uv = g.attributes.uv;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) ? u1 : u0, uv.getY(k) ? v1 : v0);
        if (side < 0) g.rotateY(Math.PI);
        g.translate(x, y, z * side);
        g.applyMatrix4(m);
        faces.push(g);
      }
    }
  }
  const group = new THREE.Group();
  group.name = 'roadside';
  const postMesh = new THREE.Mesh(mergeGeometries(posts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  const faceMesh = new THREE.Mesh(mergeGeometries(faces), new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.4 }));
  for (const mesh of [postMesh, faceMesh]) {
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  }
  return group;
}
