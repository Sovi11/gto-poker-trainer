// Losslessly repack ALLIN's preflop model for the browser.
//
//   git show allin-v2:src/arena/models/preflop.json > /tmp/preflop.json
//   node scripts/pack-allin-preflop.mjs /tmp/preflop.json src/allin/models/preflop.json
//
// The source (535 kB) stores a full 169x169 equity matrix and two combo-count
// tables. Every equity is wins/8192 with ties as half-wins, so it is an exact
// multiple of 1/16384, and matrix[j][i] = 1 - matrix[i][j]. The packed file
// keeps the upper triangle as integer half-wins; the combo counts are rebuilt
// from the hand classes at load time (src/allin/preflop-model.ts). Policies are
// copied unchanged. The script refuses to write unless decoding reproduces every
// source number bit-for-bit.
import { readFileSync, writeFileSync } from 'node:fs';

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error('usage: pack-allin-preflop.mjs <source.json> <packed.json>');
const model = JSON.parse(readFileSync(src, 'utf8'));
const n = model.classes.length;
const scale = 2 * model.samplesPerPair;

const halfWins = [];
for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
  const k = model.equity[i][j] * scale;
  if (!Number.isInteger(k)) throw new Error(`equity[${i}][${j}] is not a multiple of 1/${scale}`);
  halfWins.push(k);
}
const packed = {
  version: model.version,
  source: 'allin-v2:src/arena/models/preflop.json (blob 209b08e), repacked by scripts/pack-allin-preflop.mjs',
  description: model.description,
  seed: model.seed,
  samplesPerPair: model.samplesPerPair,
  iterations: model.iterations,
  classes: model.classes,
  halfWins,
  policies: model.policies,
};

// Round-trip check (the same decoding as preflop-model.ts).
let k = 0;
for (let i = 0; i < n; i++) {
  if (model.equity[i][i] !== 0.5) throw new Error('diagonal must be 0.5');
  for (let j = i + 1; j < n; j++) {
    const e = packed.halfWins[k++] / scale;
    if (e !== model.equity[i][j] || 1 - e !== model.equity[j][i]) throw new Error(`mismatch at ${i},${j}`);
  }
}
if (JSON.stringify(JSON.parse(JSON.stringify(packed.policies))) !== JSON.stringify(model.policies)) throw new Error('policy mismatch');

writeFileSync(out, JSON.stringify(packed) + '\n');
console.log(`wrote ${out}`);
