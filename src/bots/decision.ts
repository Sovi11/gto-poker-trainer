import { Card } from '../engine/cards';
import { boardTable, CARD_A, CARD_B, comboIndex, COMBOS } from '../engine/comboTable';
import { Position } from '../gto/ranges';
import { BotProfile } from './personalities';
import { handPercentile } from './preflopStrength';
import { clamp, feltStrength, habitsSeen, Odds, openFraction, postflopOdds, preflopOdds, PreflopSpot, readRanges, TableView, TYPICAL } from './reads';

// How a bot plays its hand. It works like a real player:
//   1. read everyone's likely cards from what they did (reads.ts),
//   2. price every option — fold, call, a few bet sizes — in chips,
//   3. take the best one, bent by its habits: some can't fold, some can't stop
//      betting, some see monsters everywhere.

export { callFraction, openFraction, threeBetValueFraction } from './reads';

export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface Action {
  type: ActionType;
  amount: number; // chips put in for a call; the street total ("raise to") for a bet or raise
}

export interface DecisionContext {
  hole: [Card, Card];
  board: Card[]; // 0,3,4,5 cards
  pot: number;
  toCall: number; // chips needed to call (0 = checked to)
  stack: number; // bot's remaining stack
  minRaise: number; // minimum legal raise total (raise-to)
  bigBlind: number;
  position?: Position; // table position, drives preflop range width
  facingRaise?: boolean; // preflop: a raise above the big blind is in front of us
  canRaise?: boolean; // betting is open to us (false after an incomplete all-in)
  /** Everything the bot can see: who did what, and the stacks. Without it, it assumes one unknown opponent. */
  view?: TableView;
  seat?: number;
}

export interface Option {
  type: 'fold' | 'check' | 'call' | 'raise';
  /** Street total this option leaves us with. */
  to: number;
  /** Chips it is worth on average, against what we think they hold (fold = 0). */
  ev: number;
  /** Chance to win if it is called (or as things stand). */
  equity: number;
}

export function decide(ctx: DecisionContext, bot: BotProfile, rng: () => number = Math.random): Action {
  return ctx.board.length === 0 ? preflopDecide(ctx, bot, rng) : postflopDecide(ctx, bot, rng);
}

const reading = (bot: BotProfile): number => bot.reading ?? 0.8;
/** How well it tells players apart: 1 plays the player, 0 plays everyone the same way. */
const knows = (bot: BotProfile): number => clamp((reading(bot) - 0.6) / 0.35, 0, 1);

/** The table as this bot sees it, or a stand-in when only the basics are known. */
function tableOf(ctx: DecisionContext, bot: BotProfile): { view: TableView; seat: number } {
  if (ctx.view && ctx.seat !== undefined) return { view: ctx.view, seat: ctx.seat };
  const me = { habits: bot, stack: ctx.stack, committed: 0, folded: false };
  return { view: { seats: [me, { habits: null, stack: ctx.stack, committed: ctx.toCall, folded: false }], button: 0, bigBlind: ctx.bigBlind, actions: [] }, seat: 0 };
}

/**
 * Everyone's likely hands in this bot's eyes. A sharp reader uses every action
 * in full; a fish mostly looks at its own cards; a nit fears the worst.
 */
function opponentsOf(view: TableView, board: Card[], bot: BotProfile): Float32Array[] {
  const skill = reading(bot);
  const ranges = readRanges(view, board, knows(bot));
  if (skill !== 1) for (const r of ranges) for (let i = 0; i < COMBOS; i++) r[i] = r[i] ** skill;
  return ranges;
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

/** What the chance to beat them on a finished board is worth on later streets, in bets won or lost. */
const later = (beat: number): number => (beat > 0.75 ? (0.45 * (beat - 0.75)) / 0.25 : beat > 0.3 ? -0.08 : 0);

/**
 * Prices leaving `to` chips in on this street. Everyone who still owes chips
 * answers the way their habits say; the rest are along for the ride.
 */
function price(ctx: DecisionContext, view: TableView, seat: number, ranges: Float32Array[], felt: Float32Array[], to: number, know = 1): { ev: number; equity: number; allFold: number } {
  const table = boardTable(ctx.board);
  const me = view.seats[seat];
  const mine = comboIndex(ctx.hole[0], ctx.hole[1]);
  const add = Math.min(to - me.committed, ctx.stack);
  const total = me.committed + add;
  const raising = add > ctx.toCall;
  const raises = view.actions.filter((a) => a.kind === 'raise' && a.street === streetOf(ctx.board)).length + (raising ? 1 : 0);
  const foes = view.seats.map((s, i) => ({ s, i })).filter(({ s, i }) => i !== seat && !s.folded);
  // Chips put in beyond what we can match are not ours to win.
  const pot = ctx.pot - foes.reduce((x, { s }) => x + Math.max(0, s.committed - total), 0);

  const people = foes.map(({ s, i }) => {
    const owes = clamp(total - s.committed, 0, s.stack);
    const w = ranges[i];
    const call = new Float32Array(COMBOS);
    const raise = new Float32Array(COMBOS);
    let all = 0, calls = 0, reraises = 0;
    const spot = { price: owes / (ctx.pot + add + owes), raises, others: foes.length, size: 0.6, river: ctx.board.length === 5 };
    const h = habitsSeen(s.habits, know);
    const canRaise = owes > 0 && s.stack > owes && ctx.stack > add;
    for (let c = 0; c < COMBOS; c++) {
      if (w[c] <= 0 || table.strength[c] < 0) continue;
      if (CARD_A[c] === ctx.hole[0] || CARD_B[c] === ctx.hole[0] || CARD_A[c] === ctx.hole[1] || CARD_B[c] === ctx.hole[1]) continue;
      all += w[c];
      if (owes <= 0) { call[c] = w[c]; calls += w[c]; continue; }
      const o: Odds = postflopOdds(h, spot, felt[i][c]);
      const r = canRaise ? o[2] : 0;
      raise[c] = w[c] * r;
      call[c] = w[c] * (o[1] + o[2] - r);
      calls += call[c];
      reraises += raise[c];
    }
    all = all || 1;
    return { owes, call, raise, calls: calls / all, raises: reraises / all, stack: s.stack };
  });

  let won = 0, future = 0, equity = 0, seen = 0;
  const vsRaise = people.map(() => 0);
  const left = ctx.stack - add;
  const potNext = pot + add + people.reduce((x, p) => x + p.owes * p.calls, 0);
  const nextBet = ctx.board.length < 5 ? Math.min(left, 0.6 * potNext, Math.max(0, ...people.map((p) => p.stack - p.owes))) : 0;
  const beat = new Float64Array(people.length);
  for (let r = 0; r < table.runs; r++) {
    const at = r * COMBOS;
    const score = table.scores[at + mine];
    if (score < 0) continue;
    seen++;
    let all = 1, tough = 1;
    for (let j = 0; j < people.length; j++) {
      const p = people[j];
      let w = 0, t = 0, wr = 0, tr = 0;
      for (let c = 0; c < COMBOS; c++) {
        const x = p.call[c], y = p.raise[c];
        if (x === 0 && y === 0) continue;
        const s = table.scores[at + c];
        if (s < 0) continue;
        t += x; tr += y;
        if (s < score) { w += x; wr += y; } else if (s === score) { w += x / 2; wr += y / 2; }
      }
      const e = t > 0 ? w / t : 0;
      if (tr > 0) vsRaise[j] += wr / tr;
      beat[j] = e;
      const cont = p.calls / Math.max(1e-9, 1 - p.raises);
      all *= 1 - cont + cont * e;
      tough *= e;
    }
    // Chips won: the pot, plus each caller's chips when they call and lose.
    let chips = all * (pot + add);
    for (let j = 0; j < people.length; j++) {
      const p = people[j];
      if (!p.owes) continue;
      const cont = p.calls / Math.max(1e-9, 1 - p.raises);
      let rest = 1;
      for (let k = 0; k < people.length; k++) if (k !== j) {
        const q = people[k].calls / Math.max(1e-9, 1 - people[k].raises);
        rest *= 1 - q + q * beat[k];
      }
      chips += p.owes * cont * beat[j] * rest;
    }
    won += chips;
    equity += tough;
    future += later(tough) * nextBet;
  }
  seen = seen || 1;
  const allFold = people.reduce((x, p) => x * Math.max(0, 1 - p.calls - p.raises), 1);
  let ev = (won + future * (1 - allFold)) / seen - add;
  // If someone comes over the top, we carry on only when it pays.
  const quiet = people.reduce((x, p) => x * (1 - p.raises), 1);
  if (quiet < 1) {
    let come = 0, weight = 0;
    people.forEach((p, j) => {
      if (p.raises <= 0) return;
      const more = Math.min(left, p.stack - p.owes, 0.9 * (pot + 2 * add));
      come += p.raises * Math.max(-add, (vsRaise[j] / seen) * (pot + 2 * add + 2 * more) - add - more);
      weight += p.raises;
    });
    ev = quiet * ev + (1 - quiet) * (come / weight);
  }
  return { ev, equity: equity / seen, allFold };
}

const streetOf = (board: Card[]) => (board.length === 0 ? 'preflop' : board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river');

/** Bets people actually make: whole small blinds, not 107. */
const round = (x: number, bigBlind: number): number => { const step = Math.max(1, bigBlind / 2) * (x > bigBlind * 40 ? 5 : 1); return Math.round(x / step) * step; };

/** Every option after the flop with its price in chips. */
export function options(ctx: DecisionContext, bot: BotProfile, sizes: number[] = [0.5, 0.75, 1.1]): Option[] {
  const { view, seat } = tableOf(ctx, bot);
  const ranges = opponentsOf(view, ctx.board, bot);
  const felt = ranges.map((r, i) => (i === seat || view.seats[i].folded ? r : feltStrength(ctx.board, r)));
  const me = view.seats[seat];
  const at = (to: number) => price(ctx, view, seat, ranges, felt, to, knows(bot));
  const list: Option[] = [];
  const pay = Math.min(ctx.toCall, ctx.stack);
  if (ctx.toCall > 0) list.push({ type: 'fold', to: me.committed, ev: 0, equity: 0 });
  const stay = at(me.committed + pay);
  list.push({ type: ctx.toCall > 0 ? 'call' : 'check', to: me.committed + pay, ev: stay.ev, equity: stay.equity });
  const all = me.committed + ctx.stack;
  // No point betting more than anyone left can put in.
  const cap = Math.min(all, Math.max(0, ...view.seats.filter((s, i) => i !== seat && !s.folded).map((s) => s.committed + s.stack)));
  if ((ctx.canRaise ?? true) && ctx.stack > ctx.toCall && cap > me.committed + ctx.toCall) {
    const tos = new Set<number>();
    for (const f of sizes) {
      let to = round(me.committed + ctx.toCall + (ctx.pot + ctx.toCall) * f, ctx.bigBlind);
      to = Math.max(to, Math.min(ctx.minRaise, all));
      tos.add(to >= cap * 0.7 ? Math.max(cap, Math.min(ctx.minRaise, all)) : to);
    }
    for (const to of tos) {
      const p = at(to);
      list.push({ type: 'raise', to, ev: p.ev, equity: p.equity });
    }
  }
  return list;
}

// ---------------------------------------------------------------------------
// After the flop
// ---------------------------------------------------------------------------

function postflopDecide(ctx: DecisionContext, bot: BotProfile, rng: () => number): Action {
  const mood = bot.betSizing * (0.85 + rng() * 0.3);
  const raises = ctx.toCall > 0;
  const list = options(ctx, bot, raises ? [mood * 0.85, mood * 1.35] : [mood * 0.6, mood, mood * 1.45]);
  // Bluffing takes nerve: most people only do it some of the time, rarely with a raise.
  const river = ctx.board.length === 5;
  const bluffs = rng() < bot.bluffFreq * (raises ? (river ? 0.15 : 0.3) : 1.1);
  // And strong hands sometimes play dead, most of all against a bet with cards still to come.
  const traps = rng() < (raises && !river ? 0.65 - 0.4 * bot.aggression : 0.3 * (1 - bot.aggression));
  const me = tableOf(ctx, bot).view.seats[ctx.seat ?? 0].committed + ctx.toCall;
  const swing = 0.03 + 0.12 * bot.tilt;
  let best = list[0];
  let top = -Infinity;
  for (const o of list) {
    let v = o.ev;
    if (o.type === 'raise') {
      const weak = o.equity < (river ? 0.5 : 0.36);
      if (weak && !bluffs) continue;
      if (weak) v += (raises ? 0.45 : 0.9) * bot.bluffFreq ** 1.5 * ctx.pot;
      if (traps) v -= 0.25 * ctx.pot;
      v += (bot.aggression - 0.62) * 0.3 * ctx.pot - 0.16 * Math.abs(Math.log((o.to - me) / (ctx.pot * mood))) * ctx.pot;
    } else if (o.type === 'call') {
      // Curiosity: a station pays to see it, a nit gives up the close ones.
      v += (bot.station - 0.35) * 0.2 * Math.min(ctx.toCall, ctx.stack, ctx.pot) - Math.max(0, bot.tightness - 0.7) * 0.5 * ctx.toCall;
    }
    v += (rng() + rng() + rng() - 1.5) * swing * ctx.pot;
    if (v > top) { top = v; best = o; }
  }
  return asAction(best, ctx);
}

function asAction(o: Option, ctx: DecisionContext): Action {
  if (o.type === 'raise') return { type: ctx.toCall > 0 ? 'raise' : 'bet', amount: o.to };
  if (o.type === 'call') return { type: 'call', amount: Math.min(ctx.toCall, ctx.stack) };
  return { type: o.type, amount: 0 };
}

// ---------------------------------------------------------------------------
// Before the flop: the hands their kind of player plays, and a price check on big bets
// ---------------------------------------------------------------------------

function preflopDecide(ctx: DecisionContext, bot: BotProfile, rng: () => number): Action {
  const { view, seat } = tableOf(ctx, bot);
  const me = view.seats[seat];
  const canCheck = ctx.toCall <= 0;
  const canRaise = (ctx.canRaise ?? true) && ctx.stack > ctx.toCall;
  const position = ctx.position ?? 'CO';
  const raised = view.actions.filter((a) => a.kind === 'raise');
  const last = raised[raised.length - 1];
  const raises = ctx.view ? raised.length : (ctx.facingRaise ?? ctx.toCall > ctx.bigBlind) ? 1 : 0;
  const callers = view.actions.slice(last ? view.actions.indexOf(last) + 1 : 0).filter((a) => a.kind === 'call').length;
  const level = me.committed + ctx.toCall;
  const raiser = last ? habitsSeen(view.seats[last.seat].habits, knows(bot)) : TYPICAL;
  const spot: PreflopSpot = {
    position,
    raises,
    bet: Math.max(level, ctx.bigBlind) / ctx.bigBlind,
    callers,
    free: canCheck,
    raiserWidth: 1 + (clamp(openFraction(raiser) / openFraction(TYPICAL), 0.4, 2.2) - 1) * 0.35,
  };
  // People play a touch looser or tighter from hand to hand.
  const rank = clamp(handPercentile(ctx.hole) + (rng() - 0.5) * 0.12 * bot.tilt, 0, 1);
  const [, passive, aggressive] = preflopOdds(bot, spot, rank);
  const pay = Math.min(ctx.toCall, ctx.stack);
  const stay: Action = canCheck ? { type: 'check', amount: 0 } : { type: 'call', amount: pay };

  // A bet for real money: compare our hand with what they would do this with.
  if (raises > 0 && (pay > 25 * ctx.bigBlind || pay >= 0.35 * ctx.stack) && ctx.view) {
    const ranges = opponentsOf(view, ctx.board, bot);
    const p = price(ctx, view, seat, ranges, ranges.map(() => PREFLOP_FELT), me.committed + pay, knows(bot));
    const v = p.ev + (bot.station - 0.35) * 0.3 * pay - Math.max(0, bot.tightness - 0.7) * 0.4 * pay + (rng() - 0.5) * (0.06 + 0.2 * bot.tilt) * ctx.pot;
    if (v <= 0) return canCheck ? stay : { type: 'fold', amount: 0 };
    if (!canRaise || p.equity < 0.62 || rng() > bot.aggression) return stay;
    return { type: 'raise', amount: raiseTo(ctx, bot, me.committed, raises, callers, rng) };
  }

  const x = rng();
  if (x < aggressive && canRaise) return { type: 'raise', amount: raiseTo(ctx, bot, me.committed, raises, callers, rng) };
  if (x < aggressive + passive || canCheck) return stay;
  return { type: 'fold', amount: 0 };
}

const PREFLOP_FELT = new Float32Array(COMBOS).fill(0.5);

function raiseTo(ctx: DecisionContext, bot: BotProfile, committed: number, raises: number, callers: number, rng: () => number): number {
  const bb = ctx.bigBlind;
  const level = committed + ctx.toCall;
  const loose = 1 + (bot.betSizing - 0.66) * 0.6;
  const early = ctx.position === 'SB' || ctx.position === 'BB' ? 1.15 : 1;
  const target =
    raises === 0
      ? bb * ((2.3 + rng() * 0.7 + bot.tilt * 2 * rng()) * loose + callers)
      : level * (raises === 1 ? 2.9 + rng() * 0.6 : 2.2 + rng() * 0.3) * loose * early + callers * level;
  const to = Math.max(round(target, bb), ctx.minRaise);
  const all = committed + ctx.stack;
  return to >= all * 0.45 && raises > 0 ? all : Math.min(to, Math.max(all, ctx.minRaise));
}
