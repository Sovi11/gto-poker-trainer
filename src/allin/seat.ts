// Build an ALLIN bot for a version and deliver table events to it. Shared by
// the Web Worker (worker.ts) and the tests, so both drive the same code.
import { ArenaBot } from './bot';
import type { TableEvent } from './table';
import { allinVersion, AllinId } from './versions';

export function createAllinBot(id: AllinId, rng?: () => number, samples?: number): ArenaBot {
  return new ArenaBot({ ...allinVersion(id).options, rng, samples });
}

export function deliver(bot: ArenaBot, event: TableEvent): void {
  if (event.type === 'match') bot.onMatchStart(event.msg);
  else if (event.type === 'round') bot.onRoundStart(event.msg);
  else if (event.type === 'turn') bot.onTurnResult(event.msg);
  else bot.onPhaseChange(event.msg);
}
