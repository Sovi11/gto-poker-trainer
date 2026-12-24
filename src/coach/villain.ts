import { Card, mulberry32 } from '../engine/cards';
import { CARD_A, CARD_B, comboIndex, COMBOS } from '../engine/comboTable';
import { evaluateBest } from '../engine/evaluator';
import { botById } from '../bots/personalities';
import { readRanges } from '../bots/reads';
import { HandRecord } from '../lib/handHistory';

// What a bot holds at a point in the hand, read from everything it did up to
// then: the same reading the bots use on each other (bots/reads). It is an
// estimate, not a solve; the coach says so wherever it uses it.

export const ALL_COMBOS: [Card, Card][] = Array.from({ length: COMBOS }, (_, i) => [CARD_A[i], CARD_B[i]]);

/** How likely `seat` is to hold each combo, just before action number `index` of a recorded hand. */
export function villainWeights(rec: HandRecord, index: number, seat: number): (combo: [Card, Card]) => number {
  const range = readRanges(
    {
      seats: rec.seats!.map((id) => ({ habits: id ? botById(id) : null, stack: 0, committed: 0, folded: false })),
      button: rec.button!,
      bigBlind: rec.bigBlind,
      actions: rec.actions!.slice(0, index),
    },
    rec.board,
  )[seat];
  return (c) => range[comboIndex(c[0], c[1])];
}

/**
 * Your equity against a weighted range. Exact on the river, Monte Carlo before
 * it. Returns null when every combo is blocked or weighted out.
 */
export function weightedEquity(
  hole: [Card, Card],
  board: Card[],
  combos: [Card, Card][],
  weight: (c: [Card, Card]) => number,
  iterations = 900,
  seed = 7,
): number | null {
  const dead = new Set<number>([hole[0], hole[1], ...board]);
  const list: [Card, Card][] = [];
  const cum: number[] = [];
  let total = 0;
  for (const c of combos) {
    if (dead.has(c[0]) || dead.has(c[1])) continue;
    const w = weight(c);
    if (w <= 0) continue;
    total += w;
    list.push(c);
    cum.push(total);
  }
  if (list.length === 0) return null;

  const need = 5 - board.length;
  if (need === 0) {
    const mine = evaluateBest([hole[0], hole[1], ...board]);
    let eq = 0;
    for (let i = 0; i < list.length; i++) {
      const w = cum[i] - (i ? cum[i - 1] : 0);
      const theirs = evaluateBest([list[i][0], list[i][1], ...board]);
      eq += w * (mine > theirs ? 1 : mine === theirs ? 0.5 : 0);
    }
    return eq / total;
  }

  const rng = mulberry32(seed >>> 0);
  let sum = 0;
  for (let it = 0; it < iterations; it++) {
    const r = rng() * total;
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    const v = list[lo];
    const used = new Set<number>(dead);
    used.add(v[0]);
    used.add(v[1]);
    const run: Card[] = [];
    while (run.length < need) {
      const c = Math.floor(rng() * 52);
      if (!used.has(c)) {
        used.add(c);
        run.push(c);
      }
    }
    const full = [...board, ...run];
    const a = evaluateBest([hole[0], hole[1], ...full]);
    const b = evaluateBest([v[0], v[1], ...full]);
    sum += a > b ? 1 : a === b ? 0.5 : 0;
  }
  return sum / iterations;
}
