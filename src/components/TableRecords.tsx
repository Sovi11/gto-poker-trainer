import { useEffect, useMemo, useRef, useState } from 'react';
import { joinNames, type HoldemHand, type LogEntry } from '../game/holdem';
import { botById } from '../bots/personalities';
import type { HandRecord } from '../lib/handHistory';
import { handText, inBlinds, signed } from '../lib/handText';
import { loadSessions, netOf, TableSession } from '../lib/ledger';
import { HERO } from '../lib/curves';
import { Vpip, vpipText } from '../lib/tableStats';
import { CardRow } from './Card';
import { ResultsChart } from './ResultsChart';

type Tab = 'now' | 'hands' | 'ledger' | 'chart';

const tone = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted');
const nameOf = (id: string) => botById(id).name;
const seatName = (h: HandRecord, seat: number) => (h.seats?.[seat] ? nameOf(h.seats[seat]!) : 'You');

/** Beside the table, or under it on a narrow screen: this hand's log, every hand this session, the ledger and everyone's results chart. */
export function TableRecords({ hand, session, hands, vpips }: { hand: HoldemHand; session: TableSession; hands: HandRecord[]; vpips: Record<string, Vpip> }) {
  const [tab, setTab] = useState<Tab>('now');
  return (
    <div className="panel table-records">
      <div className="subtabs" role="tablist" aria-label="Table records">
        {(
          [
            ['now', 'This hand'],
            ['hands', `Hands (${hands.length})`],
            ['ledger', 'Ledger'],
            ['chart', 'Chart'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'now' && <LiveLog log={hand.log} />}
      {tab === 'hands' && <SessionHands hands={hands} />}
      {tab === 'ledger' && <Ledger session={session} vpips={vpips} />}
      {tab === 'chart' && <ResultsChart session={session} hands={hands} />}
    </div>
  );
}

function LogLines({ log }: { log: LogEntry[] | HandRecord['log'] }) {
  return (
    <>
      {log.map((l, i) => (
        <div key={i} className={`log-line ${l.kind} ${/^You\b/.test(l.text) ? 'you' : ''}`}>
          {l.text}
        </div>
      ))}
    </>
  );
}

function LiveLog({ log }: { log: LogEntry[] }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [log.length]);
  return (
    <div className="log-lines" ref={box}>
      <LogLines log={log} />
    </div>
  );
}

function SessionHands({ hands }: { hands: HandRecord[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  if (hands.length === 0) return <p className="muted">Finish a hand and it shows up here, with every bet.</p>;

  const all = () => [...hands].reverse().map((h, i) => handText(h, `Hand ${i + 1}`, nameOf)).join('\n\n');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(all());
      setCopied('Copied');
    } catch {
      setCopied('Copy was blocked. Use Download.');
    }
    setTimeout(() => setCopied(''), 2500);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([all()], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `hand-log-${new Date(hands[0].ts).toLocaleDateString('en-CA')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="records-head">
        <span className="muted small">Tap a hand to read it. Older hands are under Stats.</span>
        <span className="records-tools">
          <span className="muted small" role="status">{copied}</span>
          <button className="link-btn" onClick={copy}>Copy</button>
          <button className="link-btn" onClick={download}>Download</button>
        </span>
      </div>
      <div className="hand-list">
        {hands.map((h, i) => {
          const open = openId === h.id;
          const top = h.results?.[0];
          return (
            <div key={h.id} className={`hand-item ${open ? 'open' : ''}`}>
              <button className="hand-summary log-summary" aria-expanded={open} onClick={() => setOpenId(open ? null : h.id)}>
                <span className="muted small">#{hands.length - i}</span>
                <CardRow cards={h.hole} small />
                <span className="log-winner small">
                  {top && `${joinNames(top.winners.map((w) => seatName(h, w)))} ${top.winners.length > 1 ? 'split' : 'won'} ${top.amount}${top.hand ? ` · ${top.hand}` : ''}`}
                </span>
                <span className={`hand-net ${tone(h.net)}`}>{signed(h.net)}</span>
              </button>
              {open && (
                <div className="hand-detail">
                  <div className="hand-log-replay">
                    <LogLines log={h.log} />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function Ledger({ session, vpips }: { session: TableSession; vpips: Record<string, Vpip> }) {
  const past = useMemo(() => loadSessions().filter((s) => s.id !== session.id), [session.id]);
  const chips = (n: number) => n.toLocaleString('en-US');
  const mine = (s: TableSession) => netOf(s.rows[0]);
  const total = past.reduce((sum, s) => sum + mine(s), mine(session));
  return (
    <>
      <div className="table-scroll">
        <table className="stats-table ledger">
          <thead>
            <tr>
              <th>Player</th>
              <th>Buy-ins</th>
              <th className="in-total">Bought in</th>
              <th>Stack</th>
              <th>Net</th>
              <th className="in-bb">In BB</th>
              <th className="in-vpip">VPIP</th>
            </tr>
          </thead>
          <tbody>
            {session.rows.map((r, i) => {
              const vpip = vpips[i === 0 ? HERO : r.id];
              return (
                <tr key={r.id} className={i === 0 ? 'you' : ''}>
                  <td>
                    {i > 0 && <span className="bot-avatar">{botById(r.id).avatar}</span>} {r.name}
                  </td>
                  <td>{r.buyIns}</td>
                  <td className="in-total">{chips(r.boughtIn)}</td>
                  <td>{chips(r.stack)}</td>
                  <td className={tone(netOf(r))}>{signed(netOf(r))}</td>
                  <td className={`in-bb ${tone(netOf(r))}`}>{inBlinds(netOf(r), session.bigBlind)}</td>
                  <td className="in-vpip">
                    {vpipText(vpip)} {vpip && <span className="muted small">{vpip.played}/{vpip.hands}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        {session.hands === 0
          ? 'Updates after each hand.'
          : `After ${session.hands} ${session.hands === 1 ? 'hand' : 'hands'}. What one player wins, another loses, so the nets add up to zero.`}{' '}
        VPIP is how often a player calls or raises before the flop. Posting a blind doesn’t count.
      </p>
      {past.length > 0 && (
        <>
          <h3>Past sessions</h3>
          <div className="table-scroll">
            <table className="stats-table ledger">
              <thead>
                <tr>
                  <th>Sat down</th>
                  <th>Against</th>
                  <th>Hands</th>
                  <th>Your buy-ins</th>
                  <th>Your net</th>
                </tr>
              </thead>
              <tbody>
                {past.slice(0, 20).map((s) => (
                  <tr key={s.id}>
                    <td>{new Date(s.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</td>
                    <td title={s.rows.slice(1).map((r) => r.name).join(', ')}>{s.rows.slice(1).map((r) => botById(r.id).avatar).join(' ')}</td>
                    <td>{s.hands}</td>
                    <td>{s.rows[0].buyIns}</td>
                    <td className={tone(mine(s))}>{signed(mine(s))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small">
            All sessions, this one included: <b className={tone(total)}>{signed(total)}</b>
          </p>
        </>
      )}
    </>
  );
}
