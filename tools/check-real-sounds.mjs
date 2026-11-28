// Every sound in the game is a real recording (an mp3 in public/sounds or a
// private asset), never one made up in code: oscillators and generated noise
// sounded like beeps (the key turn, the road crew). This fails on any Web
// Audio call that makes a sound from nothing.
//
//   npm run check:real-sounds
//
// A line that needs one for a reason other than making a sound (the silent
// sample Safari needs to open its output) ends with `// not a sound: <why>`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BANNED = /\b(createOscillator|createPeriodicWave|createBuffer|createConstantSource)\s*\(|new\s+(AudioBuffer|OscillatorNode|ConstantSourceNode)\b/;
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(m?js|ts)$/.test(e.name)) files.push(p);
  }
};
for (const d of ['src', 'src3']) walk(path.join(ROOT, d));
const bad = [];
for (const f of files) {
  fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    if (BANNED.test(line) && !/\/\/ not a sound: \S/.test(line)) bad.push(`${path.relative(ROOT, f)}:${i + 1}: ${line.trim()}`);
  });
}
if (bad.length) {
  console.error('check:real-sounds FAILED: sounds made up in code. Use a real recording (tools/sounds/, public/sounds/SOURCES.md):');
  for (const b of bad) console.error('  ' + b);
  process.exit(1);
}
console.log(`check:real-sounds: ok, ${files.length} files, every sound is a recording`);
