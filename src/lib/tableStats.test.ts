import { describe, expect, it } from 'vitest';
import { HoldemHand } from '../game/holdem';
import { BOTS } from '../bots/personalities';
import { HERO } from './curves';
import { HandRecord, recordFromHand } from './handHistory';
import { vpipByPlayer, vpipText } from './tableStats';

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
