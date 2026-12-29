import { describe, expect, it } from 'vitest';
import { playLinkTarget, withoutPlayLink } from './deepLink';
import { botById } from '../bots/personalities';

describe('?play= deep link', () => {
  it('picks each ALLIN build', () => {
    expect(playLinkTarget('?play=allin-v2')).toBe('allin-v2');
    expect(playLinkTarget('?play=allin-hybrid')).toBe('allin-hybrid');
    expect(playLinkTarget('?play=allin-original')).toBe('allin-original');
  });

  it('tolerates case, whitespace and other parameters', () => {
    expect(playLinkTarget('?play=ALLIN-V2')).toBe('allin-v2');
    expect(playLinkTarget('?play=%20allin-v2%20')).toBe('allin-v2');
    expect(playLinkTarget('?utm_source=site&play=allin-hybrid')).toBe('allin-hybrid');
  });

  it('also accepts the personality bots', () => {
    expect(playLinkTarget('?play=gto')).toBe('gto');
  });

  it('ignores anything else', () => {
    expect(playLinkTarget('')).toBeNull();
    expect(playLinkTarget('?play=')).toBeNull();
    expect(playLinkTarget('?play=allin-v3')).toBeNull();
    expect(playLinkTarget('?tab=play')).toBeNull();
  });

  it('comes off the address once you sit down, so a refresh finds your table and not the setup page', () => {
    expect(withoutPlayLink('https://foldcalljam.com/?play=allin-v2')).toBe('/');
    expect(withoutPlayLink('https://foldcalljam.com/?play=allin-v2#play')).toBe('/#play');
    expect(withoutPlayLink('https://sovi11.github.io/x/?a=1&play=gto&b=2#play')).toBe('/x/?a=1&b=2#play');
    expect(withoutPlayLink('https://foldcalljam.com/#play')).toBe('/#play');
  });

  it('names ALLIN in stats and the coach instead of falling back to GTO Greg', () => {
    expect(botById('allin-v2').name).toBe('ALLIN v2');
    expect(botById('allin-original').name).toBe('ALLIN original');
    expect(botById('no-such-bot').id).toBe('gto');
  });
});
