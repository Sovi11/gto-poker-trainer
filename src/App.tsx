import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { SolverView } from './components/SolverView';
import { PlayView } from './components/PlayView';
import { LearnView } from './components/LearnView';
import { DrillsView } from './components/DrillsView';
import { TodayView } from './components/TodayView';
import { Theme, useTheme } from './lib/useTheme';
import { InstallButton } from './components/InstallButton';
import { StatsView } from './components/StatsView';
import { CoachView } from './components/CoachView';
import { StudyView } from './components/StudyView';
import { AccountView } from './components/AccountView';
import { activateProfile, listProfiles, startingProfile } from './lib/profiles';
import { Cloud, useCloud } from './lib/useCloud';
import { playLinkTarget } from './lib/deepLink';
import { wasJustPlaying } from './lib/savedTable';
import { Page, SECTIONS, movedPage, pageFromHash, sectionOf } from './lib/pages';

export default function App() {
  // Resolve who is playing before any child reads scoped storage.
  const [profileId, setProfileId] = useState<string | null>(startingProfile);
  // Bumped when stored data or the player changed underneath, so everything re-reads it.
  const [epoch, setEpoch] = useState(0);
  const { theme, toggle } = useTheme();

  const switchTo = (id: string | null) => {
    if (id) activateProfile(id);
    setProfileId(id ?? startingProfile());
    setEpoch((e) => e + 1);
  };
  const pick = (id: string | null) => {
    window.location.hash = 'today';
    switchTo(id);
  };

  if (!profileId) {
    return (
      <div className="app">
        <header className="topbar">
          <Logo />
        </header>
        <main>
          <AccountView current={null} onPick={pick} onChange={() => setEpoch((e) => e + 1)} />
        </main>
      </div>
    );
  }
  // Remount everything on a player switch so all persisted state re-reads.
  return (
    <Trainer
      key={`${profileId}:${epoch}`}
      profileId={profileId}
      theme={theme}
      onTheme={toggle}
      onPick={pick}
      onAccount={switchTo}
      onChange={() => setEpoch((e) => e + 1)}
    />
  );
}

function Trainer({
  profileId,
  theme,
  onTheme,
  onPick,
  onAccount,
  onChange,
}: {
  profileId: string;
  theme: Theme;
  onTheme: () => void;
  onPick: (id: string | null) => void;
  onAccount: (id: string) => void;
  onChange: () => void;
}) {
  // `?play=allin-v2` (see lib/deepLink) lands on Play with that opponent picked.
  const [linkedBot] = useState(() => playLinkTarget(window.location.search));
  const [page, setPage] = useState<Page>(
    () => pageFromHash(window.location.hash) ?? (linkedBot || wasJustPlaying() ? 'play' : 'today'),
  );
  const [playBot, setPlayBot] = useState<string | null>(linkedBot);
  const me = useMemo(() => listProfiles().find((p) => p.id === profileId), [profileId]);
  const cloud = useCloud(profileId, onChange, onAccount);

  useEffect(() => {
    const on = () => {
      const moved = movedPage(window.location.hash);
      if (moved) window.history.replaceState(null, '', `#${moved}`);
      setPage(pageFromHash(window.location.hash) ?? 'today');
    };
    if (movedPage(window.location.hash)) on();
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  /** What a menu link needs: its address, and a fresh start at the top of the page. */
  const to = (id: Page) => ({
    href: `#${id}`,
    'aria-current': page === id ? ('page' as const) : undefined,
    onClick: () => {
      setPlayBot(null); // a bot from a ?play= link applies to that one visit
      window.scrollTo(0, 0);
    },
  });
  const section = sectionOf(page);

  return (
    <div className="app">
      <header className="topbar">
        <Logo {...to('today')} />
        <nav className="topnav" aria-label="Main">
          {SECTIONS.map((s) => (
            <a key={s.id} {...to(s.id)} className={section === s ? 'on' : ''}>
              {s.label}
            </a>
          ))}
        </nav>
        <div className="topbar-side">
          <InstallButton />
          <button
            className="theme-toggle"
            onClick={onTheme}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            <ThemeIcon theme={theme} />
          </button>
          <SyncLink cloud={cloud} {...to('account')} />
          <a className="who" {...to('account')} title="Your account" aria-label={`Your account: ${me?.name ?? 'Player'}`}>
            <span className="who-avatar">{me?.avatar ?? '♠'}</span>
            <span className="who-name">{me?.name ?? 'Player'}</span>
          </a>
        </div>
      </header>

      <main>
        {section && section.pages.length > 1 && (
          <nav className="pagenav" aria-label={section.label}>
            {section.pages.map(([id, label]) => (
              <a key={id} {...to(id)} className={page === id ? 'on' : ''}>
                {label}
              </a>
            ))}
          </nav>
        )}
        {page === 'today' && <TodayView link={to} />}
        {page === 'learn' && <LearnView />}
        {page === 'study' && <StudyView />}
        {page === 'drills' && <DrillsView />}
        {page === 'solver' && <SolverView />}
        {page === 'play' && <PlayView initialBotId={playBot} />}
        {page === 'coach' && <CoachView playLink={to('play')} />}
        {page === 'stats' && <StatsView />}
        {page === 'account' && (
          <AccountView current={profileId} onPick={onPick} onChange={onChange} theme={theme} onTheme={onTheme} />
        )}
      </main>

      <footer className="footer">For learning and practice. No real money.</footer>

      <nav className="bottomnav" aria-label="Main">
        <a {...to('today')} className={page === 'today' ? 'on' : ''}>
          <NavIcon id="today" />
          Today
        </a>
        {SECTIONS.map((s) => (
          <a key={s.id} {...to(s.id)} className={section === s ? 'on' : ''}>
            <NavIcon id={s.id} />
            {s.label}
          </a>
        ))}
      </nav>
    </div>
  );
}

function Logo(link: { href?: string; onClick?: () => void }) {
  return (
    <a className="logo" href="#today" {...link} aria-label="Fold Call Jam: today’s hand">
      <span>Fold</span>
      <span>Call</span>
      <span>Jam</span>
    </a>
  );
}

function SyncLink({ cloud, ...link }: { cloud: Cloud; href: string; onClick: () => void }) {
  if (!cloud.enabled) return null;
  if (cloud.notSaving) {
    return (
      <a className="sync offline" {...link} title="You are signed in, but your hands are not being saved">
        Not saving
      </a>
    );
  }
  if (cloud.status === 'signedOut' || cloud.status === 'disabled') {
    return (
      <a className="sign-in" {...link} title="Save your hands and progress, and get them on any device">
        Sign in
      </a>
    );
  }
  return (
    <a className={`sync ${cloud.status}`} {...link} title={cloud.email ?? 'Signed in'}>
      {cloud.status === 'syncing' ? 'Saving…' : cloud.status === 'offline' ? 'Offline' : 'Saved'}
    </a>
  );
}

export function ThemeIcon({ theme }: { theme: Theme }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {theme === 'dark' ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4" />
        </>
      ) : (
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      )}
    </svg>
  );
}

const NAV_ICONS: Record<'today' | (typeof SECTIONS)[number]['id'], ReactNode> = {
  today: <path d="M12 3l7 9-7 9-7-9z" />,
  play: <path d="M12 3c3 4 8 6.5 8 10.5a4 4 0 0 1-7 2.6c.2 2 .8 3.5 2 4.9H9c1.2-1.4 1.8-2.9 2-4.9a4 4 0 0 1-7-2.6C4 9.5 9 7 12 3z" />,
  learn: <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zm0 15A2.5 2.5 0 0 0 6.5 23H20v-5" />,
  solver: <path d="M18 5H6l7 7-7 7h12" />,
  stats: <path d="M3 18l6-7 4 4 8-10m0 0h-5m5 0v5" />,
};

function NavIcon({ id }: { id: keyof typeof NAV_ICONS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {NAV_ICONS[id]}
    </svg>
  );
}
