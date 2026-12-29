import { Card, cardToString, parseCard } from '../engine/cards';

/** "Ah Kh" or "AhKh" as cards. Null when something in there is not a card; a half-typed last card is ignored. */
export function parseCards(text: string): Card[] | null {
  const s = text.replace(/[\s,]+/g, '');
  const out: Card[] = [];
  try {
    for (let i = 0; i + 1 < s.length; i += 2) out.push(parseCard(s.slice(i, i + 2)));
  } catch {
    return null;
  }
  return out;
}

export const cardsText = (cards: Card[]): string => cards.map(cardToString).join(' ');

/** Tap a card to add it, tap it again to take it back. When there is no room left, the tap starts over. */
export function pickCard(cards: Card[], card: Card, max: number): Card[] {
  if (cards.includes(card)) return cards.filter((c) => c !== card);
  return cards.length >= max ? [card] : [...cards, card];
}
