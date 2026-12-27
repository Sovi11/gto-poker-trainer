-- Fold Call or Jam: backend schema. Paste into the Supabase SQL editor and run once.
-- Then: Data API settings -> Exposed schemas -> add "poker"; Authentication -> URL
-- configuration -> Redirect URLs -> add the site address; and enable the Google provider.

-- Everything lives in its own schema, so the project can be shared with another app.
create schema poker;
revoke all on schema poker from public;
grant usage on schema poker to anon, authenticated, service_role;

-- One row per player: settings, drills, ledger. Owner-only.
create table poker.player_state (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  profile jsonb not null default '{}'::jsonb check (octet_length(profile::text) < 2000),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) < 3000000),
  updated_at timestamptz not null default now()
);
alter table poker.player_state enable row level security;
create policy "own state" on poker.player_state for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on poker.player_state to authenticated;

-- One row per hand played, so two devices can never overwrite each other's hands. Owner-only.
create table poker.hands (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 40),
  ts bigint not null,
  rev bigint not null,
  data jsonb not null check (octet_length(data::text) < 100000),
  starred boolean generated always as (coalesce(data -> 'starred' = 'true'::jsonb, false)) stored,
  primary key (user_id, id)
);
create index hands_user_ts on poker.hands (user_id, ts desc);
alter table poker.hands enable row level security;
create policy "own hands" on poker.hands for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on poker.hands to authenticated;

-- A per-player ceiling, so this app cannot fill the shared database.
create function poker.cap_hands() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from poker.hands h where h.user_id = (select auth.uid())) > 20000 then
    raise exception 'hand limit reached';
  end if;
  return null;
end $$;
revoke all on function poker.cap_hands() from public;
create trigger cap_hands after insert on poker.hands for each statement execute function poker.cap_hands();

-- Global study-hand counters: anyone reads, only the bounds-checked function writes.
create table poker.hand_plays (
  hand_id text primary key,
  plays integer not null default 0,
  guesses integer not null default 0,
  matched integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table poker.hand_plays enable row level security;
create policy "public read" on poker.hand_plays for select to anon, authenticated using (true);
grant select on poker.hand_plays to anon, authenticated;

create function poker.record_hand_play(p_hand_id text, p_guesses int, p_matched int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_hand_id is null or p_hand_id !~ '^[A-Za-z0-9_-]{1,64}$' then return; end if;
  if p_guesses is null or p_matched is null or p_guesses < 0 or p_guesses > 30 or p_matched < 0 or p_matched > p_guesses then return; end if;
  if (select count(*) from poker.hand_plays) >= 2000 and not exists (select 1 from poker.hand_plays h where h.hand_id = p_hand_id) then return; end if;
  insert into poker.hand_plays as hp (hand_id, plays, guesses, matched) values (p_hand_id, 1, p_guesses, p_matched)
  on conflict (hand_id) do update set plays = hp.plays + 1, guesses = hp.guesses + excluded.guesses, matched = hp.matched + excluded.matched, updated_at = now();
end $$;
revoke all on function poker.record_hand_play(text, int, int) from public;
grant execute on function poker.record_hand_play(text, int, int) to anon, authenticated;

-- How players answered each daily hand. Same pattern.
create table poker.daily_votes (
  day integer not null,
  choice text not null,
  votes integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (day, choice)
);
alter table poker.daily_votes enable row level security;
create policy "public read" on poker.daily_votes for select to anon, authenticated using (true);
grant select on poker.daily_votes to anon, authenticated;

create function poker.record_daily_vote(p_day int, p_choice text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_day is null or p_day < 1 or p_day > 20000 then return; end if;
  if p_choice is null or p_choice not in ('fold', 'check', 'call', 'bet', 'raise') then return; end if;
  insert into poker.daily_votes as dv (day, choice, votes) values (p_day, p_choice, 1)
  on conflict (day, choice) do update set votes = dv.votes + 1, updated_at = now();
end $$;
revoke all on function poker.record_daily_vote(int, text) from public;
grant execute on function poker.record_daily_vote(int, text) to anon, authenticated;
