import { describe, expect, it } from 'vitest';
import { fullDeck, mulberry32, shuffle } from './cards';
import { boardTable, CARD_A, CARD_B, COMBOS, comboIndex, scoreAll } from './comboTable';
import { evaluateBest } from './evaluator';

describe('combo tables', () => {
  it('rank hands exactly like the main evaluator', () => {
    const rng = mulberry32(11);
    const out = new Int32Array(COMBOS);
    for (let k = 0; k < 120; k++) {
      const board = shuffle(fullDeck(), rng).slice(0, 3 + (k % 3));
      scoreAll(board, out);
      const pick = Array.from({ length: 40 }, () => Math.floor(rng() * COMBOS)).filter((i) => out[i] >= 0);
      const slow = pick.map((i) => evaluateBest([CARD_A[i], CARD_B[i], ...board]));
      for (let a = 0; a < pick.length; a++) for (let b = 0; b < a; b++) {
        expect(Math.sign(out[pick[a]] - out[pick[b]])).toBe(Math.sign(slow[a] - slow[b]));
      }
      for (const c of board) expect(out[comboIndex(c, (c + 1) % 52)]).toBe(-1);
    }
  });

  it('gives aces the top preflop strength, near 85%', () => {
    const t = boardTable([]);
    const best = t.order[t.order.length - 1];
    expect(CARD_A[best] % 13).toBe(12);
    expect(CARD_B[best] % 13).toBe(12);
    expect(t.strength[best]).toBeGreaterThan(0.8);
    expect(t.strength[best]).toBeLessThan(0.9);
  });
});
