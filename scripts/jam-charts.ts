// Works out the jam-or-fold charts in src/gto/pushfold.ts and prints them.
// Run: npx vite-node scripts/jam-charts.ts
//
// One-on-one, blinds 0.5 and 1, no ante, both stacks at S big blinds. The small
// blind jams or folds, the big blind calls or folds. Fictitious play on the 169
// hand types, using the class-against-class equities the ALLIN bot ships with.
import { preflopModel as M } from '../src/allin/preflop-model';

const n = M.classes.length;
const pairs = M.classes.map((_, i) => M.classes.map((_, j) => M.combinations[i] * M.compatible[i][j]));
const rowWeight = pairs.map((r) => r.reduce((a, b) => a + b, 0));

function solve(S: number, rounds = 4000): { jam: number[]; call: number[] } {
  const jam = new Array<number>(n).fill(0.5), call = new Array<number>(n).fill(0.5);
  for (let t = 1; t <= rounds; t++) {
    const step = 2 / (t + 2);
    const bestJam = jam.map((_, i) => {
      let ev = 0;
      for (let j = 0; j < n; j++) ev += pairs[i][j] * (call[j] * (2 * S * M.equity[i][j] - S) + (1 - call[j]));
      return ev / rowWeight[i] > -0.5 ? 1 : 0;
    });
    const bestCall = call.map((_, j) => {
      let over = 0;
      for (let i = 0; i < n; i++) over += pairs[j][i] * jam[i] * (2 * S * M.equity[j][i] - S + 1);
      return over > 0 ? 1 : 0;
    });
    for (let i = 0; i < n; i++) {
      jam[i] += step * (bestJam[i] - jam[i]);
      call[i] += step * (bestCall[i] - call[i]);
    }
  }
  return { jam, call };
}

const RANKS = '23456789TJQKA';
/** The hands played at least half the time, in range notation: "22+, K5s+, K3s, …". */
function notation(freq: number[]): string {
  const has = (c: string) => freq[M.classes.indexOf(c)] >= 0.5;
  const row = (hands: string[]) => { // weakest first; a run that reaches the top becomes "X+"
    let start = hands.length;
    while (start > 0 && has(hands[start - 1])) start--;
    const run = start < hands.length ? [start === hands.length - 1 ? hands[start] : `${hands[start]}+`] : [];
    return [...run, ...hands.slice(0, start).filter(has).reverse()];
  };
  const out = row([...RANKS].map((r) => r + r));
  for (const suit of ['s', 'o'])
    for (let hi = 12; hi > 0; hi--) out.push(...row([...RANKS.slice(0, hi)].map((lo) => RANKS[hi] + lo + suit)));
  return out.join(', ');
}

for (let bb = 1; bb <= 20; bb++) {
  const { jam, call } = solve(bb);
  console.log(`  { bb: ${bb}, sbShove: '${notation(jam)}', bbCall: '${notation(call)}' },`);
}
