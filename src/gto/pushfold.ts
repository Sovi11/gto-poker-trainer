// One-on-one jam-or-fold charts by stack depth, in big blinds. The small blind
// jams or folds; the big blind calls or folds. Blinds 0.5 and 1, no ante.
//
// Worked out by scripts/jam-charts.ts, not copied from anywhere. The test beside
// this file checks that neither side can win more than a hundredth of a big blind
// a hand by leaving its chart. A hand played less than half the time is left out.

export interface PushFoldEntry {
  bb: number;
  sbShove: string; // the small blind's jams
  bbCall: string; // the big blind's calls against a jam
}

export const PUSHFOLD_TABLE: PushFoldEntry[] = [
  { bb: 1, sbShove: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+, 62o+, 52o+, 42o+, 32o', bbCall: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+, 62o+, 52o+, 42o+, 32o' },
  { bb: 2, sbShove: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 43s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 84o+, 74o+, 64o+, 54o', bbCall: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+, 62o+, 52o+, 42o+, 32o' },
  { bb: 3, sbShove: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 84s+, 74s+, 64s+, 54s, A2o+, K2o+, Q2o+, J2o+, T3o+, 95o+, 86o+, 76o', bbCall: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 84o+, 74o+, 64o+, 53o+, 43o' },
  { bb: 4, sbShove: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 93s+, 84s+, 74s+, 64s+, 54s, A2o+, K2o+, Q2o+, J2o+, T5o+, 96o+, 86o+, 76o', bbCall: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 93s+, 84s+, 74s+, 64s+, 53s+, A2o+, K2o+, Q2o+, J2o+, T5o+, 96o+, 86o+, 76o' },
  { bb: 5, sbShove: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 94s+, 84s+, 74s+, 64s+, 53s+, 43s, A2o+, K2o+, Q2o+, J3o+, T6o+, 97o+, 86o+, 76o', bbCall: '22+, A2s+, K2s+, Q2s+, J2s+, T4s+, 95s+, 86s+, 76s, A2o+, K2o+, Q2o+, J5o+, T7o+, 98o' },
  { bb: 6, sbShove: '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 95s+, 84s+, 74s+, 64s+, 53s+, 43s, A2o+, K2o+, Q2o+, J5o+, T7o+, 97o+, 86o+, 76o', bbCall: '22+, A2s+, K2s+, Q2s+, J4s+, T6s+, 97s+, 87s, A2o+, K2o+, Q4o+, J7o+, T8o+, 98o' },
  { bb: 7, sbShove: '22+, A2s+, K2s+, Q2s+, J2s+, T3s+, 95s+, 84s+, 74s+, 63s+, 53s+, 43s, A2o+, K2o+, Q2o+, J7o+, T7o+, 97o+, 86o+, 76o', bbCall: '22+, A2s+, K2s+, Q2s+, J6s+, T7s+, 98s, A2o+, K2o+, Q6o+, J8o+, T9o' },
  { bb: 8, sbShove: '22+, A2s+, K2s+, Q2s+, J2s+, T4s+, 95s+, 85s+, 74s+, 64s+, 53s+, A2o+, K2o+, Q4o+, J7o+, T7o+, 97o+, 87o, 76o', bbCall: '22+, A2s+, K2s+, Q4s+, J7s+, T8s+, 98s, A2o+, K2o+, Q7o+, J9o+, T9o' },
  { bb: 9, sbShove: '22+, A2s+, K2s+, Q2s+, J3s+, T4s+, 95s+, 84s+, 74s+, 64s+, 53s+, A2o+, K2o+, Q5o+, J8o+, T7o+, 97o+, 87o, 76o', bbCall: '22+, A2s+, K2s+, Q6s+, J8s+, T8s+, A2o+, K4o+, Q8o+, J9o+' },
  { bb: 10, sbShove: '22+, A2s+, K2s+, Q2s+, J3s+, T4s+, 95s+, 84s+, 74s+, 64s+, 53s+, A2o+, K2o+, Q7o+, J8o+, T8o+, 97o+, 87o, 76o', bbCall: '22+, A2s+, K2s+, Q7s+, J8s+, T9s, A2o+, K5o+, Q9o+, JTo' },
  { bb: 11, sbShove: '22+, A2s+, K2s+, Q2s+, J4s+, T5s+, 95s+, 85s+, 74s+, 64s+, 53s+, A2o+, K2o+, Q8o+, J8o+, T8o+, 98o, 87o', bbCall: '22+, A2s+, K3s+, Q8s+, J9s+, T9s, A2o+, K7o+, Q9o+, JTo' },
  { bb: 12, sbShove: '22+, A2s+, K2s+, Q2s+, J4s+, T6s+, 95s+, 85s+, 74s+, 64s+, 53s+, A2o+, K3o+, Q8o+, J8o+, T8o+, 98o, 87o', bbCall: '22+, A2s+, K4s+, Q8s+, J9s+, A2o+, K7o+, QTo+, JTo' },
  { bb: 13, sbShove: '22+, A2s+, K2s+, Q3s+, J4s+, T6s+, 95s+, 85s+, 74s+, 64s+, 53s+, A2o+, K4o+, Q9o+, J9o+, T8o+, 98o, 87o', bbCall: '22+, A2s+, K5s+, Q9s+, J9s+, A2o+, K8o+, QTo+' },
  { bb: 14, sbShove: '22+, A2s+, K2s+, Q4s+, J5s+, T6s+, 95s+, 85s+, 75s+, 64s+, 54s, A2o+, K5o+, Q9o+, J9o+, T8o+, 98o, 87o', bbCall: '22+, A2s+, K6s+, Q9s+, JTs, A2o+, K9o+, QTo+' },
  { bb: 15, sbShove: '22+, A2s+, K2s+, Q4s+, J5s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, A2o+, K6o+, Q9o+, J9o+, T8o+, 98o', bbCall: '22+, A2s+, K7s+, Q9s+, JTs, A2o+, K9o+, QTo+' },
  { bb: 16, sbShove: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, A2o+, K7o+, Q9o+, J9o+, T8o+, 98o', bbCall: '33+, A2s+, K8s+, Q9s+, JTs, A3o+, K9o+, QJo' },
  { bb: 17, sbShove: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 75s+, 65s, 54s, A2o+, K8o+, Q9o+, J9o+, T9o, 98o', bbCall: '33+, A2s+, K8s+, QTs+, JTs, A4o+, K9o+, QJo' },
  { bb: 18, sbShove: '22+, A2s+, K2s+, Q5s+, J7s+, T6s+, 96s+, 85s+, 75s+, 65s, 54s, A2o+, K8o+, Q9o+, J9o+, T9o, 98o', bbCall: '33+, A2s+, K9s+, QTs+, JTs, A4o+, KTo+, QJo' },
  { bb: 19, sbShove: '22+, A2s+, K2s+, Q6s+, J7s+, T6s+, 96s+, 86s+, 75s+, 65s, 54s, A2o+, K9o+, Q9o+, J9o+, T9o, 98o', bbCall: '33+, A2s+, K9s+, QTs+, A5o+, KTo+, QJo' },
  { bb: 20, sbShove: '22+, A2s+, K4s+, Q6s+, J7s+, T6s+, 96s+, 86s+, 75s+, 65s, 54s, A2o+, K9o+, Q9o+, J9o+, T9o, 98o', bbCall: '33+, A2s+, K9s+, QTs+, A5o+, KTo+' },
];

/** The chart for a stack: every whole number of big blinds from 1 to 20 has its own. */
export function nearestPushFold(bb: number): PushFoldEntry {
  const last = PUSHFOLD_TABLE.length;
  return PUSHFOLD_TABLE[Math.min(last, Math.max(1, Math.round(bb))) - 1];
}

/** Stacks worth quizzing: below four big blinds nearly everything is a jam. */
export const PUSHFOLD_DEPTHS = PUSHFOLD_TABLE.map((e) => e.bb).filter((bb) => bb >= 4);
