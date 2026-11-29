// Sun shafts (#102, SPEC 9s round 3): beams of sunlight slant down through
// the gaps in the cloud in mission 1's opening. One merged mesh, one draw
// call: a few long camera-facing ribbons along the sun direction, additive,
// depth-tested, no depth write, soft at the edges and ends. No post pass.
//
// The ribbons live in cloud-shadow space (clouds.js): they slide with the same
// wind offset and are brighter where the cloud shadow pattern says it is
// sunny. Positions wrap around the camera every WRAP m, so a few shafts cover
// any drive, and fade out well before the wrap.
//
//   const S = createSunShafts(scene, { params })   params: URLSearchParams
//   S.update(camera, sunDir, { strength, detail })
//
// ?sunshafts=off never builds it; ?sunshafts=now runs it at full strength from
// page load, whatever strength is passed. Skipped when
// detail (the resolution scaler, src3/resscale.js) is at its lowest, 0.

import * as THREE from 'three';
import { CLOUD_SHADE_GLSL, cloudUniforms } from './clouds.js';
import { facingSun } from './sunShaftMath.js';

export const SHAFT = {
  COUNT: 9,
  WRAP: 600, // m: pattern repeat around the camera
  TOP: 170, // m above the ground the beams start (cloud height)
  BELOW: 25, // m the beam runs under the camera's ground, fading out
  HALF_TOP: 10, // m, half width at the cloud (wide, so a beam doesn't read as a spotlight)
  HALF_GROUND: 20, // m, half width at the ground
  ALPHA: 0.26, // peak added light: kept low so the grade and rainbow survive (owner: a little softer, 29 Nov)
  COLOR: [1.0, 0.88, 0.6],
};

const VERT = /* glsl */`
uniform vec2 uCloudOff;
uniform float uCloudThr;
uniform float uCloudAmt;
uniform vec3 uSun;
uniform float uGroundY;
uniform float uWrap;
uniform float uTop;
uniform float uBelow;
uniform vec2 uHalf;
attribute vec3 aSeed;
varying float vAlong;
varying float vAcross;
varying float vDist;
varying float vSunny;
varying float vEye;
${CLOUD_SHADE_GLSL}
void main() {
  float side = position.x;
  float t = position.y; // 0 at the cloud, 1 at the ground
  vec2 rel = (aSeed.xy * uWrap + uCloudOff) - cameraPosition.xz;
  rel -= uWrap * floor(rel / uWrap + 0.5);
  vec2 footXZ = cameraPosition.xz + rel;
  // Sunny patch under this shaft? Only meaningful once cloud shadows are on.
  float shade = cloudShade(footXZ);
  vSunny = mix(1.0, 0.2 + 0.8 * (1.0 - shade), clamp(uCloudAmt * 8.0, 0.0, 1.0));
  vec3 a = normalize(uSun);
  float len = (uTop + uBelow) / max(a.y, 0.25);
  vec3 foot = vec3(footXZ.x, uGroundY - uBelow, footXZ.y);
  vec3 p = foot + a * len * (1.0 - t);
  vec3 s = cross(a, cameraPosition - p);
  s = length(s) > 1e-4 ? normalize(s) : vec3(1.0, 0.0, 0.0);
  float half_ = mix(uHalf.x, uHalf.y, t) * (0.6 + 0.8 * aSeed.z);
  p += s * side * half_;
  vAlong = t;
  vAcross = side;
  vDist = length(rel);
  vEye = distance(p, cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */`
uniform float uStrength;
uniform float uFace;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uBelowShare;
uniform float uFar;
varying float vEye;
varying float vAlong;
varying float vAcross;
varying float vDist;
varying float vSunny;
void main() {
  float across = 1.0 - smoothstep(0.0, 1.0, abs(vAcross)); // soft all the way in: no bright core
  float top = smoothstep(0.0, 0.35, vAlong);
  // Fade out well before the camera's far plane, which would cut the beam off
  // in a hard line where it runs up into the sky (owner, 29 Nov).
  float clip = 1.0 - smoothstep(uFar * 0.55, uFar * 0.85, vEye);
  float bottom = 1.0 - smoothstep(1.0 - uBelowShare * 2.2, 1.0, vAlong);
  float near = smoothstep(18.0, 70.0, vDist);
  float far = 1.0 - smoothstep(190.0, 300.0, vDist);
  float a = across * top * clip * bottom * near * far * vSunny * uStrength * uFace * uAlpha;
  if (a < 0.002) discard;
  // Added straight onto the screen (as the rainbow does): small values stay small.
  gl_FragColor = vec4(uColor * a, 1.0);
}`;

export function createSunShafts(scene, { params } = {}) {
  const flag = params ? params.get('sunshafts') : null;
  if (flag === 'off') return null;
  const now = flag === 'now';
  const N = SHAFT.COUNT;
  const pos = new Float32Array(N * 4 * 3);
  const seed = new Float32Array(N * 4 * 3);
  const idx = [];
  let s = 12345;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < N; i++) {
    const sx = rnd(), sz = rnd(), sw = rnd();
    for (let k = 0; k < 4; k++) {
      const v = i * 4 + k;
      pos.set([k % 2 ? 1 : -1, k < 2 ? 0 : 1, 0], v * 3);
      seed.set([sx, sz, sw], v * 3);
    }
    const o = i * 4;
    idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCloudOff: cloudUniforms.uCloudOff,
      uCloudThr: cloudUniforms.uCloudThr,
      uCloudAmt: cloudUniforms.uCloudAmt,
      uSun: { value: new THREE.Vector3(0, 1, 0) },
      uGroundY: { value: 0 },
      uWrap: { value: SHAFT.WRAP },
      uTop: { value: SHAFT.TOP },
      uBelow: { value: SHAFT.BELOW },
      uHalf: { value: new THREE.Vector2(SHAFT.HALF_TOP, SHAFT.HALF_GROUND) },
      uStrength: { value: 0 },
      uFace: { value: 1 },
      uColor: { value: new THREE.Vector3(...SHAFT.COLOR) },
      uAlpha: { value: SHAFT.ALPHA },
      uBelowShare: { value: SHAFT.BELOW / (SHAFT.TOP + SHAFT.BELOW) },
      uFar: { value: 450 },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sunshafts';
  mesh.frustumCulled = false;
  mesh.renderOrder = 7; // just before the rainbow (8)
  mesh.visible = false;
  scene.add(mesh);
  const fwd = new THREE.Vector3();
  return {
    mesh,
    // opts.strength 0..1 (shaftStrength of the opening, sunShaftMath.js);
    // opts.detail the resolution scaler's 0..1 (0 = lowest: skip).
    update(camera, sunDir, { strength = 0, detail = 1 } = {}) {
      const st = now ? 1 : strength;
      mesh.visible = st > 0.004 && detail > 0.001;
      if (!mesh.visible) return;
      camera.getWorldDirection(fwd);
      const u = mat.uniforms;
      u.uStrength.value = st;
      u.uFace.value = facingSun(fwd.dot(sunDir));
      u.uSun.value.copy(sunDir);
      u.uGroundY.value = camera.position.y - 2;
      u.uFar.value = camera.far;
    },
  };
}
