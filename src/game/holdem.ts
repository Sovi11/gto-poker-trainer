import { Card, fullDeck, shuffle, mulberry32 } from '../engine/cards';
import { describeHand, evaluateBest } from '../engine/evaluator';
import { Action, DecisionContext, decide } from '../bots/decision';
import { BotProfile } from '../bots/personalities';
import type { Habits, TableView } from '../bots/reads';
import { Position } from '../gto/ranges';
import { tablePosition } from './position';

export { tablePosition };

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';

export interface Player {
  id: string;
  name: string;
  isHuman: boolean;
  bot?: BotProfile;
  habits?: Habits;
  stack: number;
  hole: [Card, Card] | null;
  committed: number; // chips put into the pot this street
  totalCommitted: number; // chips put into the pot this hand
  folded: boolean;
  allIn: boolean;
  hasActed: boolean; // acted since last raise this street
  mayRaise: boolean; // betting is open to this player (cleared by an incomplete all-in)
  lastAction: string | null; // display label for the seat ("CALL 40", "FOLD", …)
}

export interface HandConfig {
  /** `habits`: how a human has been playing, if the bots have seen enough to tell. */
  players: { id: string; name: string; isHuman: boolean; bot?: BotProfile; habits?: Habits; stack: number }[];
  smallBlind: number;
  bigBlind: number;
  buttonIndex: number;
  seed?: number;
}

export interface LogEntry {
  text: string;
  kind: 'action' | 'street' | 'result' | 'info';
}

/**
 * One betting decision, recorded as it happened, so a finished hand can be
 * analysed (by the coach) without re-parsing the text log. Blinds are not events.
 */
export interface ActionEvent {
  seat: number;
  street: Exclude<Street, 'showdown'>;
  /** What the action did: an all-in for less than a call is recorded as a call. */
  kind: 'fold' | 'check' | 'call' | 'raise';
  /** Raise: the total committed this street afterwards (the new bet). Call: chips added. */
  amount: number;
  /** Chips the player owed before acting (0 = checked to). */
  toCall: number;
  /** Pot before the action, including bets already made this street. */
  pot: number;
  /** Stack behind before the action. */
  stack: number;
}

/** One pot and who took it. A hand has a main pot, plus a side pot for each short all-in. */
export interface PotResult {
  label: string; // "Pot", "Main pot", "Side pot", "Side pot 2"…
  amount: number;
  /** Seats that took it. More than one means the pot was split. */
  winners: number[];
  /** Chips each of `winners` got, in the same order. */
  shares: number[];
  /** The winning hand in words, or null when everyone else had folded. */
  hand: string | null;
}

export class HoldemHand {
  players: Player[];
  deck: Card[];
  board: Card[] = [];
  street: Street = 'preflop';
  pot = 0;
  smallBlind: number;
  bigBlind: number;
  buttonIndex: number;
  currentBet = 0; // highest committed this street
  minRaise: number; // minimum legal raise increment
  toActIndex = -1;
  lastAggressor = -1;
  log: LogEntry[] = [];
  /** Every betting action this hand, in order. */
  actions: ActionEvent[] = [];
  finished = false;
  /** Every seat that won a pot (not a seat that only got its own uncalled bet back). */
  winners: number[] = [];
  /** Who took each pot, main pot first. Empty until the hand is over. */
  results: PotResult[] = [];
  private rng: () => number;

  constructor(cfg: HandConfig) {
    this.smallBlind = cfg.smallBlind;
    this.bigBlind = cfg.bigBlind;
    this.minRaise = cfg.bigBlind;
    this.buttonIndex = cfg.buttonIndex;
    this.rng = mulberry32((cfg.seed ?? Date.now()) >>> 0);
    this.deck = shuffle(fullDeck(), this.rng);

    this.players = cfg.players.map((p) => ({
      id: p.id,
      name: p.name,
      isHuman: p.isHuman,
      bot: p.bot,
      habits: p.habits,
      stack: p.stack,
      hole: null,
      committed: 0,
      totalCommitted: 0,
      folded: false,
      allIn: false,
      hasActed: false,
      mayRaise: true,
      lastAction: null,
    }));

    this.deal();
    this.postBlinds();
  }

  private deal(): void {
    let d = 0;
    for (const p of this.players) {
      p.hole = [this.deck[d++], this.deck[d++]];
    }
    this.deckIndex = d;
  }

  private deckIndex = 0;

  private n(): number {
    return this.players.length;
  }

  private nextActive(from: number): number {
    const n = this.n();
    for (let i = 1; i <= n; i++) {
      const idx = (from + i) % n;
      const p = this.players[idx];
      if (!p.folded && !p.allIn) return idx;
    }
    return -1;
  }

  private postBlinds(): void {
    const n = this.n();
    const sbIdx = n === 2 ? this.buttonIndex : (this.buttonIndex + 1) % n;
    const bbIdx = n === 2 ? (this.buttonIndex + 1) % n : (this.buttonIndex + 2) % n;
    this.postBlind(sbIdx, this.smallBlind, 'small blind');
    this.postBlind(bbIdx, this.bigBlind, 'big blind');
    this.currentBet = this.bigBlind;
    this.minRaise = this.bigBlind;
    this.lastAggressor = bbIdx;
    // First to act preflop is left of BB (UTG); heads-up it's the button/SB.
    this.toActIndex = this.nextActive(bbIdx);
  }

  private postBlind(idx: number, amount: number, label: string): void {
    const p = this.players[idx];
    const post = Math.min(amount, p.stack);
    p.stack -= post;
    p.committed += post;
    p.totalCommitted += post;
    this.pot += post;
    if (p.stack === 0) p.allIn = true;
    this.log.push({ text: `${p.name} ${verb(p, 'post')} ${label} ${post}.`, kind: 'action' });
  }

  get currentPlayer(): Player | null {
    if (this.toActIndex < 0) return null;
    return this.players[this.toActIndex];
  }

  // Legal actions for the player to act.
  legalActions(): { canFold: boolean; canCheck: boolean; canCall: boolean; callAmount: number; canRaise: boolean; minRaiseTo: number; maxRaiseTo: number } {
    const p = this.players[this.toActIndex];
    const toCall = this.currentBet - p.committed;
    const canCheck = toCall <= 0;
    const canCall = toCall > 0 && p.stack > 0;
    const minRaiseTo = this.currentBet + this.minRaise;
    const maxRaiseTo = p.committed + p.stack; // all-in
    // Someone has to be able to answer a raise: with everyone else all in, it is call or fold.
    const answerable = this.players.some((q) => q !== p && !q.folded && !q.allIn);
    const canRaise = p.stack > toCall && p.mayRaise && answerable;
    return {
      canFold: toCall > 0,
      canCheck,
      canCall,
      callAmount: Math.min(toCall, p.stack),
      canRaise,
      minRaiseTo: Math.min(minRaiseTo, maxRaiseTo),
      maxRaiseTo,
    };
  }

  // Apply an action for the current player. `raiseTo` is the total committed
  // amount this street for a raise (e.g. raise to 30).
  act(kind: 'fold' | 'check' | 'call' | 'raise', raiseTo?: number): void {
    if (this.finished) return;
    const idx = this.toActIndex;
    const p = this.players[idx];
    const toCall = this.currentBet - p.committed;
    const event: ActionEvent = {
      seat: idx,
      street: this.street as ActionEvent['street'],
      kind,
      amount: 0,
      toCall: Math.max(0, toCall),
      pot: this.pot,
      stack: p.stack,
    };

    if (kind === 'fold') {
      p.folded = true;
      p.lastAction = 'FOLD';
      this.log.push({ text: `${p.name} ${verb(p, 'fold')}.`, kind: 'action' });
    } else if (kind === 'check') {
      p.lastAction = 'CHECK';
      this.log.push({ text: `${p.name} ${verb(p, 'check')}.`, kind: 'action' });
    } else if (kind === 'call') {
      const amt = Math.min(toCall, p.stack);
      this.commit(p, amt);
      event.amount = amt;
      p.lastAction = `CALL ${amt}`;
      this.log.push({ text: `${p.name} ${verb(p, 'call')} ${amt}.`, kind: 'action' });
    } else if (kind === 'raise') {
      const target = Math.max(raiseTo ?? this.currentBet + this.minRaise, this.currentBet + this.minRaise);
      const capped = Math.min(target, p.committed + p.stack);
      const add = capped - p.committed;
      this.commit(p, add);
      const raiseIncrement = capped - this.currentBet;

      if (raiseIncrement <= 0) {
        // All-in for less than a full call: an undercall, not a raise. The
        // current bet is unchanged and the action is not reopened.
        p.lastAction = 'ALL-IN';
        event.kind = 'call';
        event.amount = add;
        this.log.push({ text: `${p.name} ${verb(p, 'call')} ${add} and ${p.isHuman ? 'are' : 'is'} all-in.`, kind: 'action' });
      } else {
        event.amount = capped;
        const fullRaise = raiseIncrement >= this.minRaise;
        const opening = this.currentBet === 0; // before the flop the blinds are a bet, so it is a raise
        this.currentBet = capped;
        this.lastAggressor = idx;
        if (fullRaise) {
          // A legal full raise reopens the betting for everyone behind.
          this.minRaise = raiseIncrement;
          for (const q of this.players) if (q !== p && !q.folded && !q.allIn) {
            q.hasActed = false;
            q.mayRaise = true;
          }
        } else {
          // An all-in raise smaller than a full raise does NOT reopen the
          // betting: players who already acted may call the extra or fold, but
          // they cannot re-raise. The minimum raise is left unchanged.
          for (const q of this.players) if (q !== p && !q.folded && !q.allIn && q.hasActed) {
            q.hasActed = false;
            q.mayRaise = false;
          }
        }
        const what = opening ? verb(p, 'bet') : `${verb(p, 'raise')} to`;
        const allInTag = p.allIn ? ` and ${p.isHuman ? 'are' : 'is'} all-in` : '';
        p.lastAction = p.allIn ? 'ALL-IN' : `${opening ? 'BET' : 'RAISE'} ${capped}`;
        this.log.push({ text: `${p.name} ${what} ${capped}${allInTag}.`, kind: 'action' });
      }
    }

    p.hasActed = true;
    this.actions.push(event);
    this.advance();
  }

  private commit(p: Player, amount: number): void {
    const a = Math.min(amount, p.stack);
    p.stack -= a;
    p.committed += a;
    p.totalCommitted += a;
    this.pot += a;
    if (p.stack === 0) p.allIn = true;
  }

  private activeNotAllIn(): Player[] {
    return this.players.filter((p) => !p.folded && !p.allIn);
  }

  private inHand(): Player[] {
    return this.players.filter((p) => !p.folded);
  }

  private streetClosed(): boolean {
    const contenders = this.players.filter((p) => !p.folded && !p.allIn);
    if (contenders.length === 0) return true;
    for (const p of contenders) {
      if (!p.hasActed) return false;
      if (p.committed !== this.currentBet) return false;
    }
    return true;
  }

  private advance(): void {
    // Only one player left -> award pot.
    if (this.inHand().length === 1) {
      this.finishHand();
      return;
    }

    if (this.streetClosed()) {
      this.nextStreet();
      return;
    }

    // find next to act
    let idx = this.nextActive(this.toActIndex);
    // skip players who've already matched and acted (shouldn't happen if streetClosed false)
    this.toActIndex = idx;
    if (this.toActIndex === -1) {
      this.nextStreet();
    }
  }

  private nextStreet(): void {
    // reset street state
    for (const p of this.players) {
      p.committed = 0;
      p.hasActed = false;
      p.mayRaise = true;
      if (!p.folded) p.lastAction = null; // folds stay visible for the hand
    }
    this.currentBet = 0;
    this.minRaise = this.bigBlind;

    // If <=1 players can still act, run out the board to showdown.
    const canAct = this.activeNotAllIn().length;

    if (this.street === 'preflop') {
      this.street = 'flop';
      this.board.push(this.deck[this.deckIndex++], this.deck[this.deckIndex++], this.deck[this.deckIndex++]);
      this.log.push({ text: `FLOP  ${this.boardStr()}  (pot ${this.pot})`, kind: 'street' });
    } else if (this.street === 'flop') {
      this.street = 'turn';
      this.board.push(this.deck[this.deckIndex++]);
      this.log.push({ text: `TURN  ${this.boardStr()}  (pot ${this.pot})`, kind: 'street' });
    } else if (this.street === 'turn') {
      this.street = 'river';
      this.board.push(this.deck[this.deckIndex++]);
      this.log.push({ text: `RIVER  ${this.boardStr()}  (pot ${this.pot})`, kind: 'street' });
    } else if (this.street === 'river') {
      this.finishHand();
      return;
    }

    if (canAct <= 1) {
      // No more betting possible; deal remaining streets then showdown.
      if (this.street !== 'river') {
        this.nextStreet();
        return;
      }
      this.finishHand();
      return;
    }

    // action starts left of button (or BB heads-up)
    this.toActIndex = this.nextActive(this.buttonIndex);
  }

  private boardStr(): string {
    return this.board.map((c) => cardLabel(c)).join(' ');
  }

  // Coarse table position for a seat, used to widen/narrow bot preflop ranges.
  positionOf(idx: number): Position {
    return tablePosition(idx, this.n(), this.buttonIndex);
  }

  private finishHand(): void {
    this.street = 'showdown';
    this.returnUncalled();
    const contenders = this.inHand();
    if (contenders.length === 1) {
      this.pay('Pot', this.pot, [contenders[0]], null);
    } else {
      this.awardPots(contenders);
    }
    this.winners = Array.from(new Set(this.results.flatMap((r) => r.winners)));
    this.pot = 0;
    this.finished = true;
    this.toActIndex = -1;
  }

  // The part of the biggest bet that nobody matched was never at risk: it goes
  // back to the bettor and is not a pot anyone won.
  private returnUncalled(): void {
    const byChips = this.players.slice().sort((a, b) => b.totalCommitted - a.totalCommitted);
    const [top, next] = byChips;
    const extra = top.totalCommitted - (next?.totalCommitted ?? 0);
    if (extra <= 0 || top.folded) return;
    top.stack += extra;
    top.totalCommitted -= extra;
    top.committed = Math.max(0, top.committed - extra);
    this.pot -= extra;
    this.log.push({ text: `Uncalled ${extra} goes back to ${top.isHuman ? 'you' : top.name}.`, kind: 'info' });
  }

  private awardPots(contenders: Player[]): void {
    const scores = new Map<Player, number>();
    for (const p of contenders) scores.set(p, evaluateBest([p.hole![0], p.hole![1], ...this.board]));

    // Slice the chips at every all-in amount (folded chips count), then merge
    // slices the same players are fighting for: each is one real pot.
    const levels = Array.from(new Set(this.players.map((p) => p.totalCommitted).filter((x) => x > 0))).sort((a, b) => a - b);
    const pots: { amount: number; eligible: Player[] }[] = [];
    let prev = 0;
    for (const level of levels) {
      const amount = this.players.reduce((sum, p) => sum + Math.min(p.totalCommitted, level) - Math.min(p.totalCommitted, prev), 0);
      const eligible = contenders.filter((p) => p.totalCommitted >= level);
      const last = pots[pots.length - 1];
      if (last && (eligible.length === 0 || eligible.length === last.eligible.length)) last.amount += amount;
      else pots.push({ amount, eligible });
      prev = level;
    }

    pots.forEach(({ amount, eligible }, i) => {
      const best = Math.max(...eligible.map((p) => scores.get(p)!));
      const label = pots.length === 1 ? 'Pot' : i === 0 ? 'Main pot' : pots.length === 2 ? 'Side pot' : `Side pot ${i}`;
      const winners = eligible.filter((p) => scores.get(p) === best);
      this.pay(label, amount, winners, eligible.length > 1 ? describeHand(best) : null);
    });
  }

  private pay(label: string, amount: number, winners: Player[], hand: string | null): void {
    const base = Math.floor(amount / winners.length);
    const odd = amount - base * winners.length; // odd chips go one each to the first winners
    const shares = winners.map((w, i) => {
      const share = base + (i < odd ? 1 : 0);
      w.stack += share;
      return share;
    });
    this.results.push({ label, amount, winners: winners.map((w) => this.players.indexOf(w)), shares, hand });
    const names = joinNames(winners.map((w) => w.name));
    const does = winners.length > 1 ? 'split' : verb(winners[0], 'win');
    const pot = label === 'Pot' ? `${amount}` : `the ${label.toLowerCase()} of ${amount}`;
    this.log.push({ text: `${names} ${does} ${pot}${hand ? ` with ${hand}` : ' (everyone else folded)'}.`, kind: 'result' });
  }

  /** What everyone at the table can see: who did what, the chips, and how each bot tends to play. */
  view(): TableView {
    return {
      seats: this.players.map((q) => ({ habits: q.bot ?? q.habits ?? null, stack: q.stack, committed: q.committed, folded: q.folded })),
      button: this.buttonIndex,
      bigBlind: this.bigBlind,
      actions: this.actions,
    };
  }

  // Drive the current bot to act. Returns the action taken, or null if it's a
  // human's turn or the hand is over.
  stepBot(): Action | null {
    if (this.finished || this.toActIndex < 0) return null;
    const p = this.players[this.toActIndex];
    if (p.isHuman || !p.bot) return null;

    const toCall = this.currentBet - p.committed;
    const legal = this.legalActions();
    const ctx: DecisionContext = {
      hole: p.hole!,
      board: this.board,
      pot: this.pot,
      toCall,
      stack: p.stack,
      minRaise: this.currentBet + this.minRaise,
      bigBlind: this.bigBlind,
      position: this.positionOf(this.toActIndex),
      facingRaise: this.street === 'preflop' && this.currentBet > this.bigBlind,
      canRaise: legal.canRaise,
      seat: this.toActIndex,
      view: this.view(),
    };
    const action = decide(ctx, p.bot, this.rng);

    if (action.type === 'fold') this.act('fold');
    else if (action.type === 'check') this.act('check');
    else if (action.type === 'call') this.act('call');
    else if (action.type === 'bet' || action.type === 'raise') {
      // action.amount is the total committed-this-street target (bet size when
      // unopened, or raise-to amount when facing a bet).
      this.act('raise', action.amount);
    }
    return action;
  }

  isHumanTurn(): boolean {
    return !this.finished && this.toActIndex >= 0 && this.players[this.toActIndex].isHuman;
  }
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "You call" but "Finn calls". */
function verb(p: Player, word: string): string {
  return p.isHuman ? word : `${word}s`;
}

function cardLabel(c: Card): string {
  const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  const suits = ['♣', '♦', '♥', '♠'];
  return ranks[c % 13] + suits[Math.floor(c / 13)];
}
