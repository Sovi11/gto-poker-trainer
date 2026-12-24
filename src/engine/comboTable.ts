import { mulberry32 } from './cards';

// Every two-card hand scored on one board at once, fast enough to weigh whole
// ranges during a bot's turn. Pure bit work: no arrays are built per hand.

export const COMBOS = 1326;
/** The two cards of combo i (lower card first). */
export const CARD_A = new Uint8Array(COMBOS);
export const CARD_B = new Uint8Array(COMBOS);
const INDEX = new Int16Array(52 * 52).fill(-1);
for (let a = 0, i = 0; a < 52; a++) {
  for (let b = a + 1; b < 52; b++, i++) {
    CARD_A[i] = a;
    CARD_B[i] = b;
    INDEX[a * 52 + b] = INDEX[b * 52 + a] = i;
  }
}
export const comboIndex = (a: number, b: number): number => INDEX[a * 52 + b];

// Lookups by 13-bit rank mask: highest rank, best five ranks (4 bits each), straight.
const HIGH = new Int8Array(8192).fill(-1);
const TOP5 = new Int32Array(8192);
const TOP3 = new Int32Array(8192);
const TOP2 = new Int32Array(8192);
const STRAIGHT = new Int8Array(8192); // high rank + 1, or 0
for (let m = 1; m < 8192; m++) {
  const rs: number[] = [];
  for (let r = 12; r >= 0; r--) if (m & (1 << r)) rs.push(r);
  HIGH[m] = rs[0];
  const pack = (n: number) => { let v = 0; for (let i = 0; i < n; i++) v = v * 16 + (rs[i] ?? 0); return v; };
  TOP5[m] = pack(5);
  TOP3[m] = pack(3);
  TOP2[m] = pack(2);
  for (let r = 12; r >= 4 && !STRAIGHT[m]; r--) if (((m >> (r - 4)) & 31) === 31) STRAIGHT[m] = r + 1;
  if (!STRAIGHT[m] && (m & 4111) === 4111) STRAIGHT[m] = 4;
}

/** Score from rank masks (ranks held 1+, 2+, 3+, 4 times) and the flush suit's ranks (0 = no flush). Higher wins. */
function scoreMasks(m1: number, m2: number, m3: number, m4: number, flush: number): number {
  if (flush && STRAIGHT[flush]) return (8 << 20) | STRAIGHT[flush];
  if (m4) { const q = HIGH[m4]; return (7 << 20) | (q << 4) | HIGH[m1 & ~(1 << q)]; }
  if (m3) { const t = HIGH[m3], rest = m2 & ~(1 << t); if (rest) return (6 << 20) | (t << 4) | HIGH[rest]; }
  if (flush) return (5 << 20) | TOP5[flush];
  if (STRAIGHT[m1]) return (4 << 20) | STRAIGHT[m1];
  if (m3) { const t = HIGH[m3]; return (3 << 20) | (t << 8) | TOP2[m1 & ~(1 << t)]; }
  if (m2) {
    const p = HIGH[m2], rest = m2 & ~(1 << p);
    if (!rest) return (1 << 20) | (p << 12) | TOP3[m1 & ~(1 << p)];
    const q = HIGH[rest];
    return (2 << 20) | (p << 8) | (q << 4) | HIGH[m1 & ~(1 << p) & ~(1 << q)];
  }
  return TOP5[m1];
}

/** Score all 1326 hands on 3–5 board cards into `out` (−1 where a card is on the board). */
export function scoreAll(board: readonly number[], out: Int32Array, at = 0): void {
  let b1 = 0, b2 = 0, b3 = 0, b4 = 0;
  const suits = [0, 0, 0, 0], counts = [0, 0, 0, 0];
  const dead = new Uint8Array(52);
  for (const c of board) {
    const bit = 1 << c % 13, s = (c / 13) | 0;
    b4 |= b3 & bit; b3 |= b2 & bit; b2 |= b1 & bit; b1 |= bit;
    suits[s] |= bit; counts[s]++; dead[c] = 1;
  }
  const fs = counts.findIndex((n) => n >= 3);
  for (let i = 0; i < COMBOS; i++) {
    const a = CARD_A[i], b = CARD_B[i];
    if (dead[a] || dead[b]) { out[at + i] = -1; continue; }
    const x = 1 << a % 13, y = 1 << b % 13;
    let m1 = b1, m2 = b2, m3 = b3, m4 = b4;
    m4 |= m3 & x; m3 |= m2 & x; m2 |= m1 & x; m1 |= x;
    m4 |= m3 & y; m3 |= m2 & y; m2 |= m1 & y; m1 |= y;
    let flush = 0;
    if (fs >= 0) {
      const sa = ((a / 13) | 0) === fs, sb = ((b / 13) | 0) === fs;
      if (counts[fs] + (sa ? 1 : 0) + (sb ? 1 : 0) >= 5) flush = suits[fs] | (sa ? x : 0) | (sb ? y : 0);
    }
    out[at + i] = scoreMasks(m1, m2, m3, m4, flush);
  }
}

export interface BoardTable {
  /** Finished boards looked at: 1 on the river, a fixed sample before it. */
  runs: number;
  /** runs × 1326 scores, −1 where the hand clashes with that board. */
  scores: Int32Array;
  /** Chance each hand beats a random one by the river (−1 = clashes with the board). Draws count for what they are worth. */
  strength: Float32Array;
  /** Possible hands from weakest to strongest. */
  order: Uint16Array;
}

const RUNS: Record<number, number> = { 0: 160, 3: 90, 4: 40, 5: 1 };
const cache = new Map<string, BoardTable>();

export function boardTable(board: readonly number[]): BoardTable {
  const key = board.length ? [...board].sort((a, b) => a - b).join() : 'preflop';
  const hit = cache.get(key);
  if (hit) return hit;
  const runs = RUNS[board.length];
  const scores = new Int32Array(runs * COMBOS);
  const sum = new Float64Array(COMBOS);
  const seen = new Uint16Array(COMBOS);
  const rng = mulberry32(board.reduce((h, c) => (h * 53 + c + 1) >>> 0, 17));
  const left: number[] = [];
  for (let c = 0; c < 52; c++) if (!board.includes(c)) left.push(c);
  const sorted = new Float64Array(COMBOS);
  for (let r = 0; r < runs; r++) {
    const full = [...board];
    for (let k = 0; full.length < 5; k++) {
      // The turn walks through different rivers; earlier streets draw at random.
      const j = k + Math.floor(rng() * (left.length - k));
      [left[k], left[j]] = [left[j], left[k]];
      full.push(left[k]);
    }
    const at = r * COMBOS;
    scoreAll(full, scores, at);
    let n = 0;
    for (let i = 0; i < COMBOS; i++) if (scores[at + i] >= 0) sorted[n++] = scores[at + i] * 2048 + i;
    const s = sorted.subarray(0, n).sort();
    for (let lo = 0; lo < n; ) {
      const v = Math.floor(s[lo] / 2048);
      let hi = lo + 1;
      while (hi < n && Math.floor(s[hi] / 2048) === v) hi++;
      const pct = (lo + hi) / 2 / n;
      for (; lo < hi; lo++) { const i = s[lo] % 2048; sum[i] += pct; seen[i]++; }
    }
  }
  const strength = new Float32Array(COMBOS);
  const ids: number[] = [];
  const dead = new Set(board);
  for (let i = 0; i < COMBOS; i++) {
    const live = !dead.has(CARD_A[i]) && !dead.has(CARD_B[i]);
    strength[i] = live && seen[i] ? sum[i] / seen[i] : live ? 0.5 : -1;
    if (live) ids.push(i);
  }
  const table = { runs, scores, strength, order: Uint16Array.from(ids.sort((a, b) => strength[a] - strength[b])) };
  if (cache.size >= 12) cache.delete([...cache.keys()].find((k) => k !== 'preflop')!);
  cache.set(key, table);
  return table;
}
