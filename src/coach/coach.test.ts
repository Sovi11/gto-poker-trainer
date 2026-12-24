import { describe, expect, it } from 'vitest';
import { mulberry32, parseCard } from '../engine/cards';
import { ActionEvent, HoldemHand, tablePosition } from '../game/holdem';
import { botById, BOTS } from '../bots/personalities';
import { HandRecord, recordFromHand } from '../lib/handHistory';
import { replayHand } from './replay';
import { coachReport, LEAK_SPOTS, MIN_SPOTS, Spot, spotsForHand, STAT_BY_ID, statLine, wilson } from './leaks';
import { handNotes } from './notes';
import { strengthTier, isTwoPairPlus } from './strength';
import { styleOf } from './styles';
import { villainWeights, weightedEquity } from './villain';

const cards = (s: string) => s.split(' ').map(parseCard);
const hole = (s: string) => cards(s) as [number, number];

/** A hand record built from a compact action script. */
function rec(p: {
  seats: (string | null)[];
  button: number;
  hole: string;
  board?: string;
  actions: Partial<ActionEvent>[];
  id?: string;
}): HandRecord {
  return {
    id: p.id ?? 'h1',
    ts: 0,
    hole: hole(p.hole),
    board: p.board ? cards(p.board) : [],
    bots: p.seats.filter((s): s is string => s !== null),
    net: 0,
    bigBlind: 10,
    invested: 0,
    sawShowdown: false,
    won: false,
    log: [],
    starred: false,
    seats: p.seats,
    heroSeat: p.seats.indexOf(null),
    button: p.button,
    actions: p.actions.map((a) => ({ seat: 0, street: 'preflop', kind: 'check', amount: 0, toCall: 0, pot: 15, stack: 1000, ...a })),
  };
}

describe('tablePosition', () => {
  it('labels a 6-handed table from the button', () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => tablePosition(i, 6, 0))).toEqual(['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO']);
    expect([0, 1].map((i) => tablePosition(i, 2, 1))).toEqual(['BB', 'SB']);
  });
});

describe('strengthTier', () => {
  const board = cards('Kd 8s 3c');
  it('separates overpairs, top, second and bottom pair, and air', () => {
    expect(strengthTier(hole('As Ah'), board)).toBe('strong');
    expect(strengthTier(hole('Ks 2h'), board)).toBe('strong');
    expect(strengthTier(hole('8h 7h'), board)).toBe('medium');
    expect(strengthTier(hole('Th Td'), board)).toBe('medium');
    expect(strengthTier(hole('3h 4h'), board)).toBe('weak');
    expect(strengthTier(hole('Ah Qh'), board)).toBe('air');
  });
  it('does not credit you for the board', () => {
    expect(strengthTier(hole('Ah 2c'), cards('5d 6s 7c 8h 9d'))).toBe('air');
    expect(isTwoPairPlus(hole('7h 2c'), cards('Kd Ks 7c'))).toBe(false); // two pair, but only 7s
    expect(isTwoPairPlus(hole('Kh 2c'), cards('Kd Ks 7c'))).toBe(true); // trips
  });
});

describe('styleOf', () => {
  it('classifies every bundled bot', () => {
    const styles = Object.fromEntries(BOTS.map((b) => [b.id, styleOf(b)]));
    expect(styles).toEqual({ rocky: 'nit', maniac: 'maniac', station: 'station', gto: 'reg', shark: 'reg', fish: 'station' });
  });
});

describe('replay and spots', () => {
  // 3-handed: seat 0 you, seat 1 Rocky (button), seat 2 Max (small blind) -> you are the big blind.
  const seats = [null, 'rocky', 'maniac'];

  it('reads a big blind fold to a button steal', () => {
    const r = rec({
      seats,
      button: 1,
      hole: 'Kh 9c',
      actions: [
        { seat: 1, kind: 'raise', amount: 25 },
        { seat: 2, kind: 'fold', toCall: 20 },
        { seat: 0, kind: 'fold', toCall: 15, pot: 40 },
      ],
    });
    const rp = replayHand(r)!;
    expect(rp.decisions).toHaveLength(1);
    expect(rp.decisions[0]).toMatchObject({ position: 'BB', streetRaises: 1, aggressor: 1, callers: 0 });
    const spots = spotsForHand(r);
    expect(spots.find((s) => s.stat === 'bbFold')).toMatchObject({ hit: true, vs: 'rocky' });
    expect(spots.find((s) => s.stat === 'threeBet')).toMatchObject({ hit: false, vs: 'rocky' });
    // K9o defends vs a button open.
    expect(handNotes(r).some((n) => n.level === 'warn' && n.text.includes('defends the big blind'))).toBe(true);
  });

  it('checks first-in decisions against the opening chart', () => {
    // You on the button folding AA, then opening 72o from the button.
    const fold = rec({ seats, button: 0, hole: 'Ah As', actions: [{ seat: 0, kind: 'fold', toCall: 10 }] });
    expect(spotsForHand(fold).find((s) => s.stat === 'openTight')?.hit).toBe(true);
    expect(handNotes(fold)[0]).toMatchObject({ level: 'warn' });

    const loose = rec({ seats, button: 0, hole: '7h 2c', actions: [{ seat: 0, kind: 'raise', amount: 25, toCall: 10 }] });
    expect(spotsForHand(loose).find((s) => s.stat === 'openLoose')?.hit).toBe(true);

    const limp = rec({ seats, button: 0, hole: 'Ah Kc', actions: [{ seat: 0, kind: 'call', amount: 10, toCall: 10 }] });
    expect(spotsForHand(limp).find((s) => s.stat === 'limp')?.hit).toBe(true);
  });

  it('flags folding a premium to a 3-bet', () => {
    const r = rec({
      seats,
      button: 0,
      hole: 'Kh Kd',
      actions: [
        { seat: 0, kind: 'raise', amount: 25, toCall: 10 },
        { seat: 1, kind: 'raise', amount: 80, toCall: 20 },
        { seat: 2, kind: 'fold', toCall: 70 },
        { seat: 0, kind: 'fold', toCall: 55, pot: 115 },
      ],
    });
    expect(spotsForHand(r).find((s) => s.stat === 'foldTo3bet')).toMatchObject({ hit: true, vs: 'rocky' });
    expect(handNotes(r).some((n) => n.level === 'mistake')).toBe(true);
  });

  it('tracks c-bets and river folds heads-up, credited to the bettor', () => {
    const r = rec({
      seats,
      button: 0,
      hole: 'Ah Kd',
      board: 'Ks 8d 3c 2h 2s',
      actions: [
        { seat: 0, kind: 'raise', amount: 25, toCall: 10 },
        { seat: 1, kind: 'fold', toCall: 20 },
        { seat: 2, kind: 'call', amount: 15, toCall: 15 },
        { seat: 2, street: 'flop', kind: 'check', pot: 50 },
        { seat: 0, street: 'flop', kind: 'raise', amount: 30, pot: 50 },
        { seat: 2, street: 'flop', kind: 'call', amount: 30, toCall: 30, pot: 80 },
        { seat: 2, street: 'turn', kind: 'check', pot: 110 },
        { seat: 0, street: 'turn', kind: 'check', pot: 110 },
        { seat: 2, street: 'river', kind: 'raise', amount: 100, pot: 110 },
        { seat: 0, street: 'river', kind: 'fold', toCall: 100, pot: 210 },
      ],
    });
    const spots = spotsForHand(r);
    expect(spots.find((s) => s.stat === 'cbet')).toMatchObject({ hit: true, vs: 'maniac' });
    expect(spots.find((s) => s.stat === 'foldRiver')).toMatchObject({ hit: true, vs: 'maniac' });
    // Top pair top kicker folded to a maniac's half-pot river bet: the note should object.
    const n = handNotes(r).find((x) => x.text.includes('river'));
    expect(n?.level).toBe('warn');
  });
});

describe('leak lines', () => {
  it('computes a Wilson interval around the rate', () => {
    const [lo, hi] = wilson(5, 10);
    expect(lo).toBeLessThan(0.5);
    expect(hi).toBeGreaterThan(0.5);
    expect(lo + hi).toBeCloseTo(1, 6);
  });

  const spots = (hits: number, n: number): Spot[] =>
    Array.from({ length: n }, (_, i) => ({ stat: 'foldRiver', hit: i < hits, vs: 'maniac', handId: `h${i}`, index: 0 }));

  it('confirms a leak only when the interval clears the band', () => {
    const def = STAT_BY_ID.foldRiver;
    expect(statLine(def, 'maniac', spots(18, 20))).toMatchObject({ status: 'leak', direction: 'high', style: 'maniac' });
    expect(statLine(def, 'maniac', spots(3, MIN_SPOTS)).status).toBe('watch');
    // Even a lopsided small sample is only 'watch' until there are enough spots.
    expect(statLine(def, 'maniac', spots(LEAK_SPOTS - 1, LEAK_SPOTS - 1)).status).toBe('watch');
    expect(statLine(def, 'maniac', spots(2, MIN_SPOTS - 1)).status).toBe('few');
    expect(statLine(def, 'maniac', spots(4, 20)).status).toBe('ok');
    // The same rate is fine against a nit, whose river bets are strong.
    expect(statLine(def, 'rocky', spots(14, 20)).status).toBe('ok');
  });

  it('lists the hands behind a leak', () => {
    const line = statLine(STAT_BY_ID.foldRiver, 'maniac', spots(18, 20));
    expect(line.handIds).toHaveLength(18);
  });
});

describe('villain model', () => {
  it("weights a maniac's bluffs far above a nit's", () => {
    // Heads-up: the bot opens the button and bets the flop. How much of what is left is air?
    const air = (bot: string) => {
      const rec = {
        seats: [null, bot], heroSeat: 0, button: 1, bigBlind: 10, board: cards('Kd 8s 3c'),
        actions: [
          { seat: 1, street: 'preflop', kind: 'raise', amount: 25, toCall: 5, pot: 15, stack: 995 },
          { seat: 0, street: 'preflop', kind: 'call', amount: 15, toCall: 15, pot: 35, stack: 990 },
          { seat: 0, street: 'flop', kind: 'check', amount: 0, toCall: 0, pot: 50, stack: 975 },
          { seat: 1, street: 'flop', kind: 'raise', amount: 35, toCall: 0, pot: 50, stack: 975 },
        ],
      } as unknown as HandRecord;
      const w = villainWeights(rec, 4, 1);
      return w(hole('6h 5h')) / w(hole('Kh Qh'));
    };
    expect(air('maniac')).toBeGreaterThan(5 * air('rocky'));
  });

  it('is exact on the river', () => {
    const board = cards('Kd 8s 3c 2h 7d');
    const range = [hole('Ah Qh'), hole('Kh Qc')];
    // A set of kings beats both combos.
    expect(weightedEquity(hole('Ks Kc'), board, range, () => 1)).toBe(1);
    // Ace-high chops with AQ and loses to KQ.
    expect(weightedEquity(hole('As Qs'), board, range, () => 1)).toBeCloseTo(0.25, 6);
    expect(weightedEquity(hole('As Qs'), board, range, () => 0)).toBeNull();
  });
});

describe('end to end on played hands', () => {
  function play(seed: number, botIds: string[], button: number): HandRecord {
    const h = new HoldemHand({
      players: [
        { id: 'hero', name: 'You', isHuman: true, stack: 1000 },
        ...botIds.map((b) => ({ id: b, name: b, isHuman: false, bot: botById(b), stack: 1000 })),
      ],
      smallBlind: 5,
      bigBlind: 10,
      buttonIndex: button,
      seed,
    });
    const rng = mulberry32(seed);
    for (let guard = 0; !h.finished && guard < 400; guard++) {
      if (!h.isHumanTurn()) {
        h.stepBot();
        continue;
      }
      const l = h.legalActions();
      const r = rng();
      if (l.canCheck) h.act(r < 0.3 && l.canRaise ? 'raise' : 'check', l.minRaiseTo);
      else if (r < 0.4) h.act('fold');
      else if (r < 0.9 || !l.canRaise) h.act('call');
      else h.act('raise', l.minRaiseTo);
    }
    expect(h.finished).toBe(true);
    return { ...recordFromHand(h, [null, ...botIds], 1000), id: `h${seed}`, starred: false };
  }

  it('records every action and builds a report without errors', () => {
    const tables = [['maniac'], ['rocky', 'station'], ['gto', 'shark', 'fish', 'maniac']];
    const hands: HandRecord[] = [];
    for (let s = 1; s <= 90; s++) {
      const bots = tables[s % tables.length];
      hands.push(play(s, bots, s % (bots.length + 1)));
    }
    for (const h of hands) {
      const rp = replayHand(h)!;
      expect(rp.decisions.length).toBe(h.actions!.filter((a) => a.seat === 0).length);
      expect(() => handNotes(h)).not.toThrow();
    }
    const report = coachReport(hands);
    expect(report.analysed).toBe(90);
    expect(Object.keys(report.byBot).length).toBeGreaterThan(3);
    expect(report.table.find((l) => l.def.id === 'openTight')!.n).toBeGreaterThan(10);
  });
});
