import { botById } from '../bots/personalities';
import { handClassOf } from '../bots/preflopStrength';
import { HandRecord } from '../lib/handHistory';
import { openChart } from './charts';
import { Decision, replayHand } from './replay';
import { isTwoPairPlus, strengthTier } from './strength';
import { Style, styleOf } from './styles';

// The leak report: your tendencies in standard spots, split by the opponent
// you faced, against a target band for that opponent's style. A tendency is
// only called a leak when the sample is big enough that the whole confidence
// interval sits outside the band.

export type StatId =
  | 'limp'
  | 'openTight'
  | 'openLoose'
  | 'threeBet'
  | 'bbFold'
  | 'foldTo3bet'
  | 'cbet'
  | 'foldFlop'
  | 'foldTurn'
  | 'foldRiver'
  | 'riverBluff'
  | 'riverValue';

export interface StatDef {
  id: StatId;
  label: string;
  /** What the percentage counts, in plain words. */
  measures: string;
  /** Table-wide preflop stats are not split by opponent. */
  scope: 'table' | 'opponent';
  target: Record<Style, [number, number]>;
  /** Advice when you are above / below the band. `{name}` is the opponent. */
  high?: string;
  low?: string;
  /** Why the band moves for this style, when it does. */
  why?: Partial<Record<Style, string>>;
}

const all = (lo: number, hi: number): Record<Style, [number, number]> => ({
  nit: [lo, hi],
  maniac: [lo, hi],
  station: [lo, hi],
  reg: [lo, hi],
});

export const STATS: StatDef[] = [
  {
    id: 'openTight',
    label: 'Folds good starting hands',
    measures: 'pots nobody had raised where the starting-hand chart plays your hand and you folded',
    scope: 'table',
    target: all(0, 0.12),
    high: 'You fold hands the chart raises from that seat. Folding is free, but it leaves money behind, most of all on the button.',
  },
  {
    id: 'openLoose',
    label: 'Plays hands the chart folds',
    measures: 'pots nobody had raised where the starting-hand chart folds your hand and you played it',
    scope: 'table',
    target: all(0, 0.15),
    high: 'You play many hands the chart folds from that seat. A few steals are fine; this many bleed chips to the players behind you.',
  },
  {
    id: 'limp',
    label: 'Calls instead of raising',
    measures: 'pots nobody had raised (not from the blinds) where you just called',
    scope: 'table',
    target: all(0, 0.05),
    high: 'You just call when nobody has raised (a limp). Raise or fold instead: calling lets the blinds in cheaply and wins nothing right away.',
  },
  {
    id: 'threeBet',
    label: 'Raises again before the flop',
    measures: 'times one player had raised and you raised again (a 3-bet)',
    scope: 'opponent',
    target: { reg: [0.06, 0.14], nit: [0.02, 0.08], maniac: [0.1, 0.22], station: [0.06, 0.16] },
    high: 'You 3-bet {name} with more hands than can take a call.',
    low: "You rarely 3-bet {name}, so a call from you says you don't have a great hand.",
    why: {
      nit: '{name} only raises strong hands, so 3-bet just your very best.',
      maniac: '{name} raises weak hands: 3-bet every good hand.',
      station: '{name} calls 3-bets with weak hands: 3-bet your good hands big, no bluffs.',
    },
  },
  {
    id: 'bbFold',
    label: 'Gives up the big blind',
    measures: 'raises from a late seat against your big blind that you folded to',
    scope: 'opponent',
    target: { reg: [0.25, 0.45], nit: [0.4, 0.65], maniac: [0.12, 0.32], station: [0.25, 0.5] },
    high: 'You give up your big blind to {name} too easily. You already have a blind in and nobody acts after you, so call more.',
    low: 'You defend your big blind against {name} with too many weak hands.',
    why: {
      nit: "{name}'s steals are real hands: fold more of your junk.",
      maniac: '{name} raises almost anything: call with most hands.',
    },
  },
  {
    id: 'foldTo3bet',
    label: 'Folds when raised back',
    measures: 'times you raised, were raised again (a 3-bet), and folded',
    scope: 'opponent',
    target: { reg: [0.35, 0.6], nit: [0.5, 0.8], maniac: [0.2, 0.45], station: [0.35, 0.6] },
    high: 'You fold too often when {name} 3-bets you, so any two cards make them money.',
    low: "You call {name}'s 3-bets too often.",
    why: {
      nit: "{name}'s 3-bets are almost always great hands: fold more.",
      maniac: "{name} 3-bets weak hands: call or raise more.",
    },
  },
  {
    id: 'cbet',
    label: 'Bets the flop after raising',
    measures: 'flops where you had raised before, could bet first, and did (a c-bet)',
    scope: 'opponent',
    target: { reg: [0.45, 0.75], nit: [0.55, 0.9], maniac: [0.3, 0.6], station: [0.35, 0.65] },
    high: 'You bet the flop against {name} too often, with hands that should check.',
    low: 'You raise, then give up on the flop against {name} too often.',
    why: {
      nit: '{name} folds the flop whenever it misses: bet often.',
      maniac: '{name} attacks weakness: check more and let them bluff.',
      station: "{name} won't fold a pair: bet your good hands, not your bluffs.",
    },
  },
  {
    id: 'foldFlop',
    label: 'Folds to a flop bet',
    measures: 'flop bets or raises you faced and folded to',
    scope: 'opponent',
    target: { reg: [0.3, 0.5], nit: [0.45, 0.7], maniac: [0.12, 0.35], station: [0.35, 0.6] },
    high: "You fold to {name}'s flop bets too often.",
    low: "You call {name}'s flop bets too often.",
    why: {
      nit: '{name} bets the flop with real hands: fold your weak ones.',
      maniac: '{name} bets the flop with anything: call more and see the turn.',
      station: '{name} rarely bets without a hand: fold more.',
    },
  },
  {
    id: 'foldTurn',
    label: 'Folds to a turn bet',
    measures: 'turn bets or raises you faced and folded to',
    scope: 'opponent',
    target: { reg: [0.3, 0.5], nit: [0.45, 0.75], maniac: [0.15, 0.4], station: [0.4, 0.65] },
    high: "You fold to {name}'s turn bets too often.",
    low: "You call {name}'s turn bets too often.",
    why: {
      nit: "A turn bet from {name} is strong: don't pay it off with one pair.",
      maniac: '{name} keeps betting with nothing: call with your pairs.',
    },
  },
  {
    id: 'foldRiver',
    label: 'Folds to a river bet',
    measures: 'river bets or raises you faced and folded to',
    scope: 'opponent',
    target: { reg: [0.3, 0.55], nit: [0.5, 0.8], maniac: [0.1, 0.35], station: [0.4, 0.7] },
    high: "You fold to {name}'s river bets too often; their bluffs get through.",
    low: "You pay off {name}'s river bets too often.",
    why: {
      nit: '{name} almost never bluffs the river: fold everything but strong hands.',
      maniac: "{name} bluffs the river a lot: call with any pair that beats a bluff.",
      station: "{name} bets the river with real hands: fold more.",
    },
  },
  {
    id: 'riverBluff',
    label: 'Bluffs on the river',
    measures: 'your river bets against one player made with nothing (no pair of your own)',
    scope: 'opponent',
    target: { reg: [0.15, 0.4], nit: [0.2, 0.45], maniac: [0, 0.2], station: [0, 0.1] },
    high: 'You bluff {name} on the river too much.',
    low: 'You never bluff {name} on the river, so your bets are easy to read.',
    why: {
      station: '{name} calls with any pair: stop bluffing them.',
      maniac: '{name} calls with weak hands and raises: bluff rarely.',
      nit: '{name} folds anything weak: bluff more.',
    },
  },
  {
    id: 'riverValue',
    label: 'Bets strong hands on the river',
    measures: 'rivers against one player with two pair or better where you could bet first and did',
    scope: 'opponent',
    target: { reg: [0.6, 0.95], nit: [0.5, 0.9], maniac: [0.35, 0.8], station: [0.8, 1] },
    low: 'You check strong hands on the river against {name} and win less than you could.',
    high: 'You always bet strong hands on the river against {name}; checking some lets them bluff.',
    why: {
      station: '{name} calls with worse: bet every strong hand, bigger.',
      maniac: '{name} bets when checked to: check-raise some strong hands.',
    },
  },
];

export const STAT_BY_ID = Object.fromEntries(STATS.map((s) => [s.id, s])) as Record<StatId, StatDef>;

/** One opportunity: a spot you were in, whether you took the action, against whom. */
export interface Spot {
  stat: StatId;
  hit: boolean;
  /** Bot id of the opponent, or null for table-wide or multiway spots. */
  vs: string | null;
  handId: string;
  /** Index of your decision in the hand's actions. */
  index: number;
}

export function spotsForHand(rec: HandRecord): Spot[] {
  const rp = replayHand(rec);
  if (!rp) return [];
  const seats = rec.seats!;
  const out: Spot[] = [];
  const cls = handClassOf(rec.hole);
  const botAt = (seat: number | null) => (seat === null ? null : seats[seat]);
  const add = (stat: StatId, hit: boolean, d: Decision, vs: string | null) =>
    out.push({ stat, hit, vs, handId: rec.id, index: d.index });

  for (const d of rp.decisions) {
    const k = d.event.kind;
    const hu = d.opponents.length === 1 ? botAt(d.opponents[0]) : null;

    if (d.street === 'preflop') {
      const unopened = d.firstOnStreet && d.streetRaises === 0 && d.limpers === 0 && d.position !== 'BB';
      if (unopened) {
        const chart = openChart(d.position, rp.players);
        if (chart) {
          if (chart.classes.has(cls)) add('openTight', k === 'fold', d, null);
          else add('openLoose', k === 'raise' || k === 'call', d, null);
        }
        if (d.position !== 'SB') add('limp', k === 'call', d, null);
      }
      if (d.firstOnStreet && d.streetRaises === 1 && !d.heroOpened && d.aggressor !== null) {
        add('threeBet', k === 'raise', d, botAt(d.aggressor));
        const opener = rp.positions[d.aggressor];
        const late = opener === 'BTN' || opener === 'SB' || opener === 'CO';
        if (d.position === 'BB' && d.limpers === 0 && d.callers === 0 && late) {
          add('bbFold', k === 'fold', d, botAt(d.aggressor));
        }
      }
      if (d.heroOpened && d.streetRaises === 2 && d.aggressor !== null && d.aggressor !== rp.hero) {
        add('foldTo3bet', k === 'fold', d, botAt(d.aggressor));
      }
      continue;
    }

    if (d.street === 'flop' && d.pfAggressor === rp.hero && d.firstOnStreet && d.event.toCall === 0) {
      add('cbet', k === 'raise', d, hu);
    }
    if (d.event.toCall > 0 && d.aggressor !== null) {
      const stat = d.street === 'flop' ? 'foldFlop' : d.street === 'turn' ? 'foldTurn' : 'foldRiver';
      add(stat, k === 'fold', d, botAt(d.aggressor));
    }
    if (d.street === 'river' && hu) {
      if (k === 'raise') add('riverBluff', strengthTier(rec.hole, d.board) === 'air', d, hu);
      if (d.event.toCall === 0 && d.firstOnStreet && isTwoPairPlus(rec.hole, d.board)) {
        add('riverValue', k === 'raise', d, hu);
      }
    }
  }
  return out;
}

export type Status = 'leak' | 'watch' | 'ok' | 'few';

export interface StatLine {
  def: StatDef;
  /** Bot id, or null for the table-wide line. */
  vs: string | null;
  style: Style;
  n: number;
  hits: number;
  rate: number;
  /** 90% Wilson interval for the true rate. */
  ci: [number, number];
  band: [number, number];
  status: Status;
  direction: 'high' | 'low' | null;
  /** How far the interval sits outside the band (0 when it overlaps). Ranks leaks. */
  gap: number;
  /** Hands where you did the leaky thing (or every hand, when no leak). */
  handIds: string[];
}

/** Spots before a stat line can be judged at all. */
export const MIN_SPOTS = 6;
/**
 * Spots before anything is called a leak. With ~60 lines on the report, a
 * looser rule would flag several "leaks" from noise alone.
 */
export const LEAK_SPOTS = 10;

export function wilson(hits: number, n: number, z = 1.6449): [number, number] {
  if (n === 0) return [0, 1];
  const p = hits / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}

export function statLine(def: StatDef, vs: string | null, spots: Spot[]): StatLine {
  const style = vs ? styleOf(botById(vs)) : 'reg';
  const band = def.target[style];
  const n = spots.length;
  const hits = spots.filter((s) => s.hit).length;
  const rate = n ? hits / n : 0;
  const ci = wilson(hits, n);
  let status: Status = 'few';
  let direction: StatLine['direction'] = null;
  let gap = 0;
  if (n >= MIN_SPOTS) {
    const sure = n >= LEAK_SPOTS;
    if (sure && ci[0] > band[1] && def.high) [status, direction, gap] = ['leak', 'high', ci[0] - band[1]];
    else if (sure && ci[1] < band[0] && def.low) [status, direction, gap] = ['leak', 'low', band[0] - ci[1]];
    else if (rate > band[1] && def.high) [status, direction] = ['watch', 'high'];
    else if (rate < band[0] && def.low) [status, direction] = ['watch', 'low'];
    else status = 'ok';
  }
  const leaky = direction === 'high' ? spots.filter((s) => s.hit) : direction === 'low' ? spots.filter((s) => !s.hit) : spots;
  return { def, vs, style, n, hits, rate, ci, band, status, direction, gap, handIds: [...new Set(leaky.map((s) => s.handId))] };
}

export interface CoachReport {
  /** Hands with a structured record (older hands are skipped). */
  analysed: number;
  table: StatLine[];
  byBot: Record<string, StatLine[]>;
  /** Confirmed leaks, biggest first. */
  leaks: StatLine[];
  /** Off target but not yet confirmed by the sample. */
  watch: StatLine[];
}

export function coachReport(hands: HandRecord[]): CoachReport {
  const usable = hands.filter((h) => h.actions && h.seats);
  const spots = usable.flatMap(spotsForHand);
  const table = STATS.filter((d) => d.scope === 'table').map((d) =>
    statLine(d, null, spots.filter((s) => s.stat === d.id)),
  );
  const bots = [...new Set(spots.map((s) => s.vs).filter((v): v is string => v !== null))];
  const byBot: Record<string, StatLine[]> = {};
  for (const b of bots) {
    byBot[b] = STATS.filter((d) => d.scope === 'opponent').map((d) =>
      statLine(d, b, spots.filter((s) => s.stat === d.id && s.vs === b)),
    );
  }
  const lines = [...table, ...Object.values(byBot).flat()];
  return {
    analysed: usable.length,
    table,
    byBot,
    leaks: lines.filter((l) => l.status === 'leak').sort((a, b) => b.gap - a.gap),
    watch: lines.filter((l) => l.status === 'watch').sort((a, b) => b.n - a.n),
  };
}

export function lineTitle(line: StatLine): string {
  return line.vs ? `${line.def.label} vs ${botById(line.vs).name}` : `${line.def.label} (all tables)`;
}

/** A target band in words: "under 5%", "20–30%", "over 60%". */
export function bandText([lo, hi]: [number, number]): string {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return lo === 0 ? `under ${pct(hi)}` : hi === 1 ? `over ${pct(lo)}` : `${Math.round(lo * 100)}–${pct(hi)}`;
}

/** Fill `{name}` in a stat's advice. */
export function adviceFor(line: StatLine): { text: string; why?: string } {
  const name = line.vs ? botById(line.vs).name : 'the table';
  const fill = (s: string) => s.replace(/\{name\}/g, name);
  const base = line.direction === 'high' ? line.def.high : line.direction === 'low' ? line.def.low : undefined;
  const why = line.def.why?.[line.style];
  return { text: base ? fill(base) : '', why: why ? fill(why) : undefined };
}
