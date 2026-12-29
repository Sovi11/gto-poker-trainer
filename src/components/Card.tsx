import { Card as CardT, rankOf, suitOf, RANKS, SUITS, SUIT_SYMBOLS } from '../engine/cards';

export function PlayingCard({ card, small }: { card: CardT | null; small?: boolean }) {
  const size = small ? 'card-sm' : '';
  if (card === null) return <span className={`card card-back ${size}`} role="img" aria-label="face-down card" />;
  const r = RANKS[rankOf(card)];
  const s = SUITS[suitOf(card)];
  return (
    <span className={`card ${s === 'h' || s === 'd' ? 'card-red' : ''} ${size}`} role="img" aria-label={`${r}${s}`}>
      {r}
      <i>{SUIT_SYMBOLS[s]}</i>
    </span>
  );
}

/** A row of cards. Null is a card face down; `slots` outlines the ones still to come. */
export function CardRow({ cards, small, dealt, slots = 0 }: { cards: (CardT | null)[]; small?: boolean; dealt?: boolean; slots?: number }) {
  return (
    <span className="card-row">
      {cards.map((c, i) => (
        <span key={i} className={dealt ? 'card-dealt' : ''} style={dealt ? { animationDelay: `${i * 70}ms` } : undefined}>
          <PlayingCard card={c} small={small} />
        </span>
      ))}
      {Array.from({ length: Math.max(0, slots - cards.length) }, (_, i) => (
        <span key={cards.length + i} className={`card card-empty ${small ? 'card-sm' : ''}`} />
      ))}
    </span>
  );
}
