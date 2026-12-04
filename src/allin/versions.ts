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
  /** One line for the table-setup card. */
  description: string;
  options: Pick<BotOptions, 'variant' | 'riverSafety' | 'legacyLegalize'>;
}

export const ALLIN_VERSIONS: AllinVersion[] = [
  {
    id: 'allin-v2',
    tag: 'allin-v2',
    label: 'ALLIN v2 (Oct 2026)',
    name: 'ALLIN v2',
    description: 'The latest public build: hybrid plus river fold protection, so it never folds a hand nothing can beat.',
    options: { variant: 'hybrid', riverSafety: true },
  },
  {
    id: 'allin-hybrid',
    tag: 'allin-hybrid',
    label: 'ALLIN hybrid',
    name: 'ALLIN hybrid',
    description: 'Original plus a CFR-trained short-stack model: jam/fold policies and hand-class equities at 30 BB or less.',
    options: { variant: 'hybrid', riverSafety: false },
  },
  {
    id: 'allin-original',
    tag: 'allin-original',
    label: 'ALLIN original',
    name: 'ALLIN original',
    description: 'The first arena build: narrows your range from your actions, plays by equity against it, solves the river with CFR.',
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
  archetype: 'Arena bot · heads-up',
  blurb: v.description,
  avatar: '🃏',
  tightness: 0.55,
  aggression: 0.6,
  bluffFreq: 0.3,
  station: 0.4,
  tilt: 0.02,
  betSizing: 0.66,
}));
