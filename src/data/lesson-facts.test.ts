import { describe, it, expect } from 'vitest';
import { CURRICULUM, Lesson, potWithBet, Spot } from './lessons';
import { parseCard, rankOf, suitOf } from '../engine/cards';
import { categoryOf, CATEGORY, evaluateBest } from '../engine/evaluator';
import { chartById } from '../gto/ranges';
import { parseRange, rangeToCombos } from '../engine/range';
import { handClassOf } from '../bots/preflopStrength';

// Every number and hand a lesson shows has to be true. These read the lessons
// the way a careful student would, with the engine to check.

const lessons = CURRICULUM.flatMap((m) => m.lessons);
const lesson = (id: string): Lesson => lessons.find((l) => l.id === id)!;
const spots = lessons.flatMap((l) => (l.spot ? [{ id: l.id, spot: l.spot }] : []));
const textOf = (l: Lesson) =>
  [l.body, ...l.takeaways, ...(l.spot ? [l.spot.scenario, l.spot.question, l.spot.moral, ...(l.spot.history ?? []), ...l.spot.options.map((o) => o.because)] : [])].join('\n');

const cards = (s: Spot) => ({ hole: s.heroCards.map(parseCard), board: (s.board ?? []).map(parseCard) });
const made = (s: Spot) => {
  const { hole, board } = cards(s);
  return categoryOf(evaluateBest([...hole, ...board]));
};
/** Cards that would give you a straight on the next street. */
function straightOuts(s: Spot): number {
  const { hole, board } = cards(s);
  const seen = [...hole, ...board];
  return Array.from({ length: 52 }, (_, c) => c).filter((c) => {
    if (seen.includes(c)) return false;
    const ranks = new Set([...seen, c].map(rankOf));
    const has = (r: number) => ranks.has(r === -1 ? 12 : r); // the ace is also low
    return Array.from({ length: 10 }, (_, low) => low - 1).some((low) => [0, 1, 2, 3, 4].every((k) => has(low + k)) && [0, 1, 2, 3, 4].some((k) => rankOf(c) === (low + k === -1 ? 12 : low + k)));
  }).length;
}
const mostOfASuit = (s: Spot) => {
  const { hole, board } = cards(s);
  return Math.max(...hole.map((h) => [...hole, ...board].filter((c) => suitOf(c) === suitOf(h)).length));
};

describe('lesson hands', () => {
  it('show as many board cards as the street they are about, and no card twice', () => {
    const size: Record<string, number> = { Preflop: 0, Flop: 3, Turn: 4, River: 5 };
    for (const { id, spot } of spots) {
      const street = spot.scenario.split(' ')[0];
      if (street in size) expect(spot.board?.length ?? 0, id).toBe(size[street]);
      const all = [...spot.heroCards, ...(spot.board ?? [])];
      expect(new Set(all).size, id).toBe(all.length);
      expect(spot.options.filter((o) => o.verdict === 'best').length, id).toBe(1);
    }
  });

  it('are the hands the text says they are', () => {
    const nothing = ['blockers', 'river-bluffing', 'delayed-probe-bets', 'defending-as-caller', 'alpha-breakeven', 'exploit-nit'];
    for (const id of nothing) expect(made(lesson(id).spot!), id).toBe(CATEGORY.HIGH_CARD);
    for (const id of ['delayed-probe-bets', 'defending-as-caller']) expect(straightOuts(lesson(id).spot!), id).toBe(4); // a gutshot
    expect(mostOfASuit(lesson('defending-as-caller').spot!)).toBe(3); // a backdoor flush draw
  });

  it('opens the hands the charts open', () => {
    const cutoff = lesson('tournaments-vs-cash').spot!;
    expect(parseRange(chartById('rfi-co')!.range).has(handClassOf(cards(cutoff).hole as [number, number]))).toBe(true);
  });

  it('quotes the width of the charts', () => {
    const width = (id: string) => Math.round((100 * rangeToCombos(parseRange(chartById(id)!.range)).length) / 1326);
    const [first, button] = [width('rfi-utg'), width('rfi-btn')];
    expect(lesson('position').takeaways.join()).toContain(`(UTG ~${first}%), wider late (BTN ~${button}%)`);
    expect(lesson('position').body).toContain(`about ${first}% of hands; on the Button you can open about ${button}%`);
  });
});

describe('lesson maths', () => {
  it('every "a / (b + c) = d%" comes out right', () => {
    let checked = 0;
    for (const l of lessons)
      for (const [all, top, sum, answer] of textOf(l).matchAll(/(\d+) \/ \(?(\d+(?: \+ \d+)*)\)? (?:=|≈) (\d+)%/g)) {
        const bottom = sum.split(' + ').reduce((a, b) => a + Number(b), 0);
        expect(Math.abs((100 * Number(top)) / bottom - Number(answer)), `${l.id}: ${all}`).toBeLessThanOrEqual(0.5);
        checked++;
      }
    expect(checked).toBeGreaterThanOrEqual(4);
  });

  it('prices a call as the call over the final pot', () => {
    const s = lesson('equity-and-odds').spot!;
    const price = Math.round((100 * s.toCall!) / (potWithBet(s) + s.toCall!));
    expect(price).toBe(25);
    expect(textOf(lesson('equity-and-odds'))).toContain(`${price}%`);
    expect(textOf(lesson('equity-and-odds'))).not.toMatch(/33%/);
  });

  it('counts the blinds and every bet in the pot', () => {
    // Blinds 5 and 10. Before the flop `pot` already holds the raise; after it, the bet is added.
    expect(['thinking-in-ranges', 'three-betting', 'facing-three-bets', 'blind-defense', 'squeeze-and-iso', 'bankroll'].map((id) => potWithBet(lesson(id).spot!)))
      .toEqual([40, 40, 120, 40, 65, 1225]);
    expect(potWithBet(lesson('equity-and-odds').spot!)).toBe(150);
    const allIn = lesson('bankroll').spot!;
    expect(textOf(lesson('bankroll'))).toContain(`You need ${Math.round((100 * allIn.toCall!) / (potWithBet(allIn) + allIn.toCall!))}%`);
  });
});

describe('lesson directions', () => {
  it('send you to a Solver tool that exists', () => {
    const tools = ['Hand vs hand', 'Starting hands', 'Jam or fold', 'Bet math', 'Bluff balance', 'Solve a river'];
    for (const l of lessons)
      for (const [, name] of textOf(l).matchAll(/Solver → ([A-Z][a-z]+(?: [a-z]+)*)/g)) expect(tools.some((t) => name.startsWith(t)), `${l.id}: ${name}`).toBe(true);
  });
});
