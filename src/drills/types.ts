// Drill engine: each DrillType is a *generator* that, given an RNG, produces a
// fresh graded problem. Generators are pure and deterministic in their RNG, so
// they are both infinitely replayable in the UI and exactly testable.

import { Card, fullDeck, shuffle } from '../engine/cards';
import { handVsHandEquity } from '../engine/equity';
import { parseRange } from '../engine/range';
import { handClassOf } from '../bots/preflopStrength';
import { Position, RFI_CHARTS } from '../gto/ranges';
import { nearestPushFold, PUSHFOLD_DEPTHS } from '../gto/pushfold';
import {
  requiredEquity,
  minDefenseFrequency,
  alpha,
  balancedBluffFraction,
  ruleOfNEquity,
} from '../engine/gtomath';

export type DrillCategory = 'Math' | 'Preflop' | 'Postflop' | 'Equity';

export type DrillInput =
  | { kind: 'choice'; choices: string[]; /** Cards drawn beside each choice. */ hands?: Card[][]; correct: number }
  | { kind: 'number'; correct: number; /** Another good answer: anything from one to the other counts. */ exact?: number; tolerance: number; unit: string };

export interface Drill {
  typeId: string;
  category: DrillCategory;
  prompt: string;
  /** Cards the question is about: your hand, or the board. */
  cards?: { label: string; cards: Card[] };
  input: DrillInput;
  explanation: string; // shown after answering — the teaching payload
}

type NumberInput = Extract<DrillInput, { kind: 'number' }>;

/** What was typed, or null if it is not a number or could not be a percentage. */
export function readNumber(input: NumberInput, typed: string): number | null {
  const v = typed.trim() === '' ? NaN : Number(typed);
  return Number.isFinite(v) && (input.unit !== '%' || (v >= 0 && v <= 100)) ? v : null;
}

export function isRight({ correct, exact = correct, tolerance }: NumberInput, v: number): boolean {
  return v >= Math.min(correct, exact) - tolerance && v <= Math.max(correct, exact) + tolerance;
}

export interface DrillType {
  id: string;
  title: string;
  category: DrillCategory;
  blurb: string;
  generate: (rng: () => number) => Drill;
}

// --- small rng helpers ---
const pick = <T>(arr: readonly T[], rng: () => number): T => arr[Math.floor(rng() * arr.length)];
const randInt = (rng: () => number, lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1));
const round1 = (x: number): number => Math.round(x * 10) / 10;
const drawCards = (rng: () => number, n: number): Card[] => shuffle(fullDeck(), rng).slice(0, n);

const BET_FRACTIONS = [0.33, 0.5, 0.66, 0.75, 1] as const;
const share = (f: number): string =>
  f === 1 ? 'the full pot' : `${({ 0.33: '⅓', 0.5: '½', 0.66: '⅔', 0.75: '¾' } as Record<number, string>)[f] ?? `${f}×`} of the pot`;

// --- Math drills -----------------------------------------------------------

const potOdds: DrillType = {
  id: 'pot-odds',
  title: 'Pot odds',
  category: 'Math',
  blurb: 'The equity you need to call a bet.',
  generate(rng) {
    const pot = randInt(rng, 4, 20) * 10;
    const f = pick(BET_FRACTIONS, rng);
    const bet = Math.round(pot * f);
    const req = requiredEquity(pot, bet) * 100;
    return {
      typeId: 'pot-odds',
      category: 'Math',
      prompt: `The pot is ${pot} and they bet ${bet} (${share(f)}). How often must a call win to break even?`,
      input: { kind: 'number', correct: round1(req), tolerance: 1.5, unit: '%' },
      explanation: `You risk ${bet} to win ${pot} + ${bet} = ${pot + bet}. Required equity = ${bet} / (${pot} + 2×${bet}) = ${bet}/${pot + 2 * bet} = ${round1(req)}%.`,
    };
  },
};

const mdf: DrillType = {
  id: 'mdf',
  title: 'Minimum defence (MDF)',
  category: 'Math',
  blurb: 'How much of your range you must defend.',
  generate(rng) {
    const pot = randInt(rng, 4, 20) * 10;
    const f = pick(BET_FRACTIONS, rng);
    const bet = Math.round(pot * f);
    const m = minDefenseFrequency(pot, bet) * 100;
    return {
      typeId: 'mdf',
      category: 'Math',
      prompt: `The pot is ${pot} and they bet ${bet} (${share(f)}). How much of your range must you keep, so that bluffing with anything doesn't pay?`,
      input: { kind: 'number', correct: round1(m), tolerance: 1.5, unit: '%' },
      explanation: `MDF = pot / (pot + bet) = ${pot} / (${pot} + ${bet}) = ${round1(m)}%. Fold more than ${round1(100 - m)}% and betting any two cards prints.`,
    };
  },
};

const bluffSuccess: DrillType = {
  id: 'alpha',
  title: 'Bluff break-even',
  category: 'Math',
  blurb: 'How often a bluff must work.',
  generate(rng) {
    const pot = randInt(rng, 4, 20) * 10;
    const f = pick(BET_FRACTIONS, rng);
    const bet = Math.round(pot * f);
    const a = alpha(pot, bet) * 100;
    return {
      typeId: 'alpha',
      category: 'Math',
      prompt: `The pot is ${pot} and you bluff ${bet} (${share(f)}). How often must they fold for it to break even?`,
      input: { kind: 'number', correct: round1(a), tolerance: 1.5, unit: '%' },
      explanation: `α = bet / (pot + bet) = ${bet} / (${pot} + ${bet}) = ${round1(a)}%. You risk ${bet} to win ${pot}.`,
    };
  },
};

// --- Postflop drill --------------------------------------------------------

const balancedBluff: DrillType = {
  id: 'balanced-bluff',
  title: 'Balanced bluffing',
  category: 'Postflop',
  blurb: 'The bluff frequency that keeps you unexploitable.',
  generate(rng) {
    const pot = randInt(rng, 4, 20) * 10;
    const f = pick(BET_FRACTIONS, rng);
    const bet = Math.round(pot * f);
    const b = balancedBluffFraction(pot, bet) * 100;
    return {
      typeId: 'balanced-bluff',
      category: 'Postflop',
      prompt: `On the river the pot is ${pot} and you bet ${bet} (${share(f)}), either with a great hand or with nothing. How many of your bets should be bluffs?`,
      input: { kind: 'number', correct: round1(b), tolerance: 1.5, unit: '%' },
      explanation: `Bluff fraction = bet / (pot + 2×bet) = ${bet} / ${pot + 2 * bet} = ${round1(b)}%. A pot-sized bet → 33% bluffs (2:1 value:bluff).`,
    };
  },
};

// --- Equity drills ---------------------------------------------------------

const outsToEquity: DrillType = {
  id: 'outs-equity',
  title: 'Rule of 2 and 4',
  category: 'Equity',
  blurb: 'Turn a draw into a number.',
  generate(rng) {
    const outs = randInt(rng, 4, 15);
    const onFlop = rng() < 0.5;
    const streets = onFlop ? 2 : 1;
    const eq = ruleOfNEquity(outs, streets);
    const miss = ((46 - outs) / 46) * (onFlop ? (47 - outs) / 47 : 1);
    const exact = round1(100 * (1 - miss));
    return {
      typeId: 'outs-equity',
      category: 'Equity',
      prompt: `You have ${outs} outs on the ${onFlop ? 'flop, with two cards' : 'turn, with one card'} to come. Roughly how often do you hit?`,
      input: { kind: 'number', correct: eq, exact, tolerance: 3, unit: '%' },
      explanation: `Rule of ${onFlop ? '4 (flop)' : '2 (turn)'}: ${outs} × ${onFlop ? 4 : 2} ≈ ${eq}%. Counted exactly it is ${exact}%.${exact < eq - 3 ? ' With this many outs the rule runs high.' : ''}`,
    };
  },
};

const equityCompare: DrillType = {
  id: 'equity-compare',
  title: 'Hand vs hand',
  category: 'Equity',
  blurb: 'Read equity on a flop.',
  generate(rng) {
    const deal = () => {
      const d = drawCards(rng, 7);
      const a: [Card, Card] = [d[0], d[1]];
      const b: [Card, Card] = [d[2], d[3]];
      const board = d.slice(4, 7); // flop -> exact enumeration of the remaining runout
      return { a, b, board, res: handVsHandEquity(a, b, board, 4000, Math.floor(rng() * 1e9)) };
    };
    // A near tie has no fair answer, so deal again.
    let q = deal();
    while (Math.abs(q.res.equity - 0.5) < 0.025) q = deal();
    const { a, b, board, res } = q;
    const aAhead = res.equity >= 0.5;
    return {
      typeId: 'equity-compare',
      category: 'Equity',
      prompt: 'Which hand is more likely to win from here?',
      cards: { label: 'The flop', cards: board },
      input: { kind: 'choice', choices: ['Hand A', 'Hand B'], hands: [a, b], correct: aAhead ? 0 : 1 },
      explanation: `Hand A wins ${(res.equity * 100).toFixed(1)}% of the time and Hand B ${((1 - res.equity) * 100).toFixed(1)}%, counting a tie as half.`,
    };
  },
};

// --- Preflop drills --------------------------------------------------------

const SEAT: Record<Position, string> = {
  UTG: 'first to act (UTG)',
  MP: 'in middle position (MP)',
  CO: 'in the cutoff (CO)',
  BTN: 'on the button (BTN)',
  SB: 'in the small blind (SB)',
  BB: 'in the big blind (BB)',
};

const rfiOpen: DrillType = {
  id: 'rfi-open',
  title: 'Opening hands',
  category: 'Preflop',
  blurb: 'Is this hand in the opening range?',
  generate(rng) {
    const chart = pick(RFI_CHARTS, rng);
    const range = parseRange(chart.range);
    const [c0, c1] = drawCards(rng, 2);
    const cls = handClassOf([c0, c1]);
    const inRange = range.has(cls);
    return {
      typeId: 'rfi-open',
      category: 'Preflop',
      prompt: `Nobody has raised and you are ${SEAT[chart.position!]}. Raise or fold?`,
      cards: { label: 'Your hand', cards: [c0, c1] },
      input: { kind: 'choice', choices: ['Raise', 'Fold'], correct: inRange ? 0 : 1 },
      explanation: `${cls} is ${inRange ? 'in' : 'not in'} the ${chart.position} opening chart.\nRange: ${chart.range}`,
    };
  },
};

const pushFold: DrillType = {
  id: 'push-fold',
  title: 'Jam or fold',
  category: 'Preflop',
  blurb: 'Short-stack push/fold.',
  generate(rng) {
    const bb = pick(PUSHFOLD_DEPTHS, rng);
    const entry = nearestPushFold(bb);
    const range = parseRange(entry.sbShove);
    const [c0, c1] = drawCards(rng, 2);
    const cls = handClassOf([c0, c1]);
    const jam = range.has(cls);
    return {
      typeId: 'push-fold',
      category: 'Preflop',
      prompt: `One-on-one, you are in the small blind with ${bb} big blinds. Jam or fold?`,
      cards: { label: 'Your hand', cards: [c0, c1] },
      input: { kind: 'choice', choices: ['Jam (all in)', 'Fold'], correct: jam ? 0 : 1 },
      explanation: `With ${entry.bb} big blinds, ${cls} is a ${jam ? 'jam' : 'fold'} on the Nash chart.\nRange: ${entry.sbShove}`,
    };
  },
};

export const DRILL_TYPES: DrillType[] = [
  potOdds,
  mdf,
  bluffSuccess,
  balancedBluff,
  outsToEquity,
  equityCompare,
  rfiOpen,
  pushFold,
];

export const DRILL_CATEGORIES: (DrillCategory | 'All')[] = ['All', 'Math', 'Preflop', 'Postflop', 'Equity'];

export function drillTypesIn(cat: DrillCategory | 'All'): DrillType[] {
  return cat === 'All' ? DRILL_TYPES : DRILL_TYPES.filter((t) => t.category === cat);
}

export function generateDrill(cat: DrillCategory | 'All', rng: () => number = Math.random): Drill {
  return pick(drillTypesIn(cat), rng).generate(rng);
}

// Generate a drill of a specific type (used by the spaced-repetition queue).
export function generateDrillByType(typeId: string, rng: () => number = Math.random): Drill | null {
  const type = DRILL_TYPES.find((t) => t.id === typeId);
  return type ? type.generate(rng) : null;
}
