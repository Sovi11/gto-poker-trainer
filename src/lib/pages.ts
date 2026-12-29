// Every page has an address (#drills), so refresh, Back and shared links work.
// The menu shows four sections; a section with several pages gets its own row.

export const SECTIONS = [
  { id: 'play', label: 'Play', pages: [['play', 'Table']] },
  { id: 'learn', label: 'Learn', pages: [['learn', 'Lessons'], ['study', 'Real hands'], ['drills', 'Drills']] },
  { id: 'solver', label: 'Solver', pages: [['solver', 'Solver']] },
  { id: 'stats', label: 'Stats', pages: [['stats', 'Results'], ['coach', 'Coach']] },
] as const;

export type Section = (typeof SECTIONS)[number];
export type Page = 'today' | 'account' | Section['pages'][number][0];

/** The Opponents page is part of Play now; its old address still opens it. */
export const movedPage = (hash: string): Page | null => (hash === '#bots' ? 'play' : null);

const PAGES: string[] = ['today', 'account', ...SECTIONS.flatMap((s) => s.pages.map(([id]) => id))];

/** The page in an address like "#drills", or null for anything else (a sign-in return, a typo). */
export function pageFromHash(hash: string): Page | null {
  const id = hash.slice(1);
  return movedPage(hash) ?? (PAGES.includes(id) ? (id as Page) : null);
}

export function sectionOf(page: Page): Section | null {
  return SECTIONS.find((s) => s.pages.some(([id]) => id === page)) ?? null;
}
