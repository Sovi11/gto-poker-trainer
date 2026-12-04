// The slice of the Chipzen bot protocol that ALLIN's strategy reads. The arena
// builds (tags allin-original, allin-hybrid, allin-v2) imported these from the
// @chipzen-ai/bot SDK; the trainer has no transport, so only the plain data
// shapes are kept. Cards are the trainer's ints (0..51), not wire strings.

export type ActionKind = 'fold' | 'check' | 'call' | 'raise' | 'all_in';

export interface BotAction {
  readonly action: ActionKind;
  /** Raise-to total for this street (only for 'raise'). */
  readonly amount?: number;
}

export const Action = {
  fold: (): BotAction => ({ action: 'fold' }),
  check: (): BotAction => ({ action: 'check' }),
  call: (): BotAction => ({ action: 'call' }),
  raiseTo: (amount: number): BotAction => ({ action: 'raise', amount }),
  allIn: (): BotAction => ({ action: 'all_in' }),
};

export interface ActionHistoryEntry {
  readonly seat: number;
  readonly action: string;
  readonly amount?: number;
}

export interface GameState {
  readonly handNumber: number;
  readonly phase: 'preflop' | 'flop' | 'turn' | 'river';
  readonly holeCards: readonly number[];
  readonly board: readonly number[];
  readonly pot: number;
  readonly yourStack: number;
  readonly opponentStacks: readonly number[];
  readonly yourSeat: number;
  readonly dealerSeat: number;
  readonly toCall: number;
  /** Minimum legal raise-to total, or 0 when raising is closed. */
  readonly minRaise: number;
  /** Maximum legal raise-to total (all-in), or 0 when raising is closed. */
  readonly maxRaise: number;
  readonly validActions: readonly string[];
  readonly actionHistory: readonly ActionHistoryEntry[];
}

/** Lifecycle messages, in the wire's snake_case shape the strategy parses. */
export type Raw = Record<string, unknown>;
