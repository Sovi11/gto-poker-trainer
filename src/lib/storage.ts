// Versioned localStorage helpers. All persistence goes through this module so
// keys stay namespaced and a missing/corrupt value can never crash the app —
// every failure mode degrades to the caller's fallback.

const PREFIX = 'gto-trainer:v1:';

function backend(): Storage | null {
  try {
    // localStorage can be undefined (SSR/tests) or throw (some private modes).
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* fall through */
  }
  return null;
}

export function loadJSON<T>(key: string, fallback: T): T {
  const s = backend();
  if (!s) return fallback;
  try {
    const raw = s.getItem(PREFIX + key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback; // corrupt JSON → fresh start, never a crash
  }
}

/** Save a value. False when the browser refused it: storage is full, or this is a private window. */
export function trySaveJSON(key: string, value: unknown): boolean {
  const s = backend();
  if (!s) return false;
  let saved = true;
  try {
    s.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    saved = false; // the old value is still there
  }
  writeListener?.(key, value);
  return saved;
}

/** Best-effort save, for values the app can live without. */
export function saveJSON(key: string, value: unknown): void {
  trySaveJSON(key, value);
}

/** Whether this many more characters would still fit. */
export function hasRoom(chars: number): boolean {
  const s = backend();
  if (!s) return false;
  try {
    s.setItem(`${PREFIX}__room`, 'x'.repeat(chars));
    return true;
  } catch {
    return false;
  } finally {
    removeKey('__room');
  }
}

// The cloud sync engine registers here to hear about every write. Kept as a
// single listener on purpose: storage stays dumb, sync owns the policy.
type WriteListener = (key: string, value: unknown) => void;
let writeListener: WriteListener | null = null;

export function setWriteListener(fn: WriteListener | null): void {
  writeListener = fn;
}

/** Every stored key (PREFIX stripped) that starts with `prefix`. */
export function listKeys(prefix: string): string[] {
  const s = backend();
  if (!s) return [];
  const out: string[] = [];
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.startsWith(PREFIX + prefix)) out.push(k.slice(PREFIX.length));
    }
  } catch {
    /* best effort */
  }
  return out;
}

export function removeKey(key: string): void {
  const s = backend();
  if (!s) return;
  try {
    s.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Profile scoping
// ---------------------------------------------------------------------------
// Everything a player accumulates (progress, streaks, hand history) is stored
// under the active profile so several people can share one browser without
// stepping on each other. Profile-independent settings (theme, the profile
// list itself) keep using the bare keys.

let activeProfile: string | null = null;

export function setActiveProfileKey(id: string | null): void {
  activeProfile = id;
}

export function scopedKey(key: string): string {
  return activeProfile ? `p/${activeProfile}/${key}` : key;
}

/** Delete every stored value belonging to one profile. */
export function purgeProfile(id: string): void {
  const s = backend();
  if (!s) return;
  const prefix = `${PREFIX}p/${id}/`;
  const doomed: string[] = [];
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.startsWith(prefix)) doomed.push(k);
    }
    for (const k of doomed) s.removeItem(k);
  } catch {
    /* best effort */
  }
}
