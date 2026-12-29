import { useMemo, useState } from 'react';
import { cardToString } from '../engine/cards';
import { handVsRandomEquity } from '../engine/equity';
import { describeScore, evaluateBest } from '../engine/evaluator';
import { handClassOf } from '../bots/preflopStrength';
import { botById } from '../bots/personalities';
import { CoachNote, handNotes, NOTES_VERSION, rankNotes, savedNotes } from '../coach/notes';
import { HandRecord, deleteHand, setCoachNotes, setNote, setStarred } from '../lib/handHistory';
import { inBlinds, signed } from '../lib/handText';
import { CardRow } from './Card';

const PAGE = 60;

export const isFlagged = (h: HandRecord) => (savedNotes(h) ?? []).some((n) => n.level === 'warn' || n.level === 'mistake');

/** Hands you played, newest first. Open one for every bet, the coach's notes and your own. */
export function HandList({ hands, onChange }: { hands: HandRecord[]; onChange: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  return (
    <>
      <div className="hand-list">
        {hands.slice(0, shown).map((h) => {
          const notes = savedNotes(h) ?? [];
          const flags = notes.filter((n) => n.level === 'warn' || n.level === 'mistake').length;
          const goods = notes.filter((n) => n.level === 'good').length;
          const open = openId === h.id;
          return (
            <div key={h.id} className={`hand-item ${open ? 'open' : ''}`}>
              <button className="hand-summary" aria-expanded={open} onClick={() => setOpenId(open ? null : h.id)}>
                <CardRow cards={h.hole} small />
                <span className="hand-board">{h.board.length ? <CardRow cards={h.board} small /> : <span className="muted small">no flop</span>}</span>
                <span className="hand-vs">{h.bots.map((b) => botById(b).avatar).join('')}</span>
                <span className="note-badges">
                  {flags > 0 && (
                    <span className="note-badge warn" title="Decisions the coach would check">
                      {flags}
                    </span>
                  )}
                  {goods > 0 && (
                    <span className="note-badge good" title="Decisions the coach liked">
                      {goods}
                    </span>
                  )}
                </span>
                <span className={`hand-net ${h.net >= 0 ? 'pos' : 'neg'}`}>{signed(h.net)}</span>
              </button>
              <button
                className={`hand-star ${h.starred ? 'on' : ''}`}
                aria-pressed={h.starred}
                aria-label={h.starred ? 'Remove from saved' : 'Save this hand'}
                title={h.starred ? 'Remove from saved' : 'Save this hand'}
                onClick={() => {
                  setStarred(h.id, !h.starred);
                  onChange();
                }}
              >
                {h.starred ? '★' : '☆'}
              </button>
              {open && <HandDetail hand={h} onChange={onChange} />}
            </div>
          );
        })}
      </div>
      {shown < hands.length && (
        <button className="load-more" onClick={() => setShown((n) => n + PAGE)}>
          Show more ({hands.length - shown} left)
        </button>
      )}
    </>
  );
}

function HandDetail({ hand, onChange }: { hand: HandRecord; onChange: () => void }) {
  const [note, setLocalNote] = useState(hand.note ?? '');

  // What the hand actually was, and how it rated before the flop.
  const facts = useMemo(
    () => ({
      cls: handClassOf(hand.hole),
      preflop: handVsRandomEquity(hand.hole, 4000, 99).equity,
      made: hand.board.length >= 3 ? describeScore(evaluateBest([...hand.hole, ...hand.board])) : null,
    }),
    [hand],
  );

  return (
    <div className="hand-detail">
      <p className="hand-facts">
        <b>{facts.cls}</b> beats a random hand {Math.round(facts.preflop * 100)}% of the time.
        {facts.made && ` You ended with ${facts.made}.`}{' '}
        <b className={hand.net >= 0 ? 'pos' : 'neg'}>
          {signed(hand.net)} ({inBlinds(hand.net, hand.bigBlind)})
        </b>
      </p>

      <HandLog hand={hand} />

      <label className="hand-note">
        Your note
        <textarea
          rows={2}
          value={note}
          placeholder="What would you do differently?"
          onChange={(e) => setLocalNote(e.target.value)}
          onBlur={() => {
            if (note === (hand.note ?? '')) return;
            setNote(hand.id, note);
            onChange();
          }}
        />
      </label>

      <button
        className="text-btn danger"
        onClick={() => {
          deleteHand(hand.id);
          onChange();
        }}
      >
        Delete this hand
      </button>
    </div>
  );
}

/** Every bet, with the coach's notes under the decisions they are about. */
function HandLog({ hand }: { hand: HandRecord }) {
  const notes = useMemo(() => {
    if (!hand.actions || !hand.seats) return []; // played before the coach existed
    const stored = savedNotes(hand);
    if (stored) return stored;
    const fresh = handNotes(hand);
    setCoachNotes(hand.id, { v: NOTES_VERSION, notes: fresh });
    return fresh;
  }, [hand]);

  // The log has one 'action' line per blind (two) and then one per action.
  const actionLines = hand.log.filter((l) => l.kind === 'action').length;
  const aligned = actionLines === (hand.actions?.length ?? 0) + 2;
  const byAction = new Map<number, CoachNote[]>();
  for (const n of notes) byAction.set(n.i, [...(byAction.get(n.i) ?? []), n]);
  let actionNo = -2;
  const shown = hand.shown?.map((c, seat) => (c && seat !== hand.heroSeat ? `${botById(hand.seats![seat]!).name} ${c.map(cardToString).join(' ')}` : null)).filter(Boolean);

  return (
    <>
      {!aligned && notes.length > 0 && <NoteList notes={rankNotes(notes)} />}
      <div className="hand-log-replay">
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
      {shown && shown.length > 0 && <p className="muted small">Shown: {shown.join(', ')}</p>}
    </>
  );
}

const LEVEL_LABEL: Record<CoachNote['level'], string> = { mistake: 'Mistake', warn: 'Check', info: 'Note', good: 'Good' };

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
