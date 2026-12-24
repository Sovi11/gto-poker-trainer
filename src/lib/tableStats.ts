import { clamp, type Habits, TYPICAL } from '../bots/reads';
import { HERO } from './curves';
import type { HandRecord } from './handHistory';

// The live numbers on each seat. Profit comes from the ledger; this is the rest.

export interface Vpip {
  /** Hands where they put chips in before the flop by choice. */
  played: number;
  /** Hands where they had a choice before the flop. */
  hands: number;
}

/**
 * VPIP per player id (you are HERO). A call or raise before the flop counts;
 * posting a blind or checking the big blind does not. When everyone folds to the
 * big blind, that player had no choice to make, so the hand is left out for them.
 */
export function vpipByPlayer(hands: HandRecord[]): Record<string, Vpip> {
  const out: Record<string, Vpip> = {};
  for (const h of hands) {
    h.seats?.forEach((id, seat) => {
      const acts = (h.actions ?? []).filter((a) => a.seat === seat && a.street === 'preflop');
      if (acts.length === 0) return;
      const row = (out[id ?? HERO] ??= { played: 0, hands: 0 });
      row.hands++;
      if (acts.some((a) => a.kind === 'call' || a.kind === 'raise')) row.played++;
    });
  }
  return out;
}

/** "45%", or a dash before the first hand. */
export const vpipText = (v: Vpip | undefined): string => (v ? `${Math.round((100 * v.played) / v.hands)}%` : '–');

/**
 * What an observant opponent would say about your play: how loose you are, how
 * often you bet, how easily you fold. You start as an average player and the
 * picture sharpens over the first few dozen hands. Only the thinking bots use it.
 */
export function heroHabits(hands: HandRecord[]): Habits {
  let bets = 0, chances = 0, folds = 0, faced = 0;
  for (const h of hands) {
    for (const a of h.actions ?? []) {
      if (a.seat !== h.heroSeat || a.street === 'preflop') continue;
      if (a.toCall > 0) { faced++; if (a.kind === 'fold') folds++; } else { chances++; if (a.kind === 'raise') bets++; }
    }
  }
  const vpip = vpipByPlayer(hands)[HERO] ?? { played: 0, hands: 0 };
  // Each rate starts at the average player's and moves as the hands come in.
  const rate = (hits: number, n: number, usual: number, trust: number) => (hits + usual * trust) / (n + trust);
  const loose = rate(vpip.played, vpip.hands, 0.31, 20);
  const bet = rate(bets, chances, 0.385, 20);
  const fold = rate(folds, faced, 0.517, 15);
  return {
    tightness: clamp(0.95 - 1.45 * loose, 0.1, 0.9),
    aggression: clamp(1.3 * bet, 0.1, 0.95),
    bluffFreq: clamp(TYPICAL.bluffFreq + 0.95 * (bet - 0.385), 0.04, 0.7),
    station: clamp(2 - 3 * fold, 0.05, 0.95),
  };
}
