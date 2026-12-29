import { describe, it, expect } from 'vitest';
import { HoldemHand, HandConfig, joinNames } from './holdem';
import { BOTS } from '../bots/personalities';
import { parseCard } from '../engine/cards';

function playOut(hand: HoldemHand): void {
  let guard = 0;
  while (!hand.finished && guard++ < 2000) {
    const acted = hand.stepBot();
    if (!acted) break; // human turn or hand over
  }
}

const totalChips = (hand: HoldemHand) => hand.players.reduce((s, p) => s + p.stack, 0) + hand.pot;

describe('full-hand integrity', () => {
  it('conserves chips across a fully auto-played hand', () => {
    const stacks = [1000, 1000, 1000];
    const cfg: HandConfig = {
      players: [
        { id: 'a', name: 'A', isHuman: false, bot: BOTS[0], stack: stacks[0] },
        { id: 'b', name: 'B', isHuman: false, bot: BOTS[1], stack: stacks[1] },
        { id: 'c', name: 'C', isHuman: false, bot: BOTS[2], stack: stacks[2] },
      ],
      smallBlind: 5,
      bigBlind: 10,
      buttonIndex: 0,
      seed: 12345,
    };
    const hand = new HoldemHand(cfg);
    const start = totalChips(hand);
    playOut(hand);
    expect(hand.finished).toBe(true);
    expect(hand.pot).toBe(0);
    expect(hand.players.every((p) => p.stack >= 0)).toBe(true);
    expect(hand.players.reduce((s, p) => s + p.stack, 0)).toBe(start);
  });

  it('conserves chips with uneven stacks (side pots) over many seeds', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const cfg: HandConfig = {
        players: [
          { id: 'a', name: 'A', isHuman: false, bot: BOTS[1], stack: 350 },
          { id: 'b', name: 'B', isHuman: false, bot: BOTS[3], stack: 120 },
          { id: 'c', name: 'C', isHuman: false, bot: BOTS[4], stack: 1000 },
          { id: 'd', name: 'D', isHuman: false, bot: BOTS[5], stack: 60 },
        ],
        smallBlind: 5,
        bigBlind: 10,
        buttonIndex: seed % 4,
        seed,
      };
      const hand = new HoldemHand(cfg);
      const start = totalChips(hand);
      playOut(hand);
      expect(hand.finished).toBe(true);
      expect(hand.players.reduce((s, p) => s + p.stack, 0)).toBe(start);
      expect(hand.winners.length).toBeGreaterThan(0);
    }
  });
});

describe('incomplete all-in does not reopen the betting', () => {
  // 3-handed, button=0 -> SB=1, BB=2. A short BB shoves all-in for less than a
  // full raise after a raise and a call; the original raiser must NOT be able
  // to re-raise.
  function setup() {
    const cfg: HandConfig = {
      players: [
        { id: 'p0', name: 'P0', isHuman: true, stack: 1000 },
        { id: 'p1', name: 'P1', isHuman: true, stack: 1000 },
        { id: 'p2', name: 'P2', isHuman: true, stack: 40 }, // BB, short
      ],
      smallBlind: 5,
      bigBlind: 10,
      buttonIndex: 0,
      seed: 1,
    };
    return new HoldemHand(cfg);
  }

  it('closes raising rights for players who already acted', () => {
    const hand = setup();
    expect(hand.toActIndex).toBe(0); // button acts first preflop, 3-handed

    hand.act('raise', 30); // P0 opens to 30 (full raise; minRaise becomes 20)
    expect(hand.currentBet).toBe(30);
    expect(hand.minRaise).toBe(20);

    hand.act('call'); // P1 calls 30
    expect(hand.toActIndex).toBe(2);

    hand.act('raise', 40); // P2 jams all-in to 40: increment 10 < min raise 20
    expect(hand.players[2].allIn).toBe(true);
    expect(hand.currentBet).toBe(40);
    expect(hand.minRaise).toBe(20); // unchanged — the short jam is not a full raise

    // Action returns to P0, who faces only the extra 10. The betting is NOT
    // reopened: P0 may call or fold but may not re-raise.
    expect(hand.toActIndex).toBe(0);
    expect(hand.players[0].mayRaise).toBe(false);
    expect(hand.legalActions().canRaise).toBe(false);
    expect(hand.legalActions().canCall).toBe(true);
  });

  it('a full-sized all-in raise does reopen the betting', () => {
    const cfg: HandConfig = {
      players: [
        { id: 'p0', name: 'P0', isHuman: true, stack: 1000 },
        { id: 'p1', name: 'P1', isHuman: true, stack: 1000 },
        { id: 'p2', name: 'P2', isHuman: true, stack: 1000 },
      ],
      smallBlind: 5,
      bigBlind: 10,
      buttonIndex: 0,
      seed: 1,
    };
    const hand = new HoldemHand(cfg);
    hand.act('raise', 30); // P0 to 30
    hand.act('call'); // P1 calls
    hand.act('raise', 90); // P2 to 90: increment 60 >= min raise -> full raise
    expect(hand.toActIndex).toBe(0);
    expect(hand.players[0].mayRaise).toBe(true);
    expect(hand.legalActions().canRaise).toBe(true);
  });
});

describe('raising when nobody can answer', () => {
  const seat = (stack: number, i: number) => ({ id: `p${i}`, name: `P${i}`, isHuman: true, stack });

  it('is not offered once every opponent is all in: call or fold is all that is left', () => {
    const hand = new HoldemHand({ players: [100, 1000].map(seat), smallBlind: 5, bigBlind: 10, buttonIndex: 0, seed: 1 });
    hand.act('raise', 100); // all in
    const legal = hand.legalActions();
    expect([legal.canFold, legal.canCall, legal.canRaise]).toEqual([true, true, false]);
  });

  it('is still offered while someone else has chips behind', () => {
    const hand = new HoldemHand({ players: [100, 1000, 1000].map(seat), smallBlind: 5, bigBlind: 10, buttonIndex: 0, seed: 1 });
    hand.act('raise', 100);
    expect(hand.legalActions().canRaise).toBe(true); // the big blind can still call more
    hand.act('fold');
    expect(hand.legalActions().canRaise).toBe(false);
  });
});

describe('who wins which pot', () => {
  // Deal the given hole cards and board, put everyone all-in for `stacks`, and settle.
  const settle = (stacks: number[], holes: string[], board: string, foldedSeats: number[] = []) => {
    const hand = new HoldemHand({
      players: stacks.map((stack, i) => ({ id: `${i}`, name: i === 0 ? 'You' : `P${i}`, isHuman: i === 0, stack })),
      smallBlind: 5,
      bigBlind: 10,
      buttonIndex: 0,
      seed: 1,
    });
    const cards = (t: string) => t.match(/../g)!.map(parseCard);
    hand.players.forEach((p, i) => {
      p.hole = cards(holes[i]) as [number, number];
      p.totalCommitted = stacks[i];
      p.stack = 0;
      p.folded = foldedSeats.includes(i);
    });
    hand.board = cards(board);
    hand.pot = stacks.reduce((a, b) => a + b, 0);
    (hand as unknown as { finishHand(): void }).finishHand();
    expect(hand.players.reduce((a, p) => a + p.stack, 0)).toBe(stacks.reduce((a, b) => a + b, 0));
    return hand;
  };

  it('does not call a loser a winner for getting an uncalled bet back', () => {
    const hand = settle([1000, 400], ['2c7d', 'AsAh'], 'KdQh9s4c3d');
    expect(hand.winners).toEqual([1]);
    expect(hand.results).toHaveLength(1);
    expect(hand.results[0]).toMatchObject({ label: 'Pot', amount: 800, winners: [1], hand: 'a pair of aces, king kicker' });
    expect(hand.players[0].stack).toBe(600);
  });

  it('shows one pot when folded chips are the only difference', () => {
    const hand = settle([300, 300, 10, 60], ['AsAh', 'KsKh', '2c3c', '4c5c'], 'Qd9h7s4d2h', [2, 3]);
    expect(hand.results).toHaveLength(1);
    expect(hand.results[0]).toMatchObject({ label: 'Pot', amount: 670, winners: [0] });
    expect(hand.log.filter((l) => l.kind === 'result')).toHaveLength(1);
  });

  it('keeps main and side pots apart when different players win them', () => {
    const hand = settle([100, 500, 500], ['AsAh', 'KsKh', 'QsQh'], 'Jd9h7s4d2h');
    expect(hand.results.map((r) => [r.label, r.amount, r.winners])).toEqual([
      ['Main pot', 300, [0]],
      ['Side pot', 800, [1]],
    ]);
  });

  it('splits a tied pot and pays every chip', () => {
    const hand = settle([105, 105, 5], ['AsKh', 'AdKc', '2c3c'], 'QdJh9s4c3d', [2]);
    expect(hand.results[0]).toMatchObject({ amount: 215, winners: [0, 1], shares: [108, 107] });
    expect(hand.log[hand.log.length - 1].text).toBe('You and P1 split 215 with ace high.');
  });

  it('calls it a raise when the big blind bumps it after a call', () => {
    const hand = new HoldemHand({
      players: [{ id: 'a', name: 'You', isHuman: true, stack: 1000 }, { id: 'b', name: 'B', isHuman: false, stack: 1000 }],
      smallBlind: 5, bigBlind: 10, buttonIndex: 0, seed: 3,
    });
    hand.act('call');
    hand.act('raise', 40);
    expect(hand.log[hand.log.length - 1].text).toBe('B raises to 40.');
    hand.act('call');
    hand.act('raise', 50);
    expect(hand.log[hand.log.length - 1].text).toBe('B bets 50.');
  });

  it('names three winners properly', () => {
    expect(joinNames(['You', 'A', 'B'])).toBe('You, A and B');
    expect(joinNames(['You', 'A'])).toBe('You and A');
    expect(joinNames(['You'])).toBe('You');
  });

  it('gives the blind back when everyone folds', () => {
    const hand = new HoldemHand({
      players: [0, 1, 2].map((i) => ({ id: `${i}`, name: `P${i}`, isHuman: false, stack: 1000 })),
      smallBlind: 5, bigBlind: 10, buttonIndex: 0, seed: 3,
    });
    hand.act('fold');
    hand.act('fold');
    expect(hand.results).toEqual([{ label: 'Pot', amount: 10, winners: [2], shares: [10], hand: null }]);
    expect(hand.players[2].stack).toBe(1005);
  });
});
