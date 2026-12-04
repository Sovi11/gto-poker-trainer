// The handle PlayView holds for a seated ALLIN bot. The strategy and its
// preflop model are a separate chunk, fetched when the bot is seated; events
// that arrive first are queued and replayed in order. Decisions run on the
// main thread: they take a few milliseconds (river CFR tens), well inside the
// table's bot delay, so a Web Worker would add plumbing without saving a frame.
import type { ArenaBot } from './bot';
import type { BotAction, GameState } from './protocol';
import { matchStart, TableEvent } from './table';
import type { AllinId } from './versions';

export interface AllinDecision {
  action: BotAction;
  ms: number;
  method: string;
}

export class AllinOpponent {
  private bot: ArenaBot | null = null;
  private deliver: ((bot: ArenaBot, e: TableEvent) => void) | null = null;
  private queue: TableEvent[];
  private readonly ready: Promise<void>;

  constructor(readonly id: AllinId, seat: number, bigBlind: number, rng?: () => number) {
    this.queue = [matchStart(seat, bigBlind)];
    this.ready = import('./seat').then(({ createAllinBot, deliver }) => {
      const bot = createAllinBot(id, rng);
      for (const e of this.queue) deliver(bot, e);
      this.queue = [];
      this.bot = bot;
      this.deliver = deliver;
    });
  }

  send(e: TableEvent): void {
    if (this.bot && this.deliver) this.deliver(this.bot, e);
    else this.queue.push(e);
  }

  async decide(s: GameState): Promise<AllinDecision> {
    await this.ready;
    const action = this.bot!.decide(s);
    const d = this.bot!.lastDecision!;
    return { action, ms: d.ms, method: d.method };
  }
}
