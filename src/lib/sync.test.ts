import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildEnvelope, getSyncStatus, mergeStates, startSync, stopSync, type Envelope } from './sync';
import { loadJSON, saveJSON, setWriteListener } from './storage';

/** The account's saved row, behind just enough of the database client for startSync. */
const cloud = vi.hoisted(() => ({ row: null as { data: unknown; profile?: unknown } | null }));
vi.mock('./supabase', () => ({
  getSupabase: async () => ({
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        in: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: table === 'player_state' ? structuredClone(cloud.row) : null, error: null }),
        upsert: async (row: { data: unknown; profile?: unknown }) => {
          if (table === 'player_state') cloud.row = structuredClone(row);
          return { error: null };
        },
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok),
      };
      return q;
    },
  }),
}));

// Minimal in-memory Storage for the node test environment.
class FakeStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  clear(): void {
    this.map.clear();
  }
  get length(): number {
    return this.map.size;
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
}

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = new FakeStorage();
});

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
  setWriteListener(null);
});

describe('mergeStates', () => {
  it('keeps local values that are newer', () => {
    const local: Envelope = { 'stats': { v: { wins: 5 }, t: 200 } };
    const remote: Envelope = { 'stats': { v: { wins: 3 }, t: 100 } };
    const r = mergeStates(local, remote);
    expect(r.merged['stats'].v).toEqual({ wins: 5 });
    expect(r.remoteWon).toEqual([]);
    expect(r.pushNeeded).toBe(true);
  });

  it('takes remote values that are newer', () => {
    const local: Envelope = { 'stats': { v: 1, t: 100 } };
    const remote: Envelope = { 'stats': { v: 2, t: 200 } };
    const r = mergeStates(local, remote);
    expect(r.merged['stats'].v).toBe(2);
    expect(r.remoteWon).toEqual(['stats']);
  });

  it('lands remote-only keys locally and keeps local-only keys for push', () => {
    const local: Envelope = { 'a': { v: 1, t: 50 } };
    const remote: Envelope = { 'b': { v: 2, t: 60 } };
    const r = mergeStates(local, remote);
    expect(Object.keys(r.merged).sort()).toEqual(['a', 'b']);
    expect(r.remoteWon).toEqual(['b']);
    expect(r.pushNeeded).toBe(true); // 'a' is missing remotely
  });

  it('ties go to local without forcing a push', () => {
    const local: Envelope = { 'x': { v: 'local', t: 100 } };
    const remote: Envelope = { 'x': { v: 'remote', t: 100 } };
    const r = mergeStates(local, remote);
    expect(r.merged['x'].v).toBe('local');
    expect(r.pushNeeded).toBe(false);
    expect(r.remoteWon).toEqual([]);
  });

  it('a value saved before the first sync never beats the account', () => {
    const local: Envelope = { x: { v: 'blank', t: 0 } };
    expect(mergeStates(local, { x: { v: 'saved', t: 5 } }).merged.x.v).toBe('saved');
    expect(mergeStates(local, { x: { v: 'saved', t: 0 } }).merged.x.v).toBe('saved');
    expect(mergeStates(local, {}).merged.x.v).toBe('blank'); // but it is kept when the account has none
  });

  it('never syncs the timestamp bookkeeping key', () => {
    const local: Envelope = { '__sync_ts': { v: { a: 1 }, t: 999 } };
    const remote: Envelope = { '__sync_ts': { v: { b: 2 }, t: 1000 } };
    const r = mergeStates(local, remote);
    expect(r.merged['__sync_ts']).toBeUndefined();
    expect(r.remoteWon).toEqual([]);
  });

  it('is a clean no-op on two empty states', () => {
    const r = mergeStates({}, {});
    expect(r.merged).toEqual({});
    expect(r.pushNeeded).toBe(false);
  });
});

describe('buildEnvelope', () => {
  it('snapshots only the given profile, without bookkeeping', () => {
    saveJSON('p/abc/stats', { hands: 12 });
    saveJSON('p/abc/study.played', ['h1']);
    saveJSON('p/abc/__sync_ts', { stats: 500 });
    saveJSON('p/other/stats', { hands: 99 });
    saveJSON('theme', 'dark'); // bare key, must not appear

    const env = buildEnvelope('abc');
    expect(Object.keys(env).sort()).toEqual(['stats', 'study.played']);
    expect(env['stats'].v).toEqual({ hands: 12 });
    expect(env['stats'].t).toBe(500); // stamped from the ts map
    expect(env['study.played'].t).toBe(0); // never stamped -> epoch
  });

  it('round-trips through a merge onto a fresh device', () => {
    saveJSON('p/abc/stats', { hands: 12 });
    saveJSON('p/abc/__sync_ts', { stats: 500 });
    const uploaded = buildEnvelope('abc');

    // Fresh device: nothing local. Remote must win everything.
    (globalThis as { localStorage?: unknown }).localStorage = new FakeStorage();
    const r = mergeStates(buildEnvelope('abc'), uploaded);
    expect(r.remoteWon).toEqual(['stats']);
    expect(r.merged['stats'].v).toEqual({ hands: 12 });
  });
});

describe('the first sync', () => {
  const me = { name: 'Player', avatar: '♠' };
  const freshDevice = () => {
    stopSync();
    (globalThis as { localStorage?: unknown }).localStorage = new FakeStorage();
  };
  beforeEach(() => {
    cloud.row = null;
  });
  afterEach(() => stopSync());

  it('brings progress from before signing in to a second device, whatever that one had', async () => {
    saveJSON('p/pc/daily.streak', { current: 9 }); // saved long before signing in, so it has no time
    await startSync('u1', 'pc', me);
    expect(getSyncStatus()).toBe('synced');
    const sent = (cloud.row!.data as Envelope)['daily.streak'];
    expect(sent.v).toEqual({ current: 9 });
    expect(sent.t).toBeGreaterThan(0);

    freshDevice();
    saveJSON('p/phone/daily.streak', { current: 0 });
    expect(await startSync('u1', 'phone', me)).toBe(true);
    expect(loadJSON('p/phone/daily.streak', null)).toEqual({ current: 9 });
    expect((cloud.row!.data as Envelope)['daily.streak'].v).toEqual({ current: 9 });
  });

  it('adds a player who has been playing for weeks to an account started on a phone', async () => {
    saveJSON('p/phone/study.played', ['h1', 'h9']);
    saveJSON('p/phone/daily.streak', { current: 1, best: 1, lastSolvedDay: 100 });
    await startSync('u1', 'phone', me);

    freshDevice();
    saveJSON('p/pc/study.played', ['h1', 'h2', 'h3']);
    saveJSON('p/pc/daily.streak', { current: 6, best: 9, lastSolvedDay: 101 });
    expect(await startSync('u1', 'pc', me)).toBe(true);
    expect(loadJSON('p/pc/study.played', [])).toEqual(['h1', 'h2', 'h3', 'h9']);
    expect(loadJSON('p/pc/daily.streak', null)).toEqual({ current: 6, best: 9, lastSolvedDay: 101 });
    const sent = cloud.row!.data as Envelope;
    expect(sent['study.played'].v).toEqual(['h1', 'h2', 'h3', 'h9']);
    expect(sent['daily.streak'].v).toEqual({ current: 6, best: 9, lastSolvedDay: 101 });
  });

  it('keeps the longest streak even when the account played last', () => {
    const r = mergeStates(
      { 'daily.streak': { v: { current: 0, best: 9, lastSolvedDay: 90 }, t: 0 } },
      { 'daily.streak': { v: { current: 2, best: 2, lastSolvedDay: 101 }, t: 5 } },
    );
    expect(r.merged['daily.streak'].v).toEqual({ current: 2, best: 9, lastSolvedDay: 101 });
    expect(r.remoteWon).toEqual(['daily.streak']);
    expect(r.pushNeeded).toBe(true);
  });

  it('carries your name to a device that only knows you as Player', async () => {
    saveJSON('profiles', [{ id: 'phone', name: 'Player', avatar: '♠', createdAt: 1, account: 'u1' }]);
    await startSync('u1', 'phone', me);
    stopSync();
    await startSync('u1', 'pc', { name: 'Pravar', avatar: '🦈' }); // nothing else is new, but the name is
    expect(cloud.row!.profile).toEqual({ name: 'Pravar', avatar: '🦈' });
    stopSync();
    saveJSON('p/phone/study.played', ['h1']);
    expect(await startSync('u1', 'phone', me)).toBe(true);
    expect(loadJSON<{ name: string }[]>('profiles', [])[0]).toMatchObject({ name: 'Pravar', avatar: '🦈' });
    expect((cloud.row!.data as Envelope)['study.played']).toBeDefined();
    expect(cloud.row!.profile).toEqual({ name: 'Pravar', avatar: '🦈' }); // and is not undone from there
  });

  it('still lets a later change win', async () => {
    saveJSON('p/pc/study.played', ['h1']);
    await startSync('u1', 'pc', me);
    const old = structuredClone(cloud.row);
    const ts = loadJSON<Record<string, number>>('p/pc/__sync_ts', {});
    stopSync();
    saveJSON('p/pc/study.played', ['h1', 'h2']);
    saveJSON('p/pc/__sync_ts', { 'study.played': ts['study.played'] + 1 });
    expect(await startSync('u1', 'pc', me)).toBe(false);
    expect((old!.data as Envelope)['study.played'].v).toEqual(['h1']);
    expect((cloud.row!.data as Envelope)['study.played'].v).toEqual(['h1', 'h2']);
  });
});
