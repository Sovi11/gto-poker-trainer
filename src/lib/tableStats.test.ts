import { describe, expect, it } from 'vitest';
import { HoldemHand } from '../game/holdem';
import { BOTS } from '../bots/personalities';
import { HERO } from './curves';
import { HandRecord, recordFromHand } from './handHistory';
import { heroHabits, vpipByPlayer, vpipText } from './tableStats';

const bots = BOTS.slice(0, 3);
const [button, sb, bb] = bots.map((b) => b.id); // you act first, then the button and the blinds

/** Four players, you under the gun. `moves` are the actions in order; the rest check or fold. */
function play(moves: ('fold' | 'check' | 'call' | 'raise')[]): HandRecord {
  const hand = new HoldemHand({
    players: [
      { id: 'hero', name: 'You', isHuman: true, stack: 1000 },
      ...bots.map((bot) => ({ id: bot.id, name: bot.name, isHuman: false, bot, stack: 1000 })),
    ],
    smallBlind: 5, bigBlind: 10, buttonIndex: 1, seed: 3,
  });
  const todo = [...moves];
  while (!hand.finished) {
    const l = hand.legalActions();
    const kind = todo.shift() ?? (l.canCheck ? 'check' : 'fold');
    hand.act(kind, kind === 'raise' ? l.minRaiseTo : undefined);
  }
  return { ...recordFromHand(hand, [null, ...bots.map((b) => b.id)], 1000), id: 'x', starred: false };
}

describe('VPIP', () => {
  it('counts calls and raises, not blinds, checks or folds', () => {
    // You limp, the button folds, the small blind completes, the big blind checks.
    expect(vpipByPlayer([play(['call', 'fold', 'call', 'check'])])).toEqual({
      [HERO]: { played: 1, hands: 1 },
      [button]: { played: 0, hands: 1 },
      [sb]: { played: 1, hands: 1 },
      [bb]: { played: 0, hands: 1 },
    });
  });

  it('counts a hand once, even after a raise, a re-raise and a fold', () => {
    const v = vpipByPlayer([play(['raise', 'raise', 'fold', 'fold', 'fold'])]);
    expect(v[HERO]).toEqual({ played: 1, hands: 1 });
    expect(v[button]).toEqual({ played: 1, hands: 1 });
    expect(v[bb]).toEqual({ played: 0, hands: 1 });
  });

  it('ignores calls after the flop', () => {
    // Limped pot; the big blind checks, then calls a bet on the flop.
    const v = vpipByPlayer([play(['call', 'fold', 'fold', 'check', 'check', 'raise', 'call'])]);
    expect(v[bb]).toEqual({ played: 0, hands: 1 });
  });

  it('leaves out a hand folded round to the big blind, for the big blind only', () => {
    const v = vpipByPlayer([play(['fold', 'fold', 'fold'])]);
    expect(v[bb]).toBeUndefined();
    expect(v[sb]).toEqual({ played: 0, hands: 1 });
  });

  it('adds up over hands, skips old records without actions, and reads as a percentage', () => {
    const old = { ...play(['fold']), actions: undefined };
    const v = vpipByPlayer([play(['call']), play(['fold']), play(['raise']), old]);
    expect(v[HERO]).toEqual({ played: 2, hands: 3 });
    expect(vpipText(v[HERO])).toBe('67%');
    expect(vpipText(undefined)).toBe('–');
    expect(vpipByPlayer([])).toEqual({});
  });
});

describe('heroHabits', () => {
  const hand = (acts: [string, string, number][]): HandRecord =>
    ({ seats: [null, 'rocky'], heroSeat: 0, actions: acts.map(([street, kind, toCall]) => ({ seat: 0, street, kind, toCall, amount: 0, pot: 50, stack: 900 })) }) as unknown as HandRecord;
  const many = (h: HandRecord, n = 60) => Array.from({ length: n }, () => h);

  it('starts you as an average player', () => {
    const h = heroHabits([]);
    expect(h.tightness).toBeCloseTo(0.5, 1);
    expect(h.aggression).toBeCloseTo(0.5, 1);
    expect(h.bluffFreq).toBeCloseTo(0.22, 2);
    expect(h.station).toBeCloseTo(0.45, 1);
  });

  it('notices a player who bets everything, one who never folds, and one who only waits', () => {
    const bully = heroHabits(many(hand([['preflop', 'raise', 10], ['flop', 'raise', 0], ['turn', 'raise', 0]])));
    expect(bully.bluffFreq).toBeGreaterThan(0.5);
    expect(bully.tightness).toBeLessThan(0.2);
    const caller = heroHabits(many(hand([['preflop', 'call', 10], ['flop', 'call', 30], ['turn', 'call', 60]])));
    expect(caller.station).toBeGreaterThan(0.8);
    expect(heroHabits(many(hand([['preflop', 'fold', 10]]))).tightness).toBeGreaterThan(0.75);
  });
});
