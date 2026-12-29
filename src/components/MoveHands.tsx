import { useEffect, useRef, useState } from 'react';
import { OLD_PAGE, bringOldHands, importPack, makePack, readPack, resultText, type ImportResult } from '../lib/moveHands';
import { getActiveProfileId, listProfiles } from '../lib/profiles';

const MAX_FILE_BYTES = 30_000_000;

// Bring in hands saved under another address: the old site through a popup, or
// any address through a file. See lib/moveHands.
export function MoveHands({ hands, onAdded }: { hands: number; onAdded: () => void }) {
  const [message, setMessage] = useState('');
  const [blocked, setBlocked] = useState(false);
  const stop = useRef<() => void>(() => {});
  const file = useRef<HTMLInputElement>(null);
  const player = listProfiles().find((p) => p.id === getActiveProfileId())?.name ?? 'Player';
  // Plain http keeps its own separate hands, so bringing more in there would only strand them.
  const secure = window.isSecureContext;

  useEffect(() => () => stop.current(), []);

  const finish = (r: ImportResult) => {
    setMessage(resultText(r, player));
    if (r.ok && r.added) onAdded();
  };

  const bring = () => {
    stop.current();
    setBlocked(false);
    setMessage('Waiting for the other window…');
    stop.current = bringOldHands(player, (r) => {
      if (r === 'blocked') {
        setBlocked(true);
        setMessage('');
      } else if (r === 'closed') setMessage('The window closed before anything was copied.');
      else finish(r);
    });
  };

  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(makePack(player))], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `fold-call-jam-hands-${new Date().toLocaleDateString('en-CA')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage(`Saved ${hands} hand${hands === 1 ? '' : 's'} to ${a.download} in your downloads.`);
  };

  const load = async (f: File | undefined) => {
    if (!f) return;
    let pack = null;
    try {
      if (f.size <= MAX_FILE_BYTES) pack = readPack(JSON.parse(await f.text()));
    } catch {
      /* not JSON */
    }
    if (pack) finish(importPack(pack));
    else setMessage('That is not a Fold Call or Jam hands file.');
  };

  return (
    <details className="more move-hands" open={!secure}>
      <summary>{secure ? 'Played before the move to foldcalljam.com? Bring your old hands over' : 'Your hands are at another address'}</summary>
      <p className="muted small">
        {secure
          ? 'They are still in this browser, under the old address. This copies them here and leaves the old ones where they are. A file works for backups and other browsers.'
          : 'You are on the http version of this site. Hands played here do not show on https://foldcalljam.com. Save them to a file, then load the file there.'}
      </p>
      <div className="btn-row">
        {secure && (
          <button className="primary" onClick={bring}>
            Bring over my old hands
          </button>
        )}
        {hands > 0 && <button onClick={save}>Save hands to a file</button>}
        <button onClick={() => file.current?.click()}>Load hands from a file</button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            void load(e.target.files?.[0]);
            e.target.value = ''; // so the same file can be picked again
          }}
        />
      </div>
      <p className="small" role="status">
        {message}
        {blocked && (
          <>
            Your browser blocked the new window. Allow pop-ups for this site and try again, or{' '}
            <a href={OLD_PAGE} target="_blank" rel="noreferrer">
              open the old address
            </a>
            , save your hands to a file there and load it here.
          </>
        )}
      </p>
    </details>
  );
}
