import { createProfile, listProfiles, updateProfile } from './profiles';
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
 * played. Anyone with a name of their own is left alone: two people sharing a
 * browser must never end up in one account.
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
  const owner =
    players.find((p) => p.account === uid) ??
    (saved
      ? players.find((p) => p.name === saved.name) ?? (here?.guest ? here : createProfile(saved.name, saved.avatar))
      : here ?? (current ? createProfile('', '♠') : null));
  if (!owner) return null;
  updateProfile(owner.id, { ...saved, account: uid });
  setCloudLink({ uid, profileId: owner.id });
  return { profileId: owner.id, fresh: true };
}
