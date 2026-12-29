import { describe, it, expect } from 'vitest';
import { mulberry32, parseCard } from '../engine/cards';
import { handVsHandEquity } from '../engine/equity';
import { parseRange } from '../engine/range';
import { handClassOf } from '../bots/preflopStrength';
import { requiredEquity, minDefenseFrequency, alpha, balancedBluffFraction } from '../engine/gtomath';
import { DRILL_TYPES, DRILL_CATEGORIES, drillTypesIn, generateDrill, isRight, readNumber } from './types';

describe('drill generators produce well-formed drills', () => {
  it('every generated drill is internally valid across many seeds', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const drill = generateDrill('All', mulberry32(seed));
      expect(drill.prompt.length).toBeGreaterThan(0);
      expect(drill.explanation.length).toBeGreaterThan(0);
      if (drill.input.kind === 'choice') {
        expect(drill.input.correct).toBeGreaterThanOrEqual(0);
        expect(drill.input.correct).toBeLessThan(drill.input.choices.length);
      } else {
        expect(Number.isFinite(drill.input.correct)).toBe(true);
        expect(drill.input.tolerance).toBeGreaterThan(0);
        expect(drill.input.unit.length).toBeGreaterThan(0);
      }
    }
  });

  it('category filtering only returns drills of that category', () => {
    for (const cat of DRILL_CATEGORIES) {
      if (cat === 'All') continue;
      for (const t of drillTypesIn(cat)) expect(t.category).toBe(cat);
      for (let seed = 1; seed <= 20; seed++) {
        expect(generateDrill(cat, mulberry32(seed)).category).toBe(cat);
      }
    }
  });

  it('covers all categories and all types are reachable', () => {
    expect(DRILL_TYPES.length).toBeGreaterThanOrEqual(8);
    const cats = new Set(DRILL_TYPES.map((t) => t.category));
    expect(cats).toEqual(new Set(['Math', 'Preflop', 'Postflop', 'Equity']));
  });
});

// Each math drill's stated answer must match the formula it claims to teach.
describe('math drill answers match the underlying formulas', () => {
  const get = (id: string) => DRILL_TYPES.find((t) => t.id === id)!;

  it('pot-odds answer equals requiredEquity', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const d = get('pot-odds').generate(mulberry32(seed));
      const [pot, bet] = potBet(d.prompt);
      if (d.input.kind !== 'number') throw new Error('expected number');
      expect(closeTo(d.input.correct, requiredEquity(pot, bet) * 100)).toBe(true);
    }
  });

  it('mdf answer equals minDefenseFrequency', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const d = get('mdf').generate(mulberry32(seed));
      const [pot, bet] = potBet(d.prompt);
      if (d.input.kind !== 'number') throw new Error('expected number');
      expect(closeTo(d.input.correct, minDefenseFrequency(pot, bet) * 100)).toBe(true);
    }
  });

  it('alpha answer equals alpha()', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const d = get('alpha').generate(mulberry32(seed));
      const [pot, bet] = potBet(d.prompt);
      if (d.input.kind !== 'number') throw new Error('expected number');
      expect(closeTo(d.input.correct, alpha(pot, bet) * 100)).toBe(true);
    }
  });

  it('balanced-bluff answer equals balancedBluffFraction', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const d = get('balanced-bluff').generate(mulberry32(seed));
      const [pot, bet] = potBet(d.prompt);
      if (d.input.kind !== 'number') throw new Error('expected number');
      expect(closeTo(d.input.correct, balancedBluffFraction(pot, bet) * 100)).toBe(true);
    }
  });
});

// The range/equity drills must key their answer off the same data the app uses.
describe('range and equity drills are grounded in the engine', () => {
  const get = (id: string) => DRILL_TYPES.find((t) => t.id === id)!;

  it('rfi-open marks a hand open iff it is in the charted range', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const d = get('rfi-open').generate(mulberry32(seed));
      if (d.input.kind !== 'choice') throw new Error('expected choice');
      // The hand is shown as cards; the explanation names it and carries the range.
      const cls = handClassOf(d.cards!.cards as [number, number]);
      expect(d.explanation.startsWith(`${cls} is `)).toBe(true);
      const rangeStr = d.explanation.split('Range: ')[1];
      const shouldOpen = parseRange(rangeStr).has(cls);
      expect(d.input.correct).toBe(shouldOpen ? 0 : 1); // choice 0 = Open
    }
  });

  it('outs-equity takes the rule of thumb, the exact chance, and anything between', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const d = get('outs-equity').generate(mulberry32(seed));
      if (d.input.kind !== 'number') throw new Error('expected a number');
      const [, outs, street] = d.prompt.match(/have (\d+) outs on the (flop|turn)/)!;
      const miss = street === 'flop' ? ((47 - +outs) / 47) * ((46 - +outs) / 46) : (46 - +outs) / 46;
      const exact = 100 * (1 - miss), rule = +outs * (street === 'flop' ? 4 : 2);
      for (const answer of [exact, rule, (exact + rule) / 2]) expect(isRight(d.input, answer), `${d.prompt} ${answer}`).toBe(true);
      expect(isRight(d.input, Math.max(exact, rule) + 5)).toBe(false);
      expect(isRight(d.input, Math.min(exact, rule) - 5)).toBe(false);
    }
  });

  it('equity-compare never asks about a coin flip', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const d = get('equity-compare').generate(mulberry32(seed));
      const [a, b] = [...d.explanation.matchAll(/([\d.]+)%/g)].map((m) => +m[1]);
      expect(Math.abs(a - b), d.explanation).toBeGreaterThanOrEqual(4);
    }
  });

  it('only takes a percentage from 0 to 100', () => {
    const pct = { kind: 'number', correct: 30, tolerance: 1.5, unit: '%' } as const;
    expect(['-5', '0', '30', '100', '999', '', 'abc'].map((t) => readNumber(pct, t))).toEqual([null, 0, 30, 100, null, null, null]);
  });

  it('equity-compare picks the hand that is actually ahead', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const d = get('equity-compare').generate(mulberry32(seed));
      if (d.input.kind !== 'choice') throw new Error('expected choice');
      const [ha, hb] = d.input.hands as [number, number][];
      expect(new Set([...ha, ...hb, ...d.cards!.cards]).size).toBe(7); // no card twice
      const res = handVsHandEquity(ha, hb, d.cards!.cards, 4000, 1);
      const aAhead = res.equity >= 0.5;
      expect(d.input.correct).toBe(aAhead ? 0 : 1);
    }
  });

  it('push-fold jams exactly the hands in the charted range', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const d = get('push-fold').generate(mulberry32(seed));
      if (d.input.kind !== 'choice') throw new Error('expected choice');
      const cls = handClassOf(d.cards!.cards as [number, number]);
      expect(d.input.correct).toBe(parseRange(d.explanation.split('Range: ')[1]).has(cls) ? 0 : 1); // choice 0 = Jam
    }
  });

  it('never spells cards out as text: the question shows them', () => {
    for (const type of DRILL_TYPES) {
      for (let seed = 1; seed <= 10; seed++) {
        const d = type.generate(mulberry32(seed));
        const text = [d.prompt, d.explanation.split('\n')[0], ...(d.input.kind === 'choice' ? d.input.choices : [])].join(' ');
        expect(text).not.toMatch(/\b([2-9TJQKA][cdhs])+\b/);
      }
    }
  });

  it('names a class the way the charts do', () => {
    expect(handClassOf([parseCard('Ah'), parseCard('Kd')])).toBe('AKo');
  });
});

// --- helpers ---
function potBet(prompt: string): [number, number] {
  const [, pot, bet] = prompt.match(/pot is (\d+) and (?:they|you) (?:bet|bluff) (\d+)/)!;
  return [Number(pot), Number(bet)];
}
function closeTo(a: number, b: number, eps = 0.06): boolean {
  // the drill stores its answer rounded to 0.1, so allow half a rounding step
  return Math.abs(a - b) <= eps;
}
