import type { Hand } from './handReplay';
import { moneyText } from './handReplay';
import type { HandPlayStats } from './handPlays';

// Which recorded hands the Real hands page lists, and in what order. The library
// file keeps its own order (the hand of the day is picked by position in it), so
// sorting happens here, on a copy.

export type Group = 'all' | 'online' | 'tv' | 'pluribus';
export type Sort = 'pot' | 'action' | 'popular' | 'unplayed' | 'random';

/** The two televised sources hold four hands between them, so they share a group. */
export const inGroup = (h: Hand, group: Group): boolean =>
  group === 'all' || h.group === group || (group === 'tv' && (h.group === 'famous' || h.group === 'wsop'));

export function listHands(
  hands: Hand[],
  group: Group,
  sort: Sort,
  { played = [], plays = {}, seed = 1 }: { played?: string[]; plays?: Record<string, HandPlayStats>; seed?: number } = {},
): Hand[] {
  const list = hands.filter((h) => inGroup(h, group));
  const byPot = (a: Hand, b: Hand) => b.potBB - a.potBB;
  if (sort === 'action') return list.sort((a, b) => b.steps.length - a.steps.length || byPot(a, b));
  if (sort === 'popular') return list.sort((a, b) => (plays[b.id]?.plays ?? 0) - (plays[a.id]?.plays ?? 0) || byPot(a, b));
  if (sort === 'unplayed') {
    const done = new Set(played);
    return list.sort((a, b) => Number(done.has(a.id)) - Number(done.has(b.id)) || byPot(a, b));
  }
  if (sort === 'random') {
    // Deterministic, so the order holds still until you shuffle again.
    const key = (h: Hand) => {
      let x = seed;
      for (let i = 0; i < h.id.length; i++) x = (x * 31 + h.id.charCodeAt(i)) >>> 0;
      return x;
    };
    return list.sort((a, b) => key(a) - key(b));
  }
  return list.sort(byPot);
}

/** What to choose a hand by: the stakes, and how many sat down. */
export function handLine(h: Hand): string {
  const posted = h.blinds.filter(Boolean).slice(0, 2).map((b) => moneyText(h, b));
  const blinds = posted.length > 1 ? posted.join('/') : `${moneyText(h, h.bb)} blind`; // some hands had no small blind
  return `${blinds.replace(/,000\b/g, 'k')} · ${h.players.length} players`;
}
