import { describe, expect, it } from 'vitest';
import { fullDeck, parseCard } from '../engine/cards';
import { cardsText, parseCards, pickCard } from './cardPick';

const [ah, kh, qs] = ['Ah', 'Kh', 'Qs'].map(parseCard);

describe('picking cards', () => {
  it('reads typed cards, with or without spaces', () => {
    expect(parseCards('Ah Kh')).toEqual([ah, kh]);
    expect(parseCards('AhKh, Qs')).toEqual([ah, kh, qs]);
    expect(parseCards('')).toEqual([]);
    expect(parseCards('Ah K')).toEqual([ah]); // still typing
    expect(parseCards('Zz')).toBeNull();
  });

  it('writes every card so that it reads back the same', () => {
    expect(parseCards(cardsText(fullDeck()))).toEqual(fullDeck());
  });

  it('adds, takes back, and starts over when full', () => {
    expect(pickCard([], ah, 2)).toEqual([ah]);
    expect(pickCard([ah], kh, 2)).toEqual([ah, kh]);
    expect(pickCard([ah, kh], ah, 2)).toEqual([kh]);
    expect(pickCard([ah, kh], qs, 2)).toEqual([qs]);
  });
});
