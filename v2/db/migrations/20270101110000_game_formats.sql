-- The Press V2, Phase 2: the games the server accepts are a list, not a fixed check. Each game has an on/off switch the
-- server enforces (hiding a button in the app is not enough). Waiting for the owner's yes before it runs live.
-- The eight games already played stay on. The two new ones (four-ball and Sixes) start OFF; the owner turns each on.
-- Rounds already played are unchanged.

create table press.game_formats (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{1,30}$'),
  enabled boolean not null default false,
  live_decisions boolean not null default false, -- a golfer has to make calls during play (a ghost cannot)
  added_at timestamptz not null default now()
);
alter table press.game_formats enable row level security;
create policy game_formats_read on press.game_formats for select to authenticated using (true);
grant select on press.game_formats to authenticated;

insert into press.game_formats (id, enabled, live_decisions) values
  ('match', true, false), ('stroke', true, false), ('skins', true, false), ('nassau', true, false),
  ('stableford', true, false), ('vegas', true, false), ('wolf', true, true), ('snake', true, true),
  ('fourball', false, false), ('sixes', false, false);

do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'press.round_games'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%format_id%' loop
    execute format('alter table press.round_games drop constraint %I', c);
  end loop;
end $$;
alter table press.round_games add constraint round_games_format_known foreign key (format_id) references press.game_formats(id);

/** Add a game to a round. As before, plus: the game must be on the server's list and switched on. */
create or replace function press.add_game(p_round uuid, p_game uuid, p_format text, p_ruleset text, p_settings jsonb, p_players text[], p_holes text[], p_request text) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; holes text[]; f press.game_formats;
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, null);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  if r.created_by <> m.id then raise exception 'Only the scorekeeper can add a game.' using errcode = '42501'; end if;
  if r.status <> 'in_progress' then raise exception 'This round is finished.'; end if;
  select * into f from press.game_formats where id = p_format;
  if f.id is null then raise exception 'Unknown game.'; end if;
  if not f.enabled then raise exception 'That game is not switched on yet.'; end if;
  if p_ruleset is null or char_length(p_ruleset) not between 1 and 40 then raise exception 'Unknown game rules.'; end if;
  holes := coalesce(p_holes, array(select x->>'id' from jsonb_array_elements(r.holes) x));
  if cardinality(p_players) < 1 or exists (select 1 from unnest(p_players) x where not exists (select 1 from press.round_players where round_id = p_round and pid = x)) then
    raise exception 'A game player is not in this round.';
  end if;
  if (select count(distinct x) from unnest(p_players) x) <> cardinality(p_players) then raise exception 'A player is listed twice.'; end if;
  if exists (select 1 from unnest(holes) x where not exists (select 1 from jsonb_array_elements(r.holes) h where h->>'id' = x)) then
    raise exception 'A game hole is not part of this round.';
  end if;
  if f.live_decisions and exists (select 1 from press.round_players where round_id = p_round and pid = any(p_players) and kind = 'ghost') then
    raise exception 'A ghost cannot make live decisions in this game.';
  end if;
  insert into press.round_games (round_id, game_id, format_id, ruleset, settings, player_ids, hole_ids) values (p_round, p_game, p_format, p_ruleset, coalesce(p_settings, '{}'), p_players, holes);
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, after) values (p_round, p_request, m.id, 'game', to_jsonb(p_format));
  update press.rounds set revision = revision + 1, updated_at = now() where id = p_round returning revision into r.revision;
  return r.revision;
end $$;

/** The games switched on, for the app's game picker. */
create or replace function press.games_on() returns text[]
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(array_agg(id order by id), '{}') from press.game_formats where enabled and (press.require_member()).id is not null
$$;
revoke all on function press.games_on() from public;
grant execute on function press.games_on() to authenticated;

-- The compete function works out tournament matches from the golfers' round; it reads "picked up" calls from the
-- round's game events (a golfer who picked up does not count in four-ball). Read only, server key only.
grant select on press.game_events to service_role;
