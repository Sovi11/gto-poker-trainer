import { Card } from '../engine/cards';
import { ActionEvent, tablePosition } from '../game/holdem';
import { Position } from '../gto/ranges';
import { HandRecord } from '../lib/handHistory';

// Walks a recorded hand's actions and rebuilds the situation at each of your
// decisions: what you faced, from whom, and who had the initiative.

export type PreflopLine = 'open' | 'threebet' | 'call' | 'limp' | 'check' | 'fold';
export type BettingStreet = ActionEvent['street'];

export interface Decision {
  /** Index into the hand's actions. */
  index: number;
  event: ActionEvent;
  street: BettingStreet;
  position: Position;
  /** The board when you acted. */
  board: Card[];
  /** Seats still in the hand when you acted, you excluded. */
  opponents: number[];
  /** Raises made on this street before you acted (preflop: 0 = unopened or limped). */
  streetRaises: number;
  /** Preflop: players who limped before any raise. */
  limpers: number;
  /** Preflop: players who called the current raise before you acted. */
  callers: number;
  /** Seat whose bet or raise you faced (null when only blinds or nothing). */
  aggressor: number | null;
  /** You made the first raise preflop. */
  heroOpened: boolean;
  /** Last preflop raiser, so postflop you know who has the initiative. */
  pfAggressor: number | null;
  firstOnStreet: boolean;
}

export interface Replay {
  hero: number;
  players: number;
  positions: Position[];
  decisions: Decision[];
  /** Each seat's preflop line: the most aggressive thing it did. */
  preflopLine: (PreflopLine | null)[];
  /** The board as dealt by each street. */
  boardAt: Record<BettingStreet, Card[]>;
}

const BOARD_LEN: Record<BettingStreet, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

export function replayHand(rec: HandRecord): Replay | null {
  const { actions, seats, heroSeat, button } = rec;
  if (!actions || !seats || heroSeat === undefined || button === undefined) return null;
  const n = seats.length;
  const positions = seats.map((_, i) => tablePosition(i, n, button));
  const boardAt = {
    preflop: [],
    flop: rec.board.slice(0, 3),
    turn: rec.board.slice(0, 4),
    river: rec.board.slice(0, 5),
  } as Record<BettingStreet, Card[]>;

  const folded = new Set<number>();
  const line: (PreflopLine | null)[] = seats.map(() => null);
  const decisions: Decision[] = [];
  let street: BettingStreet = 'preflop';
  let raises = 0;
  let aggressor: number | null = null;
  let limpers = 0;
  let callers = 0;
  let firstRaiser: number | null = null;
  let pfAggressor: number | null = null;
  const acted = new Set<number>();

  actions.forEach((e, index) => {
    if (e.street !== street) {
      street = e.street;
      raises = 0;
      aggressor = null;
      acted.clear();
    }
    if (e.seat === heroSeat && rec.board.length >= BOARD_LEN[street]) {
      decisions.push({
        index,
        event: e,
        street,
        position: positions[heroSeat],
        board: boardAt[street],
        opponents: seats.map((_, i) => i).filter((i) => i !== heroSeat && !folded.has(i)),
        streetRaises: raises,
        limpers,
        callers,
        aggressor: e.toCall > 0 ? aggressor : null,
        heroOpened: firstRaiser === heroSeat,
        pfAggressor,
        firstOnStreet: !acted.has(heroSeat),
      });
    }

    if (e.kind === 'fold') folded.add(e.seat);
    if (e.kind === 'raise') {
      raises++;
      aggressor = e.seat;
      callers = 0;
      if (street === 'preflop') {
        if (firstRaiser === null) firstRaiser = e.seat;
        pfAggressor = e.seat;
        line[e.seat] = raises === 1 ? 'open' : 'threebet';
      }
    }
    if (street === 'preflop') {
      if (e.kind === 'call') {
        if (raises === 0) {
          limpers++;
          line[e.seat] ??= 'limp';
        } else {
          callers++;
          line[e.seat] ??= 'call';
        }
      }
      if (e.kind === 'check') line[e.seat] ??= 'check';
      if (e.kind === 'fold') line[e.seat] ??= 'fold';
    }
    acted.add(e.seat);
  });

  return { hero: heroSeat, players: n, positions, decisions, preflopLine: line, boardAt };
}
