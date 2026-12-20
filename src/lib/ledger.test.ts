import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { afterHand, loadSessions, netOf, openSession, rebuy, saveSession } from './ledger';
import { handText } from './handText';
import { HoldemHand } from '../game/holdem';
import { BOTS } from '../bots/personalities';
import { recordFromHand } from './handHistory';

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

const seats = ['You', 'A', 'B'].map((name) => ({ id: name, name, stack: 1000 }));

describe('table ledger', () => {
  it('counts a rebuy as only the chips added', () => {
    let s = openSession(seats, 10, 1);
    s = afterHand(s, [4, 1996, 1000], 2);
    s = rebuy(s, 'You', 1000);
    expect(s.rows[0]).toMatchObject({ buyIns: 2, boughtIn: 1996, stack: 1000 });
    expect(s.rows.map(netOf)).toEqual([-996, 996, 0]);
  });

  it('nets add up to zero over 300 hands with rebuys', () => {
    const players = BOTS.slice(0, 4).map((b) => ({ id: b.id, name: b.name, stack: 1000 }));
    let s = openSession(players, 10, 1);
    for (let k = 0; k < 300; k++) {
      for (const p of players) if (p.stack < 10) { p.stack = 1000; s = rebuy(s, p.id, 1000); }
      const hand = new HoldemHand({ players: players.map((p, i) => ({ ...p, isHuman: false, bot: BOTS[i] })), smallBlind: 5, bigBlind: 10, buttonIndex: k % 4, seed: k + 1 });
      for (let g = 0; !hand.finished && g < 500; g++) hand.stepBot();
      players.forEach((p, i) => (p.stack = hand.players[i].stack));
      s = afterHand(s, players.map((p) => p.stack), k + 2);
      expect(s.rows.reduce((sum, r) => sum + netOf(r), 0)).toBe(0);
    }
    expect(s.hands).toBe(300);
    expect(s.rows.reduce((n, r) => n + r.buyIns, 0)).toBeGreaterThan(4);
  }, 30000);

  it('saves one entry per session, newest first, and skips empty ones', () => {
    const a = openSession(seats, 10, 1), b = openSession(seats, 10, 99);
    saveSession(a);
    expect(loadSessions()).toEqual([]);
    saveSession(afterHand(a, [990, 1010, 1000], 2));
    saveSession(afterHand(b, [1010, 990, 1000], 100));
    saveSession(afterHand(afterHand(b, [1010, 990, 1000], 100), [1030, 970, 1000], 101));
    expect(loadSessions().map((s) => [s.id, s.hands, netOf(s.rows[0])])).toEqual([[b.id, 2, 30], [a.id, 1, -10]]);
  });
});

describe('text log', () => {
  it('writes a finished hand with its players, actions and result', () => {
    const hand = new HoldemHand({
      players: [{ id: 'hero', name: 'You', isHuman: true, stack: 1000 }, { id: 'rocky', name: 'Rocky the Nit', isHuman: false, bot: BOTS[0], stack: 1000 }],
      smallBlind: 5, bigBlind: 10, buttonIndex: 0, seed: 5,
    });
    hand.act('fold');
    const rec = recordFromHand(hand, [null, 'rocky'], 1000);
    const text = handText({ ...rec, id: 'x', starred: false }, 'Hand 1', () => 'Rocky the Nit');
    expect(text).toMatch(/^Hand 1 · .* · big blind 10\nPlayers: You \(button\), Rocky the Nit\nYour cards: /);
    expect(text).toContain('You fold.');
    expect(text).toContain('Rocky the Nit wins 10 (everyone else folded).');
    expect(text.endsWith('Your result: −5 (−0.5 BB)')).toBe(true);
  });
});
