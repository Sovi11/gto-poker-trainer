import { BotProfile } from '../bots/personalities';

// Opponent styles the coach reasons about. Each bot is classified from its
// numeric profile, so a new bot gets coached without any new code.

export type Style = 'nit' | 'maniac' | 'station' | 'reg';

export function styleOf(bot: BotProfile): Style {
  if (bot.station >= 0.7) return 'station';
  if (bot.aggression >= 0.8 && bot.bluffFreq >= 0.4) return 'maniac';
  if (bot.tightness >= 0.8) return 'nit';
  return 'reg';
}

export const STYLE_INFO: Record<Style, { label: string; read: string }> = {
  nit: {
    label: 'Nit',
    read: 'Plays few hands and rarely bluffs. Steal from them, and believe their bets.',
  },
  maniac: {
    label: 'Maniac',
    read: 'Bets and raises with anything. Call down lighter and let them bluff into you.',
  },
  station: {
    label: 'Calling station',
    read: 'Calls too much and rarely bluffs. Value-bet thin, never bluff, and fold to their raises.',
  },
  reg: {
    label: 'Solid regular',
    read: 'Plays a balanced game. Stick close to the charts and sound pot-odds decisions.',
  },
};
