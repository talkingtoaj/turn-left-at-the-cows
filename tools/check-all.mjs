// Runs every engine-free check: `npm run check:all`.
//
// Picks up every tools/check-*.mjs by itself, so a new check needs no line in
// package.json (one hand-kept list there clashed on nearly every merge).
// The asset check and the real-sounds check run first, the rest in name
// order. Stops at the first check that fails, with its exit code.
//
// Left out (SKIP): checks that drive a browser, so they are slow and are run
// on their own: check-boot (npm run check:boot) and check-budget
// (npm run check:budget, before a merge; docs/agents/frame-rate.md).
//
//   node tools/check-all.mjs
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SKIP = new Set(['check-all.mjs', 'check-boot.mjs', 'check-budget.mjs']);
const FIRST = ['check-real-sounds.mjs'];

const files = readdirSync(here).filter((f) => /^check-.+\.mjs$/.test(f) && !SKIP.has(f));
const rest = files.filter((f) => !FIRST.includes(f)).sort();
const runs = [['assets.mjs', 'check'], ...FIRST.filter((f) => files.includes(f)).map((f) => [f]), ...rest.map((f) => [f])];

for (const [file, ...args] of runs) {
  const r = spawnSync(process.execPath, [join(here, file), ...args], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`check:all: ${file} failed (exit ${r.status ?? r.signal})`);
    process.exit(r.status || 1);
  }
}
console.log(`check:all: ${runs.length} checks ok`);
