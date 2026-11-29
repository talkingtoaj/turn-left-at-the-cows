// The road crew's sound (#95): the excavator's diesel and its clanks, heard in
// 3D. crewVoice() is pure (level, tone and pan from where you stand), checked
// by tools/check-roadcrew.mjs; createCrewSound() plays it with Web Audio from
// real recordings of a backhoe digging (crew/engine and crew/clank1-3).
//
// The ear: { x, y, heading } (heading degrees, 0 = north, y south). The source:
// { x, y } (the excavator).

import { sharedAudioContext, isMuted } from './context.js';
import { loadSounds } from './sounds.js';

const DEG = Math.PI / 180;
export const CREW_HEAR_R = 230; // m: past this it is silent
const REF = 16; // m: full level inside this
const LEVEL = 0.5;

// rev 0..1: the engine works harder lifting a load. Returns { level, lowpass, pan, rate }.
export function crewVoice(ear, src, rev = 0) {
  const dx = src.x - ear.x;
  const dy = src.y - ear.y;
  const d = Math.hypot(dx, dy);
  if (d >= CREW_HEAR_R) return { level: 0, lowpass: 200, pan: 0, rate: 1, d };
  const fade = 1 - d / CREW_HEAR_R;
  const level = LEVEL * Math.min(1, REF / Math.max(d, 1)) * fade * (0.7 + 0.3 * rev);
  // Right of the way you face is positive: heading h faces (sin h, -cos h), right is (cos h, sin h).
  const h = ear.heading * DEG;
  const right = (dx * Math.cos(h) + dy * Math.sin(h)) / Math.max(d, 1);
  return {
    level,
    lowpass: 260 + 1500 * Math.exp(-d / 60), // air soaks up the highs
    pan: Math.max(-1, Math.min(1, right)) * Math.min(1, d / 6),
    rate: 0.92 + 0.22 * rev,
    d,
  };
}

// Web Audio side. Returns null when there is no audio context (yet). The
// recordings load in the background; it stays silent until they are in.
const CLANKS = ['crew/clank1', 'crew/clank2', 'crew/clank3'];
export function createCrewSound() {
  const ctx = sharedAudioContext();
  if (!ctx) return null;
  const out = ctx.createGain();
  out.gain.value = 0;
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 400;
  lp.connect(out);
  if (pan) { out.connect(pan); pan.connect(ctx.destination); } else out.connect(ctx.destination);
  let engine = null;
  let gone = false;
  const clanks = [];
  loadSounds(ctx, ['crew/engine', ...CLANKS], (id, buf) => {
    if (gone) return;
    if (id !== 'crew/engine') { clanks.push(buf); return; }
    engine = ctx.createBufferSource();
    engine.buffer = buf;
    engine.loop = true;
    engine.connect(lp);
    engine.start(0, Math.random() * buf.duration); // two crews never in step
  });
  // A bucket hit, through the same air, pan and distance level as the engine.
  const clank = (level) => {
    if (!clanks.length) return;
    const src = ctx.createBufferSource();
    src.buffer = clanks[Math.floor(Math.random() * clanks.length)];
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    const g = ctx.createGain();
    g.gain.value = level;
    src.connect(g);
    g.connect(lp);
    src.onended = () => g.disconnect();
    src.start();
  };
  return {
    // v: crewVoice() result; doClank: a clank landed this frame; silent: paused.
    update(v, doClank, silent) {
      const t = ctx.currentTime;
      const quiet = silent || isMuted();
      out.gain.setTargetAtTime(quiet ? 0 : v.level, t, 0.12);
      lp.frequency.setTargetAtTime(v.lowpass, t, 0.15);
      if (pan) pan.pan.setTargetAtTime(v.pan, t, 0.1);
      if (engine) engine.playbackRate.setTargetAtTime(v.rate, t, 0.3);
      if (doClank && !quiet && v.level > 0.001) clank(0.6);
    },
    dispose() {
      gone = true;
      if (engine) { try { engine.stop(); } catch (e) { /* already stopped */ } }
      out.disconnect();
    },
  };
}
