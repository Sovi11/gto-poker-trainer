// Bot personalities. Each is a named opponent with a parameter profile that
// drives the decision engine. Parameters are 0..1 unless noted.
import { ALLIN_PROFILES } from '../allin/versions';

export interface BotProfile {
  id: string;
  name: string;
  /** A few plain words for the card: how they play. */
  style: string;
  /** The poker term for it. */
  archetype: string;
  blurb: string;
  /** What to do about it. The ALLIN builds have no known leak to name. */
  beat?: string;
  avatar: string; // emoji
  // Tightness: fraction of hands folded preflop in marginal spots (higher = tighter).
  tightness: number;
  // Aggression: how often it bets/raises vs checks/calls with a given hand strength.
  aggression: number;
  // Bluff frequency: chance to bluff with weak hands when checked to / on later streets.
  bluffFreq: number;
  // Call station: extra willingness to call down (reduces folds to bets).
  station: number;
  // Tilt: variance added to decisions (randomness).
  tilt: number;
  // Bet sizing tendency as fraction of pot.
  betSizing: number;
  // How much it reads into opponents' bets: 0 looks only at its own cards, 1 reads them in full,
  // above 1 fears the worst. Defaults to 0.8.
  reading?: number;
}

export const BOTS: BotProfile[] = [
  {
    id: 'rocky',
    name: 'Rocky the Nit',
    style: 'Waits for great hands',
    archetype: 'Nit',
    blurb: 'Folds almost everything. When he bets big, he has it.',
    beat: 'Take the small pots he gives up, and get out of the way when he raises.',
    avatar: '🪨',
    tightness: 0.85,
    aggression: 0.45,
    bluffFreq: 0.05,
    station: 0.1,
    tilt: 0.05,
    betSizing: 0.66,
    reading: 1.15,
  },
  {
    id: 'maniac',
    name: 'Mad Max',
    style: 'Bets with anything',
    archetype: 'Maniac',
    blurb: 'Raises with nothing and keeps betting. Runs over players who fold too much.',
    beat: 'Wait for a decent hand, then call and let the bluffs come to you.',
    avatar: '🔥',
    tightness: 0.2,
    aggression: 0.9,
    bluffFreq: 0.55,
    station: 0.2,
    tilt: 0.35,
    betSizing: 0.85,
    reading: 0.45,
  },
  {
    id: 'station',
    name: 'Callie Station',
    style: 'Hates to fold',
    archetype: 'Calling station',
    blurb: 'Calls with any pair and chases every draw.',
    beat: 'Never bluff her. Bet your good hands bigger, and fold when she raises.',
    avatar: '🚉',
    tightness: 0.35,
    aggression: 0.25,
    bluffFreq: 0.1,
    station: 0.9,
    tilt: 0.1,
    betSizing: 0.5,
    reading: 0.55,
  },
  {
    id: 'gto',
    name: 'GTO Greg',
    style: 'Balanced, hard to read',
    archetype: 'Balanced regular',
    blurb: 'Mixes bluffs and strong hands in sensible amounts.',
    beat: 'Nothing big to attack. Stay close to the charts and the price you are getting.',
    avatar: '🤖',
    tightness: 0.55,
    aggression: 0.6,
    bluffFreq: 0.3,
    station: 0.4,
    tilt: 0.02,
    betSizing: 0.66,
    reading: 0.95,
  },
  {
    id: 'shark',
    name: 'Sharon the Shark',
    style: 'Picks the right fights',
    archetype: 'Tight-aggressive regular',
    blurb: 'Plays few hands, plays them hard, and times the bluffs well. The toughest of the six.',
    beat: 'Keep the pot small without a strong hand, and play more when you act last.',
    avatar: '🦈',
    tightness: 0.65,
    aggression: 0.7,
    bluffFreq: 0.32,
    station: 0.3,
    tilt: 0.03,
    betSizing: 0.75,
    reading: 1,
  },
  {
    id: 'fish',
    name: 'Finn the Fish',
    style: 'Plays too many hands',
    archetype: 'Loose-passive',
    blurb: 'Calls into almost every pot and rarely raises.',
    beat: 'Be patient, bet your good hands for value, and don’t bluff.',
    avatar: '🐟',
    tightness: 0.3,
    aggression: 0.2,
    bluffFreq: 0.08,
    station: 0.75,
    tilt: 0.15,
    betSizing: 0.45,
    reading: 0.6,
  },
];

/** Everyone you can sit against: the personalities, then the ALLIN arena builds (heads-up only, own engine). */
export const ALL_OPPONENTS: BotProfile[] = [...BOTS, ...ALLIN_PROFILES];

/** "Sharon the Shark" is "Sharon" where space is tight. */
export const shortName = (name: string) => name.replace(/ (the .+|Station)$/, '');

export function botById(id: string): BotProfile {
  return ALL_OPPONENTS.find((b) => b.id === id) ?? BOTS[3];
}
