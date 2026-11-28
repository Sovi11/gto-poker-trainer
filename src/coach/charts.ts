import { HandClass, comboCount, parseRange, TOTAL_COMBOS } from '../engine/range';
import { chartById, Position, RFI_CHARTS } from '../gto/ranges';

// The reference charts the coach checks preflop decisions against. These are
// the trainer's own study charts (gto/ranges.ts) plus a heads-up button range.

export interface Chart {
  label: string;
  classes: Set<HandClass>;
  /** Fraction of all starting hands in the chart. */
  width: number;
}

/** Heads-up button (small blind) opens most hands: about 78% here. */
const HU_SB_OPEN =
  '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J4o+, T5o+, 96o+, 86o+, 75o+, 65o, 54o';

/** Hands that never fold to a single 3-bet at 100bb. */
export const PREMIUMS = parseRange('QQ+, AKs, AKo');

const cache = new Map<string, Chart>();
function chart(key: string, label: string, range: string): Chart {
  let c = cache.get(key);
  if (!c) {
    const classes = parseRange(range);
    c = { label, classes, width: comboCount(classes) / TOTAL_COMBOS };
    cache.set(key, c);
  }
  return c;
}

/** The first-in opening chart for a seat, or null for the big blind (it never opens). */
export function openChart(pos: Position, players: number): Chart | null {
  if (pos === 'BB') return null;
  if (players === 2) return chart('hu-sb', 'heads-up button', HU_SB_OPEN);
  const rfi = RFI_CHARTS.find((c) => c.position === pos);
  return rfi ? chart(rfi.id, `${pos} opening`, rfi.range) : null;
}

/** Big blind defence (call or 3-bet) against a single open from `openerPos`. */
export function defendChart(openerPos: Position): Chart {
  const late = openerPos === 'BTN' || openerPos === 'SB' || openerPos === 'CO';
  const c = chartById(late ? 'bb-vs-btn-call' : 'bb-vs-utg-call')!;
  return chart(c.id, late ? 'big blind defence vs a late open' : 'big blind defence vs an early open', c.range);
}
