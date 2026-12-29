import type { CSSProperties } from 'react';
import { parseCard } from '../engine/cards';
import { Choice, Hand, SEAT_LETTERS, TableState, choicesAt, moneyText, priceAt, replayState, showdownWinners } from '../lib/handReplay';
import { CardRow } from './Card';

// The table for recorded hands: board, pot and up to ten seats. Pure render of
// a TableState — Real hands and Today both draw exactly this, so a hand can
// never look different between the two. Same look as the table you play at.
export function FeltTable({
  hand,
  seat,
  state,
  pot,
  showCards,
  showRealNames = false,
  yourTurn = false,
}: {
  hand: Hand;
  seat: number;
  state: TableState;
  /** What the pot line displays (live total vs contested pot is the caller's call). */
  pot: number;
  showCards: (i: number) => boolean;
  showRealNames?: boolean;
  /** You have to act: your last action is old news, and its badge would sit between the board and your cards. */
  yourTurn?: boolean;
}) {
  const n = hand.players.length;
  const money = (x: number) => moneyText(hand, x);

  return (
    <div className={`table-felt replay ${n > 7 ? 'crowded' : ''}`}>
      <div className="table-center">
        <div className="pot-chip">Pot {money(pot)}</div>
        <CardRow cards={state.board.map(parseCard)} dealt slots={5} />
      </div>

      {hand.players.map((name, i) => {
        const cards = showCards(i) ? hand.hole[i] : null;
        const out = state.folded[i];
        const badge = yourTurn && i === seat ? null : state.lastAction[i];
        return (
          <div
            key={i}
            className={`seat seat-abs ${i === seat ? 'seat-hero' : ''} ${out ? 'folded' : ''}`}
            style={seatSpot((i - seat + n) % n, n)}
          >
            <div className="seat-head">
              <span className="seat-name">{i === seat ? 'You' : `Seat ${SEAT_LETTERS[i]}`}</span>
              <span className="seat-stack">{out ? 'folded' : state.stacks[i] > 0 ? money(state.stacks[i]) : 'all in'}</span>
            </div>
            {showRealNames && <div className="seat-real">{name}</div>}
            {cards && (
              <div className="seat-cards">
                <CardRow cards={cards.map(parseCard)} small dealt />
              </div>
            )}
            {badge && !out && <div className={`action-badge ${/^(bet|raise)/.test(badge) ? 'hot' : ''}`}>{badge}</div>}
            {!badge && state.bets[i] > 0 && <div className="seat-bet">{money(state.bets[i])}</div>}
          </div>
        );
      })}
    </div>
  );
}

/** The buttons for your decision: what each one costs, and what it can win. */
export function MoveButtons({ hand, step, onPick }: { hand: Hand; step: number; onPick: (c: Choice) => void }) {
  const price = priceAt(hand, step);
  const act = hand.steps[step];
  const { stacks } = replayState(hand, step);
  const behind = act.t === 'act' ? stacks[act.p] : 0;
  const money = (x: number) => moneyText(hand, x);
  const jam = `or jam for ${money(behind)}`;
  const say: Record<Choice['a'], [string, string]> = {
    fold: ['Fold', 'out of the hand'],
    check: ['Check', 'costs nothing'],
    call: ['Call', price ? `${price.cost === behind ? 'all in, ' : ''}${money(price.cost)} to win ${money(price.win)}` : ''],
    bet: ['Bet', jam],
    raise: ['Raise', jam],
  };
  return (
    <div className="moves">
      {choicesAt(hand, step).map(({ a, ...c }) => (
        <button key={a} className={`act ${a}`} onClick={() => onPick({ a, ...c })}>
          {say[a][0]}
          <small>{say[a][1]}</small>
        </button>
      ))}
    </div>
  );
}

/** Who had what, once the hand is over. */
export function RevealTable({ hand, seat, state }: { hand: Hand; seat: number; state: TableState }) {
  const ranked = showdownWinners(hand);
  const left = hand.players.map((_, i) => i).filter((i) => !state.folded[i]);
  const winners = left.length === 1 ? left : ranked; // the last one in wins, shown or not
  return (
    <table className="reveal-table">
      <tbody>
        {hand.players.map((name, i) => (
          <tr key={i} className={i === seat ? 'you' : ''}>
            <td>
              {i === seat ? 'You' : `Seat ${SEAT_LETTERS[i]}`}
              {!hand.anon && <div className="muted small">{name}</div>}
            </td>
            <td>
              {hand.hole[i] ? <CardRow cards={hand.hole[i]!.map(parseCard)} small /> : <span className="muted small">never shown</span>}
            </td>
            <td className={winners.includes(i) ? 'won' : 'muted small'}>
              {state.folded[i] ? 'folded' : winners.includes(i) ? 'won the pot' : 'to showdown'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Where a seat goes, in % of the table; `rel` 0 is you, at the bottom, and the
 * others follow clockwise. A phone has no room beside the board, so there the
 * others stand along the top (in two rows from five up) and beside you.
 */
function seatSpot(rel: number, n: number): CSSProperties {
  const others = n - 1;
  const i = rel - 1;
  let x = 50, y = 87, phoneX = 50, phoneY = 85;
  if (rel > 0) {
    const from = others > 5 ? 150 : 180 + 180 / (others + 1);
    const deg = others === 1 ? 270 : from + (i * 2 * (270 - from)) / (others - 1);
    x = 50 + 40 * Math.cos((deg * Math.PI) / 180);
    y = 48 + 37 * Math.sin((deg * Math.PI) / 180);
    const sides = others > 4 ? 1 : 0;
    const top = others - 2 * sides;
    if (i < sides || i >= others - sides) [phoneX, phoneY] = [i < sides ? 14 : 86, 80];
    else {
      const k = i - sides;
      phoneX = top === 1 ? 50 : top === 2 ? 28 + 44 * k : 13 + (74 * k) / (top - 1);
      phoneY = top > 4 && k % 2 ? 23 : 9;
    }
  }
  return { '--x': `${x}%`, '--y': `${y}%`, '--phone-x': `${phoneX}%`, '--phone-y': `${phoneY}%` } as CSSProperties;
}
