import type { ActionEvent, HoldemHand } from '../game/holdem';
import { botById } from '../bots/personalities';
import { loadHands } from './handHistory';
import { loadSessions, type TableSession } from './ledger';
import { readProfile, writeProfile } from './profiles';

// The table you are sitting at, saved after every action, so a refresh, a
// closed tab or a break picks up exactly where you stopped. A hand is stored as
// its shuffle seed plus the actions so far, and is rebuilt by playing them again.

export interface SavedTable {
  v: 1;
  savedAt: number;
  /** You pressed Pause, so opening Play shows the table instead of sitting you down. */
  paused: boolean;
  /** Bot ids in seat order; you are always seat 0. */
  bots: string[];
  /** Stacks by seat: before the blinds of the hand in progress, or after the last finished one. */
  stacks: number[];
  button: number;
  handNum: number;
  session: TableSession;
  /** The hand in progress, or null between hands. */
  hand: { seed: number; moves: Pick<ActionEvent, 'kind' | 'amount'>[] } | null;
}

/** Stays on this device (see LOCAL_ONLY in lib/sync): it changes with every action. */
export const TABLE_KEY = 'play.table';

const known = (id: string) => botById(id).id === id; // unknown ids fall back to another bot

/** Your last session as a paused table, for sessions played before tables were saved. */
function fromLedger(): SavedTable | null {
  const session = loadSessions()[0];
  if (!session) return null;
  return {
    v: 1,
    savedAt: session.lastAt,
    paused: true,
    bots: session.rows.slice(1).map((r) => r.id),
    stacks: session.rows.map((r) => r.stack),
    button: loadHands().find((h) => h.session === session.id)?.button ?? 0,
    handNum: session.hands,
    session,
    hand: null,
  };
}

/** The saved table, or null when there is none or it no longer makes sense. */
export function loadTable(): SavedTable | null {
  const t = readProfile<SavedTable | null>(TABLE_KEY, null) ?? fromLedger();
  if (!t || t.v !== 1 || !Array.isArray(t.bots) || !Array.isArray(t.stacks)) return null;
  const seats = t.bots.length + 1;
  if (seats < 2 || t.stacks.length !== seats || t.session?.rows?.length !== seats || !t.bots.every(known)) return null;
  return t;
}

export function saveTable(t: Omit<SavedTable, 'v' | 'savedAt'>, now = Date.now()): void {
  writeProfile(TABLE_KEY, { v: 1, savedAt: now, ...t } satisfies SavedTable);
}

export function pauseTable(): void {
  const t = loadTable();
  if (t) saveTable({ ...t, paused: true });
}

const JUST_NOW_MS = 60 * 60 * 1000;

/** You were mid-session within the last hour, so a refresh should land back on the table. */
export function wasJustPlaying(now = Date.now()): boolean {
  const t = loadTable();
  return !!t && !t.paused && now - t.savedAt < JUST_NOW_MS;
}

export const movesOf = (hand: HoldemHand) => hand.actions.map(({ kind, amount }) => ({ kind, amount }));
