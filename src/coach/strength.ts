import { Card, rankOf } from '../engine/cards';
import { CATEGORY, categoryOf, evaluateBest } from '../engine/evaluator';

// Cheap, rule-based hand strength on a board: no simulation, so the coach can
// classify every combo in a range. "Made with a hole card" matters — playing
// the board is not a hand.

export type Tier = 'strong' | 'medium' | 'weak' | 'air';

/** Category of the board on its own (works for 3–5 cards). */
export function boardCategory(board: Card[]): number {
  if (board.length >= 5) return categoryOf(evaluateBest(board));
  const counts = new Map<number, number>();
  for (const c of board) counts.set(rankOf(c), (counts.get(rankOf(c)) ?? 0) + 1);
  const n = [...counts.values()].sort((a, b) => b - a);
  if (n[0] === 4) return CATEGORY.QUADS;
  if (n[0] === 3) return CATEGORY.TRIPS;
  if (n[0] === 2 && n[1] === 2) return CATEGORY.TWO_PAIR;
  if (n[0] === 2) return CATEGORY.PAIR;
  return CATEGORY.HIGH_CARD;
}

/**
 * strong: two pair or better using a hole card, an overpair, or top pair.
 * medium: second pair, or a pocket pair between the top two board cards.
 * weak:   a smaller pair (some showdown value).
 * air:    nothing beyond what the board already shows.
 */
export function strengthTier(hole: [Card, Card], board: Card[]): Tier {
  const cat = categoryOf(evaluateBest([hole[0], hole[1], ...board]));
  const bcat = boardCategory(board);
  if (bcat >= CATEGORY.STRAIGHT) return cat > bcat ? 'strong' : 'air';
  if (cat > bcat && cat >= CATEGORY.TRIPS) return 'strong';
  if (cat === CATEGORY.TWO_PAIR && bcat === CATEGORY.HIGH_CARD) return 'strong';

  const ranks = [...new Set(board.map(rankOf))].sort((a, b) => b - a);
  const top = ranks[0];
  const second = ranks[1] ?? -1;
  const h = [rankOf(hole[0]), rankOf(hole[1])];
  const pocket = h[0] === h[1];
  const pairs = h.filter((r) => ranks.includes(r));

  if (pocket && h[0] > top) return 'strong';
  if (pairs.includes(top)) return 'strong';
  if (pocket && h[0] > second) return 'medium';
  if (pairs.includes(second)) return 'medium';
  if (pocket || pairs.length > 0) return 'weak';
  return 'air';
}

/** True for two pair or better made with a hole card (not just top pair). */
export function isTwoPairPlus(hole: [Card, Card], board: Card[]): boolean {
  const cat = categoryOf(evaluateBest([hole[0], hole[1], ...board]));
  return cat >= CATEGORY.TWO_PAIR && cat > boardCategory(board) && strengthTier(hole, board) === 'strong';
}
