import { useEffect, useRef, useState } from 'react';
import { loadJSON, saveJSON, purgeProfile, scopedKey, setActiveProfileKey } from './storage';

// Local profiles — not authentication.
//
// Everything in this app lives in the browser, so there is no server to log in
// to and nothing a password could actually protect: anyone with the machine can
// read localStorage directly. What people genuinely want here is separate
// progress per person and a way to switch, which is exactly what this gives.

export interface Profile {
  id: string;
  name: string;
  avatar: string;
  createdAt: number;
  /** Made for a first visit, so nobody has to fill in a form. Naming it or signing in makes it a real player. */
  guest?: true;
  /** The account this player belongs to, once signed in (see lib/account). */
  account?: string;
}

export const AVATARS = ['♠', '♥', '♦', '♣', '🂡', '🎩', '🦈', '🪨', '🔥', '🐟', '🤖', '🚉'];

/** What a player is called until they pick a name. */
export const DEFAULT_NAME = 'Player';

const PROFILES_KEY = 'profiles';
const ACTIVE_KEY = 'activeProfile';

export function listProfiles(): Profile[] {
  return loadJSON<Profile[]>(PROFILES_KEY, []);
}

export function getActiveProfileId(): string | null {
  return loadJSON<string | null>(ACTIVE_KEY, null);
}

function persist(list: Profile[]): void {
  saveJSON(PROFILES_KEY, list);
}

export function createProfile(name: string, avatar: string, guest = false): Profile {
  const clean = name.trim().slice(0, 24) || DEFAULT_NAME;
  const profile: Profile = {
    id: `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: clean,
    avatar,
    createdAt: Date.now(),
    ...(guest && { guest }),
  };
  persist([...listProfiles(), profile]);
  return profile;
}

/** Change a player's name, avatar or account. Either way they are no longer a guest. */
export function updateProfile(id: string, change: Partial<Pick<Profile, 'name' | 'avatar' | 'account'>>): void {
  persist(
    listProfiles().map(({ guest, ...p }) => {
      if (p.id !== id) return guest ? { ...p, guest } : p;
      return { ...p, ...change, name: change.name?.trim().slice(0, 24) || p.name };
    }),
  );
}

export function deleteProfile(id: string): void {
  persist(listProfiles().filter((p) => p.id !== id));
  purgeProfile(id); // drop every stat and saved hand this profile owned
  if (getActiveProfileId() === id) saveJSON(ACTIVE_KEY, null);
}

export function activateProfile(id: string | null): void {
  saveJSON(ACTIVE_KEY, id);
  setActiveProfileKey(id);
}

/** Point storage at the stored active profile. Call once before first render. */
export function initProfileScope(): string | null {
  const id = getActiveProfileId();
  const stillExists = id !== null && listProfiles().some((p) => p.id === id);
  const resolved = stillExists ? id : null;
  setActiveProfileKey(resolved);
  return resolved;
}

/**
 * Who is playing when the site opens: the last player, else the only one saved
 * here, else a new guest. Null means there are several and somebody has to say.
 */
export function startingProfile(): string | null {
  const last = initProfileScope();
  if (last) return last;
  const saved = listProfiles();
  if (saved.length > 1) return null;
  const { id } = saved[0] ?? createProfile('', AVATARS[0], true);
  activateProfile(id);
  return id;
}

// ---------------------------------------------------------------------------
// Profile-scoped persistent state
// ---------------------------------------------------------------------------

/**
 * Like usePersistentState, but the key is namespaced to the active profile and
 * nothing is written until the value changes: a default saved just by opening a
 * page would look like progress to the cloud sync.
 */
export function useProfileState<T>(key: string, initial: T) {
  const full = scopedKey(key);
  const [value, setValue] = useState<T>(() => loadJSON(full, initial));
  const saved = useRef(value);

  useEffect(() => {
    if (value === saved.current) return;
    saved.current = value;
    saveJSON(full, value);
  }, [full, value]);

  return [value, setValue] as const;
}

/** One-shot read of profile-scoped data, for code outside React. */
export function readProfile<T>(key: string, fallback: T): T {
  return loadJSON(scopedKey(key), fallback);
}

export function writeProfile(key: string, value: unknown): void {
  saveJSON(scopedKey(key), value);
}
