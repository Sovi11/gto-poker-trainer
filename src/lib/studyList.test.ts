import { describe, expect, it } from 'vitest';
import library from '../data/handLibrary.json';
import type { Hand } from './handReplay';
import { handLine, inGroup, listHands } from './studyList';

const hands = library as unknown as Hand[];

describe('the Real hands list', () => {
  it('puts the biggest pot first, whatever order the library ships in', () => {
    const pots = listHands(hands, 'all', 'pot').map((h) => h.potBB);
    expect(pots).toHaveLength(hands.length);
    expect(pots).toEqual([...pots].sort((a, b) => b - a));
    expect(hands.map((h) => h.potBB)).not.toEqual(pots); // the file itself is not in that order
  });

  it('leaves the library alone, because the hand of the day is picked by position', () => {
    const before = hands.map((h) => h.id);
    for (const sort of ['pot', 'action', 'popular', 'unplayed', 'random'] as const) listHands(hands, 'all', sort);
    expect(hands.map((h) => h.id)).toEqual(before);
  });

  it('sorts by action, by plays, and moves played hands to the end', () => {
    const steps = listHands(hands, 'all', 'action').map((h) => h.steps.length);
    expect(steps).toEqual([...steps].sort((a, b) => b - a));
    const [first, second] = listHands(hands, 'all', 'pot');
    const last = hands[hands.length - 1];
    expect(listHands(hands, 'all', 'popular', { plays: { [last.id]: { plays: 9, guesses: 0, matched: 0 } } })[0]).toBe(last);
    const unplayed = listHands(hands, 'all', 'unplayed', { played: [first.id] });
    expect(unplayed[0]).toBe(second);
    expect(unplayed[unplayed.length - 1]).toBe(first);
  });

  it('puts every hand in exactly one group, and shuffles the same way for the same seed', () => {
    for (const h of hands) expect((['online', 'tv', 'pluribus'] as const).filter((g) => inGroup(h, g))).toHaveLength(1);
    const ids = (seed: number) => listHands(hands, 'all', 'random', { seed }).map((h) => h.id);
    expect(ids(1)).toEqual(ids(1));
    expect(ids(1)).not.toEqual(ids(2));
  });

  it('says the stakes and the number of players', () => {
    for (const h of hands) expect(handLine(h)).toMatch(/^(\S+\/\S+|\S+ blind) · \d+ players$/);
  });
});
