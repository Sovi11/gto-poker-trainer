// Standard 6-max GTO-approximate preflop opening (RFI) ranges by position,
// plus common response ranges. These are widely-taught solver-derived ranges
// used as a study reference, not a live solver output.

export type Position = 'UTG' | 'MP' | 'CO' | 'BTN' | 'SB' | 'BB';

export interface PreflopChart {
  id: string;
  title: string;
  description: string;
  position?: Position;
  range: string; // notation parsed by parseRange
}

export const RFI_CHARTS: PreflopChart[] = [
  {
    id: 'rfi-utg',
    title: 'First to act (UTG)',
    position: 'UTG',
    description: 'Five players still to act, so play the fewest hands: pairs, big cards, suited aces and connectors.',
    range: '22+, ATs+, KTs+, QTs+, JTs, T9s, 98s, AJo+, KQo',
  },
  {
    id: 'rfi-mp',
    title: 'Middle position (MP)',
    position: 'MP',
    description: 'A little wider: add weaker suited big cards and connectors.',
    range: '22+, A9s+, KTs+, QTs+, J9s+, T9s, 98s, 87s, ATo+, KJo+, QJo',
  },
  {
    id: 'rfi-co',
    title: 'Cutoff (CO)',
    position: 'CO',
    description: 'Only three players left, so start stealing the blinds: suited gappers and more unsuited big cards.',
    range: '22+, A2s+, K9s+, Q9s+, J9s+, T8s+, 97s+, 87s, 76s, 65s, A9o+, KTo+, QTo+, JTo',
  },
  {
    id: 'rfi-btn',
    title: 'Button (BTN)',
    position: 'BTN',
    description: 'The widest of all. You act last on every later street.',
    range: '22+, A2s+, K2s+, Q5s+, J7s+, T7s+, 96s+, 86s+, 75s+, 64s+, 54s, A2o+, K8o+, Q9o+, J9o+, T9o, 98o',
  },
  {
    id: 'rfi-sb',
    title: 'Small blind (SB)',
    position: 'SB',
    description: 'Only the big blind is left, so still wide. You act first after the flop, so be more careful there.',
    range: '22+, A2s+, K5s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 75s+, 64s+, 54s, A4o+, K9o+, Q9o+, J9o+, T9o',
  },
];

export const RESPONSE_CHARTS: PreflopChart[] = [
  {
    id: 'bb-vs-btn-call',
    title: 'Big blind calls a button raise',
    description: 'You get a great price and nobody acts behind you, so call very wide. Raise again with the best hands and a few bluffs.',
    range: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 74s+, 64s+, 53s+, 43s, A2o+, K7o+, Q8o+, J8o+, T8o+, 98o',
  },
  {
    id: 'bb-vs-utg-call',
    title: 'Big blind calls an early raise',
    description: 'Early raises are strong, so call far fewer hands: big cards and pairs that can hit the flop hard.',
    range: '22+, A8s+, KTs+, QTs+, JTs, T9s, 98s, 87s, AJo+, KQo',
  },
  {
    id: '3bet-vs-co',
    title: 'Raise again over the cutoff',
    description: 'Your best hands, plus a few suited bluffs that still play well when called.',
    range: 'QQ+, AKs, AKo, AQs, A5s, A4s, KJs, KQs, 76s, 65s',
  },
];

export const ALL_CHARTS = [...RFI_CHARTS, ...RESPONSE_CHARTS];

export function chartById(id: string): PreflopChart | undefined {
  return ALL_CHARTS.find((c) => c.id === id);
}
