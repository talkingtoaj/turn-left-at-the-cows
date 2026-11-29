// The hot-air balloon (#101, flight in src/world/balloon.js): a teardrop
// envelope with bright gores (a lathe with vertex colors), four ropes and a
// wicker basket, all merged into one mesh, plus a flame under the envelope
// that is drawn only while the burner flares. 1 draw call, 2 during a flare.
//
//   createBalloon3D(scene, world, terrain, params, windBase) -> null | { update(missionIndex, clockSec, camera, fogColor), object }
//     null in any region but Fenwick, or with ?balloon=off.
//     windBase: the heading the ambient wind blows toward this mission (amb.windBase), so it drifts with the smoke.
//     ?balloon=now puts it in view at once (the flight starts on the first look).
//
// At 1 to 3 km the scene fog would hide it completely, so it does not use the
// scene fog. Its material blends toward the fog color by distance instead
// (HAZE_*), so it sits softly in the haze. The camera's far plane has to
// reach it, but pushing the far plane out to km would draw the whole terrain
// (about 500 calls, 3M triangles), so it is drawn along the same line of sight
// at a shorter distance and scaled down to match: the same size on screen.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BALLOON, balloonAt } from '../../src/world/balloon.js';
import { MISSION_LIST } from '../../src/game/missionList.js';

const BALLOON_MISSION = 1; // mission 2, Tom's Pills (index in MISSION_LIST)

// Size (metres) of the model before MODEL_SCALE: a real balloon is about 20 m tall, 15 m wide.
const ENV_R = 7.5;
const ENV_H = 19;
const GORES = 16;
const RINGS = 10;
// How much of the fog color is mixed in: HAZE_BASE up close, rising with
// distance to HAZE_MAX, so it never goes fully into the haze.
const HAZE_BASE = 0.2;
const HAZE_PER_M = 1 / 8000;
const HAZE_MAX = 0.55;
const GORE_COLORS = [0xd9382b, 0xf2c230, 0x2f6fb8, 0xf4efe2];
// A show balloon: 1.8 times a real one (about 36 m tall), so it reads as a balloon at 1.5 km or more.
const MODEL_SCALE = 1.8;
const NEAR_FAR_GAP = 40; // metres inside the camera's far plane that it is drawn

// Teardrop profile: radius at fraction u from the bottom throat (0) to the crown (1).
// Widest about 60% of the way up; the throat keeps a small opening; the crown closes.
const profile = (u) => (u >= 1 ? 0.01 : ENV_R * Math.max(0.2, Math.sin(Math.PI * u ** 1.5)));

function envelopeGeometry() {
  const pos = [], idx = [];
  const y0 = 6; // throat height above the basket's top
  for (let r = 0; r <= RINGS; r++) {
    const u = r / RINGS;
    const rad = profile(u);
    const y = y0 + u * ENV_H;
    for (let g = 0; g <= GORES; g++) {
      const a = (g / GORES) * Math.PI * 2;
      pos.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
    }
  }
  const row = GORES + 1;
  for (let r = 0; r < RINGS; r++) for (let g = 0; g < GORES; g++) {
    const a = r * row + g;
    idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  geo.setIndex(idx);
  return geo.toNonIndexed();
}

// Flat gore colors: after toNonIndexed each triangle has its own vertices, so
// give every triangle the color of its gore.
function paintGores(geo) {
  const col = geo.attributes.color;
  const c = new THREE.Color();
  for (let t = 0; t < col.count / 3; t++) {
    const g = Math.floor((t % (GORES * 2)) / 2);
    const ring = Math.floor(t / (GORES * 2));
    c.setHex(GORE_COLORS[g % 4]);
    const u = (ring + 0.5) / RINGS;
    const shade = 0.7 + 0.3 * Math.sin(u * Math.PI * 0.95 + 0.2);
    for (let k = 0; k < 3; k++) {
      const a = (g / GORES) * Math.PI * 2;
      const side = 0.82 + 0.18 * Math.cos(a - 0.9); // lit from one side
      col.setXYZ(t * 3 + k, c.r * shade * side, c.g * shade * side, c.b * shade * side);
    }
  }
  return geo;
}

function solid(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const c = new THREE.Color(hex);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  return g;
}

function balloonGeometry() {
  const parts = [paintGores(envelopeGeometry())];
  // Basket: a small wicker box with a darker rim.
  const bk = new THREE.BoxGeometry(2.2, 1.5, 2.2); bk.translate(0, -0.1, 0);
  parts.push(solid(bk, 0x8a6a3c));
  const rim = new THREE.BoxGeometry(2.5, 0.2, 2.5); rim.translate(0, 0.75, 0);
  parts.push(solid(rim, 0x5c4326));
  // Ropes: four thin posts from the basket corners up to the throat.
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const m = new THREE.Matrix4();
    m.lookAt(new THREE.Vector3(sx * 1.1, 0.75, sz * 1.1), new THREE.Vector3(sx * 1.2, 6.8, sz * 1.2), new THREE.Vector3(0, 0, 1));
    const rope = new THREE.BoxGeometry(0.1, 0.1, 6.1);
    rope.translate(0, 0, -3.05); // lookAt points -z at the target
    rope.applyMatrix4(m.setPosition(sx * 1.1, 0.75, sz * 1.1));
    parts.push(solid(rope, 0x3a2e22));
  }
  const geo = mergeGeometries(parts.map((p) => { for (const k of Object.keys(p.attributes)) if (k !== 'position' && k !== 'color') p.deleteAttribute(k); return p.index ? p.toNonIndexed() : p; }));
  return geo;
}

// Vertex colors straight to the screen, mixed with the haze color by distance.
// The basket pivot is the origin, so the position is the basket's.
function hazeMaterial(base) {
  return new THREE.ShaderMaterial({
    uniforms: { uHaze: { value: new THREE.Color(0.7, 0.75, 0.82) }, uK: { value: 0.5 }, uAlpha: { value: 1 } },
    vertexShader: 'varying vec3 vC; void main(){ vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 uHaze; uniform float uK; uniform float uAlpha; varying vec3 vC; void main(){ gl_FragColor = vec4(mix(vC, uHaze, uK), uAlpha); }',
    vertexColors: true,
    side: THREE.DoubleSide,
    ...base,
  });
}

export function createBalloon3D(scene, world, terrain, params, windBase) {
  const flag = params.get('balloon');
  if (flag === 'off') return null;
  if (!(world.regionId || 'fenwick').startsWith('fenwick')) return null;
  const now = flag === 'now';

  const body = new THREE.Mesh(balloonGeometry(), hazeMaterial({}));
  body.frustumCulled = false;
  body.name = 'balloon';

  // The flame: a small cone under the envelope throat, drawn only while it flares.
  const flameGeo = new THREE.ConeGeometry(0.7, 3.4, 8, 1, true);
  flameGeo.translate(0, 1.7, 0);
  const flameMat = hazeMaterial({ transparent: true, depthWrite: false });
  const flameCol = new Float32Array(flameGeo.attributes.position.count * 3);
  for (let i = 0; i < flameGeo.attributes.position.count; i++) {
    const hot = flameGeo.attributes.position.getY(i) < 1.7; // wide end hot, tip orange
    flameCol.set(hot ? [1.0, 0.75, 0.25] : [1.0, 0.4, 0.05], i * 3);
  }
  flameGeo.setAttribute('color', new THREE.BufferAttribute(flameCol, 3));
  const flame = new THREE.Mesh(flameGeo, flameMat);
  flame.position.set(0, 3.2, 0);
  flame.frustumCulled = false;
  flame.visible = false;
  flame.name = 'balloon-flame';

  const obj = new THREE.Group();
  obj.add(body, flame);
  obj.visible = false;
  scene.add(obj);

  const cur = {};
  const real = new THREE.Vector3(); // where it really is
  const toReal = new THREE.Vector3();
  const hz = MISSION_LIST[BALLOON_MISSION].startMinutes * 60; // clock second it appears: mission 2's start
  let startClock = now ? null : hz;
  const wind = windBase ?? world.windBase ?? BALLOON.windFallback; // the same wind the smoke and clouds use

  function flightTime(clockSec) {
    if (startClock === null || (now && clockSec < startClock - 1)) startClock = clockSec; // first look, or a replay
    return clockSec - startClock;
  }

  return {
    startClock: () => startClock,
    object: obj,
    real, // dev: where it really is (the drawn copy is nearer and smaller)
    update(missionIndex, clockSec, camera, fogColor) {
      const t = missionIndex === BALLOON_MISSION ? flightTime(clockSec) : -1;
      const s = balloonAt(t, wind, cur);
      obj.visible = !!s.visible;
      if (!s.visible) return;
      real.set(s.x, terrain.heightAt(s.x, s.y) + s.alt, s.y);
      obj.rotation.y = s.spin;
      const d = camera ? camera.position.distanceTo(real) : 2000;
      const drawD = camera ? Math.min(d, camera.far - NEAR_FAR_GAP) : d;
      const sc = d > 0 ? drawD / d : 1;
      if (camera) obj.position.copy(camera.position).addScaledVector(toReal.subVectors(real, camera.position), sc);
      else obj.position.copy(real);
      obj.scale.setScalar(sc * MODEL_SCALE);
      const k = Math.min(HAZE_MAX, HAZE_BASE + d * HAZE_PER_M);
      for (const m of [body.material, flameMat]) {
        m.uniforms.uK.value = m === flameMat ? k * 0.3 : k;
        if (fogColor) m.uniforms.uHaze.value.copy(fogColor);
      }
      flame.visible = s.burner > 0.02;
      if (flame.visible) {
        const f = s.burner * (0.9 + 0.1 * Math.sin(clockSec * 40));
        flame.scale.set(0.6 + 0.4 * f, 0.4 + 0.9 * f, 0.6 + 0.4 * f);
        flameMat.uniforms.uAlpha.value = 0.9 * s.burner;
      }
    },
  };
}
