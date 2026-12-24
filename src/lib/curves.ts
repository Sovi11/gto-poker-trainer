import type { HandRecord } from './handHistory';

// Running results for everyone at the table, rebuilt from the recorded hands.

/** The id used for you; bots use their own ids. */
export const HERO = 'hero';

/** Chips each seat won or lost, or null for hands saved before pots were recorded. */
export function handNets(h: HandRecord): number[] | null {
  if (!h.seats || h.button === undefined || !h.actions || !h.results) return null;
  const n = h.seats.length;
  const put: number[] = new Array(n).fill(0); // whole hand
  let bet: number[] = new Array(n).fill(0); // this street
  const add = (seat: number, chips: number) => {
    put[seat] += chips;
    bet[seat] += chips;
  };
  const sb = n === 2 ? h.button : (h.button + 1) % n;
  add(sb, h.bigBlind / 2);
  add((sb + 1) % n, h.bigBlind);
  let street = 'preflop';
  for (const a of h.actions) {
    if (a.street !== street) {
      street = a.street;
      bet = new Array(n).fill(0);
    }
    if (a.kind === 'call') add(a.seat, a.amount);
    else if (a.kind === 'raise') add(a.seat, a.amount - bet[a.seat]);
  }
  // The part of the biggest bet nobody matched goes back to the bettor.
  const [top, next] = [...put].sort((a, b) => b - a);
  const nets = put.map((p) => 0 - (p === top ? next : p));
  for (const r of h.results) r.winners.forEach((seat, i) => (nets[seat] += r.shares[i]));
  return nets;
}

export interface Curves {
  /** Who is plotted: you first, then bots in the order they first sat down. */
  ids: string[];
  /** Number of the hand at the first point (0 = before any hand). */
  from: number;
  /** One running total per id, all the same length. */
  lines: Record<string, number[]>;
}

/**
 * Running totals over `hands` (newest first, as stored). With `final`, the lines
 * end on those nets: the hand log keeps the last 500 hands, so a longer session
 * starts from where it already stood rather than from zero.
 */
export function buildCurves(hands: HandRecord[], final?: { nets: Record<string, number>; hands: number }): Curves {
  const rows = [...hands].reverse().flatMap((h) => {
    const nets = handNets(h);
    return nets ? [h.seats!.map((s, i) => [s ?? HERO, nets[i]] as const)] : [];
  });
  const ids = [...new Set([HERO, ...Object.keys(final?.nets ?? {}), ...rows.flatMap((r) => r.map(([id]) => id))])];
  const lines: Record<string, number[]> = {};
  for (const id of ids) {
    let total = 0;
    const line = [0, ...rows.map((r) => (total += r.find(([x]) => x === id)?.[1] ?? 0))];
    const shift = final && id in final.nets ? final.nets[id] - total : 0;
    lines[id] = shift ? line.map((x) => x + shift) : line;
  }
  return { ids, from: final ? final.hands - rows.length : 0, lines };
}

/** Round tick values covering [min, max], about `count` of them. */
export function niceTicks(min: number, max: number, count: number): number[] {
  const raw = (max - min || 1) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, ([1, 2, 5].find((m) => m * mag >= raw * 0.8) ?? 10) * mag);
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(v === 0 ? 0 : v);
  return out;
}
