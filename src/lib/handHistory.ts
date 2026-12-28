import { Card } from '../engine/cards';
import type { ActionEvent, HoldemHand, PotResult } from '../game/holdem';
import { readProfile, writeProfile } from './profiles';
import { scopedKey, trySaveJSON } from './storage';

// Every hand played against the bots is recorded for the active profile, so
// stats and saved hands are just queries over this one log.

export interface HandRecord {
  id: string;
  ts: number;
  /** Hero's hole cards. */
  hole: [Card, Card];
  board: Card[];
  /** Bot ids seated for this hand. */
  bots: string[];
  /** Chips hero won (positive) or lost (negative) on this hand. */
  net: number;
  bigBlind: number;
  /** Hero's total contribution — how big the hand got for us. */
  invested: number;
  sawShowdown: boolean;
  won: boolean;
  /** The hand log, so a saved hand can be replayed action by action. */
  log: { text: string; kind: string }[];
  starred: boolean;
  note?: string;
  // --- Structured record for the coach. Hands recorded before the coach
  // existed have none of these and are simply skipped by it. ---
  /** Bot id in each seat; null is you. */
  seats?: (string | null)[];
  heroSeat?: number;
  button?: number;
  /** Every betting action, in order (see ActionEvent). */
  actions?: ActionEvent[];
  /** Hole cards of the players still in at showdown, by seat (null = folded). */
  shown?: ([Card, Card] | null)[];
  /** Who took each pot (hands recorded before 20 Dec 2026 have none). */
  results?: PotResult[];
  /** The table session this hand belongs to (see lib/ledger). */
  session?: string;
  /** Coach notes, computed once when the hand finished (see coach/notes). */
  coach?: { v: number; notes: { i: number; level: 'good' | 'info' | 'warn' | 'mistake'; text: string }[] };
}

/** Build the record for a finished hand. `seats` gives the bot id per seat (null for you). */
export function recordFromHand(
  hand: HoldemHand,
  seats: (string | null)[],
  heroStart: number,
): Omit<HandRecord, 'id' | 'starred'> {
  const heroSeat = hand.players.findIndex((p) => p.isHuman);
  const hero = hand.players[heroSeat];
  const sawShowdown = hand.players.filter((p) => !p.folded).length > 1;
  return {
    ts: Date.now(),
    hole: hero.hole ?? [0, 0],
    board: [...hand.board],
    bots: seats.filter((s): s is string => s !== null),
    net: hero.stack - heroStart,
    bigBlind: hand.bigBlind,
    invested: hero.totalCommitted,
    sawShowdown,
    won: hand.winners.includes(heroSeat),
    log: hand.log.map((l) => ({ text: l.text, kind: l.kind })),
    seats: [...seats],
    heroSeat,
    button: hand.buttonIndex,
    actions: hand.actions.map((a) => ({ ...a })),
    results: hand.results.map((r) => ({ ...r })),
    shown: sawShowdown ? hand.players.map((p) => (!p.folded && p.hole ? [p.hole[0], p.hole[1]] : null)) : undefined,
  };
}

/** Attach coach notes to a stored hand. */
export function setCoachNotes(id: string, coach: NonNullable<HandRecord['coach']>): void {
  saveHands(loadHands().map((h) => (h.id === id ? { ...h, coach } : h)));
}

export const HANDS_KEY = 'play.hands';
/** Hands deleted here that the cloud copy still has to forget (see lib/handSync). */
export const HANDS_DELETED_KEY = 'play.handsDeleted';
/** Cap the log so localStorage cannot grow without bound during a long grind. A hand is about 3,000 characters; the browser allows about 5 million in all. */
export const MAX_HANDS = 1000;

export function loadHands(): HandRecord[] {
  return readProfile<HandRecord[]>(HANDS_KEY, []);
}

export function saveHands(hands: HandRecord[]): void {
  writeProfile(HANDS_KEY, hands);
}

/** Save the log. False when it does not fit; the stored log is then unchanged. */
export function trySaveHands(hands: HandRecord[]): boolean {
  return trySaveJSON(scopedKey(HANDS_KEY), hands);
}

/** Drop the oldest unstarred hands beyond the cap — a saved hand should never disappear. */
export function trimHands(all: HandRecord[]): HandRecord[] {
  let unstarred = 0;
  return all.length <= MAX_HANDS ? all : all.filter((h) => h.starred || unstarred++ < MAX_HANDS);
}

export function recordHand(rec: Omit<HandRecord, 'id' | 'starred'>): HandRecord {
  const hand: HandRecord = {
    ...rec,
    id: `${rec.ts.toString(36)}${Math.floor(Math.random() * 1e5).toString(36)}`,
    starred: false,
  };
  let all = trimHands([hand, ...loadHands()]); // newest first
  // Storage full (several players share it): let the oldest unsaved hands go rather than lose this one.
  while (!trySaveHands(all)) {
    const spare = all.filter((h) => !h.starred && h !== hand);
    if (spare.length === 0) break;
    const drop = new Set(spare.slice(-Math.ceil(all.length / 10)));
    all = all.filter((h) => !drop.has(h));
  }
  return hand;
}

export function setStarred(id: string, starred: boolean): void {
  saveHands(loadHands().map((h) => (h.id === id ? { ...h, starred } : h)));
}

export function setNote(id: string, note: string): void {
  saveHands(loadHands().map((h) => (h.id === id ? { ...h, note } : h)));
}

/** Remove hands for good, here and (once signed in) in the cloud. */
function removeHands(drop: (h: HandRecord) => boolean): void {
  const all = loadHands();
  const ids = all.filter(drop).map((h) => h.id);
  writeProfile(HANDS_DELETED_KEY, [...readProfile<string[]>(HANDS_DELETED_KEY, []), ...ids].slice(-2000));
  saveHands(all.filter((h) => !drop(h)));
}

export function deleteHand(id: string): void {
  removeHands((h) => h.id === id);
}

export function clearHands(): void {
  removeHands((h) => !h.starred);
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

export interface Stats {
  hands: number;
  net: number;
  /** Big blinds won per 100 hands — the standard win-rate unit. */
  bb100: number;
  won: number;
  showdowns: number;
  showdownWins: number;
  biggestPot: number;
  biggestLoss: number;
}

export function computeStats(hands: HandRecord[]): Stats {
  let net = 0;
  let won = 0;
  let showdowns = 0;
  let showdownWins = 0;
  let biggestPot = 0;
  let biggestLoss = 0;
  let bbSum = 0;

  for (const h of hands) {
    net += h.net;
    if (h.net > 0) won++;
    if (h.sawShowdown) {
      showdowns++;
      if (h.won) showdownWins++;
    }
    if (h.net > biggestPot) biggestPot = h.net;
    if (h.net < biggestLoss) biggestLoss = h.net;
    if (h.bigBlind > 0) bbSum += h.net / h.bigBlind;
  }

  return {
    hands: hands.length,
    net,
    bb100: hands.length > 0 ? (bbSum / hands.length) * 100 : 0,
    won,
    showdowns,
    showdownWins,
    biggestPot,
    biggestLoss,
  };
}

/**
 * Stats split by opponent. A multiway hand counts once for every bot at the
 * table, so these are "results at a table containing X" rather than a clean
 * heads-up win rate — pass headsUpOnly for that.
 */
export function statsByBot(hands: HandRecord[], headsUpOnly = false): Record<string, Stats> {
  const source = headsUpOnly ? hands.filter((h) => h.bots.length === 1) : hands;
  const buckets: Record<string, HandRecord[]> = {};
  for (const h of source) {
    for (const b of h.bots) {
      (buckets[b] ??= []).push(h);
    }
  }
  const out: Record<string, Stats> = {};
  for (const [bot, list] of Object.entries(buckets)) out[bot] = computeStats(list);
  return out;
}

/** Cumulative net chips over time, oldest first — for the results graph. */
export function equityCurve(hands: HandRecord[]): number[] {
  const chronological = [...hands].reverse();
  const curve: number[] = [];
  let running = 0;
  for (const h of chronological) {
    running += h.net;
    curve.push(running);
  }
  return curve;
}
