import { describe, it, expect } from 'vitest';
import { HoldemHand } from './holdem';
import { logUntil, runout } from './runout';

const deal = (stacks: number[]) =>
  new HoldemHand({
    players: stacks.map((stack, i) => ({ id: `${i}`, name: `P${i}`, isHuman: i === 0, stack })),
    smallBlind: 5, bigBlind: 10, buttonIndex: 0, seed: 7,
  });

describe('runout: the board still to be dealt once everyone is all in', () => {
  it('goes flop, turn, river after an all-in before the flop', () => {
    const hand = deal([1000, 1000]);
    hand.act('raise', 1000);
    hand.act('call');
    expect(hand.finished).toBe(true);
    expect(runout(hand)).toEqual([0, 3, 4, 5]);
  });

  it('starts from the street the money went in on', () => {
    const hand = deal([1000, 1000]);
    hand.act('call');
    hand.act('check');
    hand.act('raise', 990);
    hand.act('call');
    expect(runout(hand)).toEqual([3, 4, 5]);
  });

  it('is empty when the hand ended by betting or folding', () => {
    const folded = deal([1000, 1000]);
    folded.act('raise', 1000);
    folded.act('fold');
    expect(runout(folded)).toEqual([]);

    const checkedDown = deal([1000, 1000]);
    checkedDown.act('call');
    while (!checkedDown.finished) checkedDown.act('check');
    expect(runout(checkedDown)).toEqual([]);

    expect(runout(deal([1000, 1000]))).toEqual([]);
  });

  it('keeps the log quiet about cards that are not out yet, and about who won', () => {
    const hand = deal([1000, 1000]);
    hand.act('raise', 1000);
    hand.act('call');
    const streets = (board: number) => logUntil(hand, board).filter((l) => l.kind === 'street').length;
    expect([0, 3, 4, 5].map(streets)).toEqual([0, 1, 2, 3]);
    for (const board of [0, 3, 4, 5]) expect(logUntil(hand, board).some((l) => l.kind === 'result')).toBe(false);
  });
});
