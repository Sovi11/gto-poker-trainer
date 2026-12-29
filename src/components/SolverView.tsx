import { useMemo, useState } from 'react';
import { Card, fullDeck, shuffle } from '../engine/cards';
import { handVsHandEquity, EquityResult } from '../engine/equity';
import { describeScore, evaluateBest } from '../engine/evaluator';
import { parseRange, comboCount, TOTAL_COMBOS } from '../engine/range';
import { RFI_CHARTS, RESPONSE_CHARTS, PreflopChart } from '../gto/ranges';
import { nearestPushFold } from '../gto/pushfold';
import {
  requiredEquity,
  minDefenseFrequency,
  alpha,
  balancedBluffFraction,
  valueToBluffRatio,
  spr,
  ruleOfNEquity,
} from '../engine/gtomath';
import { solveRiverGame, closedForm, bestBettorEV, bestDefenderEV } from '../solver/rivergame';
import { TreeSolverView } from './TreeSolverView';
import { RangeGrid } from './RangeGrid';
import { CardPicker } from './CardPicker';
import { cardsText, parseCards } from '../lib/cardPick';

// Every tool: its name in the menu and one line on what it answers.
const TOOLS = [
  { id: 'equity', label: 'Hand vs hand', intro: 'Pick two hands and see how often each one wins.', Tool: EquityTool },
  { id: 'charts', label: 'Starting hands', intro: 'Which hands to play from each seat at a six-player table. These are study charts.', Tool: ChartsTool },
  { id: 'pushfold', label: 'Jam or fold', intro: 'One-on-one with a short stack: which hands to go all in with, and which to call with.', Tool: PushFoldTool },
  { id: 'math', label: 'Bet math', intro: 'What a bet size means for the caller and for the bluffer.', Tool: MathTool },
  { id: 'river', label: 'Bluff balance', intro: 'How often to bluff and to call on the river, and what it costs to get it wrong.', Tool: RiverSolverTool },
  { id: 'tree', label: 'Solve a river', intro: 'Give it the board and what each player can hold, and it works out the best play for every hand.', Tool: TreeSolverView },
] as const;

export function SolverView() {
  const [mode, setMode] = useState<(typeof TOOLS)[number]['id']>('equity');
  const { label, intro, Tool } = TOOLS.find((t) => t.id === mode)!;
  return (
    <div className="view">
      <div className="tool-picks" role="group" aria-label="Tools">
        {TOOLS.map((t) => (
          <button key={t.id} className={mode === t.id ? 'on' : ''} aria-pressed={mode === t.id} onClick={() => setMode(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="panel">
        <h2>{label}</h2>
        <p className="muted tool-intro">{intro}</p>
        <Tool />
      </div>
    </div>
  );
}

function RiverSolverTool() {
  const [pot, setPot] = useState(100);
  const [bet, setBet] = useState(100);
  const [yourCall, setYourCall] = useState(50); // what-if: defender call %
  const [yourBluff, setYourBluff] = useState(50); // what-if: bettor bluff %

  const params = useMemo(() => ({ pot, bet, valueFrac: 0.5 }), [pot, bet]);
  const sol = useMemo(() => solveRiverGame(params), [params]);
  const cf = useMemo(() => closedForm(params), [params]);

  const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
  const bluffShareOfBets = sol.bluffFreq * 0.5 === 0 ? 0 : (0.5 * sol.bluffFreq) / (0.5 * sol.betNuts + 0.5 * sol.bluffFreq);

  // Exploit explorer: how much a fixed leak loses to a best response.
  const vsYourCall = bestBettorEV(params, yourCall / 100) - sol.bettorEV; // bettor's gain vs your call freq
  const defGainVsBluff = bestDefenderEV(params, 1, yourBluff / 100) - sol.defenderEV;

  return (
    <>
      <div className="math-inputs">
        <label>
          Pot
          <input type="number" min={1} value={pot} onChange={(e) => setPot(Math.max(1, Number(e.target.value)))} />
        </label>
        <label>
          Bet size
          <input type="number" min={1} value={bet} onChange={(e) => setBet(Math.max(1, Number(e.target.value)))} />
        </label>
        <div className="math-presets">
          {[0.33, 0.5, 0.75, 1, 1.5, 2].map((f) => (
            <button key={f} onClick={() => setBet(Math.round(pot * f))}>
              {f === 1 ? 'pot' : `${Math.round(f * 100)}%`}
            </button>
          ))}
        </div>
      </div>

      <h3>Best play for both</h3>
      <div className="math-grid">
        <MathStat label="Bet with a winner" value={pct(sol.betNuts, 0)} note="of the time" />
        <MathStat label="Bluff with nothing" value={pct(sol.bluffFreq)} note={`so ${pct(bluffShareOfBets)} of bets are bluffs`} />
        <MathStat label="Call the bet" value={pct(sol.callFreq)} note="minimum defence (MDF)" />
        <MathStat label="Bettor’s share" value={sol.bettorEV.toFixed(1)} note={`of the ${pot} pot, on average`} />
      </div>

      <h3>Now get it wrong</h3>
      <p className="muted">Drag either one and see what a perfect opponent takes from you.</p>

      <div className="exploit-row">
        <label>
          <span>
            You call <strong>{yourCall}%</strong> of the time
          </span>
          <input type="range" min={0} max={100} value={yourCall} onChange={(e) => setYourCall(Number(e.target.value))} />
        </label>
        <div className={`exploit-verdict ${vsYourCall > 0.5 ? 'leak' : 'sound'}`}>
          {vsYourCall > 0.5 ? (
            <>
              They {yourCall / 100 < cf.callFreq ? 'bluff every hand' : 'never bluff'} and win <strong>{vsYourCall.toFixed(1)}</strong> more
              per hand.
            </>
          ) : (
            <>Right on the balance point: nothing they do wins more.</>
          )}
        </div>
      </div>

      <div className="exploit-row">
        <label>
          <span>
            You bluff <strong>{yourBluff}%</strong> of your empty hands
          </span>
          <input type="range" min={0} max={100} value={yourBluff} onChange={(e) => setYourBluff(Number(e.target.value))} />
        </label>
        <div className={`exploit-verdict ${defGainVsBluff > 0.5 ? 'leak' : 'sound'}`}>
          {defGainVsBluff > 0.5 ? (
            <>
              They {yourBluff / 100 > cf.bluffFreq ? 'call every time' : 'fold every time'} and win{' '}
              <strong>{defGainVsBluff.toFixed(1)}</strong> more per hand.
            </>
          ) : (
            <>Balanced: calling and folding are worth the same to them.</>
          )}
        </div>
      </div>

      <p className="muted small">
        The bettor holds a certain winner half the time and nothing the other half. Balance does not win the most; it
        gives nothing away. Solved live in {sol.iterations.toLocaleString()} rounds of counterfactual regret, to within{' '}
        {pct(sol.exploitability, 2)} of the pot.
      </p>
    </>
  );
}

function MathTool() {
  const [pot, setPot] = useState(100);
  const [bet, setBet] = useState(66);
  const [stack, setStack] = useState(400);
  const [outs, setOuts] = useState(9);

  const req = requiredEquity(pot, bet) * 100;
  const mdf = minDefenseFrequency(pot, bet) * 100;
  const a = alpha(pot, bet) * 100;
  const bluff = balancedBluffFraction(pot, bet) * 100;
  const ratio = valueToBluffRatio(pot, bet);
  const num = (n: number, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : '—');

  return (
    <>
      <div className="math-inputs">
        <label>
          Pot (before the bet)
          <input type="number" min={1} value={pot} onChange={(e) => setPot(Math.max(1, Number(e.target.value)))} />
        </label>
        <label>
          Bet size
          <input type="number" min={1} value={bet} onChange={(e) => setBet(Math.max(1, Number(e.target.value)))} />
        </label>
        <div className="math-presets">
          {[0.33, 0.5, 0.66, 0.75, 1].map((f) => (
            <button key={f} onClick={() => setBet(Math.round(pot * f))}>
              {f === 1 ? 'pot' : `${Math.round(f * 100)}%`}
            </button>
          ))}
        </div>
      </div>

      <div className="math-grid">
        <MathStat label="A call must win" value={`${num(req)}%`} note="pot odds: bet ÷ (pot + 2 × bet)" />
        <MathStat label="Keep at least" value={`${num(mdf)}%`} note="of your range (MDF): pot ÷ (pot + bet)" />
        <MathStat label="A bluff must work" value={`${num(a)}%`} note="alpha: bet ÷ (pot + bet)" />
        <MathStat label="Bluffs in your bets" value={`${num(bluff)}%`} note="to stay balanced" />
        <MathStat label="Good hands per bluff" value={num(ratio, 1)} note="the same balance, as a ratio" />
      </div>

      <div className="math-inputs">
        <label>
          Smaller stack
          <input type="number" min={1} value={stack} onChange={(e) => setStack(Math.max(1, Number(e.target.value)))} />
        </label>
        <label>
          Outs
          <input type="number" min={0} max={20} value={outs} onChange={(e) => setOuts(Math.max(0, Number(e.target.value)))} />
        </label>
      </div>

      <div className="math-grid">
        <MathStat label="Stack to pot (SPR)" value={num(spr(stack, pot), 1)} note="the lower it is, the easier to go all in" />
        <MathStat label="Hit from the flop" value={`≈ ${ruleOfNEquity(outs, 2)}%`} note={`${outs} outs × 4, two cards to come`} />
        <MathStat label="Hit from the turn" value={`≈ ${ruleOfNEquity(outs, 1)}%`} note={`${outs} outs × 2, one card to come`} />
      </div>
    </>
  );
}

function MathStat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="math-stat">
      <div className="math-stat-label">{label}</div>
      <div className="math-stat-value">{value}</div>
      <div className="math-stat-note">{note}</div>
    </div>
  );
}

function EquityTool() {
  const [text, setText] = useState({ a: 'Ah Kh', b: 'Qs Qd', board: '' });
  const [result, setResult] = useState<EquityResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // New cards, so the old answer no longer applies.
  const change = (next: Partial<typeof text>) => {
    setText((t) => ({ ...t, ...next }));
    setResult(null);
    setError('');
  };

  const [a, b, board] = [text.a, text.b, text.board].map(parseCards);

  const compute = () => {
    if (a?.length !== 2 || b?.length !== 2) return setError('Each hand needs two cards.');
    if (!board || board.length > 5) return setError('The board can have up to five cards, like 2c 7d 9h.');
    const all = [...a, ...b, ...board];
    if (new Set(all).size !== all.length) return setError('The same card is in there twice.');
    setBusy(true);
    setTimeout(() => {
      setResult(handVsHandEquity(a as [Card, Card], b as [Card, Card], board, 30000));
      setBusy(false);
    }, 10);
  };

  const dealRandom = () => {
    const d = shuffle(fullDeck());
    change({ a: cardsText(d.slice(0, 2)), b: cardsText(d.slice(2, 4)), board: '' });
  };

  const made = (hand: Card[] | null) => (hand?.length === 2 && board && board.length >= 3 ? describeScore(evaluateBest([...hand, ...board])) : null);

  return (
    <>
      <CardPicker
        fields={[
          { id: 'a', label: 'Hand A', value: text.a, max: 2 },
          { id: 'b', label: 'Hand B', value: text.b, max: 2 },
          { id: 'board', label: 'Board, if any', value: text.board, max: 5 },
        ]}
        onChange={(id, value) => change({ [id]: value })}
      />

      <div className="btn-row">
        <button className="primary" onClick={compute} disabled={busy}>
          {busy ? 'Working…' : 'Who wins?'}
        </button>
        <button onClick={dealRandom}>Deal random hands</button>
      </div>

      {error && <p className="error">{error}</p>}

      {result && (
        <div className="equity-result" role="status">
          <EquityBar label="Hand A" pct={result.equity} cls="bar-a" sub={made(a)} />
          <EquityBar label="Hand B" pct={1 - result.equity} cls="bar-b" sub={made(b)} />
          <p className="muted small">
            {result.tie > 0 ? `They tie ${(result.tie * 100).toFixed(1)}% of the time, and a tie counts as half a win. ` : ''}
            {result.exact
              ? `Exact: every one of the ${result.iterations.toLocaleString()} ways the board can finish.`
              : `Estimated from ${result.iterations.toLocaleString()} random boards.`}
          </p>
        </div>
      )}
    </>
  );
}

function EquityBar({ label, pct, cls, sub }: { label: string; pct: number; cls: string; sub?: string | null }) {
  return (
    <div className="equity-bar-wrap">
      <div className="equity-bar-label">
        {label} {sub && <span className="made">· {sub}</span>}
      </div>
      <div className="equity-bar-track">
        <div className={`equity-bar-fill ${cls}`} style={{ width: `${pct * 100}%` }}>
          {(pct * 100).toFixed(1)}%
        </div>
      </div>
    </div>
  );
}

function ChartsTool() {
  const [chart, setChart] = useState<PreflopChart>(RFI_CHARTS[0]);
  const selected = useMemo(() => parseRange(chart.range), [chart]);
  const combos = comboCount(selected);
  const pct = ((combos / TOTAL_COMBOS) * 100).toFixed(1);

  return (
    <>
      <div className="chart-layout">
        <div className="chart-list">
          <h4>Nobody has raised: raise with these</h4>
          {RFI_CHARTS.map((c) => (
            <button key={c.id} className={chart.id === c.id ? 'chip active' : 'chip'} onClick={() => setChart(c)}>
              {c.title}
            </button>
          ))}
          <h4>Someone has raised</h4>
          {RESPONSE_CHARTS.map((c) => (
            <button key={c.id} className={chart.id === c.id ? 'chip active' : 'chip'} onClick={() => setChart(c)}>
              {c.title}
            </button>
          ))}
        </div>
        <div className="chart-main">
          <h3>{chart.title}</h3>
          <p className="muted">{chart.description}</p>
          <p className="range-stat">
            <strong>{pct}%</strong> of hands
          </p>
          <RangeGrid selected={selected} />
          <details className="range-notation">
            <summary>As text, for other tools</summary>
            <code>{chart.range}</code>
          </details>
        </div>
      </div>
    </>
  );
}

function PushFoldTool() {
  const [bb, setBb] = useState(10);
  const entry = nearestPushFold(bb);
  const shove = useMemo(() => parseRange(entry.sbShove), [entry]);
  const call = useMemo(() => parseRange(entry.bbCall), [entry]);
  const shovePct = ((comboCount(shove) / TOTAL_COMBOS) * 100).toFixed(1);
  const callPct = ((comboCount(call) / TOTAL_COMBOS) * 100).toFixed(1);

  return (
    <>
      <div className="slider-row">
        <input type="range" aria-label="Stack in big blinds" min={1} max={20} value={bb} onChange={(e) => setBb(Number(e.target.value))} />
        <span className="depth-badge">{bb} BB</span>
        {entry.bb !== bb && <span className="muted small">nearest chart: {entry.bb} BB</span>}
      </div>
      <div className="pushfold-grids">
        <div>
          <h3>Small blind jams {shovePct}%</h3>
          <RangeGrid selected={shove} />
        </div>
        <div>
          <h3>Big blind calls {callPct}%</h3>
          <RangeGrid selected={call} />
        </div>
      </div>
      <details className="range-notation">
        <summary>As text, for other tools</summary>
        <p>
          <strong>Small blind:</strong> <code>{entry.sbShove}</code>
        </p>
        <p>
          <strong>Big blind:</strong> <code>{entry.bbCall}</code>
        </p>
      </details>
    </>
  );
}
