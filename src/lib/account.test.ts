import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimAccount, linkAccount } from './account';
import { activateProfile, createProfile, getActiveProfileId, listProfiles, startingProfile, updateProfile } from './profiles';
import { getCloudLink, setCloudLink } from './sync';
import { setActiveProfileKey } from './storage';

beforeEach(() => {
  const map = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
});
afterEach(() => {
  setActiveProfileKey(null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

const names = () => listProfiles().map((p) => p.name);
const asPravar = async () => ({ name: 'Pravar', avatar: '🦈' });
const asNew = async () => null;

describe('startingProfile', () => {
  it('starts a first visit as a guest, once', () => {
    const id = startingProfile();
    expect(id).toBe(startingProfile());
    expect(listProfiles()).toMatchObject([{ id, name: 'Player', guest: true }]);
    expect(getActiveProfileId()).toBe(id);
  });

  it('uses the only player there is, and asks when there are several', () => {
    const a = createProfile('A', '♠');
    expect(startingProfile()).toBe(a.id);
    const b = createProfile('B', '♥');
    expect(startingProfile()).toBe(a.id); // still the last one playing
    activateProfile(b.id);
    expect(startingProfile()).toBe(b.id);
    activateProfile(null);
    expect(startingProfile()).toBeNull();
  });

  it('a guest who picks a name is a guest no more', () => {
    const id = startingProfile()!;
    updateProfile(id, { name: '  Sam ' });
    expect(listProfiles()[0]).toEqual({ id, name: 'Sam', avatar: '♠', createdAt: expect.any(Number) });
    updateProfile(id, { name: '   ' });
    expect(names()).toEqual(['Sam']);
  });
});

describe('linkAccount', () => {
  it('a guest signing in to an account that exists becomes that player', async () => {
    const id = startingProfile()!;
    expect(await linkAccount('u1', id, asPravar)).toEqual({ profileId: id, fresh: true });
    expect(listProfiles()).toMatchObject([{ id, name: 'Pravar', avatar: '🦈', account: 'u1' }]);
    expect(listProfiles()[0].guest).toBeUndefined();
    expect(getCloudLink()).toEqual({ uid: 'u1', profileId: id });
  });

  it('a player with another name is left alone', async () => {
    const sam = createProfile('Sam', '♥');
    const link = await linkAccount('u1', sam.id, asPravar);
    expect(link!.profileId).not.toBe(sam.id);
    expect(names()).toEqual(['Sam', 'Pravar']);
    expect(listProfiles()[0].account).toBeUndefined();
  });

  it('the same name on this device is the same player', async () => {
    const p = createProfile('Pravar', '♠');
    expect(await linkAccount('u1', null, asPravar)).toEqual({ profileId: p.id, fresh: true });
    expect(names()).toEqual(['Pravar']);
  });

  it('a new account takes the player you are, or waits for one', async () => {
    expect(await linkAccount('u1', null, asNew)).toBeNull();
    const sam = createProfile('Sam', '♥');
    expect(await linkAccount('u1', sam.id, asNew)).toEqual({ profileId: sam.id, fresh: true });
    expect(names()).toEqual(['Sam']);
  });

  it('never mixes two accounts, even when both are called Player', async () => {
    const first = startingProfile()!;
    await linkAccount('u1', first, asNew);
    setCloudLink(null); // signed out, and somebody else signs in
    const other = await linkAccount('u2', first, async () => ({ name: 'Player', avatar: '♠' }));
    expect(other!.profileId).not.toBe(first);
    setCloudLink(null);
    const third = await linkAccount('u3', first, asNew);
    expect([first, other!.profileId]).not.toContain(third!.profileId);
    setCloudLink(null);
    expect((await linkAccount('u1', other!.profileId, asNew))!.profileId).toBe(first); // back to their own
  });

  it('an account nobody named yet goes to whoever signs in, under their own name', async () => {
    const other = createProfile('Player', '♠');
    const pravar = createProfile('Pravar', '🦈');
    expect(await linkAccount('u1', pravar.id, async () => ({ name: 'Player', avatar: '♠' }))).toEqual({ profileId: pravar.id, fresh: true });
    expect(listProfiles()).toMatchObject([{ id: other.id, name: 'Player' }, { id: pravar.id, name: 'Pravar', avatar: '🦈', account: 'u1' }]);
    expect(listProfiles()[0].account).toBeUndefined();
  });

  it('asks the cloud only until it is linked, and guesses nothing when it is down', async () => {
    const id = startingProfile()!;
    await expect(linkAccount('u1', id, () => Promise.reject(new Error('down')))).rejects.toThrow();
    expect(getCloudLink()).toBeNull();
    expect(listProfiles()[0].guest).toBe(true);
    await linkAccount('u1', id, asPravar);
    const fetchProfile = vi.fn(asPravar);
    expect(await linkAccount('u1', id, fetchProfile)).toEqual({ profileId: id, fresh: false });
    expect(fetchProfile).not.toHaveBeenCalled();
  });
});

describe('claimAccount', () => {
  it('moves an account from one player on this device to another, for good', async () => {
    const player = startingProfile()!;
    await linkAccount('u1', player, asNew);
    const pravar = createProfile('Pravar', '🦈');
    claimAccount('u1', pravar.id);
    expect(getCloudLink()).toEqual({ uid: 'u1', profileId: pravar.id });
    expect(listProfiles()).toMatchObject([{ id: player, name: 'Player' }, { id: pravar.id, name: 'Pravar', account: 'u1' }]);
    setCloudLink(null); // signed out and back in: still Pravar's, and not renamed
    expect((await linkAccount('u1', player, async () => ({ name: 'Player', avatar: '♠' })))!.profileId).toBe(pravar.id);
    expect(names()).toEqual(['Player', 'Pravar']);
    setCloudLink(null); // the old player's hands are in u1, so nobody else's account gets them
    expect((await linkAccount('u2', player, asNew))!.profileId).not.toBe(player);
    claimAccount('u1', player); // but u1 can go back
    expect(getCloudLink()).toEqual({ uid: 'u1', profileId: player });
  });

  it('leaves a player who already has another account alone', async () => {
    const a = startingProfile()!;
    await linkAccount('u1', a, asNew);
    setCloudLink(null);
    const b = createProfile('B', '♥');
    await linkAccount('u2', b.id, asNew);
    claimAccount('u2', a);
    expect(getCloudLink()).toEqual({ uid: 'u2', profileId: b.id });
    expect(listProfiles().map((p) => p.account)).toEqual(['u1', 'u2']);
  });
});
