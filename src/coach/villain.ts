import { Card, mulberry32 } from '../engine/cards';
import { evaluateBest } from '../engine/evaluator';
import { callFraction, openFraction, threeBetValueFraction } from '../bots/decision';
import { BotProfile } from '../bots/personalities';
import { topRangeCombos } from '../bots/preflopStrength';
import { Position } from '../gto/ranges';
import { PreflopLine } from './replay';
import { strengthTier } from './strength';

// A model of what a bot holds when it bets, built from the same knobs that
// drive its decisions: its preflop range from its line, then each combo
// weighted by how often that bot bets (or raises) that strength on this board.
// It is an estimate, not a solve; the coach says so wherever it uses it.

/** The bot's preflop range, as combos, given how it played preflop. */
export function preflopRange(bot: BotProfile, pos: Position, line: PreflopLine | null): [Card, Card][] {
  switch (line) {
    case 'open':
    case 'limp':
      return topRangeCombos(openFraction(bot, pos));
    case 'threebet':
      return topRangeCombos(threeBetValueFraction(bot) + 0.04);
    case 'call':
      return topRangeCombos(callFraction(bot));
    default:
      return topRangeCombos(1);
  }
}

/** How often this bot would make the bet (or raise) with `combo` on `board`. */
export function aggressionWeight(bot: BotProfile, combo: [Card, Card], board: Card[], raise: boolean): number {
  const tier = strengthTier(combo, board);
  if (!raise) {
    if (tier === 'strong') return bot.aggression;
    if (tier === 'medium') return bot.aggression * Math.min(1, bot.tilt * 1.5);
    return bot.bluffFreq;
  }
  if (tier === 'strong') return bot.aggression * 0.6;
  if (tier === 'medium') return bot.aggression * bot.tilt;
  return bot.bluffFreq * 0.4;
}

/**
 * Your equity against a weighted range. Exact on the river, Monte Carlo before
 * it. Returns null when every combo is blocked or weighted out.
 */
export function weightedEquity(
  hole: [Card, Card],
  board: Card[],
  combos: [Card, Card][],
  weight: (c: [Card, Card]) => number,
  iterations = 900,
  seed = 7,
): number | null {
  const dead = new Set<number>([hole[0], hole[1], ...board]);
  const list: [Card, Card][] = [];
  const cum: number[] = [];
  let total = 0;
  for (const c of combos) {
    if (dead.has(c[0]) || dead.has(c[1])) continue;
    const w = weight(c);
    if (w <= 0) continue;
    total += w;
    list.push(c);
    cum.push(total);
  }
  if (list.length === 0) return null;

  const need = 5 - board.length;
  if (need === 0) {
    const mine = evaluateBest([hole[0], hole[1], ...board]);
    let eq = 0;
    for (let i = 0; i < list.length; i++) {
      const w = cum[i] - (i ? cum[i - 1] : 0);
      const theirs = evaluateBest([list[i][0], list[i][1], ...board]);
      eq += w * (mine > theirs ? 1 : mine === theirs ? 0.5 : 0);
    }
    return eq / total;
  }

  const rng = mulberry32(seed >>> 0);
  let sum = 0;
  for (let it = 0; it < iterations; it++) {
    const r = rng() * total;
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    const v = list[lo];
    const used = new Set<number>(dead);
    used.add(v[0]);
    used.add(v[1]);
    const run: Card[] = [];
    while (run.length < need) {
      const c = Math.floor(rng() * 52);
      if (!used.has(c)) {
        used.add(c);
        run.push(c);
      }
    }
    const full = [...board, ...run];
    const a = evaluateBest([hole[0], hole[1], ...full]);
    const b = evaluateBest([v[0], v[1], ...full]);
    sum += a > b ? 1 : a === b ? 0.5 : 0;
  }
  return sum / iterations;
}
