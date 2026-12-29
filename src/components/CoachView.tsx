import { useMemo, useState } from 'react';
import { ALL_OPPONENTS, botById, shortName } from '../bots/personalities';
import { loadHands } from '../lib/handHistory';
import { adviceFor, bandText, coachReport, LEAK_SPOTS, lineTitle, StatLine } from '../coach/leaks';
import { STYLE_INFO, styleOf } from '../coach/styles';
import { HandList } from './HandList';

type Tab = 'leaks' | 'opponents';

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** What a link to the table needs (see App). */
type PlayLink = { href: string; onClick: () => void };

export function CoachView({ playLink }: { playLink: PlayLink }) {
  const [tab, setTab] = useState<Tab>('leaks');
  const [version, bump] = useState(0);
  const hands = useMemo(() => loadHands().filter((h) => h.actions && h.seats), [version]);
  const report = useMemo(() => coachReport(hands), [hands]);
  const [focus, setFocus] = useState<{ title: string; ids: string[] } | null>(null);

  if (hands.length === 0) {
    return (
      <div className="view">
        <div className="panel empty-state">
          <h2>Your coach</h2>
          <p className="muted">Play the bots, and the coach reads every decision you make and finds what to fix first.</p>
          <a className="link-btn" href={playLink.href} onClick={playLink.onClick}>
            Pick opponents
          </a>
        </div>
      </div>
    );
  }

  const review = (line: StatLine) => {
    setFocus({ title: `${lineTitle(line)}: the hands behind it`, ids: line.handIds });
    window.scrollTo(0, 0);
  };

  if (focus) {
    return (
      <div className="view">
        <div className="panel">
          <button className="link-btn" onClick={() => setFocus(null)}>
            Back to the coach
          </button>
          <h3 className="review-title">{focus.title}</h3>
          <HandList hands={hands.filter((h) => focus.ids.includes(h.id))} onChange={() => bump((v) => v + 1)} />
        </div>
      </div>
    );
  }

  return (
    <div className="view">
      <div className="page-head">
        <h2>Coach</h2>
        <p className="muted">
          What to fix first, from {report.analysed} {report.analysed === 1 ? 'hand' : 'hands'}.
        </p>
        <div className="subtabs">
          {(
            [
              ['leaks', `Leaks (${report.leaks.length})`],
              ['opponents', 'By opponent'],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button key={t} className={tab === t ? 'active' : ''} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'leaks' && <Leaks lines={report.leaks} watch={report.watch} onReview={review} />}
      {tab === 'opponents' && <Opponents report={report} onReview={review} />}

      <details className="more">
        <summary>How the coach works</summary>
        <p className="muted small">
          Before the flop it checks you against the starting-hand charts. After it, it compares the price of a call with
          your chance to win against the hands that bot bets there. These are estimates, not a solver. A leak needs{' '}
          {LEAK_SPOTS} spots and enough evidence to rule out bad luck; anything less is only worth watching.
        </p>
      </details>
    </div>
  );
}

function LeakCard({ line, onReview, tone }: { line: StatLine; onReview: (l: StatLine) => void; tone: 'leak' | 'watch' }) {
  const bot = line.vs ? botById(line.vs) : null;
  const advice = adviceFor(line);
  return (
    <div className={`leak-card ${tone}`}>
      <div className="leak-head">
        <span className="leak-who">
          {bot ? (
            <>
              <span className="bot-avatar">{bot.avatar}</span> vs {bot.name}
            </>
          ) : (
            'Before the flop'
          )}
        </span>
        <span className={`status-chip ${tone}`}>{tone === 'leak' ? 'Leak' : 'Watch'}</span>
      </div>
      <h3>{line.def.label}</h3>
      <div className="leak-numbers">
        <div>
          <span className="muted small">You</span>
          <strong className={line.status === 'leak' ? 'neg' : ''}>{pct(line.rate)}</strong>
        </div>
        <div>
          <span className="muted small">Good</span>
          <strong>{bandText(line.band)}</strong>
        </div>
        <div>
          <span className="muted small">Hands</span>
          <strong>
            {line.hits}/{line.n}
          </strong>
        </div>
      </div>
      <p>{advice.text}</p>
      {advice.why && <p className="muted small">{advice.why}</p>}
      <details className="more small">
        <summary>How it is counted</summary>
        <p className="muted small">
          {line.def.measures[0].toUpperCase() + line.def.measures.slice(1)}. Allowing for luck, your real rate is likely between {pct(line.ci[0])} and{' '}
          {pct(line.ci[1])}.
        </p>
      </details>
      {line.handIds.length > 0 && (
        <button className="link-btn" onClick={() => onReview(line)}>
          See {line.handIds.length === 1 ? 'the hand' : `the ${line.handIds.length} hands`}
        </button>
      )}
    </div>
  );
}

function Leaks({ lines, watch, onReview }: { lines: StatLine[]; watch: StatLine[]; onReview: (l: StatLine) => void }) {
  return (
    <>
      {lines.length === 0 ? (
        <div className="panel">
          <h3>No confirmed leaks yet</h3>
          <p className="muted">
            Either you play these spots well, or there are too few hands to be sure.
          </p>
        </div>
      ) : (
        <div className="leak-grid">
          {lines.map((l) => (
            <LeakCard key={`${l.def.id}:${l.vs}`} line={l} onReview={onReview} tone="leak" />
          ))}
        </div>
      )}
      {watch.length > 0 && (
        <div className="panel">
          <h3>Worth watching</h3>
          <p className="muted small">These look off, but it could still be luck.</p>
          <div className="leak-grid">
            {watch.slice(0, 6).map((l) => (
              <LeakCard key={`${l.def.id}:${l.vs}`} line={l} onReview={onReview} tone="watch" />
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function Opponents({ report, onReview }: { report: ReturnType<typeof coachReport>; onReview: (l: StatLine) => void }) {
  const ids = ALL_OPPONENTS.map((b) => b.id).filter((id) => report.byBot[id]);
  const [pick, setPick] = useState<string>('table');
  const lines = pick === 'table' ? report.table : report.byBot[pick] ?? [];
  const bot = pick === 'table' ? null : botById(pick);

  return (
    <div className="panel">
      <div className="opp-pills">
        <button className={`opp-pill ${pick === 'table' ? 'on' : ''}`} onClick={() => setPick('table')}>
          Before the flop
        </button>
        {ids.map((id) => (
          <button key={id} className={`opp-pill ${pick === id ? 'on' : ''}`} onClick={() => setPick(id)}>
            {botById(id).avatar} {shortName(botById(id).name)}
          </button>
        ))}
      </div>
      {bot ? (
        <p className="muted">
          <strong>{STYLE_INFO[styleOf(bot)].label}.</strong> {STYLE_INFO[styleOf(bot)].read}
        </p>
      ) : (
        <p className="muted">How you play when nobody has raised yet, checked against the starting-hand charts.</p>
      )}
      <div className="coach-table-wrap">
      <table className="stats-table coach-table">
        <thead>
          <tr>
            <th>Spot</th>
            <th>You</th>
            <th>Good</th>
            <th>Spots</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.def.id}>
              <td>
                {l.def.label}
                {l.def.why?.[l.style] && <div className="muted small coach-why">{adviceFor(l).why}</div>}
              </td>
              <td className={l.status === 'leak' ? 'neg' : ''}>{l.n ? pct(l.rate) : '—'}</td>
              <td className="muted">{bandText(l.band)}</td>
              <td>{l.n}</td>
              <td>
                {l.status === 'few' ? (
                  <span className="status-chip few">{l.n === 0 ? 'none yet' : 'too few'}</span>
                ) : l.status === 'ok' ? (
                  <span className="status-chip ok">on target</span>
                ) : (
                  <button className={`status-chip ${l.status}`} onClick={() => onReview(l)}>
                    {l.status === 'leak' ? 'leak' : 'watch'}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
