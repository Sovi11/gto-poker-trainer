import type { Position } from '../gto/ranges';

/** Table position of a seat, given how many are dealt in and where the button is. */
export function tablePosition(idx: number, n: number, button: number): Position {
  if (n === 2) return idx === button ? 'SB' : 'BB';
  const sbIdx = (button + 1) % n;
  const bbIdx = (button + 2) % n;
  if (idx === button) return 'BTN';
  if (idx === sbIdx) return 'SB';
  if (idx === bbIdx) return 'BB';
  const rel = (idx - button + n) % n; // 3..n-1 for the remaining seats
  if (rel === n - 1) return 'CO';
  if (rel === n - 2 && n >= 5) return 'MP';
  return 'UTG';
}
