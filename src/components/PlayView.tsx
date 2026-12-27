import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { HoldemHand, HandConfig, joinNames } from '../game/holdem';
import { BOTS, botById } from '../bots/personalities';
import { CardRow } from './Card';
import { BetControls, TableAction } from './BetControls';
import { TableRecords } from './TableRecords';
import { describeHand, evaluateBest } from '../engine/evaluator';
import { loadHands, recordFromHand, recordHand } from '../lib/handHistory';
import { inBlinds, signed } from '../lib/handText';
import { afterHand, LedgerRow, netOf, openSession, rebuy, saveSession, TableSession } from '../lib/ledger';
import { loadTable, movesOf, pauseTable, SavedTable, saveTable } from '../lib/savedTable';
import { HERO } from '../lib/curves';
import { heroHabits, Vpip, vpipByPlayer, vpipText } from '../lib/tableStats';
import { CoachNote, handNotes, NOTES_VERSION, rankNotes } from '../coach/notes';
import { ALLIN_VERSIONS, AllinId, isAllinId } from '../allin/versions';
import { AllinOpponent } from '../allin/opponent';
import { HandFeed, toEngineAction } from '../allin/table';

const START_STACK = 1000;
const SB = 5;
const BB = 10;
/** Pause before a bot's action lands, so you can follow the hand. */
const BOT_DELAY_MS = 650;

interface SeatConfig {
  id: string;
  name: string;
  isHuman: boolean;
  botId?: string;
  stack: number;
}

export function PlayView({ initialBotId }: { initialBotId?: string | null }) {
  const [selectedBots, setSelectedBots] = useState<string[]>(
    initialBotId ? [initialBotId] : ['gto', 'station'],
  );
  const [saved, setSaved] = useState(loadTable);
  // Back from another tab or a refresh, you are still at the table. A table you
  // paused waits for you to press Resume.
  const [seated, setSeated] = useState<{ resume: SavedTable | null } | null>(() =>
    saved && !saved.paused && !initialBotId ? { resume: saved } : null,
  );

  if (!seated) {
    return (
      <TableSetup
        saved={saved}
        onResume={() => setSeated({ resume: saved })}
        selected={selectedBots}
        setSelected={setSelectedBots}
        onStart={() => setSeated({ resume: null })}
      />
    );
  }
  return (
    <Table
      botIds={seated.resume?.bots ?? selectedBots}
      resume={seated.resume}
      onPause={() => {
        pauseTable();
        setSaved(loadTable());
        setSeated(null);
      }}
    />
  );
}

function TableSetup({
  saved,
  onResume,
  selected,
  setSelected,
  onStart,
}: {
  saved: SavedTable | null;
  onResume: () => void;
  selected: string[];
  setSelected: (s: string[]) => void;
  onStart: () => void;
}) {
  const headsUp = selected.some(isAllinId);
  const toggle = (id: string) => {
    if (selected.includes(id)) setSelected(selected.filter((x) => x !== id));
    else if (headsUp) setSelected([id]); // ALLIN only plays heads-up, so it leaves the table
    else if (selected.length < 5) setSelected([...selected, id]);
  };
  const pickAllin = (id: AllinId) => setSelected(selected.includes(id) ? [] : [id]);
  return (
    <div className="view">
      {saved && <PausedTable saved={saved} onResume={onResume} />}
      <div className="panel">
        <h2>{saved ? 'Or start a new table' : 'Set up your table'}</h2>
        <p className="muted">
          Pick 1–5 bots to sit with. Everyone starts with {START_STACK} chips, blinds {SB}/{BB}. Busted players rebuy
          automatically, and the ledger under the table counts every buy-in.
        </p>
        <div className="bot-pick-grid">
          {BOTS.map((b) => (
            <button
              key={b.id}
              className={`bot-pick ${selected.includes(b.id) ? 'on' : ''}`}
              onClick={() => toggle(b.id)}
            >
              <span className="bot-avatar">{b.avatar}</span>
              <span className="bot-pick-name">{b.name}</span>
              <span className="bot-arch">{b.archetype}</span>
            </button>
          ))}
        </div>
        <h3 className="allin-head">Or go heads-up against ALLIN</h3>
        <p className="muted small">
          The bot built on this trainer's engine for the Chipzen AI poker arena, in its three public builds. It reads
          your range from your actions and solves the river with CFR, all in your browser.
        </p>
        <div className="bot-pick-grid allin-grid">
          {ALLIN_VERSIONS.map((v) => (
            <button
              key={v.id}
              className={`bot-pick allin-pick ${selected.includes(v.id) ? 'on' : ''}`}
              onClick={() => pickAllin(v.id)}
            >
              <span className="bot-pick-name">{v.label}</span>
              <span className="allin-desc">{v.description}</span>
            </button>
          ))}
        </div>
        <button className="primary big" disabled={selected.length === 0} onClick={onStart}>
          Sit down ({selected.length + 1} players)
        </button>
      </div>
    </div>
  );
}

function PausedTable({ saved, onResume }: { saved: SavedTable; onResume: () => void }) {
  const { session } = saved;
  const net = netOf(session.rows[0]);
  return (
    <div className="panel paused-table">
      <div>
        <h2>Your table is waiting</h2>
        <p>
          {session.rows.slice(1).map((r) => `${botById(r.id).avatar} ${r.name}`).join(' · ')}
        </p>
        <p className="muted">
          You have {saved.stacks[0].toLocaleString('en-US')} chips after {session.hands} {session.hands === 1 ? 'hand' : 'hands'} (
          {signed(net)}){saved.hand ? ', with a hand still in play' : ''}. A new table replaces this one, but its results stay in your ledger.
        </p>
      </div>
      <button className="primary big" onClick={onResume}>
        Resume
      </button>
    </div>
  );
}

function Table({ botIds, resume, onPause }: { botIds: string[]; resume: SavedTable | null; onPause: () => void }) {
  const seatsRef = useRef<SeatConfig[]>([
    { id: 'hero', name: 'You', isHuman: true, stack: resume?.stacks[0] ?? START_STACK },
    ...botIds.map((bid, i) => ({ id: bid, name: botById(bid).name, isHuman: false, botId: bid, stack: resume?.stacks[i + 1] ?? START_STACK })),
  ]);
  const buttonRef = useRef(resume?.button ?? 0);
  const handRef = useRef<HoldemHand | null>(null);
  // Hero's stack when the hand was dealt, and a latch so a finished hand is
  // only written to the history once (the driver effect runs every render).
  const heroStartRef = useRef(START_STACK);
  const recordedRef = useRef(false);
  // The coach's notes on the hand that just finished (null until computed).
  const [notes, setNotes] = useState<CoachNote[] | null>(null);
  const [, setTick] = useState(0);
  const [handNum, setHandNum] = useState(resume?.handNum ?? 0);
  // The seed of the hand in play, and which action was last saved.
  const seedRef = useRef(0);
  const savedAtRef = useRef('');
  // The ledger for this sit-down, and a count of hands saved so the hands re-read exactly then.
  const [session, setSession] = useState<TableSession>(() => resume?.session ?? openSession(seatsRef.current, BB));
  const [recorded, setRecorded] = useState(0);
  const hands = useMemo(
    () => loadHands().filter((h) => h.session === session.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.id, recorded],
  );
  const vpips = useMemo(() => vpipByPlayer(hands), [hands]);
  // Heads-up against ALLIN: the bot sits in seat 1 and must see every action,
  // so actions go through a HandFeed. Its decisions are async (lazy-loaded).
  const allinId = botIds.length === 1 && isAllinId(botIds[0]) ? botIds[0] : null;
  const [allin] = useState(() => (allinId ? new AllinOpponent(allinId, 1, BB) : null));
  const feedRef = useRef<HandFeed | null>(null);
  const handNoRef = useRef(resume ? resume.handNum - (resume.hand ? 1 : 0) : 0);
  const thinkingRef = useRef<{ hand: HoldemHand; at: number } | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const rerender = () => setTick((t) => t + 1);

  const deal = (seed: number) => {
    const cfg: HandConfig = {
      players: seatsRef.current.map((s) => ({
        id: s.id,
        name: s.name,
        isHuman: s.isHuman,
        bot: s.botId ? botById(s.botId) : undefined,
        habits: s.isHuman ? heroHabits(hands) : undefined,
        stack: s.stack,
      })),
      smallBlind: SB,
      bigBlind: BB,
      buttonIndex: buttonRef.current % seatsRef.current.length,
      seed,
    };
    seedRef.current = seed;
    heroStartRef.current = seatsRef.current[0].stack;
    recordedRef.current = false;
    setNotes(null);
    const hand = new HoldemHand(cfg);
    handRef.current = hand;
    if (allin) {
      feedRef.current = new HandFeed(hand, ++handNoRef.current, cfg.players.map((p) => p.stack));
      allin.send(feedRef.current.roundStart());
    }
  };

  const startHand = () => {
    // Auto-rebuy short stacks.
    for (const s of seatsRef.current) {
      if (s.stack >= BB) continue;
      s.stack = START_STACK;
      setSession((l) => rebuy(l, s.id, START_STACK));
    }
    deal((Date.now() ^ (handNum * 2654435761)) >>> 0);
    setHandNum((n) => n + 1);
    rerender();
  };

  // Once per hand: bank the stacks and write the hand to the log, ledger and saved table.
  const settle = (hand: HoldemHand) => {
    if (recordedRef.current) return;
    recordedRef.current = true;
    hand.players.forEach((p, i) => (seatsRef.current[i].stack = p.stack));
    const rec = recordFromHand(hand, seatsRef.current.map((s) => s.botId ?? null), heroStartRef.current);
    let fresh: CoachNote[] = [];
    try {
      fresh = handNotes({ ...rec, id: String(rec.ts), starred: false });
    } catch {
      fresh = []; // coaching is best-effort; never lose the hand over it
    }
    const ledger = afterHand(session, hand.players.map((p) => p.stack));
    recordHand({ ...rec, session: ledger.id, coach: { v: NOTES_VERSION, notes: fresh } });
    saveSession(ledger);
    saveNow(hand, ledger);
    setSession(ledger);
    setRecorded((n) => n + 1);
    setNotes(fresh);
  };

  const nextHand = () => {
    // A click can beat the effect that settles the hand; never deal over an unrecorded one.
    if (handRef.current) settle(handRef.current);
    buttonRef.current = (buttonRef.current + 1) % seatsRef.current.length;
    startHand();
  };

  const saveNow = (hand: HoldemHand, ledger: TableSession) =>
    saveTable({
      paused: false,
      bots: botIds,
      stacks: seatsRef.current.map((s) => s.stack),
      button: buttonRef.current,
      handNum,
      session: ledger,
      hand: hand.finished ? null : { seed: seedRef.current, moves: movesOf(hand) },
    });

  // On mount: deal the first hand, or pick up the saved table where it stopped.
  useEffect(() => {
    if (handRef.current) return;
    if (resume?.hand) {
      deal(resume.hand.seed);
      for (const m of resume.hand.moves) apply(m.kind, m.amount);
      rerender();
    } else if (resume) nextHand();
    else startHand();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drive bots automatically.
  useEffect(() => {
    const hand = handRef.current;
    if (!hand || hand.finished) {
      if (hand) settle(hand);
      return;
    }
    const step = `${handNum}:${hand.actions.length}`;
    if (savedAtRef.current !== step) {
      savedAtRef.current = step;
      saveNow(hand, session);
    }
    if (!hand.isHumanTurn()) {
      const feed = feedRef.current;
      if (allin && feed?.hand === hand) {
        // One request per decision; re-renders while it thinks must not ask again.
        const at = hand.actions.length;
        if (thinkingRef.current?.hand === hand && thinkingRef.current.at === at) return;
        thinkingRef.current = { hand, at };
        const state = feed.state();
        const asked = Date.now();
        allin
          .decide(state)
          .then((d) => d.action)
          .catch((err) => {
            console.error('ALLIN could not decide; checking or folding instead.', err);
            return { action: 'fold' as const };
          })
          .then((action) => {
            setTimeout(() => {
              if (!mountedRef.current || handRef.current !== hand || hand.finished || hand.actions.length !== at) return;
              const e = toEngineAction(state, action);
              for (const ev of feed.act(e.kind, e.amount)) allin.send(ev);
              rerender();
            }, Math.max(0, BOT_DELAY_MS - (Date.now() - asked)));
          });
        return;
      }
      const t = setTimeout(() => {
        hand.stepBot();
        rerender();
      }, BOT_DELAY_MS);
      return () => clearTimeout(t);
    }
  });

  // ALLIN has to see every action, so at its table they all go through the feed.
  const apply = (kind: TableAction, amt?: number) => {
    const hand = handRef.current!;
    const feed = feedRef.current;
    if (allin && feed?.hand === hand) for (const ev of feed.act(kind, amt)) allin.send(ev);
    else hand.act(kind, amt);
  };

  const hand = handRef.current;

  if (!hand) return <div className="view">Dealing…</div>;

  const showdown = hand.finished;

  // Chips each seat collected, and whether any of it was the main pot.
  const won = hand.players.map((_, i) => {
    let chips = 0, main = false, split = false;
    hand.results.forEach((r, k) => {
      const at = r.winners.indexOf(i);
      if (at < 0) return;
      chips += r.shares[at];
      if (k === 0) [main, split] = [true, r.winners.length > 1];
    });
    return { chips, main, split };
  });
  const contested = hand.players.filter((p) => !p.folded).length > 1;

  const doAct = (kind: TableAction, amt?: number) => {
    apply(kind, amt);
    rerender();
  };

  return (
    <div className="view play-view">
      <div className="table-bar">
        <span>
          Hand #{handNum} · Blinds {SB}/{BB}
          {allinId && <> · Heads-up vs {botById(allinId).name}</>}
        </span>
        <button className="link-btn" onClick={onPause} title="The table is saved after every action, so you can also just refresh or close the tab">
          Pause and leave
        </button>
      </div>

      <div className="table-felt" ref={showTable}>
        <div className="table-center">
          <CardRow cards={padBoard(hand.board)} dealt />
          <div className="pot-chip">Pot {showdown ? hand.results.reduce((sum, r) => sum + r.amount, 0) : hand.pot}</div>
        </div>

        {hand.players.map((p, i) => {
          const isCurrent = hand.toActIndex === i && !hand.finished;
          const { chips, main, split } = won[i];
          const reveal = p.isHuman || showdown;
          const pos = seatPosition(i, hand.players.length);
          // The badge says the amount too ("CALL 10"), so the chips show only until there is one.
          const badge = isCurrent || chips > 0 ? null : p.lastAction;
          return (
            <div
              key={p.id}
              className={`seat seat-abs ${i === 0 ? 'seat-hero' : ''} ${pos.low ? 'seat-low' : ''} ${p.folded ? 'folded' : ''} ${isCurrent ? 'to-act' : ''} ${main ? 'winner' : chips > 0 ? 'side-winner' : ''}`}
              style={{ '--x': `${pos.x}%`, '--y': `${pos.y}%`, '--phone-x': `${pos.phoneX}%` } as CSSProperties}
            >
              <div className="seat-head">
                <span className="seat-name">
                  {!p.isHuman && botById(p.bot!.id).avatar} <SeatName name={p.name} />
                  {hand.buttonIndex === i && <span className="dealer-btn">D</span>}
                </span>
                <span className="seat-stack">{p.stack}</span>
              </div>
              <SeatStats row={session.rows[i]} vpip={vpips[i === 0 ? HERO : p.id]} />
              <div className="seat-cards">
                {p.hole ? (
                  reveal ? (
                    <CardRow cards={p.hole} small />
                  ) : (
                    <CardRow cards={[null, null]} small />
                  )
                ) : null}
              </div>
              {showdown && contested && !p.folded && p.hole && (
                <div className="seat-made">{describeHand(evaluateBest([...p.hole, ...hand.board]))}</div>
              )}
              {p.committed > 0 && !showdown && !badge && <div className="seat-bet">{p.committed}</div>}
              {isCurrent && !p.isHuman && (
                <div className="seat-thinking" aria-label="thinking">
                  <span />
                  <span />
                  <span />
                </div>
              )}
              {badge && <div className={`action-badge ${badge === 'FOLD' ? 'is-fold' : ''}`}>{badge}</div>}
              {chips > 0 && (
                <div className={`win-badge ${main ? '' : 'side'}`}>
                  {main ? (split ? 'Splits' : 'Wins') : 'Side pot'} {chips}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <StatsStrip rows={session.rows} vpips={vpips} />

      {hand.isHumanTurn() && <BetControls key={`${handNum}:${hand.actions.length}`} hand={hand} onAct={doAct} />}

      {showdown && <Result hand={hand} net={hand.players[0].stack - heroStartRef.current} onNext={nextHand} />}

      {showdown && notes && <CoachLine notes={notes} />}

      <TableRecords hand={hand} session={session} hands={hands} vpips={vpips} />
    </div>
  );
}

// Profit and VPIP this session. Both move when a hand ends. Wide screens show
// them on every seat; narrow ones have no room there, so a strip sits under the table.
const Net = ({ row }: { row: LedgerRow }) => {
  const net = netOf(row);
  return <span className={net > 0 ? 'pos' : net < 0 ? 'neg' : ''}>{signed(net)}</span>;
};
const statsTitle = (row: LedgerRow, vpip?: Vpip) =>
  `${row.name}: profit this session ${signed(netOf(row))}. ${vpip ? `VPIP: played ${vpip.played} of ${vpip.hands} hands by choice.` : 'VPIP shows after the first hand.'}`;

function SeatStats({ row, vpip }: { row: LedgerRow; vpip?: Vpip }) {
  return (
    <div className="seat-stats" title={statsTitle(row, vpip)}>
      <Net row={row} />
      <span>VPIP {vpipText(vpip)}</span>
    </div>
  );
}

function StatsStrip({ rows, vpips }: { rows: LedgerRow[]; vpips: Record<string, Vpip> }) {
  return (
    <div className="stats-strip">
      <div className="muted">Profit · VPIP</div>
      <ul>
        {rows.map((r, i) => {
          const vpip = vpips[i === 0 ? HERO : r.id];
          return (
            <li key={r.id} title={statsTitle(r, vpip)}>
              {i === 0 ? <b>You</b> : <span role="img" aria-label={r.name}>{botById(r.id).avatar}</span>} <Net row={r} /> · {vpipText(vpip)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// One or two lines from the coach under the finished hand; the Coach tab has the rest.
function CoachLine({ notes }: { notes: CoachNote[] }) {
  const top = rankNotes(notes).filter((n) => n.level !== 'info').slice(0, 2);
  return (
    <div className="coach-line">
      <span className="coach-line-tag">Coach</span>
      {top.length === 0 ? (
        <span className="muted">Nothing to flag this hand.</span>
      ) : (
        <ul>
          {top.map((n, i) => (
            <li key={i} className={`note-${n.level}`}>
              {n.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Who won what, in words, with your own result and the way on.
function Result({ hand, net, onNext }: { hand: HoldemHand; net: number; onNext: () => void }) {
  const next = useRef(onNext);
  next.current = onNext;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      if (e.key.toLowerCase() === 'n') next.current();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  return (
    <div className="action-bar result-bar" role="status">
      <div className="result-pots">
        {hand.results.map((r) => {
          const names = joinNames(r.winners.map((w) => hand.players[w].name));
          const verb = r.winners.length > 1 ? 'split' : hand.players[r.winners[0]].isHuman ? 'win' : 'wins';
          return (
            <div key={r.label}>
              {hand.results.length > 1 && <span className="muted">{r.label}: </span>}
              <b>
                {names} {verb} {r.amount}
              </b>{' '}
              {r.hand ? `with ${r.hand}` : 'because everyone else folded'}
            </div>
          );
        })}
      </div>
      <div className={`result-net ${net > 0 ? 'pos' : net < 0 ? 'neg' : 'muted'}`}>
        <span className="muted small">Your hand</span>
        {signed(net)} <span className="small">({inBlinds(net, hand.bigBlind)})</span>
      </div>
      <button className="primary big" onClick={onNext}>
        Next hand <kbd>N</kbd>
      </button>
    </div>
  );
}

/** On a phone, sitting down brings the table to the top of the screen, so it and your buttons are both in view. */
function showTable(felt: HTMLElement | null) {
  if (window.matchMedia('(max-width: 700px)').matches) felt?.scrollIntoView({ block: 'start' });
}

/** "Sharon the Shark" shortens to "Sharon" where seats are narrow. */
function SeatName({ name }: { name: string }) {
  const short = name.replace(/ (the .+|Station)$/, '');
  return (
    <span className="seat-label">
      {short}
      <span className="name-tail">{name.slice(short.length)}</span>
    </span>
  );
}

interface SeatSpot {
  /** Centre of the seat on the wide oval, in %. */
  x: number;
  y: number;
  /** On a phone the seats stand in two rows, above and below the board: how far across, in %. */
  phoneX: number;
  /** In the phone's bottom row, beside you. */
  low?: boolean;
}

// Index 0 is always the hero (bottom center); bots spread along the top arc, left to right.
function seatPosition(index: number, count: number): SeatSpot {
  if (index === 0) return { x: 50, y: 84, phoneX: 50, low: true };
  const arcs: Record<number, SeatSpot[]> = {
    2: [{ x: 50, y: 12, phoneX: 50 }],
    3: [
      { x: 26, y: 14, phoneX: 27 },
      { x: 74, y: 14, phoneX: 73 },
    ],
    4: [
      { x: 14, y: 28, phoneX: 17 },
      { x: 50, y: 10, phoneX: 50 },
      { x: 86, y: 28, phoneX: 83 },
    ],
    5: [
      { x: 11, y: 34, phoneX: 17, low: true },
      { x: 30, y: 11, phoneX: 27 },
      { x: 70, y: 11, phoneX: 73 },
      { x: 89, y: 34, phoneX: 83, low: true },
    ],
    6: [
      { x: 9, y: 38, phoneX: 17, low: true },
      { x: 26, y: 12, phoneX: 17 },
      { x: 50, y: 8, phoneX: 50 },
      { x: 74, y: 12, phoneX: 83 },
      { x: 91, y: 38, phoneX: 83, low: true },
    ],
  };
  const arc = arcs[count] ?? arcs[6];
  return arc[Math.min(index - 1, arc.length - 1)];
}

function padBoard(board: number[]): (number | null)[] {
  const out: (number | null)[] = [...board];
  while (out.length < 5) out.push(null);
  return out;
}
