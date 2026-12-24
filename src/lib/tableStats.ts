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
