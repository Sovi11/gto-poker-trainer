// Seats ALLIN at a trainer HoldemHand. This is the tags' own local harness
// (src/arena/local.ts) turned inside out: the trainer engine deals and settles,
// and the bot sees only what the arena showed it — its own hole cards, the
// board, and every action as it happens. Pure: no React, no strategy imports.
import { cardToString } from '../engine/cards';
import type { HoldemHand } from '../game/holdem';
import type { ActionHistoryEntry, BotAction, GameState, Raw } from './protocol';

/** A lifecycle message for a seated bot, in delivery order. */
export type TableEvent =
  | { type: 'match'; msg: Raw }
  | { type: 'round'; msg: Raw }
  | { type: 'turn'; msg: Raw }
  | { type: 'phase'; msg: Raw };

export type EngineAction = { kind: 'fold' | 'check' | 'call' | 'raise'; amount?: number };

export function matchStart(seat: number, bigBlind: number): TableEvent {
  return { type: 'match', msg: { seats: [0, 1].map((s) => ({ seat: s, is_self: s === seat })), game_config: { big_blind: bigBlind } } };
}

/** Feeds one heads-up hand to the bots seated in it. */
export class HandFeed {
  readonly history: ActionHistoryEntry[];

  /** `startStacks` are the stacks before blinds were posted. */
  constructor(readonly hand: HoldemHand, readonly handNumber: number, private readonly startStacks: number[]) {
    if (hand.players.length !== 2) throw new Error('ALLIN plays heads-up only');
    this.history = hand.players.map((p, seat) => ({
      seat,
      action: seat === hand.buttonIndex ? 'post_small_blind' : 'post_big_blind',
      amount: p.committed,
    }));
  }

  roundStart(): TableEvent {
    const h = this.hand;
    return { type: 'round', msg: { state: { hand_number: this.handNumber, dealer_seat: h.buttonIndex, pot: h.pot,
      stacks: [...this.startStacks], post_blind_stacks: h.players.map((p) => p.stack) } } };
  }

  /** What the player to act may do, as the arena would have sent it. */
  state(): GameState {
    const h = this.hand, seat = h.toActIndex, player = h.players[seat], opp = h.players[1 - seat];
    const legal = h.legalActions();
    const valid = [legal.canFold && 'fold', legal.canCheck && 'check', legal.canCall && 'call', legal.canRaise && 'raise'].filter(
      (x): x is string => Boolean(x),
    );
    return {
      handNumber: this.handNumber,
      phase: h.street as GameState['phase'],
      holeCards: [...player.hole!],
      board: [...h.board],
      pot: h.pot,
      yourStack: player.stack,
      opponentStacks: [opp.stack],
      yourSeat: seat,
      dealerSeat: h.buttonIndex,
      toCall: Math.max(0, h.currentBet - player.committed),
      minRaise: legal.minRaiseTo,
      maxRaise: legal.canRaise ? legal.maxRaiseTo : 0,
      validActions: valid,
      actionHistory: [...this.history],
    };
  }

  /**
   * Apply an action for the player to act and return what every seated bot
   * must observe, in order: the turn result, then the new street if one began.
   */
  act(kind: EngineAction['kind'], raiseTo?: number): TableEvent[] {
    const h = this.hand, seat = h.toActIndex, p = h.players[seat];
    const toCall = Math.max(0, h.currentBet - p.committed);
    let action: string = kind, amount = 0, added = 0;
    if (kind === 'call') {
      amount = added = Math.min(toCall, p.stack);
    } else if (kind === 'raise') {
      // Exactly the engine's clamping in HoldemHand.act.
      const target = Math.max(raiseTo ?? h.currentBet + h.minRaise, h.currentBet + h.minRaise);
      const capped = Math.min(target, p.committed + p.stack);
      added = capped - p.committed;
      if (capped <= h.currentBet) { action = 'call'; amount = added; } else amount = capped;
    }
    const stacks = h.players.map((q, i) => (i === seat ? q.stack - added : q.stack));
    const pot = h.pot + added;
    const street = h.street;
    h.act(kind, raiseTo);
    this.history.push({ seat, action, amount });
    const events: TableEvent[] = [{ type: 'turn', msg: { seat, details: { action, amount, pot, stacks, is_timeout: false } } }];
    if (h.street !== street && !h.finished) {
      events.push({ type: 'phase', msg: { state: { phase: h.street, board: h.board.map(cardToString) } } });
    }
    return events;
  }
}

/** Map a bot's protocol action onto the engine; anything not legal becomes check, else fold. */
export function toEngineAction(s: GameState, a: BotAction): EngineAction {
  if (a.action === 'all_in') {
    if (s.validActions.includes('raise')) return { kind: 'raise', amount: s.maxRaise };
    if (s.validActions.includes('call')) return { kind: 'call' };
  } else if (isLegal(s, a)) {
    return a.action === 'raise' ? { kind: 'raise', amount: a.amount } : { kind: a.action };
  }
  return { kind: s.validActions.includes('check') ? 'check' : 'fold' };
}

/** Whether `a` is exactly what the arena accepted: a valid kind, and an integer raise-to within bounds. */
export function isLegal(s: GameState, a: BotAction): boolean {
  if (!s.validActions.includes(a.action)) return false;
  if (a.action !== 'raise') return true;
  return Number.isInteger(a.amount) && a.amount! >= s.minRaise && a.amount! <= s.maxRaise;
}
