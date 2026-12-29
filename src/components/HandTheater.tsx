import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActStep,
  Choice,
  Hand,
  decisionPoints,
  matches,
  moneyText,
  replayState,
} from '../lib/handReplay';
import { HandPlayStats, recordHandPlay } from '../lib/handPlays';
import { FeltTable, MoveButtons, RevealTable } from './FeltTable';

interface Guess {
  step: number;
  picked: Choice['a'];
  actual: ActStep['a'];
  right: boolean;
}

/** Plays a recorded hand out on the felt, pausing wherever your seat must act. */
export function HandTheater({
  hand,
  seat,
  global,
  onExit,
}: {
  hand: Hand;
  seat: number;
  /** Cross-user play counts for this hand, when a backend is configured. */
  global?: HandPlayStats;
  onExit: () => void;
}) {
  const decisions = useMemo(() => decisionPoints(hand, seat), [hand, seat]);
  const [step, setStep] = useState(0);
  const [guesses, setGuesses] = useState<Guess[]>([]);
  const [reveal, setReveal] = useState(false);
  const [lastVerdict, setLastVerdict] = useState<Guess | null>(null);
  const timer = useRef<number | null>(null);
  const counted = useRef(false);

  const done = step >= hand.steps.length;
  // Pause when the next step is one of our decisions and we have not answered it.
  const pendingDecision =
    !done && decisions.includes(step) && !guesses.some((g) => g.step === step) ? step : null;

  // Auto-advance the replay except while waiting on the player.
  useEffect(() => {
    if (done || pendingDecision !== null) return;
    const next = hand.steps[step];
    const delay = next?.t === 'board' ? 1250 : 950;
    timer.current = window.setTimeout(() => setStep((s) => s + 1), delay);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [step, done, pendingDecision, hand.steps]);

  // One global counter bump per completed run-through, guests included.
  useEffect(() => {
    if (!done || counted.current) return;
    counted.current = true;
    recordHandPlay(hand.id, guesses.length, guesses.filter((g) => g.right).length);
  }, [done, hand.id, guesses]);

  const answer = (choice: Choice) => {
    if (pendingDecision === null) return;
    const actual = hand.steps[pendingDecision] as ActStep;
    const g: Guess = {
      step: pendingDecision,
      picked: choice.a,
      actual: actual.a,
      right: matches(choice.a, actual.a),
    };
    setGuesses((prev) => [...prev, g]);
    setLastVerdict(g);
  };

  const state = replayState(hand, step);
  // While the hand is live the pot shows everything wagered; once it is over,
  // any uncalled bet has gone back, so show what was really contested.
  const potNow = done ? state.effectivePot : state.pot;
  const money = (x: number) => moneyText(hand, x);
  const right = guesses.filter((g) => g.right).length;

  /** Straight to your next decision, or to the end of the hand. */
  const skipAhead = () =>
    setStep(decisions.find((d) => d >= step && !guesses.some((g) => g.step === d)) ?? hand.steps.length);

  const showCards = (i: number) => i === seat || reveal || state.shown[i];

  return (
    <div className="theater">
      <div className="theater-bar">
        <button className="link-btn" onClick={onExit}>
          Back to all hands
        </button>
        <span className="muted small">
          {state.street} · pot {money(potNow)}
          {guesses.length > 0 && ` · ${right} of ${guesses.length} right`}
        </span>
      </div>

      <FeltTable
        hand={hand}
        seat={seat}
        state={state}
        pot={potNow}
        showCards={showCards}
        showRealNames={reveal && !hand.anon}
        yourTurn={pendingDecision !== null}
      />

      {pendingDecision !== null && (
        <MoveButtons hand={hand} step={pendingDecision} onPick={answer} />
      )}

      {!done && pendingDecision === null && (
        <p className="hotd-playing muted">
          Playing out the hand.{' '}
          <button className="text-btn" onClick={skipAhead}>
            Skip ahead
          </button>
        </p>
      )}

      {/* Stays up until your next decision, so there is time to read it. */}
      {lastVerdict && pendingDecision === null && !reveal && (
        <div className={`theater-verdict ${lastVerdict.right ? 'good' : 'bad'}`}>
          {lastVerdict.right ? '✓ They did the same: ' : '✗ They chose to '}
          <strong>{lastVerdict.actual}</strong>
          {!lastVerdict.right && ` (you said ${lastVerdict.picked})`}.
        </div>
      )}

      {done && !reveal && (
        <div className="theater-end">
          <p>
            Hand over.{' '}
            {guesses.length > 0
              ? `You matched ${right} of ${guesses.length} decisions.`
              : 'Your seat never had to act.'}
          </p>
          <button className="primary big" onClick={() => setReveal(true)}>
            Reveal the hand
          </button>
        </div>
      )}

      {reveal && (
        <div className="theater-reveal panel">
          <h3>{hand.event || 'Recorded hand'}</h3>
          <p className="muted small">
            {hand.year ? `${hand.year} · ` : ''}
            blinds {hand.blinds.filter(Boolean).map(money).join(' / ')} · final pot {money(hand.pot)} (
            {hand.potBB} bb)
          </p>
          <RevealTable hand={hand} seat={seat} state={state} />
          {guesses.length > 0 && (
            <p className="reveal-score">
              You matched <strong>{right}</strong> of {guesses.length} decisions.
            </p>
          )}
          {global && global.plays > 0 && (
            <p className="muted small">
              {global.plays.toLocaleString()} {global.plays === 1 ? 'player has' : 'players have'} run this hand
              {global.guesses > 0 &&
                ` · together they matched ${Math.round((100 * global.matched) / global.guesses)}% of decisions`}
              .
            </p>
          )}
          <p className="muted small">
            Real recorded hand ·{' '}
            <a href={hand.source} target="_blank" rel="noreferrer">
              hand history
            </a>
          </p>
          <button className="primary" onClick={onExit}>
            Pick another hand
          </button>
        </div>
      )}
    </div>
  );
}
