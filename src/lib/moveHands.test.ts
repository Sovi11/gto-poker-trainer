import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOTS } from '../bots/personalities';
import { NOTES_VERSION, notesFor } from '../coach/notes';
import { HoldemHand } from '../game/holdem';
import { HANDS_DELETED_KEY, MAX_HANDS, clearHands, deleteHand, loadHands, recordFromHand, recordHand, saveHands, setNote, setStarred, type HandRecord } from './handHistory';
import { HANDS_SEEN_KEY, hashHand } from './handSync';
import { loadSessions, type TableSession } from './ledger';
import { OLD_PAGE, importPack, isFromOldPage, makePack, readPack, resultText } from './moveHands';
import { hasRoom, loadJSON, saveJSON, scopedKey, setActiveProfileKey } from './storage';

/** localStorage with a size limit, counted in characters as browsers do. */
class FakeStorage {
  map = new Map<string, string>();
  constructor(public limit = 5_242_880) {}
  used = () => [...this.map].reduce((n, [k, v]) => n + k.length + v.length, 0);
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => {
    if (this.used() - (this.map.get(k)?.length ?? 0) + v.length + (this.map.has(k) ? 0 : k.length) > this.limit) throw new Error('QuotaExceededError');
    this.map.set(k, v);
  };
  removeItem = (k: string) => void this.map.delete(k);
  key = (i: number) => [...this.map.keys()][i] ?? null;
  get length() {
    return this.map.size;
  }
}
let store: FakeStorage;
const use = (s: FakeStorage) => ((globalThis as { localStorage?: unknown }).localStorage = store = s);

/** Real hands against the bots, coach notes included, newest first. */
function played(n: number, players = 6): HandRecord[] {
  const bots = BOTS.slice(0, players - 1);
  return Array.from({ length: n }, (_, k) => {
    const hand = new HoldemHand({
      players: [{ id: 'hero', name: 'You', isHuman: true, stack: 1000 }, ...bots.map((b) => ({ id: b.id, name: b.name, isHuman: false, bot: b, stack: 1000 }))],
      smallBlind: 5, bigBlind: 10, buttonIndex: k % players, seed: k + 1,
    });
    for (let g = 0; !hand.finished && g < 500; g++) {
      if (hand.currentPlayer?.isHuman) hand.act(hand.legalActions().canCheck ? 'check' : 'call');
      else hand.stepBot();
    }
    const rec: HandRecord = { ...recordFromHand(hand, [null, ...bots.map((b) => b.id)], 1000), id: `real${k}`, starred: k % 7 === 0, session: 'sess1' };
    rec.ts = 1_000_000 + k;
    return rec;
  }).reverse();
}
const old = (n: number, over: Partial<HandRecord> = {}): HandRecord => ({
  id: `h${n}`, ts: n, hole: [0, 1], board: [5, 6, 7], bots: ['gto'], net: -n, bigBlind: 20, invested: 20, sawShowdown: false, won: false, log: [{ text: 'You fold.', kind: 'action' }], starred: false, ...over,
});
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => old(from + n - 1 - i));
const session = (id: string, hands: number): TableSession => ({ id, startedAt: 1, lastAt: 2, hands, bigBlind: 10, rows: [{ id: 'hero', name: 'You', buyIns: 1, boughtIn: 1000, stack: 900 }] });
const packOf = (hands: unknown[], sessions: unknown[] = []) => ({ app: 'fold-call-jam-hands', v: 1, player: 'Old me', hands, sessions });
/** As it arrives: through JSON, then checked. */
const arrive = (hands: unknown[], sessions: unknown[] = []) => readPack(JSON.parse(JSON.stringify(packOf(hands, sessions))))!;

beforeEach(() => {
  use(new FakeStorage());
  setActiveProfileKey('p1');
});
afterEach(() => {
  setActiveProfileKey(null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('what may come in', () => {
  it('takes every real hand unchanged: 2 to 6 players, coach notes, and hands from before the coach', () => {
    const hands = [2, 3, 6].flatMap((n) => played(12, n)).map((h) => ({ ...h, coach: { v: NOTES_VERSION, notes: notesFor(h) } }));
    const all = JSON.parse(JSON.stringify([...hands, old(1), old(2, { note: 'bad call', starred: true })]));
    const got = arrive(all);
    expect(got.unreadable).toBe(0);
    expect(got.hands).toEqual(all);
  });

  it('refuses anything that is not a hands file', () => {
    for (const x of [null, 5, 'x', [], {}, { ...packOf([]), app: 'other' }, { ...packOf([]), v: 2 }, { ...packOf([]), hands: 'no' }, { ...packOf([]), sessions: null }, packOf(Array(20_001).fill(0))]) expect(readPack(x)).toBeNull();
  });

  it('skips damaged hands and says how many', () => {
    const bad = [null, 'x', [], {}, old(1, { id: '../x' }), old(1, { hole: [0, 52] }), old(1, { hole: [0] as never }), old(1, { net: '9' as never }), old(1, { log: [{ text: 5, kind: 'a' }] as never }), old(1, { starred: 'yes' as never }), { ...old(1), ts: null }];
    const got = arrive([...bad, old(2)]);
    expect(got.hands.map((h) => h.id)).toEqual(['h2']);
    expect(got.unreadable).toBe(bad.length);
  });

  it('drops the replay parts of a hand when one of them is wrong, and any field it does not know', () => {
    const [h] = played(1);
    const strip = (x: object) => arrive([x]).hands[0];
    expect(strip({ ...h, heroSeat: 3 }).actions).toBeUndefined();
    expect(strip({ ...h, actions: [{ ...h.actions![0], seat: 9 }] }).seats).toBeUndefined();
    expect(strip({ ...h, heroSeat: 3 }).net).toBe(h.net);
    expect(strip({ ...h, evil: 1 })).toEqual(JSON.parse(JSON.stringify(h)));
  });

  it('drops damaged sessions', () => {
    expect(arrive([], [session('a', 3), { ...session('b', 1), rows: [] }, 7]).sessions.map((s) => s.id)).toEqual(['a']);
  });
});

describe('adding the hands to this player', () => {
  it('adds all of them once, newest first, and nothing the second time', () => {
    saveHands(range(1000, 3));
    const pack = arrive(range(1, 394), [session('a', 9)]);
    expect(importPack(pack)).toEqual({ ok: true, added: 394, already: 0, leftOut: 0, unreadable: 0 });
    expect(loadHands()).toHaveLength(397);
    expect(loadHands().map((h) => h.ts)).toEqual([...loadHands().map((h) => h.ts)].sort((a, b) => b - a));
    const after = JSON.stringify([...store.map]);
    expect(importPack(pack)).toEqual({ ok: true, added: 0, already: 394, leftOut: 0, unreadable: 0 });
    expect(JSON.stringify([...store.map])).toBe(after);
    expect(loadSessions().map((s) => s.id)).toEqual(['a']);
  });

  it('counts a hand listed twice in the file once', () => {
    expect(importPack(arrive([old(1), old(1)])).added).toBe(1);
    expect(loadHands()).toHaveLength(1);
  });

  it('keeps stars and notes made here since the first copy', () => {
    const pack = arrive(range(1, 5));
    importPack(pack);
    setStarred('h2', true);
    setNote('h3', 'mine');
    importPack(pack);
    expect(loadHands().find((h) => h.id === 'h2')?.starred).toBe(true);
    expect(loadHands().find((h) => h.id === 'h3')?.note).toBe('mine');
  });

  it('two full logs of the old size fit together', () => {
    saveHands(range(1000, 500));
    expect(importPack(arrive(range(1, 500)))).toMatchObject({ added: 500, leftOut: 0 });
    expect(loadHands()).toHaveLength(MAX_HANDS);
  });

  it('beyond the cap leaves out the oldest unsaved hands, and says so each time', () => {
    saveHands(range(5000, 900));
    const pack = arrive([...range(100, 150), old(1, { starred: true })]);
    expect(importPack(pack)).toMatchObject({ added: 101, leftOut: 50 });
    expect(loadHands()).toHaveLength(MAX_HANDS + 1);
    expect(loadHands().map((h) => h.id)).toContain('h1'); // starred ones always stay
    expect(importPack(pack)).toMatchObject({ added: 0, already: 101, leftOut: 50 });
  });

  it('a longer copy of a session wins, whichever side it is on', () => {
    importPack(arrive([], [session('a', 9), session('b', 2)]));
    importPack(arrive([], [session('a', 3), session('b', 5)]));
    expect(Object.fromEntries(loadSessions().map((s) => [s.id, s.hands]))).toEqual({ a: 9, b: 5 });
  });

  it('brings back hands deleted here, without the cloud deleting them again', () => {
    const pack = arrive(range(1, 3));
    importPack(pack);
    saveJSON(scopedKey(HANDS_SEEN_KEY), { uid: 'u', m: Object.fromEntries(loadHands().map((h) => [h.id, [1, hashHand(h)]])) });
    deleteHand('h2');
    clearHands();
    expect(importPack(pack).added).toBe(3);
    expect(loadJSON(scopedKey(HANDS_DELETED_KEY), null)).toEqual([]);
    expect(loadJSON(scopedKey(HANDS_SEEN_KEY), null)).toEqual({ uid: 'u', m: {} }); // so they are sent again
  });

  it('only touches the active player', () => {
    setActiveProfileKey('p2');
    saveHands(range(1, 2));
    setActiveProfileKey('p1');
    importPack(arrive(range(50, 5)));
    setActiveProfileKey('p2');
    expect(loadHands().map((h) => h.id)).toEqual(['h2', 'h1']);
  });

  it('a saved file holds the whole log and no sign-in data', () => {
    saveHands(range(1, 4));
    saveJSON('cloudLink', { uid: 'secret-uid', profileId: 'p1' });
    localStorage.setItem('sb-x-auth-token', 'secret-token');
    const file = JSON.stringify(makePack('Me'));
    expect(file).not.toContain('secret');
    use(new FakeStorage());
    expect(importPack(readPack(JSON.parse(file))!).added).toBe(4);
  });
});

describe('storage nearly full', () => {
  // 20 real hands with notes, repeated under new ids.
  const base = played(20).map((h) => ({ ...h, coach: { v: NOTES_VERSION, notes: notesFor(h) } }));
  const real = JSON.parse(JSON.stringify(Array.from({ length: 400 }, (_, i) => ({ ...base[i % 20], id: `real${i}`, ts: 9e6 - i })))) as HandRecord[];

  it('a full log of six-player hands fits in one browser', () => {
    const many = Array.from({ length: MAX_HANDS }, (_, i) => ({ ...real[i % real.length], id: `m${i}`, ts: 9e6 - i }));
    expect(importPack(arrive(many)).ok).toBe(true);
    expect(hasRoom(200_000)).toBe(true);
  });

  it('changes nothing at all when the hands do not fit', () => {
    saveHands(range(1, 5));
    saveJSON(scopedKey('play.sessions'), [session('z', 1)]);
    for (const spare of [0, 100_000, JSON.stringify(real).length + 100, JSON.stringify(real).length + 100_000]) {
      store.limit = store.used() + spare;
      const before = JSON.stringify([...store.map].sort());
      const r = importPack(arrive(real, [session('a', 2)]));
      expect(r).toMatchObject({ ok: false, added: 0 });
      expect(resultText(r, 'Me')).toContain('nothing was changed');
      expect(JSON.stringify([...store.map].sort())).toBe(before);
    }
  });

  it('a new hand still saves when storage is full, at the cost of the oldest unsaved ones', () => {
    saveHands(real);
    store.limit = store.used() + 10;
    const { id: _id, starred: _s, ...next } = real[0];
    const rec = recordHand({ ...next, ts: 9e9 });
    expect(loadHands()[0].id).toBe(rec.id);
    expect(loadHands().length).toBeGreaterThan(350);
    expect(loadHands().filter((h) => h.starred)).toHaveLength(real.filter((h) => h.starred).length);
  });
});

describe('the popup', () => {
  const popup = {};
  const msg = { origin: new URL(OLD_PAGE).origin, source: popup as MessageEventSource, data: { app: 'fold-call-jam-hands', type: 'ready' } };
  it('listens only to the window it opened, on the old address, speaking our format', () => {
    expect(OLD_PAGE).toBe('https://sovi11.github.io/poker-lab/move-hands.html');
    expect(isFromOldPage(msg, popup)).toBe(true);
    for (const origin of ['http://sovi11.github.io', 'https://sovi11.github.io.evil.com', 'https://evil.com', 'null', '']) expect(isFromOldPage({ ...msg, origin }, popup)).toBe(false);
    expect(isFromOldPage({ ...msg, source: {} as MessageEventSource }, popup)).toBe(false);
    expect(isFromOldPage({ ...msg, source: null }, null)).toBe(false);
    for (const data of [null, 'ready', { type: 'ready' }, { app: 'other' }]) expect(isFromOldPage({ ...msg, data }, popup)).toBe(false);
  });

  it('says what happened', () => {
    const r = { ok: true, added: 394, already: 0, leftOut: 0, unreadable: 0 };
    expect(resultText(r, 'Pravar')).toBe('Added 394 hands to Pravar.');
    expect(resultText({ ...r, added: 0, already: 394 }, 'Me')).toBe('All 394 hands were already here.');
    expect(resultText({ ...r, added: 1, already: 1, leftOut: 2, unreadable: 1 }, 'Me')).toBe(
      'Added 1 hand to Me. 1 hand was already here. The oldest 2 hands did not fit: a player keeps the latest 1,000 plus saved ones. 1 hand could not be read and was skipped.',
    );
    expect(resultText({ ...r, added: 0 }, 'Me')).toBe('There were no hands to add.');
  });
});
