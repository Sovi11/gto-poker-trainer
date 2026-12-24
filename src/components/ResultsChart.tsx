import { useEffect, useMemo, useRef, useState } from 'react';
import { BOTS, botById } from '../bots/personalities';
import { buildCurves, HERO, niceTicks } from '../lib/curves';
import { HandRecord, loadHands } from '../lib/handHistory';
import { signed } from '../lib/handText';
import { netOf, TableSession } from '../lib/ledger';

const H = 250;
const PAD = { top: 12, right: 14, bottom: 26, left: 52 };

// A player keeps one color everywhere: you are the first, then the bots in
// roster order, and ALLIN (which only plays alone) takes the last.
const colorOf = (id: string) => {
  const i = id === HERO ? 0 : BOTS.findIndex((b) => b.id === id) + 1;
  return `var(--line-${id === HERO || i > 0 ? i + 1 : 8})`;
};
const nameOf = (id: string) => (id === HERO ? 'You' : botById(id).name);
const tone = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted');

/** Everyone's running winnings, hand by hand. */
export function ResultsChart({ session, hands }: { session: TableSession; hands: HandRecord[] }) {
  const [all, setAll] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [at, setAt] = useState<number | null>(null);
  const [width, setWidth] = useState(640);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setWidth(Math.max(260, el.clientWidth));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const curves = useMemo(() => {
    if (all) return buildCurves(loadHands());
    const nets = Object.fromEntries(session.rows.map((r) => [r.id, netOf(r)]));
    return buildCurves(hands, { nets, hands: session.hands });
  }, [all, session, hands]);
  const { ids, from, lines } = curves;
  const count = lines[HERO].length;
  const last = count - 1;
  const shown = ids.filter((id) => !hidden.includes(id));

  const values = shown.flatMap((id) => lines[id]);
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const room = (hi - lo || 20) * 0.06;
  const [y0, y1] = [lo - room, hi + room];
  const x = (i: number) => PAD.left + (i / Math.max(1, last)) * (width - PAD.left - PAD.right);
  const y = (v: number) => H - PAD.bottom - ((v - y0) / (y1 - y0)) * (H - PAD.top - PAD.bottom);
  const xTicks = niceTicks(from, from + last, width < 480 ? 4 : 8);

  const point = at === null ? null : Math.min(at, last);
  const track = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    const t = (clientX - r.left - PAD.left) / (width - PAD.left - PAD.right);
    setAt(Math.max(0, Math.min(last, Math.round(t * last))));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(last, (point ?? last) + step)));
  };
  const toggle = (id: string) => setHidden(hidden.includes(id) ? hidden.filter((h) => h !== id) : shown.length > 1 ? [...hidden, id] : hidden);

  return (
    <div className="results-chart">
      <div className="records-head">
        <span className="muted small">Chips won or lost since {all ? 'your first saved hand' : 'you sat down'}. Tap a name to hide a line.</span>
        <span className="records-tools">
          <button className="link-btn" aria-pressed={!all} onClick={() => setAll(false)}>This session</button>
          <button className="link-btn" aria-pressed={all} onClick={() => setAll(true)}>All saved hands</button>
        </span>
      </div>
      <div className="chart-box" ref={box}>
        {last < 1 ? (
          <p className="muted">Finish a hand and everyone's line starts here.</p>
        ) : (
          <>
            <svg
              width={width}
              height={H}
              role="img"
              tabIndex={0}
              aria-label={`Running results after ${from + last} hands: ${ids.map((id) => `${nameOf(id)} ${signed(lines[id][last])}`).join(', ')}`}
              onPointerMove={(e) => track(e.clientX)}
              onPointerDown={(e) => track(e.clientX)}
              onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)}
              onKeyDown={onKey}
              onBlur={() => setAt(null)}
            >
              {niceTicks(y0, y1, 5).map((v) => (
                <g key={v}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className={v === 0 ? 'chart-zero' : 'chart-grid'} />
                  <text x={PAD.left - 8} y={y(v)} dy="0.32em" textAnchor="end">{v.toLocaleString('en-US')}</text>
                </g>
              ))}
              {xTicks.map((v) => (
                <text key={v} x={x(v - from)} y={H - 8} textAnchor="middle">{v}</text>
              ))}
              {point !== null && <line x1={x(point)} x2={x(point)} y1={PAD.top} y2={H - PAD.bottom} className="chart-cross" />}
              {[...shown].reverse().map((id) => (
                <g key={id} style={{ color: colorOf(id) }}>
                  <path className={`chart-line ${id === HERO ? 'you' : ''}`} d={lines[id].map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')} />
                  <circle className="chart-dot" r={4.5} cx={x(point ?? last)} cy={y(lines[id][point ?? last])} />
                </g>
              ))}
            </svg>
            {point !== null && (
              <div className="chart-tip" style={point > last / 2 ? { right: width - x(point) + 12 } : { left: x(point) + 12 }}>
                <div className="muted small">{from + point === 0 ? 'Before the first hand' : `After hand ${from + point}`}</div>
                {[...shown].sort((a, b) => lines[b][point] - lines[a][point]).map((id) => (
                  <div key={id} className="tip-row">
                    <i style={{ background: colorOf(id) }} />
                    <b>{signed(lines[id][point])}</b>
                    <span className="muted">{nameOf(id)}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {last >= 1 && (
        <div className="chart-legend">
          {ids.map((id) => (
            <button key={id} aria-pressed={!hidden.includes(id)} onClick={() => toggle(id)} title={hidden.includes(id) ? 'Show this line' : 'Hide this line'}>
              <i style={{ background: colorOf(id) }} />
              {id !== HERO && <span className="bot-avatar">{botById(id).avatar}</span>}
              {nameOf(id)} <b className={tone(lines[id][last])}>{signed(lines[id][last])}</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
