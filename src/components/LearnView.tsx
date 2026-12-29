import { useMemo, useState } from 'react';
import { CURRICULUM, Lesson, allLessons } from '../data/lessons';
import { usePersistentState } from '../lib/usePersistentState';
import { SpotPlayer } from './SpotPlayer';

export const DONE_KEY = 'learn.done';

/** The first lesson you have not finished, or null at the end of the course. */
export const nextLesson = (done: string[]): Lesson | null => allLessons().find((l) => !done.includes(l.id)) ?? null;

export function LearnView() {
  const ordered = useMemo(() => allLessons(), []);
  // Persisted as an array (JSON-friendly); exposed as a Set for lookups.
  const [doneIds, setDoneIds] = usePersistentState<string[]>(DONE_KEY, []);
  const [activeId, setActiveId] = useState<string>(() => (nextLesson(doneIds) ?? ordered[0]).id);
  const done = useMemo(() => new Set(doneIds), [doneIds]);
  const [listOpen, setListOpen] = useState(false); // on a phone the list is behind a button

  const idx = Math.max(0, ordered.findIndex((l) => l.id === activeId));
  const active: Lesson = ordered[idx];
  const prev = idx > 0 ? ordered[idx - 1] : null;
  const next = idx < ordered.length - 1 ? ordered[idx + 1] : null;

  const markDone = (id: string) => {
    setDoneIds((p) => (p.includes(id) ? p : [...p, id]));
  };

  const toggleDone = (id: string) => {
    setDoneIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };

  const goTo = (id: string) => {
    setActiveId(id);
    setListOpen(false);
    // Jumping between lessons should read like a new page.
    window.scrollTo({ top: 0 });
  };

  const total = ordered.length;
  const progress = Math.round((done.size / total) * 100);

  return (
    <div className="view">
      <div className="learn-layout">
        <aside className={`learn-nav ${listOpen ? 'open' : ''}`}>
          <div className="progress-wrap">
            <div className="progress-bar" style={{ width: `${progress}%` }} />
          </div>
          <p className="muted small">
            {done.size} of {total} lessons done
          </p>
          <button className="learn-list-btn" aria-expanded={listOpen} onClick={() => setListOpen((o) => !o)}>
            {listOpen ? 'Hide the lessons' : 'All lessons'}
          </button>
          {CURRICULUM.map((m) => {
            const moduleDone = m.lessons.filter((l) => done.has(l.id)).length;
            return (
              <div key={m.id} className="module">
                <h4>
                  {m.title}
                  <span className="module-count">
                    {moduleDone}/{m.lessons.length}
                  </span>
                </h4>
                {m.lessons.map((l) => (
                  <button
                    key={l.id}
                    className={`lesson-link ${active.id === l.id ? 'active' : ''}`}
                    onClick={() => goTo(l.id)}
                  >
                    <span className={`check ${done.has(l.id) ? 'on' : ''}`}>{done.has(l.id) ? '✓' : '○'}</span>
                    {l.title}
                    <span className="mins">{l.minutes}m</span>
                  </button>
                ))}
              </div>
            );
          })}
        </aside>
        <article className="lesson-body panel" key={active.id}>
          <div className="lesson-meta muted small">
            Lesson {idx + 1} of {total} · {active.minutes} min read
          </div>
          <h2>{active.title}</h2>
          <div className="lesson-text">
            {active.body.split('\n\n').map((para, i) => (
              <p key={i}>{para.split(/\*([^*]+)\*/).map((s, k) => (k % 2 ? <em key={k}>{s}</em> : s))}</p>
            ))}
          </div>
          <div className="takeaways">
            <h4>Key takeaways</h4>
            <ul>
              {active.takeaways.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
          {active.spot && (
            <SpotPlayer key={active.id} spot={active.spot} onAnswered={() => markDone(active.id)} />
          )}
          <div className="lesson-nav">
            {prev ? (
              <button className="lesson-nav-btn" onClick={() => goTo(prev.id)}>
                ← {prev.title}
              </button>
            ) : (
              <span />
            )}
            <button className="link-btn" onClick={() => toggleDone(active.id)}>
              {done.has(active.id) ? 'Done (undo)' : 'Mark as done'}
            </button>
            {next ? (
              <button className="lesson-nav-btn primary" onClick={() => goTo(next.id)}>
                Next: {next.title} →
              </button>
            ) : (
              <span className="muted">That’s the whole course — go print.</span>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}
