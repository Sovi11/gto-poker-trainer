import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { BOTS, botById } from '../bots/personalities';
import { bandText, coachReport, lineTitle } from '../coach/leaks';
import { allLessons } from '../data/lessons';
import { DailyStreak, EMPTY_STREAK, dailyNumber, mindclubUrl, nextStreak, shareText } from '../drills/daily';
import { DailySpot, actualActionLabel, briefingLines, facing, pickDaily, storySoFar } from '../lib/dailyHand';
import { DailyChoice, fetchDailyVotes, recordDailyVote } from '../lib/dailyVotes';
import { loadHands } from '../lib/handHistory';
import { cachedLibrary, loadLibrary } from '../lib/handLibrary';
import { ActStep, Choice, Hand, matches, moneyText, priceAt, replayState } from '../lib/handReplay';
import { signed } from '../lib/handText';
import { netOf } from '../lib/ledger';
import type { Page } from '../lib/pages';
import { useProfileState } from '../lib/profiles';
import { loadTable } from '../lib/savedTable';
import { loadJSON } from '../lib/storage';
import { supabaseEnabled } from '../lib/supabase';
import { FeltTable, MoveButtons, RevealTable } from './FeltTable';
import { DONE_KEY, nextLesson } from './LearnView';

// The front page: the hand of the day, then the way into everything else.

/** What a link to another page needs (see App). */
type LinkTo = (page: Page) => { href: string; onClick: () => void };

export function TodayView({ link }: { link: LinkTo }) {
  const day = dailyNumber();
  const [hands, setHands] = useState<Hand[] | null>(cachedLibrary);

  useEffect(() => {
    let live = true;
    loadLibrary().then((h) => live && setHands(h));
    return () => {
      live = false;
    };
  }, []);

  const spot = useMemo(() => (hands ? pickDaily(day, hands) : null), [hands, day]);

  return (
    <div className="view today">
      {spot ? (
        <DailyHand key={day} day={day} spot={spot} />
      ) : (
        <section className="hotd">
          <div className="hotd-head">
            <p className="muted">Hand of the day, No. {day}</p>
            <h1>Fold, call or jam?</h1>
          </div>
          <div className="hotd-table">
            <div className="table-felt replay" aria-busy="true" />
          </div>
        </section>
      )}
      <Next link={link} />
    </div>
  );
}

interface DayResult {
  day: number;
  choice: DailyChoice | null;
}

const YOU: Record<DailyChoice, string> = { fold: 'folded', check: 'checked', call: 'called', bet: 'bet', raise: 'raised' };

function msToNextMidnight(): number {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

// One recorded hand, one frozen decision, the same for everyone. It opens at
// the decision, with the way there in words (or replayed from the start). Then
// the hand plays on, and shows what the real player did and what everyone here chose.
function DailyHand({ day, spot }: { day: number; spot: DailySpot }) {
  const { hand, seat, step: frozenStep } = spot;
  const last = hand.steps.length;

  // Seed the profile-scoped streak from the old browser-wide one, so nobody
  // loses a streak to the storage move.
  const [streak, setStreak] = useProfileState<DailyStreak>('daily.streak', loadJSON('daily.streak', EMPTY_STREAK));
  const [result, setResult] = useProfileState<DayResult>('daily.hand', { day, choice: null });
  const choice = result.day === day ? result.choice : null;

  const [step, setStep] = useState(choice ? last : frozenStep);
  const [votes, setVotes] = useState<Record<string, number> | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareFallback, setShareFallback] = useState<string | null>(null);

  const done = step >= last;
  const deciding = !choice && step === frozenStep;

  // Play the hand forward: up to the decision, and after the answer to the end.
  useEffect(() => {
    if (done || deciding) return;
    const t = window.setTimeout(() => setStep((s) => s + 1), hand.steps[step].t === 'board' ? 1250 : 950);
    return () => window.clearTimeout(t);
  }, [step, done, deciding, hand.steps]);

  // What everyone chose. A fresh answer waits a beat so its own vote has landed.
  const fresh = useRef(false);
  useEffect(() => {
    if (!choice || !supabaseEnabled()) return;
    let live = true;
    const t = window.setTimeout(() => void fetchDailyVotes(day).then((v) => live && setVotes(v)), fresh.current ? 900 : 0);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [choice, day]);

  const answer = (c: Choice) => {
    if (!deciding) return;
    fresh.current = true;
    setResult({ day, choice: c.a });
    setStreak((s) => nextStreak(s, day));
    recordDailyVote(day, c.a);
  };

  const state = replayState(hand, step);
  const matched = choice !== null && matches(choice, (hand.steps[frozenStep] as ActStep).a);
  const price = priceAt(hand, frozenStep);
  const voteTotal = votes ? Object.values(votes).reduce((a, b) => a + b, 0) : 0;
  const share = (n: number) => Math.round((100 * n) / voteTotal);
  const running = streak.lastSolvedDay >= day - 1 ? streak.current : 0; // a missed day ends it

  const siteUrl = (window.location.origin + import.meta.env.BASE_URL).replace(/\/$/, '');
  const myShare = shareText(day, matched, voteTotal > 0 && choice ? share(votes![choice] ?? 0) : null, siteUrl);

  const copyShare = async () => {
    try {
      await navigator.clipboard.writeText(myShare);
      setCopied(true);
      setShareFallback(null);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setShareFallback(myShare); // clipboard blocked — show the text to copy manually
    }
  };

  // countdown, refreshed once a minute
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const minsLeft = Math.floor(msToNextMidnight() / 60_000);

  return (
    <section className="hotd">
      <div className="hotd-head">
        <p className="muted">
          Hand of the day, No. {day}
          {running > 0 && <span className="streak"> · {running}-day streak</span>}
        </p>
        <h1>{!choice ? 'Fold, call or jam?' : matched ? 'Same as the real player' : 'Not what they did'}</h1>
        {choice && (
          <p role="status">
            You {YOU[choice]}. {hand.anon ? 'The real player' : hand.players[seat]} {actualActionLabel(spot)}.
          </p>
        )}
      </div>

      <div className="hotd-table">
        <FeltTable
          hand={hand}
          seat={seat}
          state={state}
          pot={done ? state.effectivePot : state.pot}
          showCards={(i) => i === seat || (done && choice !== null) || state.shown[i]}
          showRealNames={done && choice !== null && !hand.anon}
          yourTurn={deciding}
        />
        {deciding && <p className="hotd-facing">{facing(spot)}</p>}
        {deciding && <MoveButtons hand={hand} step={frozenStep} onPick={answer} />}
        {!done && !deciding && (
          <p className="hotd-playing muted">
            {choice ? 'Playing out how it really went.' : 'Watching the hand up to your decision.'}{' '}
            <button className="text-btn" onClick={() => setStep(choice ? last : frozenStep)}>
              Skip ahead
            </button>
          </p>
        )}
      </div>

      <div className="hotd-story">
        {!choice ? (
          <>
            <p>{briefingLines(spot).join(' ')}</p>
            <ol className="story">
              {storySoFar(spot).map((s) => (
                <li key={s.street}>
                  <b>{s.street}</b> {s.text}.
                </li>
              ))}
            </ol>
            {deciding && frozenStep > 0 && (
              <button className="text-btn" onClick={() => setStep(0)}>
                Watch it from the start
              </button>
            )}
          </>
        ) : (
          <>
            {price && (
              <p>
                Calling cost {moneyText(hand, price.cost)} to win {moneyText(hand, price.win)}, so a call has to win{' '}
                <b>{Math.round(price.need * 100)}%</b> of the time to break even.
              </p>
            )}
            {voteTotal > 0 && (
              <div className="vote-bars">
                <p className="muted small">
                  What everyone here chose ({voteTotal.toLocaleString()} {voteTotal === 1 ? 'answer' : 'answers'})
                </p>
                {Object.entries(votes!)
                  .sort((a, b) => b[1] - a[1])
                  .map(([c, n]) => (
                    <div key={c} className="vote-row">
                      <span className="vote-label">{c}</span>
                      <div className="vote-track">
                        <div className={`vote-fill ${c === choice ? 'mine' : ''}`} style={{ width: `${Math.max(3, share(n))}%` }} />
                      </div>
                      <span className="vote-pct">{share(n)}%</span>
                    </div>
                  ))}
              </div>
            )}
            <div className="btn-row">
              <button className="primary" onClick={copyShare}>
                {copied ? 'Copied' : 'Copy result'}
              </button>
              <a className="link-btn" href={mindclubUrl(myShare)} target="_blank" rel="noopener">
                Save to Mindclub
              </a>
            </div>
            {shareFallback && (
              <textarea className="share-fallback" readOnly value={shareFallback} rows={3} onFocus={(e) => e.target.select()} />
            )}
            <p className="muted small">
              Next hand in {Math.floor(minsLeft / 60)}h {minsLeft % 60}m. Best streak: {streak.best}{' '}
              {streak.best === 1 ? 'day' : 'days'}.
            </p>
          </>
        )}
      </div>

      {done && choice && (
        <div className="panel hotd-reveal">
          <h3>How it ended</h3>
          <RevealTable hand={hand} seat={seat} state={state} />
          <p className="muted small">
            {briefingLines(spot).slice(0, 2).join(' ')} Final pot {moneyText(hand, hand.pot)} ({hand.potBB} bb).{' '}
            <a href={hand.source} target="_blank" rel="noreferrer">
              Hand history
            </a>
          </p>
        </div>
      )}
    </section>
  );
}

/** Below the hand: your table, your next lesson and the thing to fix first. */
function Next({ link }: { link: LinkTo }) {
  const [table] = useState(loadTable);
  const [done] = useState(() => loadJSON<string[]>(DONE_KEY, []));
  const [hands] = useState(() => loadHands().filter((h) => h.actions && h.seats));
  const leak = useMemo(() => coachReport(hands).leaks[0], [hands]);
  const lesson = nextLesson(done);
  const total = allLessons().length;

  return (
    <section className="next">
      {table ? (
        <NextCard to={link('play')} title="Your table is waiting" art={table.bots.map((id) => botById(id).avatar)}>
          {table.session.hands > 0 &&
            `You are ${signed(netOf(table.session.rows[0]))} after ${table.session.hands} ${table.session.hands === 1 ? 'hand' : 'hands'}. `}
          Pick up where you left off.
        </NextCard>
      ) : (
        <NextCard to={link('play')} title="Play the bots" art={BOTS.map((b) => b.avatar)}>
          Six opponents, each with a leak you can find.
        </NextCard>
      )}
      <NextCard to={link('learn')} title="Learn">
        <span className="progress-wrap">
          <span className="progress-bar" style={{ width: `${(100 * Math.min(done.length, total)) / total}%` }} />
        </span>
        {lesson ? `Next: ${lesson.title}, ${lesson.minutes} min` : 'You finished every lesson.'}
      </NextCard>
      <NextCard to={link('coach')} title="Your biggest leak">
        {leak
          ? `${lineTitle(leak)}: ${Math.round(leak.rate * 100)}%, when ${bandText(leak.band)} is good.`
          : hands.length === 0
            ? 'Play the bots, and the coach finds the first thing to fix.'
            : `Nothing certain yet after ${hands.length} ${hands.length === 1 ? 'hand' : 'hands'}. The coach needs a bigger sample.`}
      </NextCard>
    </section>
  );
}

function NextCard({ to, title, art, children }: { to: ReturnType<LinkTo>; title: string; art?: string[]; children: ReactNode }) {
  return (
    <a className="next-card" {...to}>
      <span className="next-title">
        {title}
        {art && (
          <span className="next-art" aria-hidden="true">
            {art.join(' ')}
          </span>
        )}
      </span>
      <span className="next-text">{children}</span>
    </a>
  );
}
