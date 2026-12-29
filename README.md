# ♠ Fold Call or Jam

Learn the math. Grind the bots. Print.

A single-page web app for learning **Game-Theory-Optimal (GTO) poker** and putting it
into practice against AI opponents — each with a distinct, exploitable personality.
Everything runs in the browser. Accounts are optional: add a Supabase project and
players can sign in with Google or an emailed link to sync hands and progress across devices — without one,
the app is fully local and makes no network calls.

**▶ Play it live: https://foldcalljam.com/**

Free and open-source (MIT). Runs in your browser; signing in is optional and only exists to sync your own progress.

**Installable.** On phone or desktop, hit **Install** in the top bar or on the account page (or Share → Add to Home Screen
on iOS) and it runs as a standalone app — offline included.

## Features

### 📅 Hand of the day
One real recorded hand a day, the same for every player, stopped at a decision: fold, call or
jam? Then see what the real player did and how it ended, with a daily streak and a share button.

### 📚 Learn — a structured GTO course
Four modules, ten lessons, with key-takeaway summaries and progress tracking:
- **Foundations** — what GTO actually means, equity / pot odds / EV.
- **Preflop** — position, opening (RFI) ranges by seat, short-stack Nash push/fold.
- **Postflop** — continuation betting & board texture, polarized vs merged ranges.
- **Exploitation** — reading player types, bankroll & tilt (the grind).

### 🧮 Solver
Six tools, each with one line on what it answers. Tap cards to pick them, or type "Ah Kh".
- **Hand vs hand** — two hands and an optional board. Exact when the runout is small, a 30k-board
  estimate otherwise.
- **Starting hands** — 6-max opening and response charts on the 13×13 grid.
- **Jam or fold** — heads-up Nash jam and call charts by stack depth.
- **Bet math** — what a bet size means for the caller and for the bluffer, and outs.
- **Bluff balance** — how often to bluff and call on the river, and what a mistake costs.
- **Solve a river** — a board, two ranges and bet sizes, solved in the browser.

### 🤖 Bots
Six opponents, each with a personality profile (tightness, aggression, bluffing, call-happiness,
tilt) and a documented leak to attack. Preflop they play **position-aware starting ranges** driven
by that profile — the nit opens ~18% from the cutoff, the maniac ~52% — so the leaks are real and
exploitable. Postflop they gauge their equity against a *plausible continuing range*, not a random
hand, so their reads tighten by street.

| Bot | How they play | How to beat them |
|-----|---------------|------------------|
| 🪨 Rocky the Nit | Waits for great hands | Take the small pots, get out of the way of his raises. |
| 🔥 Mad Max | Bets with anything | Wait for a decent hand and call. |
| 🚉 Callie Station | Hates to fold | Never bluff her; bet good hands bigger. |
| 🤖 GTO Greg | Balanced, hard to read | Small edges only: stay close to the charts. |
| 🦈 Sharon the Shark | Picks the right fights | The toughest seat: keep pots small without a strong hand. |
| 🐟 Finn the Fish | Plays too many hands | Be patient and bet for value. |

### 🃏 Play
Sit at a Texas Hold'em table against 1–5 bots of your choice. Full betting (blinds, raises,
all-ins, side pots, showdown), bet-sizing presets, a live hand log, and auto-rebuy so you can
grind uninterrupted.

Or go heads-up against **ALLIN**, the bot built on this engine for the Chipzen AI poker arena, in
its three public builds (tags `allin-original`, `allin-hybrid`, `allin-v2`). It runs entirely in
your browser. Link straight to a table with `?play=allin-v2` (or `allin-hybrid`, `allin-original`):
https://foldcalljam.com/?play=allin-v2

## Getting started

```bash
npm install
npm run dev      # → http://localhost:5173
```

Build for production:

```bash
npm run build    # outputs to dist/
npm run preview  # serve the production build locally
```

Run the tests:

```bash
npm test         # Vitest: evaluator, equity, ranges, bot ranges, betting state machine
```

## Tech

Vite · React 18 · TypeScript (strict) · Vitest. Hand-rolled CSS, no UI framework. The poker engine
(card encoding, 7-card evaluator, equity, range parsing, betting state machine, bot AI) is
pure TypeScript under `src/engine`, `src/gto`, `src/bots`, and `src/game` — UI-agnostic and
covered by a unit-test suite (`npm test`).

See [CLAUDE.md](CLAUDE.md) for architecture details and contribution conventions.

## Disclaimer

This is a **study tool**. The GTO ranges are solver-derived reference charts, not the output
of a live solver, and the bots approximate archetypes rather than true equilibrium play. Use it
to build intuition, then verify against a dedicated solver for serious work. Play responsibly.

## Backend setup (optional)

The app works with zero configuration — profiles and progress live in
localStorage. To enable **cross-device sync** (email magic-link login) and the
**global "Most played" counters** in Study:

1. Create a free project at [supabase.com](https://supabase.com).
2. In the SQL editor, paste and run [`supabase/schema.sql`](supabase/schema.sql)
   (tables + row-level security + the counter RPC).
3. In **Authentication → URL Configuration**, add where you host the app (and
   `http://localhost:5173` for local dev) to the redirect allowlist. Turn on the
   Google provider, and add `poker` to **Data API → Exposed schemas**.
4. Copy `.env.example` to `.env.local` and fill in the project URL and anon
   key from **Project Settings → Data API**.

The anon key is safe to expose — every table is guarded by row-level security,
and the play counters can only be bumped through a bounds-checked function.
When the env vars are absent at build time the entire cloud path is compiled
out: no supabase-js in the bundle, no chip in the UI.

## Deploying

**Cloudflare Pages (recommended):** connect the repo, framework preset *Vite*,
build command `npm run build`, output `dist`, and add the two `VITE_SUPABASE_*`
environment variables. Cloudflare sets `CF_PAGES`, which makes the build serve
from `/` (GitHub Pages keeps its `/gto-poker-trainer/` base). `public/_redirects`
already handles SPA routing.

**GitHub Pages:** already wired via `.github/workflows/deploy.yml`; add
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as repo secrets to ship that
build with sync enabled.
