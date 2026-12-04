import { ALL_OPPONENTS } from '../bots/personalities';

/**
 * `?play=<bot id>` opens the Play tab with that opponent already picked, e.g.
 * https://sovi11.github.io/gto-poker-trainer/?play=allin-v2 (also allin-hybrid,
 * allin-original, or any personality id such as gto). The app has no router;
 * a query string survives the profile picker, and GitHub Pages serves it from
 * index.html. Unknown ids are ignored.
 */
export function playLinkTarget(search: string): string | null {
  const id = new URLSearchParams(search).get('play')?.trim().toLowerCase();
  return id && ALL_OPPONENTS.some((b) => b.id === id) ? id : null;
}
