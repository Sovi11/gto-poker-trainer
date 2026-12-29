// The three public ALLIN builds you can sit against in Play. Pure data with no
// strategy imports, so the main bundle stays small: the strategy itself loads
// in a Web Worker (worker.ts) only when one of these is seated.
import type { BotProfile } from '../bots/personalities';
import type { BotOptions } from './bot';

export type AllinId = 'allin-v2' | 'allin-hybrid' | 'allin-original';

export interface AllinVersion {
  id: AllinId;
  /** Public git tag in Sovi11/gto-poker-trainer the strategy was ported from. */
  tag: string;
  /** Picker label. */
  label: string;
  /** Seat, hand log, stats and coach name. */
  name: string;
  /** What this version does, for its details on the Play page. */
  description: string;
  options: Pick<BotOptions, 'variant' | 'riverSafety' | 'legacyLegalize'>;
}

export const ALLIN_VERSIONS: AllinVersion[] = [
  {
    id: 'allin-v2',
    tag: 'allin-v2',
    label: 'v2 (latest)',
    name: 'ALLIN v2',
    description: 'Guesses your cards from how you play, works out the river, and never folds a hand nothing can beat.',
    options: { variant: 'hybrid', riverSafety: true },
  },
  {
    id: 'allin-hybrid',
    tag: 'allin-hybrid',
    label: 'Hybrid',
    name: 'ALLIN hybrid',
    description: 'The version before v2. It added jam-or-fold training for stacks of 30 big blinds or less.',
    options: { variant: 'hybrid', riverSafety: false },
  },
  {
    id: 'allin-original',
    tag: 'allin-original',
    label: 'Original',
    name: 'ALLIN original',
    description: 'The first version. It guesses your cards from how you play and works out the river.',
    options: { variant: 'baseline', riverSafety: false, legacyLegalize: true },
  },
];

export function isAllinId(id: string | null | undefined): id is AllinId {
  return ALLIN_VERSIONS.some((v) => v.id === id);
}

export function allinVersion(id: AllinId): AllinVersion {
  return ALLIN_VERSIONS.find((v) => v.id === id)!;
}

/**
 * A BotProfile for each version, so stats, saved hands and the coach can name
 * the opponent like any other bot. The numbers only feed the coach's rough
 * villain model (a solid regular); ALLIN's own strategy never reads them.
 */
export const ALLIN_PROFILES: BotProfile[] = ALLIN_VERSIONS.map((v) => ({
  id: v.id,
  name: v.name,
  style: 'Works out the odds. One-on-one only',
  archetype: 'Computer player',
  blurb: v.description,
  avatar: '🃏',
  tightness: 0.55,
  aggression: 0.6,
  bluffFreq: 0.3,
  station: 0.4,
  tilt: 0.02,
  betSizing: 0.66,
}));
