import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_HANDS, clearHands, deleteHand, loadHands, saveHands, setNote, setStarred, type HandRecord } from './handHistory';
import { mergeHands, pullHands, pushHands } from './handSync';
import { mergeSessions, type TableSession } from './ledger';
import { mergeStates } from './sync';
import { saveJSON, setActiveProfileKey } from './storage';

class FakeStorage {
  map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, String(v));
  removeItem = (k: string) => void this.map.delete(k);
  key = (i: number) => [...this.map.keys()][i] ?? null;
  get length() {
    return this.map.size;
  }
}

type Row = { user_id: string; id: string; ts: number; rev: number; data: HandRecord };

/** Just enough of the `hands` table to run the sync code against. */
class FakeDb {
  rows: Row[] = [];
  sent = 0;
  down = false;
  readOnly = false;
  from() {
    const where: ((r: Row) => boolean)[] = [];
    let del = false;
    let sort = false;
    let max = Infinity;
    const run = () => {
      if (this.down) return { data: null, error: new Error('down') };
      const hit = this.rows.filter((r) => where.every((w) => w(r)));
      if (del) this.rows = this.rows.filter((r) => !hit.includes(r));
      if (sort) hit.sort((a, b) => b.ts - a.ts);
      return { data: hit.slice(0, max).map((r) => structuredClone(r)), error: null };
    };
    const q = {
      select: () => q,
      delete: () => ((del = true), q),
      eq: (k: string, v: unknown) => (where.push((r) => (k === 'starred' ? r.data.starred === v : r[k as keyof Row] === v)), q),
      in: (_k: string, ids: string[]) => (where.push((r) => ids.includes(r.id)), q),
      order: () => ((sort = true), q),
      limit: (n: number) => ((max = n), q),
      upsert: async (rows: Row[]) => {
        if (this.down || this.readOnly) return { error: new Error('down') };
        this.sent += rows.length;
        for (const row of structuredClone(rows)) this.rows = [...this.rows.filter((r) => r.user_id !== row.user_id || r.id !== row.id), row];
        return { error: null };
      },
      then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
    };
    return q;
  }
}

let db: FakeDb;
let devices: Record<string, FakeStorage>;
const on = (name: string) => {
  (globalThis as { localStorage?: unknown }).localStorage = devices[name] ??= new FakeStorage();
};
const client = () => db as unknown as SupabaseClient;
const sync = async (uid = 'u1') => {
  const changed = await pullHands(client(), uid, 'p1', saveJSON);
  await pushHands(client(), uid, 'p1', saveJSON);
  return changed;
};
const hand = (n: number, over: Partial<HandRecord> = {}): HandRecord => ({
  id: `h${n}`, ts: n, hole: [0, 1], board: [], bots: ['gto'], net: n, bigBlind: 20, invested: 20, sawShowdown: false, won: true, log: [], starred: false, ...over,
});
const play = (from: number, count: number) => saveHands([...Array.from({ length: count }, (_, i) => hand(from + count - 1 - i)), ...loadHands()]);
const ids = () => loadHands().map((h) => h.id);

beforeEach(() => {
  db = new FakeDb();
  devices = {};
  setActiveProfileKey('p1');
  on('mac');
});
afterEach(() => {
  setActiveProfileKey(null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('hand sync', () => {
  it('keeps hands played before signing in, on both devices', async () => {
    play(1, 150);
    await sync();
    on('pc');
    play(1000, 5);
    expect(await sync()).toBe(true);
    expect(loadHands()).toHaveLength(155);
    expect(ids()[0]).toBe('h1004'); // newest first
    on('mac');
    await sync();
    expect(loadHands()).toHaveLength(155);
    expect(db.rows).toHaveLength(155);
  });

  it('sends each hand once, then only what changed', async () => {
    play(1, 30);
    await sync();
    expect(await sync()).toBe(false);
    expect(db.sent).toBe(30);
    setNote('h3', 'bad call');
    play(31, 1);
    await sync();
    expect(db.sent).toBe(32);
  });

  it('carries stars and notes across, in both directions', async () => {
    play(1, 3);
    setStarred('h2', true);
    await sync();
    on('pc');
    await sync();
    expect(loadHands().find((h) => h.id === 'h2')?.starred).toBe(true);
    await new Promise((r) => setTimeout(r, 2));
    setStarred('h2', false);
    await sync();
    on('mac');
    await sync();
    expect(loadHands().find((h) => h.id === 'h2')?.starred).toBe(false);
  });

  it('keeps everything in the cloud when this device trims to its cap', async () => {
    play(1, MAX_HANDS);
    await sync();
    saveHands(mergeHands(loadHands(), Array.from({ length: 40 }, (_, i) => hand(MAX_HANDS + 1 + i))));
    await sync();
    expect(loadHands()).toHaveLength(MAX_HANDS);
    expect(db.rows).toHaveLength(MAX_HANDS + 40);
    expect(await sync()).toBe(false); // the trimmed ones are not fetched back
  });

  it('a full device joining an account loses none of its own hands', async () => {
    on('phone');
    play(5000, 40);
    await sync();
    on('pc');
    play(1, MAX_HANDS);
    await sync();
    expect(loadHands()).toHaveLength(MAX_HANDS);
    expect(ids()[0]).toBe('h5039'); // the phone's are newer
    expect(db.rows).toHaveLength(MAX_HANDS + 40); // the ones that no longer fit here are in the cloud
  });

  it('a full device keeps its hands when the upload fails', async () => {
    on('phone');
    play(5000, 40);
    await sync();
    on('pc');
    play(1, MAX_HANDS);
    db.readOnly = true;
    await expect(sync()).rejects.toThrow('down');
    expect(ids()).toHaveLength(MAX_HANDS);
    expect(ids()[MAX_HANDS - 1]).toBe('h1');
  });

  it('deleting a hand deletes it everywhere it is not already saved, and never brings it back', async () => {
    play(1, 4);
    setStarred('h1', true);
    await sync();
    deleteHand('h2');
    await sync();
    expect(db.rows.map((r) => r.id).sort()).toEqual(['h1', 'h3', 'h4']);
    clearHands();
    await sync();
    expect(db.rows.map((r) => r.id)).toEqual(['h1']);
    expect(ids()).toEqual(['h1']);
  });

  it('retries after a failed upload', async () => {
    play(1, 2);
    db.down = true;
    await expect(sync()).rejects.toThrow('down');
    db.down = false;
    await sync();
    expect(db.rows).toHaveLength(2);
  });

  it('uploads again for a different account', async () => {
    play(1, 2);
    await sync('u1');
    await sync('u2');
    expect(db.rows.filter((r) => r.user_id === 'u2')).toHaveLength(2);
  });
});

describe('sessions from two devices', () => {
  const s = (id: string, lastAt: number, hands: number): TableSession => ({ id, startedAt: 0, lastAt, hands, bigBlind: 20, rows: [] });
  it('adds up, keeping the longer copy of a shared one', () => {
    expect(mergeSessions([s('a', 5, 10), s('b', 9, 1)], [s('a', 7, 12), s('c', 1, 3)]).map((x) => [x.id, x.hands])).toEqual([['b', 1], ['a', 12], ['c', 3]]);
  });
  it('is what the state merge uses, and hands stay out of the blob', () => {
    const r = mergeStates({ 'play.sessions': { v: [s('a', 5, 1)], t: 0 }, 'play.hands': { v: [1], t: 9 } }, { 'play.sessions': { v: [s('b', 6, 1)], t: 50 } });
    expect((r.merged['play.sessions'].v as TableSession[]).map((x) => x.id)).toEqual(['b', 'a']);
    expect(r.pushNeeded).toBe(true);
    expect(r.remoteWon).toEqual(['play.sessions']);
    expect(r.merged['play.hands']).toBeUndefined();
  });
});
