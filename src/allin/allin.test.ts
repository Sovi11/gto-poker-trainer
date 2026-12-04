import { describe, expect, it } from 'vitest';
import { mulberry32, parseCard } from '../engine/cards';
import { HoldemHand } from '../game/holdem';
import { ArenaBot, legalize, legalizeOriginal } from './bot';
import { preflopModel } from './preflop-model';
import packed from './models/preflop.json';
import { Action, BotAction, GameState } from './protocol';
import { AllinOpponent } from './opponent';
import { createAllinBot, deliver } from './seat';
import { HandFeed, isLegal, matchStart, toEngineAction } from './table';
import { ALLIN_VERSIONS, AllinId } from './versions';

const cards = (s: string) => s.split(' ').map(parseCard);
const SB = 5, BB = 10, START = 1000;

type Seat = { kind: 'bot'; bot: ArenaBot } | { kind: 'random' };
interface Tally { hands: number; decisions: number; illegal: string[]; methods: Record<string, number>; ms: number[] }

function randomAction(s: GameState, rng: () => number): BotAction {
  const kind = s.validActions[Math.floor(rng() * s.validActions.length)];
  if (kind !== 'raise') return { action: kind as BotAction['action'] };
  // Favour shoves so short stacks and facing-jam spots come up often.
  const to = rng() < 0.3 ? s.maxRaise : Math.round(s.minRaise + rng() * (s.maxRaise - s.minRaise));
  return Action.raiseTo(to);
}

/** A Play-table session: 5/10 blinds, rebuy below a big blind, button alternates. */
function session(seats: [Seat, Seat], hands: number, seed: number, stacks: [number, number], tally: Tally): void {
  const rng = mulberry32(seed);
  const bots = seats.flatMap((s, i) => (s.kind === 'bot' ? [{ seat: i, bot: s.bot }] : []));
  for (const { seat, bot } of bots) deliver(bot, matchStart(seat, BB));
  const st = [...stacks];
  for (let n = 1; n <= hands; n++) {
    for (let i = 0; i < 2; i++) if (st[i] < BB) st[i] = START;
    const before = st[0] + st[1];
    const hand = new HoldemHand({
      players: [0, 1].map((i) => ({ id: String(i), name: `P${i}`, isHuman: true, stack: st[i] })),
      smallBlind: SB, bigBlind: BB, buttonIndex: (seed + n) % 2, seed: (seed * 7919 + n) >>> 0,
    });
    const feed = new HandFeed(hand, n, [...st]);
    const send = (events: ReturnType<HandFeed['act']>) => {
      for (const e of events) for (const { bot } of bots) deliver(bot, e);
    };
    send([feed.roundStart()]);
    let guard = 0;
    while (!hand.finished) {
      if (++guard > 200) throw new Error(`hand ${n} of session ${seed} did not terminate`);
      const seat = hand.toActIndex, s = feed.state(), who = seats[seat];
      let a: BotAction;
      if (who.kind === 'bot') {
        a = who.bot.decide(s);
        tally.decisions++;
        const d = who.bot.lastDecision!;
        tally.ms.push(d.ms);
        tally.methods[d.method] = (tally.methods[d.method] ?? 0) + 1;
        if (!isLegal(s, a)) tally.illegal.push(`${JSON.stringify(a)} valid=${s.validActions} min=${s.minRaise} max=${s.maxRaise}`);
      } else a = randomAction(s, rng);
      const e = toEngineAction(s, a);
      send(feed.act(e.kind, e.amount));
    }
    expect(hand.pot).toBe(0);
    hand.players.forEach((p, i) => (st[i] = p.stack));
    expect(st.every((x) => x >= 0)).toBe(true);
    expect(st[0] + st[1]).toBe(before); // chips conserved
    tally.hands++;
  }
}

const newTally = (): Tally => ({ hands: 0, decisions: 0, illegal: [], methods: {}, ms: [] });
// Fewer Monte Carlo samples keep the suite fast; decision logic is unchanged.
const bot = (id: AllinId, seed: number) => createAllinBot(id, mulberry32(seed), 240);

describe('ALLIN at the Play table', () => {
  const pairs: [AllinId, AllinId][] = [
    ['allin-v2', 'allin-hybrid'],
    ['allin-v2', 'allin-original'],
    ['allin-hybrid', 'allin-original'],
  ];
  for (const [a, b] of pairs) {
    it(`${a} vs ${b}: 120 hands, every action legal, chips conserved`, () => {
      const tally = newTally();
      // Deep, then lopsided stacks so the short-stack model and jams get exercised.
      session([{ kind: 'bot', bot: bot(a, 11) }, { kind: 'bot', bot: bot(b, 12) }], 60, 101, [START, START], tally);
      session([{ kind: 'bot', bot: bot(a, 13) }, { kind: 'bot', bot: bot(b, 14) }], 60, 202, [180, 1820], tally);
      expect(tally.illegal).toEqual([]);
      expect(tally.hands).toBe(120);
      expect(tally.decisions).toBeGreaterThan(240);
      expect(tally.methods['river-cfr'] ?? 0).toBeGreaterThan(0);
    }, 120_000);
  }

  for (const v of ALLIN_VERSIONS) {
    it(`${v.id} vs random legal play: 120 hands per seat, every action legal, chips conserved`, () => {
      const tally = newTally();
      session([{ kind: 'bot', bot: bot(v.id, 21) }, { kind: 'random' }], 60, 303, [START, START], tally);
      session([{ kind: 'random' }, { kind: 'bot', bot: bot(v.id, 22) }], 60, 404, [400, 1600], tally);
      expect(tally.illegal).toEqual([]);
      expect(tally.hands).toBe(120);
      expect(tally.decisions).toBeGreaterThan(120);
    }, 120_000);
  }

  it('reports the bot its own seat from match start, so it attributes your actions to you', () => {
    const b = createAllinBot('allin-v2', mulberry32(5));
    deliver(b, matchStart(1, BB));
    const hand = new HoldemHand({
      players: [0, 1].map((i) => ({ id: String(i), name: `P${i}`, isHuman: i === 0, stack: START })),
      smallBlind: SB, bigBlind: BB, buttonIndex: 0, seed: 9,
    });
    const feed = new HandFeed(hand, 1, [START, START]);
    deliver(b, feed.roundStart());
    for (const e of feed.act('raise', 40)) deliver(b, e); // you open from the button
    const s = feed.state();
    expect(s.yourSeat).toBe(1);
    expect(s.toCall).toBe(30);
    expect(isLegal(s, b.decide(s))).toBe(true);
    // Your raise narrowed the opponent range, not the bot's own.
    expect(Math.min(...b.opponent.weights)).toBeLessThan(1);
    expect(Math.min(...b.own.weights)).toBe(1);
  });
});

describe('AllinOpponent (what PlayView holds)', () => {
  it('queues events until the strategy chunk loads, then plays a full hand legally', async () => {
    const opp = new AllinOpponent('allin-v2', 1, BB, mulberry32(4));
    const rng = mulberry32(8);
    for (let n = 1; n <= 6; n++) {
      const hand = new HoldemHand({
        players: [0, 1].map((i) => ({ id: String(i), name: `P${i}`, isHuman: i === 0, stack: START })),
        smallBlind: SB, bigBlind: BB, buttonIndex: n % 2, seed: 300 + n,
      });
      const feed = new HandFeed(hand, n, [START, START]);
      opp.send(feed.roundStart()); // before the first decide, this is queued
      while (!hand.finished) {
        const s = feed.state();
        let a: BotAction;
        if (hand.toActIndex === 1) {
          const d = await opp.decide(s);
          expect(isLegal(s, d.action)).toBe(true);
          expect(d.ms).toBeGreaterThanOrEqual(0);
          a = d.action;
        } else a = randomAction(s, rng);
        const e = toEngineAction(s, a);
        for (const ev of feed.act(e.kind, e.amount)) opp.send(ev);
      }
      expect(hand.players[0].stack + hand.players[1].stack).toBe(2 * START);
    }
  });
});

describe('version switches match the tags', () => {
  const river = (hole: string, board: string): GameState => ({
    handNumber: 1, phase: 'river', holeCards: cards(hole), board: cards(board), pot: 1500, toCall: 500,
    yourStack: 500, opponentStacks: [0], yourSeat: 0, dealerSeat: 0, minRaise: 0, maxRaise: 0,
    validActions: ['fold', 'call'], actionHistory: [{ seat: 1, action: 'post_big_blind', amount: 100 }],
  });

  // From allin-v2:src/arena/river-safety.test.ts. rng=0 lands on the solver's
  // residual fold mass; only v2's guard turns it into a call.
  for (const [name, hole, board] of [
    ['exclusive nuts', 'Ah Kh', 'Qh Jh Th 2s 3d'],
    ['nut flush with a blocking ace', 'Ah 2c', 'Kh Qh 7h 4h 3c'],
    ['board-only guaranteed chop', '2c 3d', 'Ah Kh Qh Jh Th'],
  ] as const) {
    it(`river safety on ${name}: only v2 calls`, () => {
      for (const v of ALLIN_VERSIONS) {
        const b = createAllinBot(v.id, () => 0);
        expect(b.decide(river(hole, board)).action).toBe(v.id === 'allin-v2' ? 'call' : 'fold');
      }
      const guarded = createAllinBot('allin-v2', () => 0);
      guarded.decide(river(hole, board));
      expect(guarded.lastDecision?.method).toBe('river-safety');
    });
  }

  it('v2 still folds a beatable river hand', () => {
    const b = createAllinBot('allin-v2', () => 0);
    expect(b.decide(river('Qh Jd', 'Kh Kd Kc Ks 2d')).action).toBe('fold');
    expect(b.lastDecision?.method).toBe('river-cfr');
  });

  it('only hybrid and v2 use the trained preflop model, and only at 30 BB or less', () => {
    const pre = (stack: number): GameState => ({
      handNumber: 1, phase: 'preflop', holeCards: cards('Ks 9d'), board: [], pot: 15, toCall: 5,
      yourStack: stack - 5, opponentStacks: [stack - 10], yourSeat: 0, dealerSeat: 0, minRaise: 20, maxRaise: stack,
      validActions: ['fold', 'call', 'raise'],
      actionHistory: [{ seat: 0, action: 'post_small_blind', amount: 5 }, { seat: 1, action: 'post_big_blind', amount: 10 }],
    });
    for (const v of ALLIN_VERSIONS) {
      const b = createAllinBot(v.id, mulberry32(3));
      b.decide(pre(1000));
      expect(b.lastDecision?.method).toBe('preflop');
      b.decide({ ...pre(250), handNumber: 2 });
      expect(b.lastDecision?.method).toBe(v.id === 'allin-original' ? 'preflop' : 'preflop-model');
    }
  });

  it("keeps the original's legalize: a raise it cannot make becomes a fold", () => {
    const s: GameState = {
      handNumber: 1, phase: 'flop', holeCards: cards('Ah Ad'), board: cards('2c 7d 9h'), pot: 600, toCall: 400,
      yourStack: 300, opponentStacks: [0], yourSeat: 0, dealerSeat: 0, minRaise: 0, maxRaise: 0,
      validActions: ['fold', 'call'], actionHistory: [],
    };
    expect(legalizeOriginal(s, Action.raiseTo(900)).action).toBe('fold');
    expect(legalize(s, Action.raiseTo(900)).action).toBe('call'); // hybrid's fix
    expect(legalize({ ...s, toCall: 0, validActions: ['check', 'raise'] }, Action.fold()).action).toBe('check');
  });
});

describe('preflop model', () => {
  it('decodes to the shape and invariants of the allin-v2 tables', () => {
    const n = preflopModel.classes.length;
    expect(n).toBe(169);
    expect(packed.halfWins).toHaveLength((n * (n - 1)) / 2);
    expect(preflopModel.combinations.reduce((a, b) => a + b, 0)).toBe(1326);
    for (let i = 0; i < n; i++) {
      // Every other hand's combos that survive card removal: C(50, 2).
      expect(preflopModel.compatible[i].reduce((a, b) => a + b, 0)).toBe(1225);
      expect(preflopModel.equity[i][i]).toBe(0.5);
      for (let j = 0; j < n; j++) expect(preflopModel.equity[i][j] + preflopModel.equity[j][i]).toBe(1);
    }
    // Spot values from the tag's file.
    expect(preflopModel.classes.slice(0, 3)).toEqual(['AA', 'AKs', 'AQs']);
    expect(preflopModel.equity[0][1]).toBe(0.87591552734375);
    expect(preflopModel.equity[5].slice(100, 103)).toEqual([0.62408447265625, 0.639404296875, 0.6522216796875]);
    expect(preflopModel.policies.map((p) => p.depthBB)).toEqual([1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20]);
  });
});
