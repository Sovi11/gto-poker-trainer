import { describe, it, expect } from 'vitest';
import library from '../data/handLibrary.json';
import { ActStep, Hand, SEAT_LETTERS, candidateSeats, choicesAt, decisionPoints, matches, moneyText, priceAt, replayState } from './handReplay';

const HANDS = library as unknown as Hand[];
const dwan = HANDS.find((h) => h.id.includes('dwan-ivey'))!;

describe('the shipped library', () => {
  it('contains many real hands', () => {
    expect(HANDS.length).toBeGreaterThan(100);
  });

  it('every hand is structurally sound', () => {
    for (const h of HANDS) {
      const n = h.players.length;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(h.stacks).toHaveLength(n);
      expect(h.hole).toHaveLength(n);
      expect(h.bb).toBeGreaterThan(0);
      expect(h.steps.length).toBeGreaterThan(0);
      expect(h.source).toMatch(/^https:\/\/github\.com\//); // provenance, always
      expect(h.board.length).toBeLessThanOrEqual(5);
    }
  });

  it('never leaves a player with a negative stack', () => {
    for (const h of HANDS) {
      const end = replayState(h, h.steps.length);
      for (const s of end.stacks) expect(s).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it('conserves chips: what is in the pot came out of stacks', () => {
    for (const h of HANDS.slice(0, 60)) {
      const end = replayState(h, h.steps.length);
      const startTotal = h.stacks.reduce((a, b) => a + b, 0);
      const endTotal = end.stacks.reduce((a, b) => a + b, 0) + end.pot;
      expect(Math.abs(startTotal - endTotal)).toBeLessThan(1);
    }
  });
});

describe('replayState', () => {
  it('starts with only blinds and antes committed', () => {
    const s = replayState(dwan, 0);
    expect(s.board).toEqual([]);
    expect(s.street).toBe('preflop');
    expect(s.pot).toBe(dwan.blinds.reduce((a, b) => a + b, 0) + dwan.antes.reduce((a, b) => a + b, 0));
    expect(s.folded.every((f) => !f)).toBe(true);
  });

  it('grows the pot monotonically as the hand plays', () => {
    let prev = -1;
    for (let k = 0; k <= dwan.steps.length; k++) {
      const s = replayState(dwan, k);
      expect(s.pot).toBeGreaterThanOrEqual(prev);
      prev = s.pot;
    }
  });

  it('sweeps chips off the felt when a new street is dealt', () => {
    const boardStep = dwan.steps.findIndex((s) => s.t === 'board');
    const after = replayState(dwan, boardStep + 1);
    expect(after.bets.every((b) => b === 0)).toBe(true);
    expect(after.board.length).toBe(3); // the flop
    expect(after.pot).toBeGreaterThan(0); // but the chips are still counted
  });

  it('is deterministic and identical for repeated calls', () => {
    expect(replayState(dwan, 7)).toEqual(replayState(dwan, 7));
  });

  it('reaches the recorded final pot, with the uncalled bet handed back', () => {
    const end = replayState(dwan, dwan.steps.length);
    expect(end.effectivePot).toBe(dwan.pot);
    // Ivey shipped more than Dwan could cover, so the raw total is larger.
    expect(end.pot).toBeGreaterThan(end.effectivePot);
  });

  it('returns an uncalled bet in every hand that has one', () => {
    for (const h of HANDS.slice(0, 60)) {
      const end = replayState(h, h.steps.length);
      expect(end.effectivePot).toBe(h.pot);
      expect(end.effectivePot).toBeLessThanOrEqual(end.pot);
    }
  });
});

describe('decisions', () => {
  it('finds every point where a seat has to act', () => {
    const seat = candidateSeats(dwan)[0];
    const points = decisionPoints(dwan, seat);
    expect(points.length).toBeGreaterThan(0);
    for (const i of points) {
      const step = dwan.steps[i];
      expect(step.t).toBe('act');
      if (step.t === 'act') expect(step.p).toBe(seat);
    }
  });

  it('offers fold/call/raise when facing a bet, check/bet when not', () => {
    for (const h of HANDS.slice(0, 40)) {
      for (const seat of candidateSeats(h)) {
        for (const i of decisionPoints(h, seat)) {
          const choices = choicesAt(h, i);
          expect(choices.length).toBeGreaterThanOrEqual(2);
          const kinds = choices.map((c) => c.a);
          if (kinds.includes('fold')) {
            expect(kinds).toContain('call'); // facing a bet
          } else {
            expect(kinds).toContain('check'); // nothing owed
          }
        }
      }
    }
  });

  it('always offers what the player really did', () => {
    for (const h of HANDS) {
      for (const seat of candidateSeats(h)) {
        for (const i of decisionPoints(h, seat)) {
          const did = (h.steps[i] as ActStep).a;
          expect(choicesAt(h, i).some((c) => matches(c.a, did)), `${h.id} step ${i}: ${did}`).toBe(true);
        }
      }
    }
  });

  it('treats bet and raise as the same intent when grading', () => {
    expect(matches('bet', 'raise')).toBe(true);
    expect(matches('raise', 'bet')).toBe(true);
    expect(matches('call', 'fold')).toBe(false);
    expect(matches('check', 'check')).toBe(true);
  });
});

describe('priceAt', () => {
  // Three players, blinds 5/10. Seat A opens to 30 and seat B shoves 500.
  const spot = (stacks: number[], antes = [0, 0, 0]): Hand => ({
    id: 't', event: '', currency: '', players: ['a', 'b', 'c'], stacks, blinds: [0, 5, 10], antes, bb: 10,
    hole: [['As', 'Ks'], null, null], board: [], pot: 0, potBB: 0, source: '', group: 'online',
    steps: [
      { t: 'act', p: 0, a: 'raise', to: 30, street: 'preflop' },
      { t: 'act', p: 1, a: 'raise', to: 500, street: 'preflop' },
      { t: 'act', p: 2, a: 'fold', street: 'preflop' },
      { t: 'act', p: 0, a: 'call', amount: 470, street: 'preflop' },
    ],
  });

  it('is the bet against the whole pot when you can cover it', () => {
    expect(priceAt(spot([1000, 500, 1000]), 3)).toEqual({ cost: 470, win: 540, need: 470 / 1010 });
    expect(priceAt(spot([1000, 501, 1000], [1, 1, 1]), 3)).toMatchObject({ cost: 470, win: 543 }); // antes count
  });

  it('is your stack against what it can match when you are short', () => {
    // 100 behind the 30: you play for 130 of the shove, 130 of your own less the call, and the big blind.
    expect(priceAt(spot([130, 500, 1000]), 3)).toMatchObject({ cost: 100, win: 30 + 130 + 10 });
  });

  it('leaves out Raise when it would do nothing', () => {
    const kinds = (h: Hand, i: number) => choicesAt(h, i).map((c) => c.a);
    expect(kinds(spot([1000, 1000, 1000]), 3)).toEqual(['fold', 'call', 'raise']);
    expect(kinds(spot([1000, 500, 1000]), 3)).toEqual(['fold', 'call']); // the shover is the only one left
    expect(kinds(spot([130, 1000, 1000]), 3)).toEqual(['fold', 'call']); // the call is your whole stack
    expect(choicesAt(spot([130, 1000, 1000]), 3)[1].label).toBe('Call 100');
  });

  it('is nothing when there is no bet, and there is a letter for every seat', () => {
    for (const h of HANDS.slice(0, 200)) {
      expect(h.players.length).toBeLessThanOrEqual(SEAT_LETTERS.length);
      h.steps.forEach((s, i) => {
        if (s.t === 'act' && (s.a === 'check' || s.a === 'bet')) expect(priceAt(h, i)).toBeNull();
      });
    }
  });
});

describe('moneyText', () => {
  it('writes whole amounts plainly and cents in full', () => {
    const usd = { symbol: '$', currency: 'USD' };
    expect(moneyText(usd, 1041)).toBe('$1,041');
    expect(moneyText(usd, 291.2)).toBe('$291.20');
  });
});

describe('candidateSeats', () => {
  it('offers exactly two seats, and only ones whose cards we know', () => {
    for (const h of HANDS.slice(0, 60)) {
      const seats = candidateSeats(h);
      expect(seats).toHaveLength(2);
      expect(new Set(seats).size).toBe(2);
      for (const s of seats) {
        expect(h.hole[s]).toBeTruthy(); // you must be able to see your own hand
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThan(h.players.length);
      }
    }
  });
});
