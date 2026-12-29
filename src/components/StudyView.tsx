import { useEffect, useMemo, useState } from 'react';
import { Hand, SEAT_LETTERS, candidateSeats, moneyText, replayState } from '../lib/handReplay';
import { HandPlayStats, fetchHandPlays } from '../lib/handPlays';
import { cachedLibrary, loadLibrary } from '../lib/handLibrary';
import { useProfileState } from '../lib/profiles';
import { Group, Sort, handLine, listHands } from '../lib/studyList';
import { supabaseEnabled } from '../lib/supabase';
import { HandTheater } from './HandTheater';

const GROUPS: [Group, string][] = [
  ['all', 'All'],
  ['online', 'Online'],
  ['tv', 'On TV'],
  ['pluribus', 'Pluribus AI'],
];
const SORTS: [Sort, string][] = [
  ['pot', 'Biggest pots'],
  ['action', 'Most action'],
  // Real cross-user counts from Supabase; hidden when no backend is configured.
  ...(supabaseEnabled() ? [['popular', 'Most played'] as [Sort, string]] : []),
  ['unplayed', 'Not played yet'],
  ['random', 'Shuffled'],
];
const PAGE = 48;

export function StudyView() {
  const [HANDS, setHands] = useState<Hand[] | null>(cachedLibrary());
  const [group, setGroup] = useState<Group>('all');
  const [sort, setSort] = useState<Sort>('pot');
  const [shown, setShown] = useState(PAGE);
  const [seed, setSeed] = useState(1);
  const [handId, setHandId] = useState<string | null>(null);
  const [seat, setSeat] = useState<number | null>(null);
  const [played, setPlayed] = useProfileState<string[]>('study.played', []);
  const [plays, setPlays] = useState<Record<string, HandPlayStats>>({});

  useEffect(() => {
    let live = true;
    loadLibrary().then((h) => live && setHands(h));
    fetchHandPlays().then((p) => live && setPlays(p));
    return () => {
      live = false;
    };
  }, []);

  const hands = useMemo(
    () => (HANDS ? listHands(HANDS, group, sort, { played, plays, seed }) : []),
    [HANDS, group, sort, played, seed, plays],
  );
  const hand = handId && HANDS ? HANDS.find((h) => h.id === handId) ?? null : null;

  const exit = () => {
    if (hand && !played.includes(hand.id)) setPlayed((p) => [...p, hand.id]);
    setHandId(null);
    setSeat(null);
  };

  if (hand && seat !== null) {
    return (
      <div className="view">
        <HandTheater hand={hand} seat={seat} global={plays[hand.id]} onExit={exit} />
      </div>
    );
  }

  if (hand) {
    return (
      <div className="view">
        <SeatPicker hand={hand} onPick={setSeat} onCancel={() => setHandId(null)} />
      </div>
    );
  }

  if (!HANDS) {
    return (
      <div className="view">
        <div className="panel empty-state">
          <h2>Real hands</h2>
          <p className="muted">Loading the hand library…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="view">
      <div className="page-head">
        <h2>Real hands</h2>
        <p className="muted">Take a seat in a hand that was really played, make each decision, then see what they did.</p>
      </div>

      <div className="study-bar">
        <div className="subtabs">
          {GROUPS.map(([id, label]) => (
            <button
              key={id}
              className={group === id ? 'active' : ''}
              aria-pressed={group === id}
              onClick={() => {
                setGroup(id);
                setShown(PAGE);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="study-sort">
          <select
            aria-label="Sort"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as Sort);
              setShown(PAGE);
            }}
          >
            {SORTS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <button
            className="link-btn"
            onClick={() => {
              setSort('random');
              setSeed((v) => v + 1);
              setShown(PAGE);
            }}
          >
            Shuffle
          </button>
          <span className="muted small study-count">
            {hands.length} hands{played.length > 0 && `, ${played.length} played`}
          </span>
        </div>
      </div>

      <div className="hand-cards">
        {hands.slice(0, shown).map((h) => {
          const count = plays[h.id]?.plays ?? 0;
          return (
            <button key={h.id} className={`hand-tile ${played.includes(h.id) ? 'done' : ''}`} onClick={() => setHandId(h.id)}>
              <span className="tile-pot">
                {Math.round(h.potBB)} bb <small>pot</small>
                {played.includes(h.id) && <i title="You played this one">✓</i>}
              </span>
              <span className="tile-meta muted small">{sort === 'popular' && count > 0 ? `${count} plays · ${h.players.length} players` : handLine(h)}</span>
            </button>
          );
        })}
      </div>

      {shown < hands.length && (
        <button className="load-more" onClick={() => setShown((v) => v + PAGE)}>
          Show more ({hands.length - shown} left)
        </button>
      )}
    </div>
  );
}

function SeatPicker({ hand, onPick, onCancel }: { hand: Hand; onPick: (s: number) => void; onCancel: () => void }) {
  const seats = candidateSeats(hand);
  const start = replayState(hand, 0);
  const money = (x: number) => moneyText(hand, x);

  return (
    <div className="panel seat-pick">
      <h2>Choose your seat</h2>
      <p className="muted">
        These two played for the pot. Names and cards stay hidden until the hand is over.
      </p>
      <div className="seat-options">
        {seats.map((i) => (
          <button key={i} className="seat-option" onClick={() => onPick(i)}>
            <span className="seat-letter">Seat {SEAT_LETTERS[i]}</span>
            <span className="seat-stat">
              {money(hand.stacks[i])}{' '}
              <span className="muted small">
                stack, {(hand.stacks[i] / hand.bb).toFixed(0)} bb{start.bets[i] > 0 && `, ${money(start.bets[i])} blind`}
              </span>
            </span>
          </button>
        ))}
      </div>
      <button className="link-btn" onClick={onCancel}>
        Pick a different hand
      </button>
    </div>
  );
}
