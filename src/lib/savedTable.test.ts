import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '../engine/cards';
import { HandConfig, HoldemHand } from '../game/holdem';
import { BOTS } from '../bots/personalities';
import { buildCurves, handNets, HERO, niceTicks } from './curves';
import { HandRecord, recordFromHand, recordHand } from './handHistory';
import { afterHand, openSession, saveSession } from './ledger';
import { loadTable, movesOf, pauseTable, saveTable, TABLE_KEY, wasJustPlaying } from './savedTable';
import { buildEnvelope } from './sync';
import { saveJSON } from './storage';

beforeEach(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; },
  };
});
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

const config = (stacks: number[], seed: number): HandConfig => ({
  players: stacks.map((stack, i) => ({ id: `p${i}`, name: `P${i}`, isHuman: i === 0, bot: i ? BOTS[i - 1] : undefined, stack })),
  smallBlind: 5, bigBlind: 10, buttonIndex: seed % stacks.length, seed,
});

/** Any legal action, with plenty of all-ins and short raises. */
function randomMove(hand: HoldemHand, rng: () => number) {
  const l = hand.legalActions();
  const r = rng();
  if (l.canRaise && r < 0.3) hand.act('raise', r < 0.08 ? l.maxRaiseTo : Math.round(l.minRaiseTo + rng() * (l.maxRaiseTo - l.minRaiseTo) * 0.3));
  else if (l.canFold && r > 0.85) hand.act('fold');
  else hand.act(l.canCheck ? 'check' : 'call');
}
const stacksFor = (n: number, rng: () => number) => Array.from({ length: n }, () => 10 + Math.floor(rng() ** 2 * 3000));
const state = (h: HoldemHand) => ({
  board: h.board, street: h.street, pot: h.pot, bet: h.currentBet, min: h.minRaise, turn: h.toActIndex, done: h.finished, results: h.results,
  players: h.players.map((p) => [p.hole, p.stack, p.committed, p.totalCommitted, p.folded, p.allIn, p.hasActed, p.mayRaise]),
});

describe('a paused hand', () => {
  it('comes back identical from its seed and actions, at every point of 400 hands', () => {
    const rng = mulberry32(7);
    for (let k = 1; k <= 400; k++) {
      const cfg = config(stacksFor(2 + (k % 5), rng), k);
      const hand = new HoldemHand(cfg);
      for (;;) {
        const again = new HoldemHand(cfg);
        for (const m of JSON.parse(JSON.stringify(movesOf(hand)))) again.act(m.kind, m.amount);
        expect(state(again)).toEqual(state(hand));
        if (hand.finished) break;
        randomMove(hand, rng);
      }
    }
  });

  it('is saved, paused and loaded, and stays off the cloud', () => {
    const session = openSession(['hero', 'rocky'].map((id) => ({ id, name: id, stack: 1000 })), 10, 1);
    const table = { paused: false, bots: ['rocky'], stacks: [900, 1100], button: 1, handNum: 7, session, hand: { seed: 5, moves: [{ kind: 'call' as const, amount: 5 }] } };
    expect(loadTable()).toBeNull();
    saveTable(table);
    expect(loadTable()).toMatchObject(table);
    expect(wasJustPlaying()).toBe(true);
    expect(wasJustPlaying(Date.now() + 2 * 3600e3)).toBe(false);
    pauseTable();
    expect(loadTable()).toMatchObject({ ...table, paused: true });
    expect(wasJustPlaying()).toBe(false);
    saveJSON('p/me/play.table', table);
    saveJSON('p/me/play.odds', true);
    expect(Object.keys(buildEnvelope('me'))).toEqual(['play.odds']);
  });

  it('falls back to the last session in the ledger, paused', () => {
    const cfg = { ...config([1000, 1000, 1000], 4), buttonIndex: 2 };
    const hand = new HoldemHand(cfg);
    while (!hand.finished) hand.act(hand.legalActions().canCheck ? 'check' : 'call');
    const stacks = hand.players.map((p) => p.stack);
    const s = afterHand(openSession(['hero', 'fish', 'rocky'].map((id) => ({ id, name: id, stack: 1000 })), 10, 1), stacks, 2);
    saveSession(s);
    recordHand({ ...recordFromHand(hand, [null, 'fish', 'rocky'], 1000), session: s.id });
    expect(loadTable()).toMatchObject({ paused: true, bots: ['fish', 'rocky'], stacks, button: 2, handNum: 1, session: s, hand: null });
    expect(wasJustPlaying()).toBe(false);
  });

  it('is ignored when it no longer makes sense', () => {
    const session = openSession(['hero', 'x'].map((id) => ({ id, name: id, stack: 1000 })), 10, 1);
    const ok = { v: 1, savedAt: 1, paused: false, bots: ['rocky'], stacks: [900, 1100], button: 1, handNum: 7, session, hand: null };
    for (const bad of [{ ...ok, v: 2 }, { ...ok, bots: ['nobody'] }, { ...ok, stacks: [900] }, { ...ok, session: null }, 'junk', { ...ok, bots: [] }]) {
      saveJSON(TABLE_KEY, bad);
      expect(loadTable()).toBeNull();
    }
    saveJSON(TABLE_KEY, ok);
    expect(loadTable()).not.toBeNull();
  });
});

describe('results curves', () => {
  const play = (n: number, k: number, rng: () => number) => {
    const stacks = stacksFor(n, rng);
    const hand = new HoldemHand(config(stacks, k));
    while (!hand.finished) randomMove(hand, rng);
    const rec = recordFromHand(hand, [null, ...BOTS.slice(0, n - 1).map((b) => b.id)], stacks[0]);
    return { rec: { ...rec, id: String(k), starred: false } as HandRecord, nets: hand.players.map((p, i) => p.stack - stacks[i]) };
  };

  it("match every player's stack change over 2,000 hands", () => {
    const rng = mulberry32(11);
    for (let k = 1; k <= 2000; k++) {
      const { rec, nets } = play(2 + (k % 5), k, rng);
      expect(handNets(rec)).toEqual(nets);
      expect(rec.net).toBe(nets[0]);
    }
  });

  it('add up hand by hand, skip old records, and end on the ledger when hands were trimmed', () => {
    const rng = mulberry32(3);
    const played = Array.from({ length: 30 }, (_, k) => play(3, k + 1, rng));
    const newestFirst = [...played].reverse().map((p) => p.rec);
    const sum = (i: number, from = 0) => played.slice(from).reduce((s, p) => s + p.nets[i], 0);
    const c = buildCurves([...newestFirst, { ...newestFirst[0], results: undefined }]);
    expect(c.ids).toEqual([HERO, 'rocky', 'maniac']);
    expect(c.lines.hero).toHaveLength(31);
    expect([c.from, c.lines.hero[0], c.lines.hero[30], c.lines.rocky[30], c.lines.maniac[30]]).toEqual([0, 0, sum(0), sum(1), sum(2)]);
    for (let i = 0; i <= 30; i++) expect(c.ids.reduce((s, id) => s + c.lines[id][i], 0)).toBe(0);

    const trimmed = buildCurves(newestFirst.slice(0, 10), { nets: { hero: sum(0), rocky: sum(1), maniac: sum(2) }, hands: 30 });
    expect(trimmed.from).toBe(20);
    expect(trimmed.lines.hero).toEqual(c.lines.hero.slice(20));
  });

  it('picks round axis values', () => {
    expect(niceTicks(-1290, 9400, 5)).toEqual([0, 2000, 4000, 6000, 8000]);
    expect(niceTicks(0, 63, 8)).toEqual([0, 10, 20, 30, 40, 50, 60]);
    expect(niceTicks(0, 3, 8)).toEqual([0, 1, 2, 3]);
  });
});
