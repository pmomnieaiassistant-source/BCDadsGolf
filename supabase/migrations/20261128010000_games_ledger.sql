-- BC Dads Golf, Phase 2: games on a round (skins, Nassau, match play, Wolf) and a running tab of who owes whom.
-- Re-runnable. Deletes nothing.
--
-- Games never store scores of their own: every player logs every hole, and each game applies its rules to the same hole
-- scores (golf.js). A game stores who is in it and its settings; Wolf also stores the Wolf's call on each hole.
-- Money is settled outside the app. The tab is a list of entries that are marked settled, or voided if they were a mistake:
-- nothing in it is ever deleted.

create table if not exists public.round_games (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds(id) on delete cascade,
  kind text not null check (kind in ('skins', 'nassau', 'match', 'wolf')),
  settings jsonb not null default '{}'::jsonb,
  players uuid[] not null,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  settled_by uuid references public.members(id) on delete set null
);
create index if not exists round_games_round_idx on public.round_games (round_id);
create table if not exists public.wolf_holes (
  game_id uuid not null references public.round_games(id) on delete cascade,
  hole_number int not null check (hole_number between 1 and 18),
  wolf uuid not null,
  choice text not null check (choice in ('partner', 'lone', 'blind')),
  partner uuid,
  updated_by uuid references public.members(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (game_id, hole_number),
  check ((choice = 'partner') = (partner is not null))
);
create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  from_member uuid not null references public.members(id),
  to_member uuid not null references public.members(id),
  amount numeric(8,2) not null check (amount > 0 and amount <= 10000),
  source text not null check (source in ('game', 'manual')),
  source_id uuid,
  note text check (note is null or char_length(note) <= 140),
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  settled boolean not null default false,
  settled_at timestamptz,
  settled_by uuid references public.members(id) on delete set null,
  voided boolean not null default false,
  voided_at timestamptz,
  voided_by uuid references public.members(id) on delete set null,
  check (from_member <> to_member)
);
create index if not exists ledger_entries_people_idx on public.ledger_entries (from_member, to_member);

-- ---------------------------------------------------------------- helpers
create or replace function public.in_round(p_round uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.round_players where round_id = p_round and member_id = auth.uid());
$$;

-- Only the settings each game understands, each within sensible bounds. pct: handicap percentage (100 full, 0 straight up);
-- value: money per skin, bet or point.
create or replace function public.clean_game_settings(p_kind text, s jsonb) returns jsonb
language plpgsql immutable as $$
declare
  out jsonb; k text;
  pct int := coalesce(nullif(s->>'pct', '')::numeric, 100)::int;
  val numeric := round(coalesce(nullif(s->>'value', '')::numeric, 0), 2);
begin
  if pct not between 0 and 100 then raise exception 'Handicap percentage must be 0 to 100.'; end if;
  if val < 0 or val > 1000 then raise exception 'The amount must be 0 to 1000.'; end if;
  out := jsonb_build_object('pct', pct, 'value', val);
  if p_kind = 'skins' then out := out || jsonb_build_object('carryover', coalesce((s->>'carryover')::boolean, true)); end if;
  if p_kind = 'wolf' then
    foreach k in array array['teamWin', 'loneWin', 'loneLoss', 'blindWin', 'blindLoss', 'tie'] loop
      if s ? k then
        if (s->>k) !~ '^\d+$' or (s->>k)::int > 10 then raise exception 'Wolf points must be whole numbers from 0 to 10.'; end if;
        out := out || jsonb_build_object(k, (s->>k)::int);
      end if;
    end loop;
  end if;
  return out;
end $$;

-- ---------------------------------------------------------------- games
create or replace function public.add_game(p_round uuid, p_kind text, p_players uuid[], p_settings jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_n int := coalesce(array_length(p_players, 1), 0); v_id uuid; v_holes int;
begin
  if not public.in_round(p_round) then raise exception 'Only players in this round can add a game.'; end if;
  if p_kind not in ('skins', 'nassau', 'match', 'wolf') then raise exception 'Unknown game.'; end if;
  if (select count(distinct x) from unnest(p_players) x) <> v_n then raise exception 'Each player can only be in a game once.'; end if;
  if exists (select 1 from unnest(p_players) x where not exists (select 1 from public.round_players rp where rp.round_id = p_round and rp.member_id = x)) then
    raise exception 'Everyone in a game must be playing in this round.'; end if;
  if (p_kind = 'skins' and v_n not between 2 and 8) or (p_kind in ('nassau', 'match') and v_n <> 2) or (p_kind = 'wolf' and v_n not between 3 and 4) then
    raise exception 'Wrong number of players for this game (skins 2 to 8, Nassau and match play 2, Wolf 3 or 4).'; end if;
  select holes_played into v_holes from public.rounds where id = p_round;
  if p_kind = 'nassau' and v_holes <> 18 then raise exception 'Nassau needs an 18-hole round.'; end if;
  if (select count(*) from public.round_games where round_id = p_round) >= 6 then raise exception 'A round can have up to 6 games.'; end if;
  insert into public.round_games (round_id, kind, settings, players, created_by)
  values (p_round, p_kind, public.clean_game_settings(p_kind, coalesce(p_settings, '{}'::jsonb)), p_players, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.update_game_settings(p_game uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare g public.round_games;
begin
  select * into g from public.round_games where id = p_game; if not found then raise exception 'That game was not found.'; end if;
  if not public.in_round(g.round_id) then raise exception 'Only players in this round can change a game.'; end if;
  if g.settled_at is not null then raise exception 'This game has been settled.'; end if;
  update public.round_games set settings = public.clean_game_settings(g.kind, coalesce(p_settings, '{}'::jsonb)) where id = p_game;
end $$;

create or replace function public.remove_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g public.round_games;
begin
  select * into g from public.round_games where id = p_game; if not found then raise exception 'That game was not found.'; end if;
  if not public.in_round(g.round_id) then raise exception 'Only players in this round can remove a game.'; end if;
  if g.settled_at is not null then raise exception 'This game has been settled, so it stays.'; end if;
  delete from public.round_games where id = p_game;
end $$;

-- The Wolf's call on a hole: partner (with who), lone, or blind. A null choice clears the call.
create or replace function public.set_wolf_hole(p_game uuid, p_hole int, p_wolf uuid, p_choice text, p_partner uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g public.round_games; r public.rounds;
begin
  select * into g from public.round_games where id = p_game; if not found or g.kind <> 'wolf' then raise exception 'That Wolf game was not found.'; end if;
  if not public.in_round(g.round_id) then raise exception 'Only players in this round can do this.'; end if;
  if g.settled_at is not null then raise exception 'This game has been settled.'; end if;
  select * into r from public.rounds where id = g.round_id;
  if p_hole not between 1 and 18 or (r.holes_played = 9 and ((r.start_hole = 1 and p_hole > 9) or (r.start_hole = 10 and p_hole < 10))) then raise exception 'That hole is not part of this round.'; end if;
  if p_choice is null then delete from public.wolf_holes where game_id = p_game and hole_number = p_hole; return; end if;
  if p_choice not in ('partner', 'lone', 'blind') then raise exception 'The Wolf picks a partner, goes lone, or goes blind.'; end if;
  if not (p_wolf = any (g.players)) then raise exception 'The Wolf must be in this game.'; end if;
  if p_choice = 'partner' and (p_partner is null or p_partner = p_wolf or not (p_partner = any (g.players))) then raise exception 'Pick a partner from the other players in this game.'; end if;
  insert into public.wolf_holes (game_id, hole_number, wolf, choice, partner, updated_by)
  values (p_game, p_hole, p_wolf, p_choice, case when p_choice = 'partner' then p_partner end, auth.uid())
  on conflict (game_id, hole_number) do update set wolf = excluded.wolf, choice = excluded.choice, partner = excluded.partner, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- Settle a finished game: the app works out who owes whom with the game's rules and sends the payments; they go on the tab.
-- p_entries: [{ from, to, amount }]. Only once per game, only after the round is finished, only between players in the game.
create or replace function public.settle_game(p_game uuid, p_entries jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare g public.round_games; e jsonb; n int := 0;
begin
  select * into g from public.round_games where id = p_game for update; if not found then raise exception 'That game was not found.'; end if;
  if not public.in_round(g.round_id) then raise exception 'Only players in this round can settle a game.'; end if;
  if g.settled_at is not null then raise exception 'This game has already been settled.'; end if;
  if (select status from public.rounds where id = g.round_id) <> 'complete' then raise exception 'Finish the round before settling up.'; end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) > 28 then raise exception 'Bad list of payments.'; end if;
  for e in select * from jsonb_array_elements(p_entries) loop
    if not ((e->>'from')::uuid = any (g.players)) or not ((e->>'to')::uuid = any (g.players)) or (e->>'from') = (e->>'to') then raise exception 'Payments must be between players in this game.'; end if;
    if (e->>'amount')::numeric <= 0 or (e->>'amount')::numeric > 10000 or (e->>'amount')::numeric <> round((e->>'amount')::numeric, 2) then raise exception 'Each payment must be more than 0 and at most 10000.'; end if;
    insert into public.ledger_entries (from_member, to_member, amount, source, source_id, note, created_by)
    values ((e->>'from')::uuid, (e->>'to')::uuid, (e->>'amount')::numeric, 'game', g.id,
            left(initcap(g.kind) || ' on ' || coalesce((select c.name from public.rounds r join public.courses c on c.id = r.course_id where r.id = g.round_id), 'a round'), 140), auth.uid());
    n := n + 1;
  end loop;
  update public.round_games set settled_at = now(), settled_by = auth.uid() where id = p_game;
  return n;
end $$;

-- ---------------------------------------------------------------- the tab
create or replace function public.add_ledger_entry(p_from uuid, p_to uuid, p_amount numeric, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_member() then raise exception 'Only members can do this.'; end if;
  if auth.uid() <> p_from and auth.uid() <> p_to then raise exception 'You can only add an entry you are part of.'; end if;
  if p_from = p_to then raise exception 'Pick two different people.'; end if;
  if not exists (select 1 from public.members where id = p_from) or not exists (select 1 from public.members where id = p_to) then raise exception 'Both people must be members.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000 then raise exception 'The amount must be more than 0 and at most 10000.'; end if;
  if p_note is not null and char_length(p_note) > 140 then raise exception 'Keep the note to 140 characters.'; end if;
  insert into public.ledger_entries (from_member, to_member, amount, source, note, created_by)
  values (p_from, p_to, round(p_amount, 2), 'manual', nullif(btrim(p_note), ''), auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- Either person on an entry can mark it paid (or not paid after all).
create or replace function public.set_ledger_settled(p_entry uuid, p_settled boolean) returns void
language plpgsql security definer set search_path = public as $$
declare l public.ledger_entries;
begin
  select * into l from public.ledger_entries where id = p_entry; if not found then raise exception 'That entry was not found.'; end if;
  if auth.uid() not in (l.from_member, l.to_member) and not public.is_admin() then raise exception 'Only the two people on this entry can do this.'; end if;
  if l.voided then raise exception 'This entry was voided.'; end if;
  update public.ledger_entries set settled = coalesce(p_settled, false), settled_at = case when p_settled then now() end, settled_by = case when p_settled then auth.uid() end where id = p_entry;
end $$;

-- A mistake is voided, never deleted: either person on it, whoever added it, or an admin.
create or replace function public.void_ledger_entry(p_entry uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l public.ledger_entries;
begin
  select * into l from public.ledger_entries where id = p_entry; if not found then raise exception 'That entry was not found.'; end if;
  if auth.uid() not in (l.from_member, l.to_member) and auth.uid() is distinct from l.created_by and not public.is_admin() then raise exception 'Only the people on this entry can void it.'; end if;
  update public.ledger_entries set voided = true, voided_at = now(), voided_by = auth.uid() where id = p_entry;
end $$;

-- ---------------------------------------------------------------- who can see and change what
alter table public.round_games enable row level security;
alter table public.wolf_holes enable row level security;
alter table public.ledger_entries enable row level security;
drop policy if exists round_games_read on public.round_games;
create policy round_games_read on public.round_games for select using (public.is_member());
drop policy if exists wolf_holes_read on public.wolf_holes;
create policy wolf_holes_read on public.wolf_holes for select using (public.is_member());
drop policy if exists ledger_entries_read on public.ledger_entries;
create policy ledger_entries_read on public.ledger_entries for select using (public.is_member());

grant select on public.round_games, public.wolf_holes, public.ledger_entries to authenticated;
revoke all on public.round_games, public.wolf_holes, public.ledger_entries from anon;
grant select, insert, update, delete on public.round_games, public.wolf_holes, public.ledger_entries to service_role;

revoke all on function public.in_round(uuid), public.add_game(uuid, text, uuid[], jsonb), public.update_game_settings(uuid, jsonb), public.remove_game(uuid),
  public.set_wolf_hole(uuid, int, uuid, text, uuid), public.settle_game(uuid, jsonb), public.add_ledger_entry(uuid, uuid, numeric, text),
  public.set_ledger_settled(uuid, boolean), public.void_ledger_entry(uuid) from public, anon;
grant execute on function public.in_round(uuid), public.add_game(uuid, text, uuid[], jsonb), public.update_game_settings(uuid, jsonb), public.remove_game(uuid),
  public.set_wolf_hole(uuid, int, uuid, text, uuid), public.settle_game(uuid, jsonb), public.add_ledger_entry(uuid, uuid, numeric, text),
  public.set_ledger_settled(uuid, boolean), public.void_ledger_entry(uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wolf_holes') then
    alter publication supabase_realtime add table public.wolf_holes;
  end if;
end $$;
