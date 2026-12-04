// Ported from allin-v2:src/arena/preflop-model.ts (identical in allin-hybrid).
// The model is first-principles, not learned from opponents: Monte Carlo
// class-vs-class equities plus CFR+ heads-up jam/fold policies by stack depth.
// It ships repacked (scripts/pack-allin-preflop.mjs); decoding below rebuilds
// the tag's tables exactly, including the combo counts the trainer computed.
import data from './models/preflop.json';
import { handClassOf } from '../bots/preflopStrength';
import { classToCombos } from '../engine/range';
import type { Combo } from './ranges';

export interface PushFoldPolicy {
  depthBB: number;
  sbJam: number[];
  bbCall: number[];
  sbEV: number;
  bestResponseGapBB: number;
}
export interface PreflopModel {
  classes: string[];
  combinations: number[];
  compatible: number[][];
  equity: number[][];
  policies: PushFoldPolicy[];
}

function decode(packed: typeof data): PreflopModel {
  const classes = packed.classes, n = classes.length, scale = 2 * packed.samplesPerPair;
  const equity = classes.map(() => new Array<number>(n).fill(.5));
  let k = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const e = packed.halfWins[k++] / scale; equity[i][j] = e; equity[j][i] = 1 - e;
  }
  // As in the tag's buildEquityModel: compatible[i][j] counts j's combos that
  // share no card with i's first combo.
  const combos = classes.map(classToCombos);
  const compatible = classes.map((_, i) => combos.map(cs => cs.filter(c => !c.some(x => combos[i][0].includes(x))).length));
  return { classes, combinations: combos.map(cs => cs.length), compatible, equity, policies: packed.policies };
}

export const preflopModel = decode(data);
const ids = new Map(preflopModel.classes.map((c, i) => [c, i]));
const randomEquity = preflopModel.classes.map((_, i) => preflopModel.equity[i].reduce((s, eq, j) => s + eq * preflopModel.compatible[i][j] / 1225, 0));
const percentiles = randomEquity.map(value => randomEquity.reduce((s, eq, j) => s + (eq < value ? 1 : eq === value ? .5 : 0) * preflopModel.combinations[j] / 1326, 0));

export function classIndex(hole: [number, number]): number { return ids.get(handClassOf(hole))!; }
export function trainedHandPercentile(hole: [number, number]): number { return percentiles[classIndex(hole)]; }

export function shortStackPolicy(depth: number, hole: [number, number]): { jam: number; call: number } {
  const policies = preflopModel.policies;
  const upper = policies.findIndex(p => p.depthBB >= depth);
  const high = policies[upper < 0 ? policies.length - 1 : upper];
  const low = policies[Math.max(0, upper < 0 ? policies.length - 1 : upper - 1)];
  const t = high.depthBB === low.depthBB ? 0 : Math.max(0, Math.min(1, (depth - low.depthBB) / (high.depthBB - low.depthBB)));
  const i = classIndex(hole);
  return { jam: low.sbJam[i] * (1 - t) + high.sbJam[i] * t, call: low.bbCall[i] * (1 - t) + high.bbCall[i] * t };
}

export function preflopRangeEquity(hole: [number, number], range: Combo[]): number {
  const row = preflopModel.equity[classIndex(hole)];
  let sum = 0, mass = 0;
  for (const combo of range) {
    if (combo.cards.some(c => hole.includes(c))) continue;
    mass += combo.weight; sum += combo.weight * row[classIndex(combo.cards)];
  }
  return mass > 0 ? sum / mass : .5;
}
