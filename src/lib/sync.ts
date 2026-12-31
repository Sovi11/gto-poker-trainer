import { listKeys, loadJSON, saveJSON, setWriteListener } from './storage';
import { getSupabase } from './supabase';
import { TABLE_KEY } from './savedTable';
import { HANDS_DELETED_KEY, HANDS_KEY } from './handHistory';
import { HANDS_SEEN_KEY, pullHands, pushHands } from './handSync';
import { SESSIONS_KEY, mergeSessions, type TableSession } from './ledger';
import { DEFAULT_NAME, updateProfile } from './profiles';
import type { DailyStreak } from '../drills/daily';

// Cloud sync: mirrors the active profile's localStorage keyspace into one
// Supabase row, last-write-wins per key.
//
// localStorage stays the source of truth — the app never reads from the
// network on the hot path. Sync is a mirror that pushes after local writes and
// merges the remote copy in once, at start-up. If Supabase is down or the
// device is offline nothing blocks: writes queue behind a dirty flag and the
// next write (or regaining focus) retries.

export interface Stamped {
  v: unknown;
  t: number;
}
export type Envelope = Record<string, Stamped>;

/** Timestamp bookkeeping lives under this scoped key and never syncs. */
const TS_KEY = '__sync_ts';
/** Keys that stay on this device. The table in play changes with every action, and two devices must not swap it mid-hand. */
const LOCAL_ONLY = new Set([TS_KEY, TABLE_KEY, HANDS_KEY, HANDS_DELETED_KEY, HANDS_SEEN_KEY]);
/** Not in the blob, but a change to them still has to reach the cloud: hands sync row by row (lib/handSync). */
const HAND_KEYS = new Set([HANDS_KEY, HANDS_DELETED_KEY]);
const PUSH_DEBOUNCE_MS = 2000;

export interface MergeResult {
  merged: Envelope;
  /** Keys where the remote copy won and must be written locally. */
  remoteWon: string[];
  /** True when anything local is newer or missing remotely — a push is due. */
  pushNeeded: boolean;
}

/** Progress that adds up when a player joins an account that has some too, so neither side's is lost. */
const JOIN: Record<string, (local: never, remote: never) => unknown> = {
  'study.played': (l: string[], r: string[]) => [...new Set([...l, ...r])],
  'daily.streak': (l: DailyStreak, r: DailyStreak) => {
    const [last, other] = l.lastSolvedDay > r.lastSolvedDay ? [l, r] : [r, l];
    return other.best > last.best ? { ...last, best: other.best } : last;
  },
};

/**
 * Last-write-wins per key. Time 0 means saved before this player ever synced, so
 * it never beats what the account has: it adds to it (JOIN) or gives way. Pure so
 * it can be tested to death.
 */
export function mergeStates(local: Envelope, remote: Envelope): MergeResult {
  const merged: Envelope = {};
  const remoteWon: string[] = [];
  let pushNeeded = false;
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  for (const k of keys) {
    if (LOCAL_ONLY.has(k)) continue;
    const l = local[k];
    const r = remote[k];
    if (k === SESSIONS_KEY && l && r) {
      // Sessions from two devices add up; neither list replaces the other.
      const v = mergeSessions(l.v as TableSession[], r.v as TableSession[]);
      merged[k] = { v, t: Math.max(l.t, r.t) };
      if (JSON.stringify(v) !== JSON.stringify(l.v)) remoteWon.push(k);
      if (v.length !== (r.v as TableSession[]).length || l.t > r.t) pushNeeded = true;
      continue;
    }
    if (l && r && l.t === 0 && JOIN[k]) {
      const v = JOIN[k](l.v as never, r.v as never);
      const grew = JSON.stringify(v) !== JSON.stringify(r.v);
      merged[k] = { v, t: grew ? 0 : r.t }; // 0: startSync gives it the time of the join
      if (JSON.stringify(v) !== JSON.stringify(l.v)) remoteWon.push(k);
      if (grew) pushNeeded = true;
      continue;
    }
    if (l && (!r || l.t > r.t || (l.t === r.t && l.t > 0))) {
      merged[k] = l;
      if (!r || l.t > r.t) pushNeeded = true;
    } else if (r) {
      merged[k] = r;
      remoteWon.push(k);
    }
  }
  return { merged, remoteWon, pushNeeded };
}

// ---------------------------------------------------------------------------
// Local envelope <-> storage
// ---------------------------------------------------------------------------

function scopePrefix(profileId: string): string {
  return `p/${profileId}/`;
}

function loadTs(profileId: string): Record<string, number> {
  return loadJSON<Record<string, number>>(scopePrefix(profileId) + TS_KEY, {});
}

/** Snapshot the profile's entire scoped keyspace as a stamped envelope. */
export function buildEnvelope(profileId: string): Envelope {
  const prefix = scopePrefix(profileId);
  const ts = loadTs(profileId);
  const out: Envelope = {};
  for (const full of listKeys(prefix)) {
    const short = full.slice(prefix.length);
    if (LOCAL_ONLY.has(short)) continue;
    out[short] = { v: loadJSON<unknown>(full, null), t: ts[short] ?? 0 };
  }
  return out;
}

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

export type SyncStatus = 'disabled' | 'signedOut' | 'syncing' | 'synced' | 'offline';

let status: SyncStatus = 'signedOut';
const statusListeners = new Set<(s: SyncStatus) => void>();

function setStatus(s: SyncStatus): void {
  status = s;
  statusListeners.forEach((fn) => fn(s));
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function onSyncStatus(fn: (s: SyncStatus) => void): () => void {
  statusListeners.add(fn);
  return () => {
    statusListeners.delete(fn);
  };
}

let active: {
  uid: string;
  profileId: string;
  profileMeta: { name: string; avatar: string };
} | null = null;
let pushTimer: number | null = null;
let dirty = false;
let applyingRemote = false;

/** Write without hearing about it ourselves. */
function writeQuietly(key: string, value: unknown): void {
  const was = applyingRemote;
  applyingRemote = true;
  saveJSON(key, value);
  applyingRemote = was;
}

async function pushNow(): Promise<void> {
  if (!active) return;
  const { uid, profileId, profileMeta } = active;
  dirty = false;
  try {
    setStatus('syncing');
    const supabase = await getSupabase();
    const { error } = await supabase.from('player_state').upsert({
      user_id: uid,
      profile: profileMeta,
      data: buildEnvelope(profileId),
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
    await pushHands(supabase, uid, profileId, writeQuietly);
    setStatus(dirty ? 'syncing' : 'synced');
    if (dirty) schedulePush(); // writes landed while we were in flight
  } catch {
    dirty = true; // keep the flag so the next write retries
    setStatus('offline');
  }
}

function schedulePush(): void {
  if (pushTimer !== null) window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    void pushNow();
  }, PUSH_DEBOUNCE_MS);
}

function handleWrite(key: string): void {
  if (!active || applyingRemote) return;
  const prefix = scopePrefix(active.profileId);
  if (!key.startsWith(prefix)) return; // bare keys (theme, profile list) stay local
  const short = key.slice(prefix.length);
  if (HAND_KEYS.has(short)) {
    dirty = true;
    schedulePush();
  }
  if (LOCAL_ONLY.has(short)) return;
  const ts = loadTs(active.profileId);
  ts[short] = Date.now();
  applyingRemote = true; // the ts write itself must not re-enter
  saveJSON(prefix + TS_KEY, ts);
  applyingRemote = false;
  dirty = true;
  schedulePush();
}

/**
 * Start syncing one profile for one signed-in user. Pulls the remote row,
 * merges it in, pushes anything local that is newer, then mirrors every
 * subsequent write. Returns true when the merge changed local data (the
 * caller should remount so React re-reads storage).
 */
export async function startSync(
  uid: string,
  profileId: string,
  profileMeta: { name: string; avatar: string },
): Promise<boolean> {
  stopSync();
  const mine = { uid, profileId, profileMeta };
  active = mine;
  setWriteListener(handleWrite);
  let changed = false;
  try {
    setStatus('syncing');
    const supabase = await getSupabase();
    const { data: row, error } = await supabase
      .from('player_state')
      .select('data,profile')
      .eq('user_id', uid)
      .maybeSingle();
    if (error) throw error;
    const remote = (row?.data ?? {}) as Envelope;
    // A name picked on one device reaches the others that still say "Player".
    const saved = row?.profile as { name: string; avatar: string } | undefined;
    const savedName = saved?.name && saved.name !== DEFAULT_NAME;
    const ownName = profileMeta.name !== DEFAULT_NAME;
    if (saved && savedName && !ownName) {
      mine.profileMeta = { name: saved.name, avatar: saved.avatar };
      updateProfile(profileId, mine.profileMeta);
      changed = true;
    }
    const local = buildEnvelope(profileId);
    const { merged, remoteWon, pushNeeded } = mergeStates(local, remote);
    const prefix = scopePrefix(profileId);
    for (const k of remoteWon) writeQuietly(prefix + k, merged[k].v);
    if (remoteWon.length > 0) changed = true;
    // From here on every value has a real time, including those saved before the first sync.
    const now = Date.now();
    writeQuietly(prefix + TS_KEY, Object.fromEntries(Object.entries(merged).map(([k, s]) => [k, s.t || now])));
    if (await pullHands(supabase, uid, profileId, writeQuietly)) changed = true;
    if (pushNeeded || !row || (ownName && !savedName)) {
      await pushNow();
    } else {
      await pushHands(supabase, uid, profileId, writeQuietly);
      setStatus('synced');
    }
  } catch {
    dirty = true; // try again on the next write or when the tab regains focus
    setStatus('offline');
  }
  return changed;
}

export function stopSync(): void {
  if (pushTimer !== null) window.clearTimeout(pushTimer);
  pushTimer = null;
  active = null;
  dirty = false;
  setWriteListener(null);
  setStatus('signedOut');
}

/** Retry hook: call when the tab regains focus or the browser comes online. */
export function nudgeSync(): void {
  if (active && (dirty || status === 'offline')) schedulePush();
}

/** The name and avatar saved with an account, or null for a new account. Throws when the cloud can't be reached. */
export async function fetchRemoteProfile(
  uid: string,
): Promise<{ name: string; avatar: string } | null> {
  const supabase = await getSupabase();
  const { data: row, error } = await supabase
    .from('player_state')
    .select('profile')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw error;
  const p = row?.profile as { name?: string; avatar?: string } | null;
  if (!p || typeof p.name !== 'string') return null;
  return { name: p.name, avatar: typeof p.avatar === 'string' ? p.avatar : '♠' };
}

// ---------------------------------------------------------------------------
// Account <-> profile link (bare key, browser-wide)
// ---------------------------------------------------------------------------

export interface CloudLink {
  uid: string;
  profileId: string;
}

const LINK_KEY = 'cloudLink';

export function getCloudLink(): CloudLink | null {
  return loadJSON<CloudLink | null>(LINK_KEY, null);
}

export function setCloudLink(link: CloudLink | null): void {
  saveJSON(LINK_KEY, link);
}
