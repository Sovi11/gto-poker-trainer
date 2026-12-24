import type { ActionEvent } from '../game/holdem';
import { tablePosition } from '../game/position';
import { boardTable, CARD_A, CARD_B, COMBOS } from '../engine/comboTable';
import type { Position } from '../gto/ranges';
import { handPercentile } from './preflopStrength';

// What each player probably holds, read from everything they did this hand.
// Every one of the 1326 possible hands starts equally likely; each action keeps
// the hands that would have played that way. A big raise keeps few hands, a
// check keeps many. The same tables predict how someone will answer a bet.

/** How a player tends to play, 0..1 each (the matching BotProfile fields). */
export interface Habits {
  tightness: number;
  aggression: number;
  bluffFreq: number;
  station: number;
}

/** Someone we know nothing about: an average small-stakes player. Rarely bluffs with a raise. */
export const TYPICAL: Habits = { tightness: 0.5, aggression: 0.5, bluffFreq: 0.22, station: 0.45 };

export interface SeatView {
  /** null when we have no idea who this is (you). */
  habits: Habits | null;
  stack: number;
  /** Chips in on this street. */
  committed: number;
  folded: boolean;
}

/** Everything a player can see from their chair, apart from their own cards. */
export interface TableView {
  seats: SeatView[];
  button: number;
  bigBlind: number;
  actions: ActionEvent[];
}

export const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
/** 0 below −w, 1 above +w, a straight line between. */
const ramp = (x: number, w: number): number => (x <= -w ? 0 : x >= w ? 1 : (x / w + 1) / 2);

/** Preflop rank of every combo, 0 (worst) to 1 (best). */
export const PREFLOP_RANK: Float32Array = Float32Array.from({ length: COMBOS }, (_, i) => handPercentile([CARD_A[i], CARD_B[i]]));

// ---------------------------------------------------------------------------
// Before the flop
// ---------------------------------------------------------------------------

const POSITION_FACTOR: Record<Position, number> = { UTG: 0.7, MP: 0.82, CO: 1.08, BTN: 1.6, SB: 1.3, BB: 1.0 };

/** Share of all hands a player enters an unraised pot with. A nit plays about 1 in 8, a maniac more than half. */
export function openFraction(h: Habits, pos: Position = 'CO'): number {
  return clamp((0.03 + (1 - h.tightness) * 0.66) * POSITION_FACTOR[pos], 0.04, 0.88);
}

/** Of the hands they enter with, the share they raise. Loose passive players limp the rest. */
export const raiseShare = (h: Habits): number => clamp(0.55 + 0.45 * h.aggression - 1.05 * Math.max(0, h.station - 0.4), 0.1, 0.97);

/** How much they like to limp first in: 0 never, 1 always. */
const limps = (h: Habits): number => clamp((h.station - 0.35) / 0.35, 0, 1);

/** Share of hands they continue with against a normal raise to 3 big blinds. */
export const callFraction = (h: Habits): number => clamp(0.02 + (1 - h.tightness) * 0.24 + h.station * 0.24, 0.03, 0.6);

/** Share of hands they re-raise for value. */
export const threeBetValueFraction = (h: Habits): number => 0.018 + 0.2 * h.aggression * (1 - h.tightness) * (1 - 0.6 * h.station);

export interface PreflopSpot {
  position: Position;
  /** Raises so far. */
  raises: number;
  /** The bet to match, in big blinds. */
  bet: number;
  /** Players who limped or called so far. */
  callers: number;
  /** True for the big blind when nobody raised. */
  free: boolean;
  /** How wide the last raiser plays compared with an average player (1 = average). */
  raiserWidth?: number;
}

export type Odds = [fold: number, passive: number, aggressive: number];

/** Chance to fold, call (or check) and raise a hand of this preflop rank. */
export function preflopOdds(h: Habits, s: PreflopSpot, rank: number): Odds {
  const top = (share: number, w = 0.025) => ramp(rank - (1 - share), Math.min(w, share * 0.6));
  if (s.raises === 0) {
    const open = openFraction(h, s.position);
    const raising = open * raiseShare(h) * (s.callers > 0 ? 0.75 : 1) * (s.free ? 0.8 : 1);
    const strong = top(raising);
    const raise = strong * 0.94;
    if (s.free) return [0, 1 - raise, raise];
    // Behind limpers, or half in from the small blind, most people come along.
    const along = clamp(limps(h) + (s.callers > 0 ? 0.35 : 0) + (s.position === 'SB' ? 0.35 : 0), 0, 1);
    // A hand good enough to raise is never folded: now and then they just call with it.
    const call = Math.max(top(open) * along * (1 - raise), strong - raise);
    return [1 - raise - call, call, raise];
  }
  const width = s.raiserWidth ?? 1;
  if (s.raises === 1) {
    const size = clamp((3 / Math.max(2, s.bet)) ** 0.85, 0.08, 1.25);
    const place = s.position === 'BB' ? 1.9 : s.position === 'SB' ? 0.8 : 1;
    const go = clamp(callFraction(h) * size * place * width * (1 + 0.08 * s.callers), 0.015, 0.75);
    const value = threeBetValueFraction(h) * Math.min(1.1, size + 0.15) * width;
    const bluff = ramp(rank - (1 - go - 0.07), 0.01) * (1 - ramp(rank - (1 - go), 0.01)) * h.bluffFreq * 0.7 * size;
    const raise = clamp(top(value, 0.012) * (0.62 + 0.35 * h.aggression) + bluff, 0, 1);
    const call = top(go) * (1 - raise);
    return [1 - raise - call, call, raise];
  }
  // Facing a re-raise, ranges get tight fast.
  const size = clamp(((s.raises === 2 ? 9 : 22) / Math.max(4, s.bet)) ** 0.7, 0.3, 1.2);
  const base = s.raises === 2 ? 0.05 + 0.16 * (1 - h.tightness) + 0.09 * h.station : 0.02 + 0.03 * (1 - h.tightness) + 0.03 * h.station;
  const go = clamp(base * size * width, 0.012, 0.4);
  const value = (s.raises === 2 ? 0.014 : 0.01) + 0.03 * h.aggression * (1 - h.tightness);
  const raise = top(value, 0.01) * (0.5 + 0.4 * h.aggression);
  const call = top(go, 0.015) * (1 - raise);
  return [1 - raise - call, call, raise];
}

// ---------------------------------------------------------------------------
// After the flop
// ---------------------------------------------------------------------------

export interface PostflopSpot {
  /** Share of the final pot they must pay to call (0 = nothing to call). */
  price: number;
  /** Bets and raises already made on this street. */
  raises: number;
  /** Opponents still in the hand. */
  others: number;
  /** Size of the bet being made, as a share of the pot. */
  size: number;
  river: boolean;
}

/** Chance to fold, call (or check) and bet or raise a hand of strength q (0 worst, 1 best). */
export function postflopOdds(h: Habits, s: PostflopSpot, q: number): Odds {
  const crowd = s.others - 1;
  if (s.price <= 0) {
    const top = (0.24 + 0.26 * h.aggression) * clamp(1.3 - 0.5 * s.size, 0.4, 1.15) * (1 - 0.06 * crowd);
    const value = ramp(q - (1 - top), 0.08) * (0.45 + 0.45 * h.aggression);
    const bluff = (ramp(0.45 - q, 0.12) * h.bluffFreq * 0.75) / (1 + 0.7 * crowd);
    const bet = clamp(Math.max(value, bluff) + 0.12 * h.aggression * h.bluffFreq, 0.01, 0.97);
    return [0, 1 - bet, bet];
  }
  const more = Math.max(0, s.raises - 1);
  const gone = clamp(s.price * 1.1 + 0.27 - 0.3 * h.station + 0.2 * (h.tightness - 0.5) + 0.14 * more + 0.03 * crowd, 0.02, 0.93);
  // Strong hands often just call to keep people in, except on the river, the last chance to get
  // paid. River raises are real: hardly anyone turns a weak hand into one.
  const top = (s.river ? 0.03 + 0.07 * h.aggression : 0.05 + 0.09 * h.aggression) / (1 + 1.3 * more);
  const value = ramp(q - (1 - top), Math.min(0.04, top * 0.6)) * (s.river ? 0.55 + 0.4 * h.aggression : 0.25 + 0.42 * h.aggression);
  const bluff = (ramp(0.4 - q, 0.12) * h.bluffFreq * (s.river ? 0.03 : 0.12)) / (1 + 2 * more) / (1 + crowd);
  const raise = clamp(value + bluff, 0, 0.95);
  const call = ramp(q - gone, 0.07) * (1 - raise);
  return [1 - raise - call, call, raise];
}

/**
 * Strength of every hand as the player holding it feels it: half how it does on
 * this board, half where it sits among the hands they could have here.
 */
export function feltStrength(board: readonly number[], range: Float32Array): Float32Array {
  const { strength, order } = boardTable(board);
  const out = new Float32Array(COMBOS);
  let total = 0;
  for (let k = 0; k < order.length; k++) total += range[order[k]];
  let below = 0;
  for (let k = 0; k < order.length; ) {
    let e = k, w = 0;
    while (e < order.length && strength[order[e]] - strength[order[k]] < 1e-6) w += range[order[e++]];
    const rank = total > 0 ? (below + w / 2) / total : 0.5;
    for (; k < e; k++) out[order[k]] = 0.5 * strength[order[k]] + 0.5 * rank;
    below += w;
  }
  return out;
}

export const seen = (count: ActionEvent['street']): number => ({ preflop: 0, flop: 3, turn: 4, river: 5 })[count];

/** No hand is ever completely ruled out: people do odd things, though hardly ever with a raise. */
const floorOf = (move: 1 | 2): number => (move === 2 ? 0.005 : 0.012);

/**
 * Everyone's likely hands after the actions so far. `know` is how well the
 * reader knows the others' habits (0 = treats everyone as average).
 */
export function readRanges(v: TableView, board: readonly number[], know = 1): Float32Array[] {
  const n = v.seats.length;
  const ranges = v.seats.map(() => new Float32Array(COMBOS).fill(1));
  const live = v.seats.map(() => true);
  const people = v.seats.map((s) => habitsSeen(s.habits, know));
  let street: ActionEvent['street'] = 'preflop';
  let raises = 0, callers = 0, bet = 1, width = 1;
  let put: number[] = new Array(n).fill(0);
  const sb = n === 2 ? v.button : (v.button + 1) % n;
  put[sb] = v.bigBlind / 2;
  put[(sb + 1) % n] = v.bigBlind;
  for (const a of v.actions) {
    if (a.street !== street) {
      street = a.street;
      raises = 0;
      put = new Array(n).fill(0);
    }
    const h = people[a.seat];
    const w = ranges[a.seat];
    if (a.kind === 'fold') { live[a.seat] = false; continue; }
    const move = a.kind === 'raise' ? 2 : 1;
    const floor = floorOf(move);
    if (street === 'preflop') {
      const position = tablePosition(a.seat, n, v.button);
      const spot: PreflopSpot = { position, raises, bet, callers, free: a.toCall === 0, raiserWidth: 1 + (width - 1) * 0.35 };
      // An oversized raise or a shove shows a tighter range than a normal one.
      const to = a.amount / v.bigBlind;
      const normal = raises === 0 ? 4 + callers : bet * 3.5;
      const squeeze = move === 2 && to > normal ? clamp((normal / to) ** 0.6, 0.25, 1) : 1;
      for (let i = 0; i < COMBOS; i++) {
        const r = PREFLOP_RANK[i];
        w[i] *= Math.max(floor, preflopOdds(h, spot, squeeze < 1 ? 1 - (1 - r) / squeeze : r)[move]);
      }
      if (move === 2) { raises++; bet = to; width = clamp(openFraction(h, position) / openFraction(TYPICAL, position), 0.4, 2.2); callers = 0; } else if (a.kind === 'call') callers++;
    } else {
      const flop = board.slice(0, seen(street));
      const q = feltStrength(flop, w);
      const others = live.filter(Boolean).length - 1;
      const toCall = Math.min(a.toCall, a.stack);
      const spot: PostflopSpot = {
        price: toCall / (a.pot + toCall),
        raises,
        others,
        size: move === 2 ? (a.amount - put[a.seat]) / Math.max(1, a.pot) : 0.6,
        river: street === 'river',
      };
      const huge = move === 2 && raises > 0 && spot.size > 1.6;
      for (let i = 0; i < COMBOS; i++) w[i] *= Math.max(floor, postflopOdds(h, spot, huge ? q[i] - 0.03 : q[i])[move]);
      if (move === 2) raises++;
    }
    if (a.kind === 'raise') put[a.seat] = a.amount;
    else if (a.kind === 'call') put[a.seat] += a.amount;
  }
  return ranges;
}

/** Another player's habits as far as this reader has noticed them. */
export function habitsSeen(h: Habits | null, know: number): Habits {
  if (!h) return TYPICAL;
  const mix = (a: number, b: number) => a + (b - a) * know;
  return {
    tightness: mix(TYPICAL.tightness, h.tightness),
    aggression: mix(TYPICAL.aggression, h.aggression),
    bluffFreq: mix(TYPICAL.bluffFreq, h.bluffFreq),
    station: mix(TYPICAL.station, h.station),
  };
}
