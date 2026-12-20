import { cardToString } from '../engine/cards';
import { HandRecord } from './handHistory';

// Plain-text hand logs, for copying or saving.

export const signed = (n: number): string => (n > 0 ? `+${n.toLocaleString('en-US')}` : n < 0 ? `−${Math.abs(n).toLocaleString('en-US')}` : '0');

export const inBlinds = (chips: number, bigBlind: number): string => `${signed(Math.round((chips / bigBlind) * 10) / 10)} BB`;

export function handText(h: HandRecord, title: string, nameOf: (botId: string) => string): string {
  const cards = (cs: number[]) => cs.map(cardToString).join(' ');
  const seat = (i: number) => (h.seats?.[i] ? nameOf(h.seats[i]!) : 'You');
  const lines = [`${title} · ${new Date(h.ts).toLocaleString()} · big blind ${h.bigBlind}`];
  if (h.seats && h.button !== undefined) lines.push(`Players: ${h.seats.map((_, i) => seat(i) + (i === h.button ? ' (button)' : '')).join(', ')}`);
  lines.push(`Your cards: ${cards(h.hole)}`, ...h.log.map((l) => l.text));
  const shown = (h.shown ?? []).flatMap((c, i) => (c ? [`${seat(i)} ${cards(c)}`] : []));
  if (shown.length) lines.push(`Shown: ${shown.join(', ')}`);
  lines.push(`Your result: ${signed(h.net)} (${inBlinds(h.net, h.bigBlind)})`);
  return lines.join('\n');
}
