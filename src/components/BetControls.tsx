import { useEffect, useRef, useState } from 'react';
import type { HoldemHand } from '../game/holdem';
import { callNeeds, clampSize, defaultSize, foldsNeeded, potFraction, presets, spotFor } from '../game/sizing';
import { usePersistentState } from '../lib/usePersistentState';

export type TableAction = 'fold' | 'check' | 'call' | 'raise';

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Your buttons for one decision. Mount it with a fresh `key` per decision so the
 * bet size starts from a normal size each time instead of carrying over.
 */
export function BetControls({ hand, onAct }: { hand: HoldemHand; onAct: (kind: TableAction, to?: number) => void }) {
  const legal = hand.legalActions();
  const spot = spotFor(hand);
  const sizes = presets(spot);
  const [to, setTo] = useState(() => defaultSize(spot));
  const [typed, setTyped] = useState<string | null>(null); // raw text while the box is being edited
  const [odds, setOdds] = usePersistentState('play.odds', true);

  const size = typed === null ? to : clampSize(Number(typed) || 0, spot);
  const choose = (v: number) => {
    setTyped(null);
    setTo(clampSize(v, spot));
  };
  const sizable = legal.canRaise && legal.maxRaiseTo > legal.minRaiseTo;
  const allIn = size >= legal.maxRaiseTo;
  const verb = hand.currentBet > 0 ? 'Raise to' : 'Bet';
  const raise = () => onAct('raise', sizable ? size : legal.maxRaiseTo);
  const passive = () => (legal.canCheck ? onAct('check') : legal.canCall && onAct('call'));

  // F fold, C check or call, R bet or raise, 1-5 pick a size.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const el = e.target as HTMLElement;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'f' && legal.canFold) onAct('fold');
    else if (k === 'c') passive();
    else if (k === 'r' && legal.canRaise) raise();
    else if (sizable) {
      const picked = sizes.find((p) => p.key === k);
      if (picked) choose(picked.to);
    }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  return (
    <div className="action-bar bet-bar">
      <div className="bet-main">
        {legal.canFold && (
          <button className="act fold" onClick={() => onAct('fold')}>
            Fold <kbd>F</kbd>
          </button>
        )}
        {legal.canCheck && (
          <button className="act check" onClick={() => onAct('check')}>
            Check <kbd>C</kbd>
          </button>
        )}
        {legal.canCall && (
          <button className="act call" onClick={() => onAct('call')}>
            Call {legal.callAmount}
            {legal.callAmount >= hand.players[hand.toActIndex].stack && ' all-in'} <kbd>C</kbd>
          </button>
        )}
        {legal.canRaise && (
          <button className="act raise" onClick={raise}>
            {!sizable || allIn ? `All-in ${legal.maxRaiseTo}` : `${verb} ${size}`} <kbd>R</kbd>
          </button>
        )}
      </div>

      {sizable && (
        <div className="bet-size">
          <div className="raise-presets" role="group" aria-label="Quick sizes">
            {sizes.map((p) => (
              <button key={p.label} className={p.to === size ? 'on' : ''} title={`${p.to} chips`} onClick={() => choose(p.to)}>
                {p.label} <kbd>{p.key}</kbd>
              </button>
            ))}
          </div>
          <input
            type="range"
            aria-label="Bet size"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            value={size}
            onChange={(e) => choose(Number(e.target.value))}
          />
          <div className="bet-stepper">
            <button aria-label="One big blind less" disabled={size <= legal.minRaiseTo} onClick={() => choose(size - hand.bigBlind)}>
              −
            </button>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Bet size in chips"
              value={typed ?? String(to)}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
              onBlur={() => typed !== null && choose(Number(typed) || 0)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') raise();
              }}
            />
            <button aria-label="One big blind more" disabled={allIn} onClick={() => choose(size + hand.bigBlind)}>
              +
            </button>
          </div>
          <span className="muted small bet-units">
            {Math.round((size / hand.bigBlind) * 10) / 10} BB · {pct(potFraction(size, spot))} pot
          </span>
        </div>
      )}

      <div className="bet-odds small">
        {odds && (
          <span>
            {legal.canCall && (
              <>
                Call {legal.callAmount} to win {spot.callWins}: you need <b>{pct(callNeeds(spot))}</b>.{' '}
              </>
            )}
            {legal.canRaise && (
              <>
                {verb} {sizable ? size : legal.maxRaiseTo}: a pure bluff needs everyone to fold{' '}
                <b>{pct(foldsNeeded(sizable ? size : legal.maxRaiseTo, spot))}</b> of the time.
              </>
            )}
          </span>
        )}
        <button className="odds-toggle" aria-pressed={odds} onClick={() => setOdds(!odds)}>
          {odds ? 'Hide odds' : 'Show odds'}
        </button>
      </div>
    </div>
  );
}
