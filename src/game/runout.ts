import type { HoldemHand, LogEntry } from './holdem';

// Once everyone left is all in, the engine deals the rest of the board and
// settles in one go. The table shows it a street at a time instead; these say
// what to show, and what to keep quiet about until the last card is out.

const BOARD = { preflop: 0, flop: 3, turn: 4, river: 5 } as const;

/** Board sizes to show in turn, from the cards out when the betting ended. Empty when nothing was left to deal. */
export function runout(hand: HoldemHand): number[] {
  const last = hand.actions[hand.actions.length - 1];
  if (!hand.finished || !last || hand.players.filter((p) => !p.folded).length < 2) return [];
  const out = BOARD[last.street];
  return out === 5 ? [] : [0, 3, 4, 5].filter((n) => n >= out);
}

/** The log as it stands with `board` cards out: later streets and the result left off. */
export function logUntil(hand: HoldemHand, board: number): LogEntry[] {
  let streets = [0, 3, 4, 5].indexOf(board);
  const end = hand.log.findIndex((l) => l.kind === 'result' || l.kind === 'info' || (l.kind === 'street' && streets-- <= 0));
  return end < 0 ? hand.log : hand.log.slice(0, end);
}
