import { botById } from '../bots/personalities';
import { handClassOf, handPercentile } from '../bots/preflopStrength';
import { HandRecord } from '../lib/handHistory';
import { defendChart, openChart, PREMIUMS } from './charts';
import { replayHand } from './replay';
import { isTwoPairPlus, strengthTier } from './strength';
import { styleOf } from './styles';
import { ALL_COMBOS, villainWeights, weightedEquity } from './villain';

// Hand-by-hand coaching: a note on each of your decisions worth talking about.
// Preflop is checked against the study charts; postflop calls and folds are
// checked against the price, using an estimate of what that bot bets with.

/** Bump when the note logic changes. */
export const NOTES_VERSION = 2;
/** Oldest stored notes still shown as they are. Version 1 hands were played against the older bots, which its notes describe. */
const KEEP_FROM = 1;

export type NoteLevel = 'good' | 'info' | 'warn' | 'mistake';
export interface CoachNote {
  /** Index of your decision in the hand's actions. */
  i: number;
  level: NoteLevel;
  text: string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
/** Equity margin (in points) before a call or fold is called out. */
const MARGIN = 0.08;

function seedOf(id: string, i: number): number {
  let h = 2166136261 ^ i;
  for (let k = 0; k < id.length; k++) h = Math.imul(h ^ id.charCodeAt(k), 16777619);
  return h >>> 0;
}

export function handNotes(rec: HandRecord): CoachNote[] {
  const rp = replayHand(rec);
  if (!rp) return [];
  const seats = rec.seats!;
  const cls = handClassOf(rec.hole);
  const notes: CoachNote[] = [];
  const note = (i: number, level: NoteLevel, text: string) => notes.push({ i, level, text });

  for (const d of rp.decisions) {
    const e = d.event;
    const k = e.kind;
    const toCall = Math.min(e.toCall, e.stack);
    const need = toCall > 0 ? toCall / (e.pot + toCall) : 0;

    if (d.street === 'preflop') {
      const unopened = d.firstOnStreet && d.streetRaises === 0 && d.limpers === 0 && d.position !== 'BB';
      const chart = unopened ? openChart(d.position, rp.players) : null;
      if (chart) {
        const inChart = chart.classes.has(cls);
        if (k === 'fold' && inChart) {
          note(d.index, 'warn', `${cls} is in the ${chart.label} chart (top ${pct(chart.width)} of hands). Open it.`);
        } else if (k === 'raise' && !inChart) {
          const far = handPercentile(rec.hole) < 1 - chart.width - 0.15;
          note(
            d.index,
            far ? 'warn' : 'info',
            far
              ? `${cls} is well outside the ${chart.label} chart. Fold it first in.`
              : `${cls} is just outside the ${chart.label} chart: fine as an occasional steal, not every time.`,
          );
        } else if (k === 'call' && d.position !== 'SB') {
          note(d.index, 'warn', inChart ? `Limping ${cls}. It's in the ${chart.label} chart, so raise it.` : `Limping ${cls}. It's outside the ${chart.label} chart, so fold it.`);
        }
      }

      if (d.firstOnStreet && d.streetRaises === 1 && d.position === 'BB' && d.aggressor !== null && d.limpers === 0 && d.callers === 0) {
        const opener = rp.positions[d.aggressor];
        const dc = defendChart(opener);
        const inChart = dc.classes.has(cls);
        if (k === 'fold' && inChart) {
          note(d.index, 'warn', `${cls} defends the big blind against a ${opener} open (top ${pct(dc.width)} of hands). You only needed ${pct(need)} equity to call.`);
        } else if (k === 'call' && !inChart) {
          note(d.index, 'info', `${cls} is outside the big blind defence chart against a ${opener} open: a loose call.`);
        }
      }

      if (d.heroOpened && d.streetRaises === 2 && k === 'fold' && PREMIUMS.has(cls)) {
        note(d.index, 'mistake', `Never fold ${cls} to a single 3-bet. Call or 4-bet.`);
      }
      continue;
    }

    // Postflop: heads-up against the bettor.
    const villain = d.opponents.length === 1 ? d.opponents[0] : null;
    const botId = villain !== null ? seats[villain] : null;
    if (!botId || villain === null) continue;
    const bot = botById(botId);
    const name = bot.name;
    const style = styleOf(bot);

    if (toCall > 0 && d.aggressor === villain && (k === 'fold' || k === 'call')) {
      const raise = d.streetRaises >= 2;
      const eq = weightedEquity(rec.hole, d.board, ALL_COMBOS, villainWeights(rec, d.index, villain), 900, seedOf(rec.id, d.index));
      if (eq === null) continue;
      const margin = eq - need;
      const vs = `against how ${name} ${raise ? 'raises' : 'bets'} here`;
      if (k === 'fold' && margin >= MARGIN) {
        note(d.index, 'warn', `Folded on the ${d.street}: you needed ${pct(need)} equity and had about ${pct(eq)} ${vs}.`);
      } else if (k === 'fold' && margin <= -0.1) {
        note(d.index, 'good', `Good fold on the ${d.street}: you needed ${pct(need)} and had about ${pct(eq)} ${vs}.`);
      } else if (k === 'call' && margin <= -MARGIN) {
        note(d.index, 'warn', `Loose call on the ${d.street}: you needed ${pct(need)} equity and had about ${pct(eq)} ${vs}.`);
      } else if (k === 'call' && margin >= 0.1) {
        note(d.index, 'good', `Good call on the ${d.street}: you needed ${pct(need)} and had about ${pct(eq)} ${vs}.`);
      }
    }

    if (d.street === 'river') {
      if (k === 'raise' && style === 'station' && strengthTier(rec.hole, d.board) === 'air') {
        note(d.index, 'warn', `River bluff into ${name}. A calling station calls with any pair; give up or check it down.`);
      }
      if (k === 'check' && toCall === 0 && d.firstOnStreet && style === 'station' && isTwoPairPlus(rec.hole, d.board)) {
        note(d.index, 'warn', `Missed value: ${name} calls with worse. Bet your strong hands into a calling station.`);
      }
    }
  }
  return notes;
}

const ORDER: Record<NoteLevel, number> = { mistake: 0, warn: 1, info: 2, good: 3 };

/** Worst notes first, for the one-line summary after a hand. */
export function rankNotes(notes: CoachNote[]): CoachNote[] {
  return [...notes].sort((a, b) => ORDER[a.level] - ORDER[b.level] || a.i - b.i);
}

/** Notes saved with the hand, or null if they need computing. */
export function savedNotes(rec: HandRecord): CoachNote[] | null {
  return rec.coach && rec.coach.v >= KEEP_FROM ? rec.coach.notes : null;
}

/** Stored notes if they still hold, else computed fresh. */
export function notesFor(rec: HandRecord): CoachNote[] {
  return savedNotes(rec) ?? handNotes(rec);
}
