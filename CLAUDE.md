# CLAUDE.md

Guidance for Claude Code (and humans) working in this repo.

## What this is

**GTO Poker Trainer** — a single-page web app for learning Game-Theory-Optimal
(GTO) poker and grinding against AI bots. Three pillars:

1. **Learn** — a structured GTO course (foundations → preflop → postflop → exploitation).
2. **Solver** — a hand-vs-hand equity calculator, preflop range charts, and Nash push/fold tables.
3. **Play** — a Texas Hold'em table where you sit against bots that each have a distinct, exploitable personality.

It's a study tool. Everything runs in the browser. Signing in is optional: with a Supabase project in the
build's env (`.env.example`) players can sync their own progress, and the day's votes are counted; without
one, as in local dev, there is no sign-in and no network call.

## Tech stack

- **Vite** + **React 18** + **TypeScript** (strict mode).
- No UI framework — hand-written CSS in `src/styles.css`. Near-black, with one color per move everywhere:
  fold grey, check/call green, bet/raise orange. Colors are variables at the top; the deep green and orange
  carry white text at 4.5:1, the `-bright` ones are for text. The felt and seats are the same in both themes.
  New players start dark (`ui.look`).
- No state library — local component state + a couple of `useRef`s for the game loop.

## Commands

```bash
npm install        # install deps
npm run dev        # start Vite dev server on :5173
npm run build      # tsc -b && vite build → dist/
npm run preview    # preview the production build
npm run typecheck  # tsc --noEmit
npm test           # vitest run (engine + bot + betting unit tests)
npm run test:watch # vitest in watch mode
```

## Architecture / where things live

Pure, framework-free logic lives under `src/engine`, `src/gto`, `src/bots`, `src/game`.
React only lives under `src/components` and `src/App.tsx`. Keep that separation —
the engine must stay UI-agnostic and unit-testable.

```
src/
  engine/            ← pure poker math, no React
    cards.ts         · Card = int 0..51; rank/suit helpers, deck, seedable RNG (mulberry32)
    evaluator.ts     · 5- and 7-card hand evaluator → comparable integer score
    equity.ts        · hand-vs-hand equity (exact enumeration when small, else Monte Carlo);
                       board-aware "equity vs random" and "equity vs a continuing range"
    comboTable.ts    · all 1326 hands scored on one board at once (cached), so bots can weigh whole
                       ranges in milliseconds
    range.ts         · parse range notation ("99+, ATs+, KQo") → hand classes / combos;
                       the 13×13 starting-hand grid
  gto/
    ranges.ts        · 6-max RFI + response charts (range strings)
    pushfold.ts      · heads-up Nash push/fold table by stack depth (BB)
  drills/
    types.ts         · seedable, auto-graded drill generators (8 types, 4 categories)
    daily.ts         · the day's number, streak math, the share text and the "Save to Mindclub" link.
                       mindclub.in's parser.js reads that share text: change both together
  lib/
    pages.ts         · the menu (Play, Learn, Solver, Stats), each page's #address; #bots now opens Play
    studyList.ts     · groups and sort orders for Real hands. Never reorder handLibrary.json: the hand of
                       the day is picked by position in it
    cardPick.ts      · typed cards to cards and back, and what a tap in the deck does
    profiles.ts      · players on this device; a first visit gets a guest, so there is no name form.
                       useProfileState never writes on mount: an empty value must not look newer than
                       the account's
    account.ts       · which local player a sign-in belongs to: a guest adopts the account, a player with
                       a different account is never merged
    sync.ts          · last write wins per key; a value never written here (time 0) never beats the account
    handReplay.ts    · recorded hands: the state at each step, the price of a call, the choices you get
    dailyHand.ts     · today's hand, its story so far and the verdict
    storage.ts       · versioned, corruption-proof localStorage helpers
    usePersistentState.ts · useState that survives reloads (JSON-serializable values)
    ledger.ts        · buy-ins, rebuys and net per player, one session per sit-down (play.sessions)
    handText.ts      · plain-text hand logs for copy / download
    savedTable.ts    · the table in play (play.table), saved after every action: a hand is its seed
                       plus the actions so far, replayed on resume. Never synced to the cloud
    moveHands.ts     · copies hands in from another address (the old github.io site through a popup, or a
                       file): checks every field, adds only what is missing, all or nothing when storage
                       is full. The popup page is poker-lab/public/move-hands.html; the message format
                       and the two addresses must match in both repos
    curves.ts        · everyone's running results, rebuilt from the recorded hands
    tableStats.ts    · VPIP per player, shown with their profit on every seat; heroHabits() is how
                       you have been playing, which the thinking bots pick up on
  bots/
    personalities.ts · the 6 bots and their numeric profiles (tightness, aggression, …)
    preflopStrength.ts · Chen-formula starting-hand percentiles + top-X% range builder
    reads.ts         · what each player probably holds: every action keeps the hands that would have
                       played that way (a raise keeps far fewer than a bet). The same tables predict
                       how someone answers a bet. Tuned to real player stats; no bot sees hidden cards
    decision.ts      · the decision engine: prices fold, call and a few bet sizes in chips against
                       those reads, takes the best, bent by the profile (stations are curious, nits
                       fear the worst, maniacs love a bluff). `reading` in the profile is how much
                       of the reads a bot uses
  game/
    holdem.ts        · HoldemHand — full betting state machine (blinds, streets, side pots,
                       showdown). Bots are driven via hand.stepBot(). Every action is also
                       recorded as a structured ActionEvent in hand.actions (for the coach).
                       hand.results lists each pot and who took it; an uncalled bet is handed
                       back first, so it never counts as a pot anyone won.
    position.ts      · seat → table position
    sizing.ts        · quick bet sizes, the default size, and the break-even prices shown at the table
  coach/             ← pure, no React: reads your recorded hands
    replay.ts        · rebuilds the situation at each of your decisions from hand.actions
    leaks.ts         · leak report: your stats per spot, split by opponent, vs a target band
                       for that bot's style; a leak needs 10+ spots and a 90% Wilson interval
                       outside the band
    notes.ts         · hand-by-hand notes: preflop vs the study charts, postflop price vs
                       estimated equity (NOTES_VERSION — bump it when the logic changes;
                       KEEP_FROM — older saved notes still shown as they are)
    villain.ts       · what a bot holds at any point of a recorded hand, from bots/reads (an estimate)
    strength.ts, styles.ts, charts.ts · hand tiers, bot style classes, reference charts
  allin/             ← ALLIN, the Chipzen arena bot, ported from the public tags allin-original,
                       allin-hybrid and allin-v2 (src/arena/ there). Heads-up only.
    bot.ts           · the strategy; one class, the three builds are option switches (versions.ts)
    ranges.ts, equity.ts, river.ts, evaluate.ts · range beliefs, Monte Carlo equity, river CFR
    preflop-model.ts · CFR+ jam/fold policies + class equities, from models/preflop.json, which is
                       the tag's file losslessly repacked by scripts/pack-allin-preflop.mjs
    table.ts         · HandFeed: drives a HoldemHand and turns it into the bot's protocol messages
    opponent.ts      · what PlayView holds; lazy-loads the strategy chunk (seat.ts) on first use
  data/
    lessons.ts       · the course content (modules → lessons)
  components/        ← all React
    App.tsx          · header, menu (at the bottom on phones) and which page shows
    TodayView.tsx    · first screen: the hand of the day, then play / next lesson / biggest leak
    AccountView.tsx  · name, players on this device, sign-in, theme, install
    FeltTable.tsx    · the table for recorded hands (Today, Real hands), up to 10 seats, and the
                       fold / call / raise buttons
    StudyView.tsx, HandTheater.tsx · Real hands: the library, and playing one through
    SolverView.tsx   · the six tools, listed in TOOLS with their name and one-line intro
    CardPicker.tsx   · tap a hand or board, then tap cards in the deck (typing works too)
    PlayView.tsx     · table setup (opponents, with style and leak behind the i; one ALLIN card with its
                       versions) + live table + result line + one-line coach note
    BetControls.tsx  · your buttons for one decision: sizes, typed amount, keys (F/C/R/1-5), odds
    TableRecords.tsx · beside the table (under it below 1200px): this hand, the session's hand log, the ledger, the chart
    ResultsChart.tsx · running results for you and every bot, one line each
    CoachView.tsx    · Stats → Coach: leaks, per-opponent table, hand review with notes
    LearnView.tsx    · course reader with progress tracking
    HandList.tsx     · hands you played, opened to every bet, coach notes and your note. Stats and the
                       coach both use it, so there is one list
    Card.tsx, RangeGrid.tsx  · shared visual primitives
```

## Key invariants & conventions

- **Card encoding**: a card is an integer `0..51`. `rank = card % 13` (0=Two … 12=Ace),
  `suit = floor(card / 13)` (0=c,1=d,2=h,3=s). Don't change this — everything depends on it.
- **Hand scores** from `evaluateBest()` are opaque comparable integers
  (`category * 13^5 + tiebreakers`). Higher = better. Use `categoryOf()` / `describeScore()`
  to interpret, never reverse-engineer the packing elsewhere.
- **Equity** auto-selects exact enumeration when the remaining-card space is ≤ ~30k combos
  (e.g. turn/river), otherwise Monte Carlo. The result carries an `exact` flag.
- **The game loop**: `HoldemHand` mutates internal state. The UI re-renders by bumping a
  tick counter; bots are stepped on a timer in a `useEffect`. The engine itself is synchronous
  and deterministic given a seed.
- **Ranges are reference data, not a live solver.** The RFI/response/push-fold ranges are
  solver-derived study charts encoded as strings. If you "improve" them, keep them as
  parseable range notation and update the descriptions to match.

## Adding things

- **New bot**: add an entry to `BOTS` in `personalities.ts`: `style` is the few plain words on the card,
  `archetype` the poker term and `beat` the advice behind the i. The decision engine reads its
  numeric profile — no new code needed unless you want new behavior levers.
- **New lesson**: add to `CURRICULUM` in `data/lessons.ts`. Body splits on blank lines into `<p>`.
- **New preflop chart**: add a `PreflopChart` to `ranges.ts` with a valid range string.
- **New push/fold depth**: add a row to `PUSHFOLD_TABLE`; the tool snaps to the nearest charted depth.

## Testing

`npm test` runs **Vitest** (`*.test.ts` next to the code under `src/`). Coverage anchors:
- `engine/evaluator.test.ts` — hand-ranking order, kickers, the wheel (A-2-3-4-5) straight, best-5-of-7.
- `engine/equity.test.ts` — known matchups (`AA vs KK ≈ 82%`, `AK vs AQ ≈ 73%`), exact-enumeration determinism, range awareness.
- `engine/range.test.ts` — range-notation parsing and combo counts (full grid = 1326).
- `bots/preflop.test.ts` — Chen scores, percentiles, and that a nit's range is strictly tighter than a maniac's.
- `bots/decision.test.ts` — bots read raises as strength (two real hands the old bots butchered),
  never use cards they cannot see, never fold aces preflop, and a 240-hand table has human VPIPs
  and showdown rates.
- `engine/comboTable.test.ts` — the fast scorer ranks hands exactly like the main evaluator.
- `game/holdem.test.ts` — chip conservation / side pots over many auto-played hands, and the
  incomplete-all-in re-opening rule (a short jam must not let a player who already acted re-raise).
- `coach/coach.test.ts` — spot detection on scripted hands, leak thresholds, the villain model,
  and an end-to-end run over auto-played hands.
- `allin/allin.test.ts` — ALLIN bot-vs-bot and bot-vs-random sessions at the Play table's blinds
  (every action legal, chips conserved), the per-version switches, and the decoded preflop model.
- `lib/savedTable.test.ts` — a hand rebuilt from its seed and actions matches at every step, and
  the results chart matches every stack change.
- `lib/moveHands.test.ts` — real hands arrive unchanged, a second copy adds nothing, damaged input is
  refused, a full browser changes nothing, and only the old page's window is listened to.
- `lib/deepLink.test.ts` — the `?play=<bot id>` deep link (e.g. `?play=allin-v2`).

CI (`.github/workflows/ci.yml`) runs typecheck → test → build on every push/PR.

## PWA (installable app)

The site is installable and works offline via `vite-plugin-pwa` (Workbox). The
manifest and service worker are **generated at build time** — there is no
committed `manifest.webmanifest` or `sw.js`; configure them in `vite.config.ts`.

- **Icons** live in `public/`. The PNGs are generated from `public/icon.svg` and
  `public/icon-maskable.svg` (the maskable one keeps the spade inside the centre
  60% so Android's circular crop never clips it). To regenerate after changing a
  source SVG:
  ```
  npm i -D sharp
  node -e "const s=require('sharp'),f=require('fs');[['public/icon.svg','public/pwa-192.png',192],['public/icon.svg','public/pwa-512.png',512],['public/icon-maskable.svg','public/maskable-512.png',512],['public/icon.svg','public/apple-touch-icon.png',180],['public/icon.svg','public/favicon-32.png',32]].forEach(async([i,o,z])=>{await s(f.readFileSync(i),{density:400}).resize(z,z).png().toFile(o)})"
  npm uninstall sharp
  ```
  `sharp` is intentionally *not* a dependency — it's a heavy one-off tool.
- **iOS** ignores the web manifest, so the `apple-touch-icon` /
  `apple-mobile-web-app-*` tags in `index.html` are what make the home-screen
  install work there. Don't delete them.
- Service workers only run on the **production build** (`devOptions.enabled`
  is false) and require HTTPS or localhost — so test with `npm run preview`,
  never `npm run dev`.

## Gotchas

- **`vite preview` runs in serve mode**, so `command === 'build'` is false there.
  The base is keyed on `command === 'build' || isPreview` — without the
  `isPreview` half, preview serves at `/` while the built HTML points at
  `/gto-poker-trainer/`, every asset 404s into the SPA fallback, and preview
  silently tests nothing.

- `noUnusedLocals` / `noUnusedParameters` are on — dead imports break the build.
- Bot decisions run on the main thread: about 12 ms after the flop, up to ~100 ms for the first look
  at a new board (`RUNS` in comboTable.ts sets how many finished boards are sampled). Watch the cost
  before raising it; consider a Web Worker.
- `reads.ts` (what a bot thinks others do) and `decision.ts` (what bots do) must stay in step. If you
  change one, replay some self-play and compare the predicted win chance with the real cards.
- Heads-up (2 players) blind/position rules differ from 3+-handed; `postBlinds()` handles both —
  test both seat counts if you touch it.
