import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AVATARS, Profile, createProfile, deleteProfile, listProfiles, updateProfile } from '../lib/profiles';
import { getSession, onAuthChange, signInWithEmail, signInWithGoogle, signOut, supabaseEnabled } from '../lib/supabase';
import { getCloudLink, setCloudLink } from '../lib/sync';
import { canClaim, claimAccount, linkAccount } from '../lib/account';
import { Theme } from '../lib/useTheme';
import { InstallButton } from './InstallButton';

interface Props {
  /** Who is playing, or null when several people are saved here and somebody has to say. */
  current: string | null;
  onPick: (id: string | null) => void;
  /** The current player changed, so the rest of the page has to catch up. */
  onChange: () => void;
  theme?: Theme;
  onTheme?: () => void;
}

// Your name, signing in, and everyone who plays on this device. There is no
// password here on purpose: players keep separate stats in this browser, and a
// password would protect nothing. The optional account is what syncs devices.
export function AccountView({ current, onPick, onChange, theme, onTheme }: Props) {
  const [players, setPlayers] = useState<Profile[]>(listProfiles);
  const [adding, setAdding] = useState(false);
  const me = players.find((p) => p.id === current);

  const remove = (p: Profile) => {
    if (!confirm(`Delete "${p.name}" and all of their stats and saved hands? This cannot be undone.`)) return;
    deleteProfile(p.id);
    const rest = listProfiles();
    if (p.id === current || rest.length === 0) onPick(null);
    else setPlayers(rest);
  };

  const people = (
    <>
      <div className="player-list">
        {players.map((p) => (
          <div key={p.id} className="player-row">
            <button className="player" disabled={p.id === current} onClick={() => onPick(p.id)}>
              <span className="player-avatar">{p.avatar}</span>
              <span className="player-name">{p.name}</span>
              {p.id === current && <span className="muted small">playing now</span>}
            </button>
            <button className="player-del" onClick={() => remove(p)} title={`Delete ${p.name}`} aria-label={`Delete ${p.name}`}>
              ✕
            </button>
          </div>
        ))}
      </div>
      {adding ? (
        <PlayerForm
          action="Start playing"
          onSubmit={(name, avatar) => onPick(createProfile(name, avatar).id)}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button className="link-btn" onClick={() => setAdding(true)}>
          Add a player
        </button>
      )}
      <p className="muted small">
        Everyone gets their own hands, streak and stats, kept in this browser.
      </p>
    </>
  );

  return (
    <div className="view account">
      <div className="page-head">
        <h2>{me ? 'Your account' : 'Who’s playing?'}</h2>
      </div>

      {me && (
        <div className="panel">
          <h3>Your name</h3>
          <PlayerForm
            key={me.name + me.avatar}
            name={me.guest ? '' : me.name}
            avatar={me.avatar}
            action="Save"
            onSubmit={(name, avatar) => {
              updateProfile(me.id, { name, avatar });
              onChange();
            }}
          />
        </div>
      )}

      {me && supabaseEnabled() && <SignIn current={me.id} onLinked={onPick} onClaimed={onChange} />}

      {me ? (
        <details className="panel" open={players.length > 1}>
          <summary>
            <h3>Players on this device ({players.length})</h3>
          </summary>
          {people}
        </details>
      ) : (
        <div className="panel">{people}</div>
      )}

      {!me && supabaseEnabled() && <SignIn current={null} onLinked={onPick} onClaimed={onChange} />}

      {onTheme && (
        <div className="panel">
          <h3>This device</h3>
          <div className="btn-row">
            <button onClick={onTheme}>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
            <InstallButton />
          </div>
        </div>
      )}
    </div>
  );
}

function PlayerForm({
  name: was = '',
  avatar: had = AVATARS[0],
  action,
  onSubmit,
  onCancel,
}: {
  name?: string;
  avatar?: string;
  action: string;
  onSubmit: (name: string, avatar: string) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(was);
  const [avatar, setAvatar] = useState(had);
  const changed = name.trim() !== was || avatar !== had;
  return (
    <form
      className="player-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(name, avatar);
      }}
    >
      <input
        aria-label="Name"
        value={name}
        autoFocus={Boolean(onCancel)}
        maxLength={24}
        placeholder="Your name"
        onChange={(e) => setName(e.target.value)}
      />
      <div className="avatar-picks" role="group" aria-label="Picture">
        {AVATARS.map((a) => (
          <button key={a} type="button" aria-pressed={avatar === a} onClick={() => setAvatar(a)}>
            {a}
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button className="primary" disabled={!changed && !onCancel}>
          {action}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

// Optional account: Google or an emailed link. It syncs one player across
// devices; on a new device that player comes back by itself (lib/account).
function SignIn({ current, onLinked, onClaimed }: { current: string | null; onLinked: (id: string) => void; onClaimed: () => void }) {
  const [session, setSession] = useState<Session | null>(null);
  const [checked, setChecked] = useState(false);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getSession()
      .then((s) => {
        if (!live) return;
        setSession(s);
        setChecked(true);
      })
      .catch(() => live && setChecked(true));
    const off = onAuthChange((s) => {
      if (live) setSession(s);
    });
    return () => {
      live = false;
      off();
    };
  }, []);

  // With somebody playing, useCloud does this. Here nobody is yet.
  useEffect(() => {
    if (!session || current) return;
    let live = true;
    void linkAccount(session.user.id, null)
      .then((link) => live && link && onLinked(link.profileId))
      .catch(() => live && setError('Could not reach your account. Reload the page to try again.'));
    return () => {
      live = false;
    };
  }, [session, current, onLinked]);

  const attempt = async (work: () => Promise<void>, failed: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch {
      setError(failed);
    }
    setBusy(false);
  };

  if (!checked) return null;

  if (session) {
    const link = getCloudLink();
    const owner = link?.uid === session.user.id ? listProfiles().find((p) => p.id === link.profileId) : null;
    const me = listProfiles().find((p) => p.id === current);
    const wrongPlayer = me && owner && owner.id !== me.id;
    return (
      <div className="panel">
        <h3>Signed in</h3>
        <p>
          {session.user.email}
          {owner && owner.id === current && '. Your hands and progress save to this account.'}
        </p>
        {wrongPlayer && (
          <p role="status">
            <strong>{me.name}’s hands are not being saved.</strong> On this device the account belongs to {owner.name}.
          </p>
        )}
        {error && <p className="error small">{error}</p>}
        {wrongPlayer && canClaim(session.user.id, me.id) && (
          <>
            <button
              className="primary big"
              onClick={() => {
                claimAccount(session.user.id, me.id);
                onClaimed();
              }}
            >
              Save {me.name}’s hands
            </button>
            <p className="muted small">Hands already in the account stay there and show up here too.</p>
          </>
        )}
        <div className="btn-row">
          <button
            onClick={() => {
              setCloudLink(null);
              void signOut();
            }}
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="panel">
      <h3>Sign in to keep your hands</h3>
      <p className="muted">You get your hands and progress back on any device. Playing without an account is fine too.</p>
      {sent ? (
        <p role="status">Link sent. Open it in this same browser to finish signing in.</p>
      ) : (
        <>
          <button
            className="primary big"
            disabled={busy}
            onClick={() => void attempt(signInWithGoogle, 'Could not reach Google sign-in. Try again.')}
          >
            Continue with Google
          </button>
          <form
            className="email-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!email.trim()) return;
              void attempt(
                () => signInWithEmail(email.trim()).then(() => setSent(true)),
                'Could not send the link. Check the address and try again.',
              );
            }}
          >
            <input
              type="email"
              aria-label="Email address"
              value={email}
              placeholder="you@example.com"
              onChange={(e) => setEmail(e.target.value)}
            />
            <button disabled={busy}>{busy ? 'One moment…' : 'Email me a link'}</button>
          </form>
          {error && <p className="error small">{error}</p>}
        </>
      )}
    </div>
  );
}
