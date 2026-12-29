import { describe, expect, it } from 'vitest';
import { SECTIONS, pageFromHash, sectionOf } from './pages';

describe('page addresses', () => {
  it('reads every page in the menu, and today and the account', () => {
    for (const s of SECTIONS) for (const [id] of s.pages) expect(sectionOf(pageFromHash(`#${id}`)!)).toBe(s);
    expect(pageFromHash('#today')).toBe('today');
    expect(pageFromHash('#account')).toBe('account');
    expect(sectionOf('today')).toBeNull();
  });

  it('sends the old Opponents page to Play', () => {
    expect(pageFromHash('#bots')).toBe('play');
  });

  it('ignores anything that is not a page, like a sign-in return', () => {
    for (const h of ['', '#', '#error=access_denied&error_code=403', '#access_token=x', '#Play', '#nope', '#constructor']) {
      expect(pageFromHash(h)).toBeNull();
    }
  });
});
