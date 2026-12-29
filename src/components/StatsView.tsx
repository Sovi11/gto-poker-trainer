import { useMemo, useState } from 'react';
import { ALL_OPPONENTS, shortName } from '../bots/personalities';
import {
  HandRecord,
  clearHands,
  computeStats,
  equityCurve,
  loadHands,
  statsByBot,
} from '../lib/handHistory';
import { signed } from '../lib/handText';
import { HandList, isFlagged } from './HandList';
import { MoveHands } from './MoveHands';

type Tab = 'overview' | 'bots' | 'hands';

export function StatsView() {
  const [tab, setTab] = useState<Tab>('overview');
  const [version, bump] = useState(0);
  const hands = useMemo(() => loadHands(), [version]);
  const refresh = () => bump((v) => v + 1);

  const stats = useMemo(() => computeStats(hands), [hands]);

  // The key keeps it mounted, message and popup included, when the first hands arrive and the page around it changes.
  const moveHands = <MoveHands key="move" hands={hands.length} onAdded={refresh} />;

  if (hands.length === 0) {
    return (
      <div className="view">
        <div className="panel empty-state">
          <h2>No hands yet</h2>
          <p className="muted">
            Play the bots and your results show up here: how you do against each one, and every hand to look back on.
          </p>
        </div>
        {moveHands}
      </div>
    );
  }

  return (
    <div className="view">
      <div className="page-head">
        <h2>Results</h2>
        <p className="muted">
          {stats.hands} {stats.hands === 1 ? 'hand' : 'hands'} played
        </p>
        <div className="subtabs stats-tabs">
          {(['overview', 'bots', 'hands'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {tab === 'overview' && <Overview hands={hands} />}
      {tab === 'bots' && <ByBot hands={hands} />}
      {tab === 'hands' && <Hands hands={hands} onChange={refresh} />}
      {tab === 'overview' && moveHands}
    </div>
  );
}

function Overview({ hands }: { hands: HandRecord[] }) {
  const s = computeStats(hands);
  const curve = useMemo(() => equityCurve(hands), [hands]);

  return (
    <>
      <div className="math-grid">
        <Stat label="Net chips" value={signed(s.net)} tone={s.net >= 0 ? 'good' : 'bad'} note="since you started" />
        <Stat
          label="Win rate"
          value={signed(Math.round(s.bb100 * 10) / 10)}
          tone={s.bb100 >= 0 ? 'good' : 'bad'}
          note="big blinds per 100 hands"
        />
        <Stat label="Hands won" value={`${Math.round((s.won / s.hands) * 100)}%`} note={`${s.won} of ${s.hands}`} />
        <Stat
          label="Won at showdown"
          value={s.showdowns ? `${Math.round((s.showdownWins / s.showdowns) * 100)}%` : '—'}
          note={`${s.showdowns} showdowns`}
        />
        <Stat label="Best hand" value={signed(s.biggestPot)} tone="good" note="most won in one hand" />
        <Stat label="Worst hand" value={signed(s.biggestLoss)} tone="bad" note="most lost in one hand" />
      </div>

      <div className="panel">
        <h3>Results over time</h3>
        <Curve points={curve} />
        <p className="muted small">
          Total chips won or lost. A few hundred hands is mostly luck, so judge the decisions and not the line.
        </p>
      </div>
    </>
  );
}

function Curve({ points }: { points: number[] }) {
  if (points.length < 2) return <p className="muted">Play a few more hands to see a curve.</p>;
  const w = 640;
  const h = 160;
  const min = Math.min(0, ...points);
  const max = Math.max(0, ...points);
  const span = max - min || 1;
  const x = (i: number) => (i / (points.length - 1)) * w;
  const y = (v: number) => h - ((v - min) / span) * h;
  const d = points.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const zeroY = y(0);
  const end = points[points.length - 1];

  return (
    <svg className="curve" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Results graph">
      <line x1={0} y1={zeroY} x2={w} y2={zeroY} className="curve-zero" />
      <path d={`${d} L${w},${zeroY} L0,${zeroY} Z`} className={`curve-fill ${end >= 0 ? 'up' : 'down'}`} />
      <path d={d} className={`curve-line ${end >= 0 ? 'up' : 'down'}`} />
    </svg>
  );
}

function ByBot({ hands }: { hands: HandRecord[] }) {
  const [headsUp, setHeadsUp] = useState(false);
  const table = useMemo(() => statsByBot(hands, headsUp), [hands, headsUp]);
  const rows = ALL_OPPONENTS.map((b) => ({ bot: b, s: table[b.id] })).filter((r) => r.s && r.s.hands > 0);

  return (
    <div className="panel">
      <div className="hands-head">
        <div>
          <h3>Against each opponent</h3>
          <p className="muted small">
            {headsUp
              ? 'Only the hands you played one-on-one.'
              : 'A hand counts for every bot at the table, so these overlap.'}
          </p>
        </div>
        <button className="link-btn" onClick={() => setHeadsUp((v) => !v)}>
          {headsUp ? 'All hands' : 'One-on-one only'}
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="muted">No one-on-one hands yet. Sit down with a single bot to see them here.</p>
      ) : (
        <table className="stats-table">
          <thead>
            <tr>
              <th>Opponent</th>
              <th>Hands</th>
              <th>Net</th>
              <th title="Big blinds won per 100 hands">BB/100</th>
              <th>Won</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ bot, s }) => (
              <tr key={bot.id}>
                <td>
                  <span className="bot-avatar">{bot.avatar}</span> {shortName(bot.name)}
                </td>
                <td>{s.hands}</td>
                <td className={s.net >= 0 ? 'pos' : 'neg'}>{signed(s.net)}</td>
                <td className={s.bb100 >= 0 ? 'pos' : 'neg'}>
                  {signed(Math.round(s.bb100 * 10) / 10)}
                </td>
                <td>{Math.round((s.won / s.hands) * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small">BB/100 is big blinds won per 100 hands. It takes thousands of hands to mean much.</p>
    </div>
  );
}

type Show = 'all' | 'flagged' | 'saved';

function Hands({ hands, onChange }: { hands: HandRecord[]; onChange: () => void }) {
  const [show, setShow] = useState<Show>('all');
  const lists: Record<Show, HandRecord[]> = { all: hands, flagged: hands.filter(isFlagged), saved: hands.filter((h) => h.starred) };
  return (
    <div className="panel">
      <div className="hands-head">
        <div className="subtabs">
          {(
            [
              ['all', 'All'],
              ['flagged', 'To check'],
              ['saved', 'Saved'],
            ] as [Show, string][]
          ).map(([id, label]) => (
            <button key={id} className={show === id ? 'active' : ''} aria-pressed={show === id} onClick={() => setShow(id)}>
              {label} ({lists[id].length})
            </button>
          ))}
        </div>
        {show === 'all' && (
          <button
            className="text-btn"
            onClick={() => {
              if (confirm('Clear all unsaved hands? Hands with a star are kept.')) {
                clearHands();
                onChange();
              }
            }}
          >
            Clear unsaved
          </button>
        )}
      </div>
      {lists[show].length > 0 ? (
        <HandList key={show} hands={lists[show]} onChange={onChange} />
      ) : (
        <p className="muted">{show === 'saved' ? 'Tap the star on a hand to keep it here.' : 'The coach has nothing to flag.'}</p>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone?: 'good' | 'bad';
}) {
  return (
    <div className="math-stat">
      <div className="math-stat-label">{label}</div>
      <div className={`math-stat-value ${tone ?? ''}`}>{value}</div>
      <div className="math-stat-note">{note}</div>
    </div>
  );
}
