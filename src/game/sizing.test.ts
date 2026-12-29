import { describe, it, expect } from 'vitest';
import { HoldemHand } from './holdem';
import { callNeeds, defaultSize, foldsNeeded, potFraction, potSizeTo, presets, spotFor } from './sizing';

const deal = (stacks: number[], buttonIndex = 0) =>
  new HoldemHand({
    players: stacks.map((stack, i) => ({ id: `${i}`, name: `P${i}`, isHuman: i === 0, stack })),
    smallBlind: 5, bigBlind: 10, buttonIndex, seed: 7,
  });

describe('bet sizing', () => {
  it('a pot-sized re-raise matches the bet first, then adds the pot', () => {
    // Six-handed: a raise to 27, one call, and it is on you with nothing in.
    const hand = deal([1000, 1000, 1000, 1000, 1000, 1000], 1); // seat 4 opens, 5 calls, 0 acts
    hand.act('raise', 27);
    hand.act('call');
    const s = spotFor(hand);
    expect(hand.toActIndex).toBe(0);
    expect([s.pot, s.currentBet, s.callers]).toEqual([69, 27, 1]);
    expect(potSizeTo(1, s)).toBe(123);
    expect(potFraction(123, s)).toBe(1);
    expect(defaultSize(s)).toBe(108); // 4x with a caller in between
    expect(presets(s)).toEqual([
      { key: '1', label: '2.5×', to: 68 }, { key: '2', label: '3×', to: 81 }, { key: '3', label: '4×', to: 108 },
      { key: '4', label: 'Pot', to: 123 }, { key: '5', label: 'All-in', to: 1000 },
    ]);
  });

  it('opens 2.5 BB, plus one per limper', () => {
    const hand = deal([1000, 1000, 1000, 1000], 0); // seat 3 acts first, then the button (seat 0)
    expect(defaultSize(spotFor(hand))).toBe(25);
    hand.act('call');
    expect(spotFor(hand).callers).toBe(1);
    expect(defaultSize(spotFor(hand))).toBe(35);
    expect(presets(spotFor(hand)).map((p) => p.label)).toEqual(['2.5 BB', '3 BB', '4 BB', 'Pot', 'All-in']);
  });

  it('uses shares of the pot after the flop', () => {
    const hand = deal([1000, 1000], 1);
    hand.act('call');
    hand.act('check');
    const s = spotFor(hand);
    expect([s.pot, s.currentBet, s.callers]).toEqual([20, 0, 0]);
    // A third is under the minimum. The others keep their keys, so 4 is still pot and not all-in.
    expect(presets(s).map((p) => [p.key, p.label, p.to])).toEqual([['2', '½', 10], ['3', '¾', 15], ['4', 'Pot', 20], ['5', 'All-in', 990]]);
    expect(defaultSize(s)).toBe(10);
  });

  it('never shows the same size twice, or a bigger size before a smaller one', () => {
    const hand = deal([1000, 1000, 1000], 0);
    // First in, a pot raise is 35: that is less than 4 BB, so 4 BB goes.
    expect(presets(spotFor(hand)).map((p) => [p.key, p.label, p.to])).toEqual([['1', '2.5 BB', 25], ['2', '3 BB', 30], ['4', 'Pot', 35], ['5', 'All-in', 1000]]);
    hand.act('raise', 20);
    hand.act('fold');
    // A raise to 20 and the big blind to act: a pot raise is 65, so 4x (80) goes.
    expect(presets(spotFor(hand)).map((p) => p.to)).toEqual([50, 60, 65, 1000]);
  });

  it('prices a bluff and a call', () => {
    const base = { preflop: false, pot: 711, currentBet: 0, committed: 0, bigBlind: 10, minRaiseTo: 10, maxRaiseTo: 1232, opponentMax: 2000, callers: 0, callAmount: 0, callWins: 711 };
    expect(foldsNeeded(533, base)).toBeCloseTo(0.428, 3);
    expect(foldsNeeded(1232, { ...base, opponentMax: 100 })).toBeCloseTo(100 / 811, 5); // only 100 can be called
    expect(callNeeds({ ...base, callAmount: 50, callWins: 100 })).toBeCloseTo(1 / 3, 5);
  });

  it('counts only the chips a short stack can win', () => {
    const hand = deal([100, 1000], 1); // heads-up, seat 1 has the button and shoves
    hand.act('raise', 1000);
    const s = spotFor(hand);
    expect([s.callAmount, s.callWins]).toEqual([90, 110]);
    expect(callNeeds(s)).toBeCloseTo(0.45, 5);
  });

  it('only ever offers legal sizes', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const hand = new HoldemHand({
        players: [60, 350, 1000].map((stack, i) => ({ id: `${i}`, name: `P${i}`, isHuman: true, stack })),
        smallBlind: 5, bigBlind: 10, buttonIndex: seed % 3, seed,
      });
      for (let guard = 0; !hand.finished && guard < 60; guard++) {
        const legal = hand.legalActions(), s = spotFor(hand), sizes = presets(s);
        expect(sizes.filter((p) => p.key === '5').map((p) => p.label)).toEqual(['All-in']);
        expect(sizes.filter((p) => p.label === 'Pot').every((p) => p.key === '4')).toBe(true);
        for (let i = 1; i < sizes.length; i++) expect(sizes[i].to).toBeGreaterThan(sizes[i - 1].to);
        for (const p of [...sizes, { to: defaultSize(s) }]) {
          expect(p.to).toBeGreaterThanOrEqual(legal.minRaiseTo);
          expect(p.to).toBeLessThanOrEqual(legal.maxRaiseTo);
        }
        const pick = (seed * 7 + guard * 13) % 5;
        if (legal.canRaise && pick < 2) hand.act('raise', sizes[(seed + guard) % sizes.length].to);
        else if (legal.canCheck) hand.act('check');
        else hand.act(pick === 4 ? 'fold' : 'call');
      }
      expect(hand.finished).toBe(true);
      expect(hand.players.reduce((a, p) => a + p.stack, 0)).toBe(1410);
    }
  });
});
