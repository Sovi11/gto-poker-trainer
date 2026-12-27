import { readProfile, writeProfile } from './profiles';

// The table ledger: what each player bought in for and has now, one session per
// sit-down. Chips only move between players, so the nets always add up to zero.

export interface LedgerRow {
  id: string;
  name: string;
  /** Times they bought in, counting the first. */
  buyIns: number;
  /** Chips bought in total. */
  boughtIn: number;
  /** Chips in front of them after the last finished hand. */
  stack: number;
}

export interface TableSession {
  id: string;
  startedAt: number;
  lastAt: number;
  hands: number;
  bigBlind: number;
  /** You first, then the bots in seat order. */
  rows: LedgerRow[];
}

export const SESSIONS_KEY = 'play.sessions';
const MAX_SESSIONS = 200;

export function openSession(players: { id: string; name: string; stack: number }[], bigBlind: number, now = Date.now()): TableSession {
  return {
    id: `${now.toString(36)}${Math.floor(Math.random() * 1e5).toString(36)}`,
    startedAt: now,
    lastAt: now,
    hands: 0,
    bigBlind,
    rows: players.map((p) => ({ id: p.id, name: p.name, buyIns: 1, boughtIn: p.stack, stack: p.stack })),
  };
}

/** A player topped their stack up to `stack` chips. */
export function rebuy(s: TableSession, id: string, stack: number): TableSession {
  return {
    ...s,
    rows: s.rows.map((r) => (r.id === id ? { ...r, buyIns: r.buyIns + 1, boughtIn: r.boughtIn + stack - r.stack, stack } : r)),
  };
}

/** Record the stacks (in row order) after a finished hand. */
export function afterHand(s: TableSession, stacks: number[], now = Date.now()): TableSession {
  return { ...s, hands: s.hands + 1, lastAt: now, rows: s.rows.map((r, i) => ({ ...r, stack: stacks[i] })) };
}

export const netOf = (r: LedgerRow): number => r.stack - r.boughtIn;

/** Saved sessions, newest first. */
export function loadSessions(): TableSession[] {
  return readProfile<TableSession[]>(SESSIONS_KEY, []);
}

/** Add or update a session. One with no finished hand is not worth keeping. */
export function saveSession(s: TableSession): void {
  if (s.hands === 0) return;
  writeProfile(SESSIONS_KEY, [s, ...loadSessions().filter((x) => x.id !== s.id)].slice(0, MAX_SESSIONS));
}

/** Sessions from two devices, newest first. The copy with more hands wins when both have one. */
export function mergeSessions(a: TableSession[], b: TableSession[]): TableSession[] {
  const byId = new Map<string, TableSession>();
  for (const s of [...a, ...b]) {
    const had = byId.get(s.id);
    if (!had || s.hands > had.hands) byId.set(s.id, s);
  }
  return [...byId.values()].sort((x, y) => y.lastAt - x.lastAt).slice(0, MAX_SESSIONS);
}
