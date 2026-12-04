import { useMemo, useState } from 'react';
import { ALL_OPPONENTS, botById } from '../bots/personalities';
import { isAllinId } from '../allin/versions';
import { cardToString } from '../engine/cards';
import { HandRecord, loadHands, setCoachNotes } from '../lib/handHistory';
import { adviceFor, coachReport, LEAK_SPOTS, MIN_SPOTS, StatLine } from '../coach/leaks';
import { CoachNote, handNotes, NOTES_VERSION, rankNotes } from '../coach/notes';
import { STYLE_INFO, styleOf } from '../coach/styles';
import { CardRow } from './Card';

type Tab = 'leaks' | 'opponents' | 'hands';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const band = (b: [number, number]) =>
  b[0] === 0 ? `under ${pct(b[1])}` : b[1] === 1 ? `over ${pct(b[0])}` : `${Math.round(b[0] * 100)}–${pct(b[1])}`;

export function CoachView({ onPlay }: { onPlay: () => void }) {
  const [tab, setTab] = useState<Tab>('leaks');
  const hands = useMemo(() => loadHands().filter((h) => h.actions && h.seats), []);
  const report = useMemo(() => coachReport(hands), [hands]);
  const [focus, setFocus] = useState<{ title: string; ids: string[] } | null>(null);

  if (hands.length === 0) {
    return (
      <div className="view">
        <div className="panel empty-state">
          <h2>Your coach</h2>
          <p className="muted">
            Play some hands against the bots and the coach reads every decision you make: which spots you misplay,
            against which kind of player, and a note on each hand. Hands played before the coach existed aren't included.
          </p>
          <button className="primary big" onClick={onPlay}>
            Sit down and play
          </button>
        </div>
      </div>
    );
  }

  const review = (line: StatLine) => {
    setFocus({ title: lineTitle(line), ids: line.handIds });
    setTab('hands');
  };

  return (
    <div className="view">
      <div className="panel">
        <h2>Your coach</h2>
        <p className="muted">
          {report.analysed} hands analysed. A leak is only confirmed once the sample is big enough to be sure; until
          then it is listed as worth watching.
        </p>
        <div className="subtabs stats-tabs">
          {(
            [
              ['leaks', `Leaks (${report.leaks.length})`],
              ['opponents', 'By opponent'],
              ['hands', 'Hand review'],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button
              key={t}
              className={tab === t ? 'active' : ''}
              onClick={() => {
                setTab(t);
                if (t !== 'hands') setFocus(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'leaks' && <Leaks lines={report.leaks} watch={report.watch} onReview={review} />}
      {tab === 'opponents' && <Opponents report={report} onReview={review} />}
      {tab === 'hands' && (
        <HandReview hands={hands} focus={focus} onClearFocus={() => setFocus(null)} />
      )}

      <p className="muted small coach-method">
        How the coach works: preflop decisions are checked against the study charts. Postflop calls and folds compare
        the price you were getting with your estimated equity against how that bot bets: its preflop range from how it
        played, then each hand weighted by how often that bot bets it on this board. These are estimates, not a solver,
        and implied odds aren't counted.
      </p>
    </div>
  );
}

function lineTitle(line: StatLine): string {
  return line.vs ? `${line.def.label} vs ${botById(line.vs).name}` : `${line.def.label} (all tables)`;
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
              <span className="muted small"> · {STYLE_INFO[line.style].label}</span>
            </>
          ) : (
            'Preflop, all tables'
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
          <span className="muted small">Target</span>
          <strong>{band(line.band)}</strong>
        </div>
        <div>
          <span className="muted small">Sample</span>
          <strong>
            {line.hits}/{line.n}
          </strong>
        </div>
      </div>
      <p>{advice.text}</p>
      {advice.why && <p className="muted small">{advice.why}</p>}
      <p className="muted small">
        Counts {line.def.measures}. Likely true rate {pct(line.ci[0])}–{pct(line.ci[1])}.
      </p>
      {line.handIds.length > 0 && (
        <button className="link-btn" onClick={() => onReview(line)}>
          Review these {line.handIds.length} hands →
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
            Either you are playing these spots well, or there aren't enough hands yet to be sure. Each spot needs at
            least {MIN_SPOTS} examples before the coach will judge it, and {LEAK_SPOTS} before it calls anything a leak.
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
          <p className="muted small">Off target, but the sample is still too small to be sure.</p>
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
          Preflop
        </button>
        {ids.map((id) => (
          <button key={id} className={`opp-pill ${pick === id ? 'on' : ''}`} onClick={() => setPick(id)}>
            {botById(id).avatar} {isAllinId(id) ? botById(id).name : botById(id).name.split(' ')[0]}
          </button>
        ))}
      </div>
      {bot ? (
        <p className="muted">
          <strong>{STYLE_INFO[styleOf(bot)].label}.</strong> {STYLE_INFO[styleOf(bot)].read}
        </p>
      ) : (
        <p className="muted">Your first-in decisions at every table, checked against the opening charts.</p>
      )}
      <div className="coach-table-wrap">
      <table className="stats-table coach-table">
        <thead>
          <tr>
            <th>Spot</th>
            <th>You</th>
            <th>Target</th>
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
              <td className="muted">{band(l.band)}</td>
              <td>{l.n}</td>
              <td>
                {l.status === 'few' ? (
                  <span className="status-chip few">{l.n === 0 ? 'no spots' : 'few'}</span>
                ) : l.status === 'ok' ? (
                  <span className="status-chip ok">on target</span>
                ) : (
                  <button className={`status-chip ${l.status}`} onClick={() => onReview(l)}>
                    {l.status === 'leak' ? 'leak' : 'watch'} →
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

const LEVEL_LABEL: Record<CoachNote['level'], string> = { mistake: 'Mistake', warn: 'Check', info: 'Note', good: 'Good' };

function storedNotes(h: HandRecord): CoachNote[] | null {
  return h.coach && h.coach.v === NOTES_VERSION ? h.coach.notes : null;
}

function HandReview({
  hands,
  focus,
  onClearFocus,
}: {
  hands: HandRecord[];
  focus: { title: string; ids: string[] } | null;
  onClearFocus: () => void;
}) {
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useMemo(() => {
    let l = focus ? hands.filter((h) => focus.ids.includes(h.id)) : hands;
    if (flaggedOnly) l = l.filter((h) => (storedNotes(h) ?? []).some((n) => n.level === 'warn' || n.level === 'mistake'));
    return l.slice(0, 80);
  }, [hands, focus, flaggedOnly]);

  return (
    <div className="panel">
      <div className="drill-head">
        <div>
          <h3>{focus ? focus.title : 'Hand review'}</h3>
          <p className="muted small">
            {focus ? `${focus.ids.length} hands behind this leak.` : 'Your recent hands with the coach’s notes on each decision.'}
          </p>
        </div>
        <div className="review-controls">
          {focus && (
            <button className="link-btn" onClick={onClearFocus}>
              show all hands
            </button>
          )}
          <button className="link-btn" onClick={() => setFlaggedOnly((v) => !v)}>
            {flaggedOnly ? 'show every hand' : 'flagged only'}
          </button>
        </div>
      </div>
      {list.length === 0 ? (
        <p className="muted">No hands match.</p>
      ) : (
        <div className="hand-list">
          {list.map((h) => {
            const notes = storedNotes(h);
            const flags = notes?.filter((n) => n.level === 'warn' || n.level === 'mistake').length ?? 0;
            const goods = notes?.filter((n) => n.level === 'good').length ?? 0;
            return (
              <div key={h.id} className={`hand-item ${openId === h.id ? 'open' : ''}`}>
                <button className="hand-summary coach-summary" onClick={() => setOpenId(openId === h.id ? null : h.id)}>
                  <CardRow cards={h.hole} small />
                  <span className="hand-board muted">{h.board.length ? h.board.map(cardToString).join(' ') : 'no flop'}</span>
                  <span className="hand-vs muted small">{h.bots.map((b) => botById(b).avatar).join('')}</span>
                  <span className="note-badges">
                    {flags > 0 && <span className="note-badge warn">{flags}</span>}
                    {goods > 0 && <span className="note-badge good">{goods}</span>}
                    {notes === null && <span className="note-badge muted">?</span>}
                  </span>
                  <span className={`hand-net ${h.net >= 0 ? 'pos' : 'neg'}`}>{h.net > 0 ? `+${h.net}` : h.net}</span>
                </button>
                {openId === h.id && <HandCoach hand={h} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HandCoach({ hand }: { hand: HandRecord }) {
  const notes = useMemo(() => {
    const stored = storedNotes(hand);
    if (stored) return stored;
    const fresh = handNotes(hand);
    setCoachNotes(hand.id, { v: NOTES_VERSION, notes: fresh });
    return fresh;
  }, [hand]);

  // Interleave notes under the log line of the action they are about. The log
  // has one 'action' line per blind (two) and then one per action.
  const actionLines = hand.log.filter((l) => l.kind === 'action').length;
  const aligned = actionLines === (hand.actions?.length ?? 0) + 2;
  const byAction = new Map<number, CoachNote[]>();
  for (const n of notes) byAction.set(n.i, [...(byAction.get(n.i) ?? []), n]);
  let actionNo = -2;

  return (
    <div className="hand-detail">
      {!aligned && notes.length > 0 && <NoteList notes={rankNotes(notes)} />}
      {notes.length === 0 && <p className="muted small coach-none">Nothing flagged in this hand.</p>}
      <div className="hand-log-replay coach-log">
        {hand.log.map((l, i) => {
          const here = l.kind === 'action' ? byAction.get(actionNo++) : undefined;
          return (
            <div key={i}>
              <div className={`log-line ${l.kind}`}>{l.text}</div>
              {aligned && here && <NoteList notes={here} />}
            </div>
          );
        })}
      </div>
      {hand.shown && (
        <p className="muted small">
          Shown:{' '}
          {hand.shown
            .map((c, seat) => (c && seat !== hand.heroSeat ? `${botById(hand.seats![seat]!).name} ${c.map(cardToString).join(' ')}` : null))
            .filter(Boolean)
            .join(', ') || 'only you'}
        </p>
      )}
    </div>
  );
}

function NoteList({ notes }: { notes: CoachNote[] }) {
  return (
    <ul className="coach-notes">
      {notes.map((n, i) => (
        <li key={i} className={`note-${n.level}`}>
          <span className="note-level">{LEVEL_LABEL[n.level]}</span> {n.text}
        </li>
      ))}
    </ul>
  );
}
