import { useState } from 'react';
import { Card, RANKS, SUITS, SUIT_SYMBOLS, makeCard } from '../engine/cards';
import { cardsText, parseCards, pickCard } from '../lib/cardPick';
import { CardRow } from './Card';

export interface CardField {
  id: string;
  label: string;
  /** The cards as text, e.g. "Ah Kh": what you type and what the deck writes. */
  value: string;
  max: number;
}

/**
 * Hands and boards to fill in. Tap one and the deck opens under it: a card goes
 * in with a tap and comes out with another. Typing "Ah Kh" works too.
 */
export function CardPicker({ fields, onChange }: { fields: CardField[]; onChange: (id: string, value: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = fields.find((f) => f.id === openId);
  const cardsIn = (f: CardField): Card[] => (parseCards(f.value) ?? []).slice(0, f.max);
  const mine = open ? cardsIn(open) : [];
  const taken = new Set(fields.filter((f) => f !== open).flatMap(cardsIn));

  const tap = (c: Card) => {
    if (!open) return;
    const next = pickCard(mine, c, open.max);
    onChange(open.id, cardsText(next));
    if (next.length === open.max) setOpenId(null);
  };

  return (
    <div className="card-picker">
      <div className="card-fields">
        {fields.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`card-field ${f === open ? 'on' : ''}`}
            aria-expanded={f === open}
            onClick={() => setOpenId(f === open ? null : f.id)}
          >
            <span>{f.label}</span>
            <CardRow cards={cardsIn(f)} small slots={f.max} />
          </button>
        ))}
      </div>
      {open && (
        <div className="deck" role="group" aria-label={`Cards for ${open.label}`}>
          {[...SUITS].reverse().map((s) => (
            <div key={s} className={`deck-suit ${s === 'h' || s === 'd' ? 'red' : ''}`}>
              {[...RANKS].reverse().map((r) => {
                const c = makeCard(RANKS.indexOf(r), SUITS.indexOf(s));
                return (
                  <button
                    key={r}
                    type="button"
                    aria-label={`${r}${s}`}
                    aria-pressed={mine.includes(c)}
                    disabled={taken.has(c)}
                    onClick={() => tap(c)}
                  >
                    {r}
                    <i>{SUIT_SYMBOLS[s]}</i>
                  </button>
                );
              })}
            </div>
          ))}
          <div className="deck-foot">
            <label>
              or type
              <input
                value={open.value}
                placeholder={open.max === 2 ? 'Ah Kh' : '2c 7d 9h'}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => onChange(open.id, e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && setOpenId(null)}
              />
            </label>
            <button type="button" className="link-btn" disabled={!open.value} onClick={() => onChange(open.id, '')}>
              Clear
            </button>
            <button type="button" className="link-btn" onClick={() => setOpenId(null)}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
