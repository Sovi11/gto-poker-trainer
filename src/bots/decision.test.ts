import { describe, expect, it } from 'vitest';
import { Card, mulberry32, parseCard } from '../engine/cards';
import { boardTable, CARD_A, CARD_B, COMBOS } from '../engine/comboTable';
import { ActionEvent, HoldemHand } from '../game/holdem';
import { decide, DecisionContext } from './decision';
import { BOTS, botById } from './personalities';
import { readRanges, TableView } from './reads';

const cards = (s: string): Card[] => s.split(' ').map(parseCard);
const hole = (s: string) => cards(s) as [Card, Card];
const SEATS = [null, 'station', 'rocky', 'maniac', 'shark', 'fish'];

type Row = [seat: number, street: ActionEvent['street'], kind: ActionEvent['kind'], amount: number, toCall: number, pot: number, stack: number];
const events = (rows: Row[]): ActionEvent[] => rows.map(([seat, street, kind, amount, toCall, pot, stack]) => ({ seat, street, kind, amount, toCall, pot, stack }));
const view = (button: number, actions: ActionEvent[], committed: number[], stacks: number[]): TableView => ({
  button, bigBlind: 10, actions,
  seats: SEATS.map((id, i) => ({ habits: id ? botById(id) : null, stack: stacks[i], committed: committed[i], folded: actions.some((a) => a.seat === i && a.kind === 'fold') })),
});

/** How often a bot takes each action in one spot. */
function often(ctx: DecisionContext, id: string, n = 60): Record<string, number> {
  const rng = mulberry32(5);
  const out: Record<string, number> = { fold: 0, check: 0, call: 0, raise: 0, bet: 0 };
  for (let i = 0; i < n; i++) out[decide(ctx, botById(id), rng).type] += 1 / n;
  return out;
}

// Two hands from a real session that the old bots played like no human would.
const PAIRED = events([
  [2, 'preflop', 'fold', 0, 10, 15, 891], [3, 'preflop', 'raise', 24, 10, 15, 1458], [4, 'preflop', 'call', 24, 24, 39, 6258], [5, 'preflop', 'call', 24, 24, 63, 18087],
  [0, 'preflop', 'call', 19, 19, 87, 9230], [1, 'preflop', 'fold', 0, 14, 106, 1041],
  [0, 'flop', 'check', 0, 0, 106, 9211], [3, 'flop', 'raise', 100, 0, 106, 1434], [4, 'flop', 'call', 100, 100, 206, 6234], [5, 'flop', 'call', 100, 100, 306, 18063], [0, 'flop', 'call', 100, 100, 406, 9211],
  [0, 'turn', 'check', 0, 0, 506, 9111], [3, 'turn', 'check', 0, 0, 506, 1334], [4, 'turn', 'check', 0, 0, 506, 6134], [5, 'turn', 'check', 0, 0, 506, 17963],
  [0, 'river', 'check', 0, 0, 506, 9111], [3, 'river', 'check', 0, 0, 506, 1334], [4, 'river', 'raise', 407, 0, 506, 6134], [5, 'river', 'call', 407, 407, 913, 17963],
  [0, 'river', 'call', 407, 407, 1320, 9111], [3, 'river', 'raise', 1334, 407, 1727, 1334],
]);
const RIVER_RAISE = events([
  [2, 'preflop', 'fold', 0, 10, 15, 900], [3, 'preflop', 'fold', 0, 10, 15, 1000], [4, 'preflop', 'raise', 23, 10, 15, 6000], [5, 'preflop', 'fold', 0, 23, 38, 18000], [0, 'preflop', 'call', 18, 18, 38, 5000], [1, 'preflop', 'fold', 0, 13, 56, 1000],
  [0, 'flop', 'check', 0, 0, 56, 4982], [4, 'flop', 'raise', 43, 0, 56, 5977], [0, 'flop', 'call', 43, 43, 99, 4982],
  [0, 'turn', 'check', 0, 0, 142, 4939], [4, 'turn', 'raise', 95, 0, 142, 5934], [0, 'turn', 'call', 95, 95, 237, 4939],
  [0, 'river', 'check', 0, 0, 332, 4844], [4, 'river', 'raise', 243, 0, 332, 5839], [0, 'river', 'raise', 729, 243, 575, 4844],
]);

describe('bots read bets and raises like people', () => {
  it('a flush only calls an all-in on a double-paired board', () => {
    const ctx: DecisionContext = {
      hole: hole('Ks Ts'), board: cards('3s 5h 4d 5s 4s'), pot: 3061, toCall: 927, stack: 5727, minRaise: 2261, bigBlind: 10, canRaise: true, seat: 4,
      view: view(5, PAIRED, [407, 0, 0, 1334, 407, 407], [8704, 1041, 891, 0, 5727, 17556]),
    };
    const p = often(ctx, 'shark');
    expect(p.raise).toBe(0);
    expect(p.call).toBeGreaterThan(0.9);
  });

  it('second pair mostly folds to a big river raise, however good it looked', () => {
    const ctx: DecisionContext = {
      hole: hole('9d Jc'), board: cards('6c Kc Jh Kh 2s'), pot: 1304, toCall: 486, stack: 5596, minRaise: 1215, bigBlind: 10, canRaise: true, seat: 4,
      view: view(5, RIVER_RAISE, [729, 0, 0, 0, 243, 0], [4115, 1000, 900, 1000, 5596, 18000]),
    };
    expect(often(ctx, 'shark').fold).toBeGreaterThan(0.6);
  });

  it('takes a bet as strength and a raise as more', () => {
    const board = cards('6c Kc Jh Kh 2s');
    const t = boardTable(board);
    const mean = (upto: number, seat: number) => {
      const r = readRanges(view(5, RIVER_RAISE.slice(0, upto), Array(6).fill(0), Array(6).fill(1000)), board)[seat];
      let s = 0, w = 0;
      for (let i = 0; i < COMBOS; i++) if (t.strength[i] >= 0) { s += r[i] * t.strength[i]; w += r[i]; }
      return s / w;
    };
    expect(mean(15, 0)).toBeGreaterThan(mean(13, 0) + 0.08); // you raised the river
    expect(mean(14, 4)).toBeGreaterThan(mean(13, 4) + 0.03); // Sharon bet it, after betting twice already
  });

  it('never uses cards it cannot see', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const play = (swap: boolean) => {
        const hand = new HoldemHand({ players: BOTS.map((b) => ({ id: b.id, name: b.name, isHuman: false, bot: b, stack: 1000 })), buttonIndex: seed % 6, smallBlind: 5, bigBlind: 10, seed });
        const [me, ...rest] = [hand.toActIndex, ...[0, 1, 2, 3, 4, 5].filter((i) => i !== hand.toActIndex)];
        if (swap) [hand.players[rest[0]].hole, hand.players[rest[1]].hole] = [hand.players[rest[1]].hole, hand.players[rest[0]].hole];
        return [me, hand.stepBot()];
      };
      expect(play(true)).toEqual(play(false));
    }
  });
});

it('nobody ever folds aces before the flop', () => {
  for (const bot of BOTS) {
    for (const raised of [false, true]) {
      for (let k = 0; k <= 50; k++) {
        const ctx: DecisionContext = { hole: hole('Ah As'), board: [], pot: raised ? 45 : 15, toCall: raised ? 30 : 10, stack: 1000, minRaise: raised ? 50 : 20, bigBlind: 10, position: 'CO', facingRaise: raised, canRaise: true };
        expect(decide(ctx, bot, () => k / 50.001).type).not.toBe('fold');
      }
    }
  }
});

describe('the table plays like people', () => {
  const stats = Object.fromEntries(BOTS.map((b) => [b.id, { hands: 0, vpip: 0, flops: 0, shown: 0, net: 0 }]));
  let slowest = 0;
  for (let h = 0; h < 240; h++) {
    const hand = new HoldemHand({ players: BOTS.map((b) => ({ id: b.id, name: b.name, isHuman: false, bot: b, stack: 1000 })), buttonIndex: h % 6, smallBlind: 5, bigBlind: 10, seed: 9000 + h });
    for (let g = 0; !hand.finished && g < 300; g++) {
      const t = performance.now();
      hand.stepBot();
      slowest = Math.max(slowest, performance.now() - t);
    }
    hand.players.forEach((p, i) => {
      const s = stats[p.id];
      const pre = hand.actions.filter((a) => a.seat === i && a.street === 'preflop');
      s.hands++;
      s.net += p.stack - 1000;
      if (pre.some((a) => a.kind === 'call' || a.kind === 'raise')) s.vpip++;
      if (hand.board.length >= 3 && !pre.some((a) => a.kind === 'fold')) {
        s.flops++;
        if (!p.folded && hand.players.filter((q) => !q.folded).length > 1) s.shown++;
      }
    });
  }
  const all = Object.values(stats);

  it('finishes every hand with no chips made or lost', () => {
    expect(all.reduce((x, s) => x + s.net, 0)).toBe(0);
    expect(slowest).toBeLessThan(1500);
  });

  it('gives each player a human VPIP, in the right order', () => {
    const v = (id: string) => stats[id].vpip / stats[id].hands;
    expect(v('rocky')).toBeLessThan(0.18);
    expect(v('shark')).toBeGreaterThan(v('rocky'));
    for (const loose of ['maniac', 'station', 'fish']) expect(v(loose)).toBeGreaterThan(v('shark') + 0.08);
  });

  it('goes to showdown about as often as people do, not every time', () => {
    const wtsd = all.reduce((x, s) => x + s.shown, 0) / all.reduce((x, s) => x + s.flops, 0);
    expect(wtsd).toBeGreaterThan(0.25);
    expect(wtsd).toBeLessThan(0.52);
  });
});

it('covers every hand once', () => {
  expect(new Set(Array.from({ length: COMBOS }, (_, i) => CARD_A[i] * 52 + CARD_B[i])).size).toBe(1326);
});
