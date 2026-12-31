import { DEFAULT_NAME, createProfile, listProfiles, updateProfile } from './profiles';
import { fetchRemoteProfile, getCloudLink, setCloudLink } from './sync';

// Which player on this device a signed-in account belongs to.

export interface AccountLink {
  profileId: string;
  /** True when this call made the link, so the page has to switch to that player. */
  fresh: boolean;
}

/**
 * Find, adopt or create the player for an account, and remember the choice.
 *
 * A guest becomes the account's player and keeps the hands they have just
 * played. So does whoever signs in to an account nobody has named yet. In a
 * named account, anyone with another name is left alone: two people sharing a
 * browser must never end up in one account. They can still choose to
 * (claimAccount).
 *
 * Null when the account is new and nobody is playing yet; it links to whoever
 * starts. Throws when the cloud can't be reached, so nothing is guessed.
 */
export async function linkAccount(
  uid: string,
  current: string | null,
  fetchProfile = fetchRemoteProfile,
): Promise<AccountLink | null> {
  const linked = () => {
    const link = getCloudLink();
    return link?.uid === uid && listProfiles().some((p) => p.id === link.profileId) ? link.profileId : null;
  };
  let id = linked();
  if (id) return { profileId: id, fresh: false };
  const saved = await fetchProfile(uid);
  id = linked(); // another tab may have been quicker
  if (id) return { profileId: id, fresh: false };

  const players = listProfiles().filter((p) => !p.account || p.account === uid);
  const here = players.find((p) => p.id === current);
  const named = saved && saved.name !== DEFAULT_NAME;
  const byName = () => players.find((p) => p.name === saved?.name);
  const owner =
    players.find((p) => p.account === uid) ??
    (named ? byName() ?? (here?.guest ? here : null) : here ?? byName()) ??
    (saved ? createProfile(saved.name, saved.avatar) : current ? createProfile('', '♠') : null);
  if (!owner) return null;
  updateProfile(owner.id, { ...(named || owner.name === DEFAULT_NAME ? saved : null), account: uid });
  setCloudLink({ uid, profileId: owner.id });
  return { profileId: owner.id, fresh: true };
}

/** Marks a player whose account moved to somebody else here. Their hands are in it, so no other account may take them. */
const former = (uid: string) => `former:${uid}`;

/** Whether this player may take over the account: not when they have another one. */
export function canClaim(uid: string, profileId: string): boolean {
  const p = listProfiles().find((x) => x.id === profileId);
  return Boolean(p && (!p.account || p.account === uid || p.account === former(uid)));
}

/** Save this player's hands to the account from now on, instead of whoever it belonged to on this device. */
export function claimAccount(uid: string, profileId: string): void {
  if (!canClaim(uid, profileId)) return;
  for (const p of listProfiles()) {
    if (p.account === uid && p.id !== profileId) updateProfile(p.id, { account: former(uid) });
  }
  updateProfile(profileId, { account: uid });
  setCloudLink({ uid, profileId });
}
