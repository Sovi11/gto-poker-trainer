import type { HoldemHand } from './holdem';

// Bet sizing for the Play table: quick sizes, a sensible starting size, and the
// two prices worth knowing (what a call needs, what a bluff needs). Pure.

/** The betting situation for the player to act. All amounts are chips. */
export interface BetSpot {
  preflop: boolean;
  pot: number; // everything wagered so far, including this street
  currentBet: number; // the bet to match this street
  committed: number; // what you already have in this street
  bigBlind: number;
  minRaiseTo: number;
  maxRaiseTo: number; // all-in
  /** The most any opponent can still put in this street: more than this is never at risk. */
  opponentMax: number;
  /** Opponents who have put in exactly the current bet besides whoever made it (limpers or callers). */
  callers: number;
  /** What a call costs you, capped at your stack. */
  callAmount: number;
  /** The chips a call can actually win (less than the pot when you are short). */
  callWins: number;
}

export function spotFor(hand: HoldemHand): BetSpot {
  const me = hand.players[hand.toActIndex];
  const legal = hand.legalActions();
  const preflop = hand.street === 'preflop';
  const opponents = hand.players.filter((p) => p !== me);
  const live = opponents.filter((p) => !p.folded);
  const matched = live.filter((p) => p.committed === hand.currentBet).length;
  const opened = hand.currentBet > (preflop ? hand.bigBlind : 0);
  const n = hand.players.length;
  const bigBlindSeat = hand.players[(hand.buttonIndex + (n === 2 ? 1 : 2)) % n];
  // Before a raise the big blind has matched its own bet without choosing to.
  const notCallers = opened ? 1 : preflop && bigBlindSeat !== me && !bigBlindSeat.folded ? 1 : 0;
  const after = me.totalCommitted + legal.callAmount;
  return {
    preflop,
    pot: hand.pot,
    currentBet: hand.currentBet,
    committed: me.committed,
    bigBlind: hand.bigBlind,
    minRaiseTo: legal.minRaiseTo,
    maxRaiseTo: legal.maxRaiseTo,
    opponentMax: Math.max(0, ...live.map((p) => p.committed + p.stack)),
    callers: hand.currentBet > 0 ? Math.max(0, matched - notCallers) : 0,
    callAmount: legal.callAmount,
    callWins: me.totalCommitted + opponents.reduce((sum, p) => sum + Math.min(p.totalCommitted, after), 0),
  };
}

const opened = (s: BetSpot) => s.currentBet > (s.preflop ? s.bigBlind : 0);

export function clampSize(to: number, s: BetSpot): number {
  return Math.min(Math.max(Math.round(to), s.minRaiseTo), s.maxRaiseTo);
}

/** The raise-to that is `fraction` of the pot: match the bet first, then add that share of the pot. */
export function potSizeTo(fraction: number, s: BetSpot): number {
  return s.currentBet + fraction * (s.pot + s.currentBet - s.committed);
}

/** How big a raise-to is as a share of the pot (1 = a pot-sized bet or raise). */
export function potFraction(to: number, s: BetSpot): number {
  return (to - s.currentBet) / (s.pot + s.currentBet - s.committed);
}

export interface SizePreset {
  key: string; // its number key
  label: string;
  to: number;
}

/**
 * Quick sizes for this spot, smallest first. Illegal ones are left out, and so is
 * any that is not smaller than a pot-sized raise. The rest keep their keys: 4 is
 * always a pot-sized bet and 5 always all-in, never one for the other.
 */
export function presets(s: BetSpot): SizePreset[] {
  const sizes: [string, number][] = opened(s)
    ? [['2.5×', 2.5 * s.currentBet], ['3×', 3 * s.currentBet], ['4×', 4 * s.currentBet], ['Pot', potSizeTo(1, s)]]
    : s.preflop
      ? [['2.5 BB', 2.5 * s.bigBlind], ['3 BB', 3 * s.bigBlind], ['4 BB', 4 * s.bigBlind], ['Pot', potSizeTo(1, s)]]
      : [['⅓', potSizeTo(1 / 3, s)], ['½', potSizeTo(1 / 2, s)], ['¾', potSizeTo(3 / 4, s)], ['Pot', potSizeTo(1, s)]];
  const out: SizePreset[] = [];
  const pot = Math.round(potSizeTo(1, s));
  sizes.forEach(([label, raw], i) => {
    const to = Math.round(raw);
    if (to < s.minRaiseTo || to >= s.maxRaiseTo || (label !== 'Pot' && to >= pot)) return;
    if (to > (out[out.length - 1]?.to ?? 0)) out.push({ key: `${i + 1}`, label, to });
  });
  return [...out, { key: '5', label: 'All-in', to: s.maxRaiseTo }];
}

/** A normal size to start from: 2.5 BB opens, 3× re-raises (one more per caller), half-pot bets. */
export function defaultSize(s: BetSpot): number {
  if (opened(s)) return clampSize((3 + s.callers) * s.currentBet, s);
  if (s.preflop) return clampSize((2.5 + s.callers) * s.bigBlind, s);
  return clampSize(potSizeTo(1 / 2, s), s);
}

/** Share of the time everyone must fold for a bet with no chance when called to break even. */
export function foldsNeeded(to: number, s: BetSpot): number {
  const risk = Math.max(0, Math.min(to, Math.max(s.opponentMax, s.currentBet)) - s.committed);
  return risk / (risk + s.pot);
}

/** Share of the time a call must win to break even. */
export function callNeeds(s: BetSpot): number {
  return s.callAmount / (s.callAmount + s.callWins);
}
