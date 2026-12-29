import { describe, it, expect } from 'vitest';
import { preflopModel as M } from '../allin/preflop-model';
import { comboCount, parseRange, TOTAL_COMBOS } from '../engine/range';
import { nearestPushFold, PUSHFOLD_TABLE } from './pushfold';

// The charts are checked against the game itself: with everyone's stack at S big
// blinds, how much could either side gain by leaving its chart?
const n = M.classes.length;
const pairs = M.classes.map((_, i) => M.classes.map((_, j) => M.combinations[i] * M.compatible[i][j]));
const inRange = (range: string) => {
  const set = parseRange(range);
  return M.classes.map((c) => (set.has(c) ? 1 : 0));
};

/** The most each side could win, in big blinds a hand, by playing perfectly against the other's chart. */
function gains(S: number, jam: number[], call: number[]): { smallBlind: number; bigBlind: number } {
  let total = 0, smallBlind = 0, bigBlind = 0;
  for (let i = 0; i < n; i++) {
    let weight = 0, ev = 0;
    for (let j = 0; j < n; j++) {
      weight += pairs[i][j];
      ev += pairs[i][j] * (call[j] ? 2 * S * M.equity[i][j] - S : 1);
    }
    total += weight;
    const over = ev + 0.5 * weight; // jamming instead of folding the small blind
    smallBlind += Math.max(over, 0) - (jam[i] ? over : 0);
  }
  for (let j = 0; j < n; j++) {
    let over = 0; // calling instead of folding the big blind
    for (let i = 0; i < n; i++) if (jam[i]) over += pairs[j][i] * (2 * S * M.equity[j][i] - S + 1);
    bigBlind += Math.max(over, 0) - (call[j] ? over : 0);
  }
  return { smallBlind: smallBlind / total, bigBlind: bigBlind / total };
}

describe('jam-or-fold charts', () => {
  it('has a chart for every stack the slider can reach', () => {
    for (let bb = 1; bb <= 20; bb++) expect(nearestPushFold(bb).bb).toBe(bb);
  });

  it('leaves neither side anything worth having: under a hundredth of a big blind a hand', () => {
    for (const { bb, sbShove, bbCall } of PUSHFOLD_TABLE) {
      const g = gains(bb, inRange(sbShove), inRange(bbCall));
      expect(g.smallBlind, `small blind at ${bb} BB`).toBeLessThan(0.01);
      expect(g.bigBlind, `big blind at ${bb} BB`).toBeLessThan(0.01);
    }
  });

  it('matches the published answer at 10 big blinds: jam 58%, call 37%', () => {
    const share = (r: string) => (100 * comboCount(parseRange(r))) / TOTAL_COMBOS;
    expect(Math.abs(share(nearestPushFold(10).sbShove) - 58.3)).toBeLessThan(1.5);
    expect(Math.abs(share(nearestPushFold(10).bbCall) - 37.4)).toBeLessThan(1.5);
  });
});
