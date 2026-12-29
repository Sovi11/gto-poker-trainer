// The short-stack jam chart ALLIN original was built with, kept as it was so the
// bot still plays like the build it is named after. It jams far too few hands:
// for the real answer see src/gto/pushfold.ts.
const JAMS: [bb: number, range: string][] = [
  [1, '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T3o+, 94o+, 84o+, 74o+, 64o+, 53o+, 43o'],
  [5, '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 86s+, 75s+, 64s+, 53s+, A2o+, K5o+, Q8o+, J8o+, T8o+, 98o'],
  [8, '22+, A2s+, K3s+, Q7s+, J8s+, T8s+, 97s+, 86s+, 75s+, 65s, A2o+, K8o+, Q9o+, JTo'],
  [10, '22+, A2s+, K5s+, Q8s+, J8s+, T8s+, 98s, 87s, A2o+, K9o+, QTo+, JTo'],
];

/** The jams at the nearest charted stack; on a tie, the shorter one. */
export function originalJams(bb: number): string {
  return JAMS.reduce((best, row) => (Math.abs(row[0] - bb) < Math.abs(best[0] - bb) ? row : best))[1];
}
