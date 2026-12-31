import type { SupabaseClient } from '@supabase/supabase-js';
import { HANDS_DELETED_KEY, HANDS_KEY, MAX_HANDS, trimHands, type HandRecord } from './handHistory';
import { loadJSON, saveJSON, scopedKey } from './storage';

// Hands sync one row each (table `hands`), not as part of the player_state
// blob: hands played on two devices add up instead of overwriting each other,
// and the cloud keeps the ones this device has trimmed to save space.

/** What we last agreed with the server about, per hand: [revision, hash of the hand]. Never synced itself. */
export const HANDS_SEEN_KEY = '__hands_seen';
interface Seen {
  uid: string;
  m: Record<string, [number, number]>;
}
export interface RemoteHand {
  id: string;
  rev: number;
}

/** 53-bit string hash (cyrb53): enough to notice that a hand was edited. */
export function hashHand(h: HandRecord): number {
  const s = JSON.stringify(h);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

/** Hands put back here on purpose: stop deleting them in the cloud, and send them again. */
export function restoreHands(ids: string[]): void {
  const back = new Set(ids);
  const deleted = loadJSON<string[]>(scopedKey(HANDS_DELETED_KEY), []);
  if (deleted.some((id) => back.has(id))) saveJSON(scopedKey(HANDS_DELETED_KEY), deleted.filter((id) => !back.has(id)));
  const seen = loadJSON<Seen | null>(scopedKey(HANDS_SEEN_KEY), null);
  if (seen) saveJSON(scopedKey(HANDS_SEEN_KEY), { ...seen, m: Object.fromEntries(Object.entries(seen.m).filter(([id]) => !back.has(id))) } satisfies Seen);
}

/** Hands to upload: never sent, or edited here since they were. */
export function handsToPush(local: HandRecord[], seen: Seen['m']): HandRecord[] {
  return local.filter((h) => !seen[h.id] || seen[h.id][1] !== hashHand(h));
}

/** Ids to download: not on this device, or changed elsewhere and not edited here. */
export function handsToPull(local: HandRecord[], seen: Seen['m'], remote: RemoteHand[], deleted: string[]): string[] {
  const mine = new Map(local.map((h) => [h.id, h]));
  const gone = new Set(deleted);
  return remote
    .filter((r) => {
      if (gone.has(r.id)) return false;
      const h = mine.get(r.id);
      if (!h) return true;
      const s = seen[r.id];
      return !s || (s[0] !== r.rev && s[1] === hashHand(h));
    })
    .map((r) => r.id);
}

/** Both sets of hands, newest first; a downloaded copy replaces the local one. */
export function mergeHands(local: HandRecord[], pulled: HandRecord[]): HandRecord[] {
  const byId = new Map(local.map((h) => [h.id, h]));
  for (const h of pulled) byId.set(h.id, h);
  return trimHands([...byId.values()].sort((a, b) => b.ts - a.ts));
}

const LIST_LIMIT = MAX_HANDS;
const CHUNK = 100;
const chunks = <T>(xs: T[]): T[][] => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));

/** Upload some hands. Gives back the revision they were saved as. Throws when the server does. */
async function send(db: SupabaseClient, uid: string, hands: HandRecord[]): Promise<number> {
  const rev = Date.now();
  const { error } = await db.from('hands').upsert(hands.map((h) => ({ user_id: uid, id: h.id, ts: h.ts, rev, data: h })), { onConflict: 'user_id,id' });
  if (error) throw error;
  return rev;
}

type Write = (key: string, value: unknown) => void;
const keyOf = (profileId: string, key: string) => `p/${profileId}/${key}`;
const localHands = (profileId: string) => loadJSON<HandRecord[]>(keyOf(profileId, HANDS_KEY), []);

function loadSeen(profileId: string, uid: string): Seen['m'] {
  const s = loadJSON<Seen | null>(keyOf(profileId, HANDS_SEEN_KEY), null);
  return s && s.uid === uid ? s.m : {}; // another account knows nothing about these hands
}

function saveSeen(profileId: string, uid: string, m: Seen['m'], write: Write): void {
  const here = new Set(localHands(profileId).map((h) => h.id));
  write(keyOf(profileId, HANDS_SEEN_KEY), { uid, m: Object.fromEntries(Object.entries(m).filter(([id]) => here.has(id))) } satisfies Seen);
}

/** Send deletions, then new and edited hands. Throws when the server does. */
export async function pushHands(db: SupabaseClient, uid: string, profileId: string, write: Write): Promise<void> {
  const deleted = loadJSON<string[]>(keyOf(profileId, HANDS_DELETED_KEY), []);
  for (const ids of chunks(deleted)) {
    const { error } = await db.from('hands').delete().eq('user_id', uid).in('id', ids);
    if (error) throw error;
  }
  if (deleted.length) {
    const done = new Set(deleted);
    write(keyOf(profileId, HANDS_DELETED_KEY), loadJSON<string[]>(keyOf(profileId, HANDS_DELETED_KEY), []).filter((id) => !done.has(id)));
  }
  for (const batch of chunks(handsToPush(localHands(profileId), loadSeen(profileId, uid)))) {
    const rev = await send(db, uid, batch);
    // Marked with the hash of what was sent, so an edit made meanwhile still counts as unsent.
    const seen = loadSeen(profileId, uid);
    for (const h of batch) seen[h.id] = [rev, hashHand(h)];
    saveSeen(profileId, uid, seen, write);
  }
}

/** Fetch hands this device is missing. True when anything local changed. */
export async function pullHands(db: SupabaseClient, uid: string, profileId: string, write: Write): Promise<boolean> {
  const list = () => db.from('hands').select('id,rev').eq('user_id', uid).order('ts', { ascending: false }).limit(LIST_LIMIT);
  const [newest, starred] = await Promise.all([list(), db.from('hands').select('id,rev').eq('user_id', uid).eq('starred', true).order('ts', { ascending: false }).limit(LIST_LIMIT)]);
  if (newest.error) throw newest.error;
  if (starred.error) throw starred.error;
  const remote = [...new Map([...newest.data, ...starred.data].map((r) => [r.id as string, { id: r.id as string, rev: Number(r.rev) }])).values()];
  const ids = handsToPull(localHands(profileId), loadSeen(profileId, uid), remote, loadJSON<string[]>(keyOf(profileId, HANDS_DELETED_KEY), []));
  const got: { rev: number; data: HandRecord }[] = [];
  for (const batch of chunks(ids)) {
    const { data, error } = await db.from('hands').select('rev,data').eq('user_id', uid).in('id', batch);
    if (error) throw error;
    for (const r of data) got.push({ rev: Number(r.rev), data: r.data as HandRecord });
  }
  if (!got.length) return false;
  const all = mergeHands(localHands(profileId), got.map((g) => g.data));
  // A full device drops its oldest hands to make room. Any the account does not have yet go there first.
  const kept = new Set(all.map((h) => h.id));
  for (const batch of chunks(handsToPush(localHands(profileId), loadSeen(profileId, uid)).filter((h) => !kept.has(h.id)))) await send(db, uid, batch);
  write(keyOf(profileId, HANDS_KEY), all);
  const seen = loadSeen(profileId, uid);
  for (const g of got) seen[g.data.id] = [g.rev, hashHand(g.data)];
  saveSeen(profileId, uid, seen, write);
  return true;
}
