import type { ActionEvent, PotResult } from '../game/holdem';
import { MAX_HANDS, loadHands, saveHands, trimHands, trySaveHands, type HandRecord } from './handHistory';
import { restoreHands } from './handSync';
import { SESSIONS_KEY, loadSessions, mergeSessions, type TableSession } from './ledger';
import { hasRoom, scopedKey, trySaveJSON } from './storage';

// Bringing hands in from another address. A browser keeps storage apart per
// address, so hands played before the move to foldcalljam.com (or on its http
// version) are invisible here. They come over in one of two ways:
//  - a small page on the old address, opened as a popup, reads its own storage
//    and hands the log over with postMessage. Nothing goes through a server;
//  - a file, saved on one address and loaded on the other.
// Both only copy: the old log is never touched. Everything that arrives is
// checked field by field before it is stored.

/** The page that reads the old address (source: poker-lab/public/move-hands.html). */
export const OLD_PAGE: string = import.meta.env.VITE_OLD_HANDS_PAGE ?? 'https://sovi11.github.io/poker-lab/move-hands.html';
const OLD_ORIGIN = new URL(OLD_PAGE).origin;

const APP = 'fold-call-jam-hands';
const MAX_ENTRIES = 20_000;
/** Room left over after an import (about 60 hands), so the next ones you play still save. */
const SPARE_CHARS = 200_000;

/** What a file or the old page holds: one player's hands and ledger. */
export interface HandsPack {
  app: typeof APP;
  v: 1;
  player: string;
  hands: HandRecord[];
  sessions: TableSession[];
}

export const makePack = (player: string): HandsPack => ({ app: APP, v: 1, player, hands: loadHands(), sessions: loadSessions() });

// ---------------------------------------------------------------------------
// Checking what arrives
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
type Check = (x: unknown) => boolean;

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const num: Check = (x) => typeof x === 'number' && Number.isFinite(x);
const bool: Check = (x) => typeof x === 'boolean';
const int = (from: number, below: number): Check => (x) => Number.isInteger(x) && (x as number) >= from && (x as number) < below;
const text = (max: number): Check => (x) => typeof x === 'string' && x.length <= max;
const oneOf = (...all: string[]): Check => (x) => all.includes(x as string);
const orNull = (ok: Check): Check => (x) => x === null || ok(x);
const list = (ok: Check, max: number, min = 0): Check => (x) => Array.isArray(x) && x.length >= min && x.length <= max && x.every(ok);
const shape = (fields: Record<string, Check>): Check => (x) => isObj(x) && Object.entries(fields).every(([k, ok]) => ok(x[k]));
const pick = (x: Obj, keys: string[]): Obj => Object.fromEntries(keys.filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));

const id: Check = (x) => typeof x === 'string' && /^[a-z0-9]{1,40}$/i.test(x);
const card = int(0, 52);
const hole = list(card, 2, 2);

const CORE: Record<string, Check> = {
  id, ts: num, hole, board: list(card, 5), bots: list(text(60), 10), net: num, bigBlind: num, invested: num,
  sawShowdown: bool, won: bool, log: list(shape({ text: text(1000), kind: text(40) }), 500), starred: bool,
};

/** The parts only newer hands have. They index into each other, so one bad part drops them all. */
function newerParts(x: Obj): Obj {
  const seats = Array.isArray(x.seats) ? x.seats.length : 0;
  const seat = int(0, seats);
  const FIELDS: Record<string, Check> = {
    seats: list(orNull(text(60)), 10, 2),
    heroSeat: (h) => seat(h) && (x.seats as unknown[])[h as number] === null,
    button: seat,
    actions: list(shape({
      seat, street: oneOf('preflop', 'flop', 'turn', 'river'), kind: oneOf('fold', 'check', 'call', 'raise'), amount: num, toCall: num, pot: num, stack: num,
    } satisfies Record<keyof ActionEvent, Check>), 500),
    shown: list(orNull(hole), seats, seats),
    results: list(shape({ label: text(60), amount: num, winners: list(seat, 10), shares: list(num, 10), hand: orNull(text(200)) } satisfies Record<keyof PotResult, Check>), 20),
    coach: shape({ v: num, notes: list(shape({ i: int(0, 500), level: oneOf('good', 'info', 'warn', 'mistake'), text: text(2000) }), 500) }),
  };
  const have = pick(x, Object.keys(FIELDS));
  return Object.entries(have).every(([k, v]) => FIELDS[k](v)) ? have : {};
}

function readHand(x: unknown): HandRecord | null {
  if (!isObj(x) || !shape(CORE)(x)) return null;
  const extra = { ...(text(50_000)(x.note) && { note: x.note }), ...(id(x.session) && { session: x.session }) };
  return { ...pick(x, Object.keys(CORE)), ...extra, ...newerParts(x) } as unknown as HandRecord;
}

const SESSION: Record<string, Check> = {
  id, startedAt: num, lastAt: num, hands: num, bigBlind: num,
  rows: list(shape({ id: text(60), name: text(60), buyIns: num, boughtIn: num, stack: num }), 10, 1),
};

export interface CheckedPack {
  player: string;
  hands: HandRecord[];
  sessions: TableSession[];
  /** Hands that were damaged and left out. */
  unreadable: number;
}

/** Check a pack from outside. Null when it is not one of ours at all. */
export function readPack(x: unknown): CheckedPack | null {
  if (!isObj(x) || x.app !== APP || x.v !== 1 || !Array.isArray(x.hands) || !Array.isArray(x.sessions)) return null;
  if (x.hands.length > MAX_ENTRIES || x.sessions.length > MAX_ENTRIES) return null;
  const hands = x.hands.map(readHand).filter((h): h is HandRecord => h !== null);
  return {
    player: text(60)(x.player) ? (x.player as string) : 'Player',
    hands,
    sessions: x.sessions.filter((s) => shape(SESSION)(s)).map((s) => pick(s as Obj, Object.keys(SESSION)) as unknown as TableSession),
    unreadable: x.hands.length - hands.length,
  };
}

// ---------------------------------------------------------------------------
// Merging it into the active player's log
// ---------------------------------------------------------------------------

export interface ImportResult {
  /** False when storage was too full; nothing was changed then. */
  ok: boolean;
  added: number;
  already: number;
  /** Oldest hands beyond what the log keeps. */
  leftOut: number;
  unreadable: number;
}

/** Add the hands and sessions this player does not have yet. Doing it twice adds nothing. */
export function importPack(pack: CheckedPack): ImportResult {
  const hands = loadHands();
  const sessions = loadSessions();
  const have = new Set(hands.map((h) => h.id));
  const fresh = [...new Map(pack.hands.filter((h) => !have.has(h.id)).map((h) => [h.id, h])).values()];
  const all = trimHands([...hands, ...fresh].sort((a, b) => b.ts - a.ts));
  const kept = new Set(all);
  const added = fresh.filter((h) => kept.has(h)).map((h) => h.id);
  const result = {
    added: added.length,
    already: pack.hands.filter((h) => have.has(h.id)).length,
    leftOut: hands.length + fresh.length - all.length,
    unreadable: pack.unreadable,
  };
  const saveSessions = (s: TableSession[]) => trySaveJSON(scopedKey(SESSIONS_KEY), s);
  const saved =
    (added.length === 0 || trySaveHands(all)) &&
    (pack.sessions.length === 0 || saveSessions(mergeSessions(sessions, pack.sessions))) &&
    (added.length === 0 || hasRoom(SPARE_CHARS));
  if (!saved) {
    saveHands(hands);
    saveSessions(sessions);
    return { ...result, ok: false, added: 0, leftOut: 0 };
  }
  restoreHands(added);
  return { ...result, ok: true };
}

const count = (n: number, what: string) => `${n.toLocaleString('en-US')} ${what}${n === 1 ? '' : 's'}`;

/** The outcome in words, for this page and the popup alike. */
export function resultText(r: ImportResult, player: string): string {
  if (!r.ok) return 'This browser has no room left for these hands, so nothing was changed. Delete a player you no longer need and try again, or keep the hands in a file.';
  const parts = [
    r.added ? `Added ${count(r.added, 'hand')} to ${player}.` : r.already ? `All ${count(r.already, 'hand')} were already here.` : 'There were no hands to add.',
    r.added && r.already ? `${count(r.already, 'hand')} ${r.already === 1 ? 'was' : 'were'} already here.` : '',
    r.leftOut ? `The oldest ${count(r.leftOut, 'hand')} did not fit: a player keeps the latest ${MAX_HANDS.toLocaleString('en-US')} plus saved ones.` : '',
    r.unreadable ? `${count(r.unreadable, 'hand')} could not be read and ${r.unreadable === 1 ? 'was' : 'were'} skipped.` : '',
  ];
  return parts.filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// The popup on the old address
// ---------------------------------------------------------------------------

/** Only the window we opened, still showing the old address, gets a hearing. */
export function isFromOldPage(e: Pick<MessageEvent, 'origin' | 'source' | 'data'>, popup: unknown): boolean {
  return popup !== null && e.source === popup && e.origin === OLD_ORIGIN && isObj(e.data) && e.data.app === APP;
}

const RETRY_MS = 6000;
const RETRIES = 6;

/**
 * Open the old page and take in what it sends. `onEnd` gets each result, or why
 * there was none. Returns a function that stops listening.
 */
export function bringOldHands(player: string, onEnd: (r: ImportResult | 'blocked' | 'closed') => void): () => void {
  const popup = window.open(OLD_PAGE, 'move-hands', 'popup,width=520,height=680');
  if (!popup) {
    onEnd('blocked');
    return () => {};
  }
  let ready = false;
  let gotHands = false;
  let retries = 0;
  const reply = (m: Obj) => popup.postMessage({ app: APP, ...m }, OLD_ORIGIN);

  const onMessage = (e: MessageEvent) => {
    if (!isFromOldPage(e, popup)) return;
    if (e.data.type === 'ready') {
      ready = true;
      reply({ type: 'hello', player });
    } else if (e.data.type === 'hands') {
      const pack = readPack(e.data.pack);
      if (!pack) return reply({ type: 'result', ok: false, text: 'The hands could not be read, so nothing was changed.' });
      const r = importPack(pack);
      gotHands = true;
      reply({ type: 'result', ok: r.ok, text: resultText(r, player) });
      onEnd(r);
    }
  };
  // A browser that has used Poker Lab before shows its saved copy first, which
  // has no such page and opens the game instead. It updates itself while open,
  // so asking again gets the right page.
  const retry = window.setInterval(() => {
    if (!ready && !popup.closed && retries++ < RETRIES) popup.location.href = OLD_PAGE;
  }, RETRY_MS);
  const watch = window.setInterval(() => {
    if (!popup.closed) return;
    stop();
    if (!gotHands) onEnd('closed');
  }, 500);
  const stop = () => {
    window.clearInterval(retry);
    window.clearInterval(watch);
    window.removeEventListener('message', onMessage);
  };
  window.addEventListener('message', onMessage);
  return stop;
}
