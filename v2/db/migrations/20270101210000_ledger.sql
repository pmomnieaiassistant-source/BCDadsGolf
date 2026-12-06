-- The Press V2: the money ledger (owner's decision, 2026-12-06: "bets are a part of golf"; Splitwise for golf).
-- Waiting for the owner's yes; the switch `ledger` starts off and every ledger function refuses while it is off.
--
--   * Entries between members: a shared cost (someone paid, others owe their share), a bet (two sides, a stake each,
--     settled by marking the winner), the money from a staked game in a finished round (worked out by the `compete`
--     server function from the scores, never sent by a phone), and a payment (someone paid someone back).
--   * Every entry counts at once (owner's decision). Each has its own comment thread to argue it out; changes to an
--     entry (a bet's result, a game's amounts after a score correction, voiding) are noted in the thread.
--   * Who sees an entry (owner's decision): everyone named in it, and when it belongs to a round or a tournament,
--     everyone in that round or tournament.
--   * The club never holds or moves money: entries record who owes whom. Amounts are whole cents, at most $10,000 an
--     entry. Nothing is deleted: a mistake is voided (by whoever made it), with a reason, and stays in the history.
--   * Each member may add a Venmo username so others can open a payment to them with the amount filled in.

insert into press.features (id, enabled, note) values
  ('ledger', false, 'The money ledger: shared costs, bets, game stakes and settling up')
on conflict (id) do nothing;

alter table press.members add column venmo text check (venmo ~ '^[A-Za-z0-9_-]{5,30}$');

create table press.ledger_entries (
  id uuid primary key,
  club_id uuid not null references press.clubs(id),
  kind text not null check (kind in ('cost', 'bet', 'game', 'payment')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  amount_cents int not null check (amount_cents between 1 and 1000000), -- cost: total; bet: each person's stake; game: the stake; payment: amount
  data jsonb not null default '{}', -- cost {payer, shares}; bet {sides, winner, halved}; game {formatId, points}; payment {from, to}
  net jsonb not null default '{}', -- member id -> cents (positive = is owed); always balances to zero
  parties uuid[] not null, -- every member named in the entry
  round_id uuid references press.rounds(id),
  tournament_id uuid references press.tournaments(id),
  game_id uuid,
  status text not null check (status in ('open', 'final', 'void')),
  created_by uuid not null references press.members(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  void_by uuid references press.members(id),
  void_reason text check (void_reason is null or char_length(btrim(void_reason)) between 1 and 200),
  check (round_id is null or tournament_id is null),
  check ((kind = 'game') = (game_id is not null))
);
create index ledger_entries_parties on press.ledger_entries using gin (parties);
create index ledger_entries_round on press.ledger_entries (round_id) where round_id is not null;
create index ledger_entries_tour on press.ledger_entries (tournament_id) where tournament_id is not null;
create unique index ledger_entries_game on press.ledger_entries (round_id, game_id) where kind = 'game';

create table press.ledger_comments (
  id uuid primary key,
  entry_id uuid not null references press.ledger_entries(id),
  member_id uuid references press.members(id), -- null: a note the ledger wrote (a result, a change, a void)
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index ledger_comments_entry on press.ledger_comments (entry_id, created_at);

create table press.ledger_stakes (
  round_id uuid not null references press.rounds(id),
  game_id uuid not null,
  cents int not null check (cents between 1 and 1000000),
  set_by uuid not null references press.members(id),
  set_at timestamptz not null default now(),
  primary key (round_id, game_id)
);

alter table press.ledger_entries enable row level security;
alter table press.ledger_comments enable row level security;
alter table press.ledger_stakes enable row level security;
revoke all on press.ledger_entries, press.ledger_comments, press.ledger_stakes from public, anon, authenticated;
grant select on press.ledger_stakes to service_role; -- the compete function reads which games carry a stake

-- ------------------------------------------------------------------ who is in what

create or replace function press.require_ledger() returns press.members
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  if not press.feature_on('ledger') then raise exception 'The money ledger is not switched on.' using errcode = '42501'; end if;
  return m;
end $$;

-- The scorekeeper or a member playing in the round.
create or replace function press.ledger_in_round(p_round uuid, p_member uuid) returns boolean
language sql stable security definer set search_path = press, pg_temp as $$
  select exists (select 1 from press.rounds r where r.id = p_round and r.created_by = p_member)
      or exists (select 1 from press.round_players p where p.round_id = p_round and p.member_id = p_member)
$$;

-- The organiser, a captain or a golfer on a team.
create or replace function press.ledger_in_tour(p_tour uuid, p_member uuid) returns boolean
language sql stable security definer set search_path = press, pg_temp as $$
  select exists (
    select 1 from press.tournaments t
    where t.id = p_tour and (t.organizer = p_member or exists (
      select 1 from jsonb_array_elements(t.doc->'teams') tm where tm->>'captain' = p_member::text or tm->'players' ? p_member::text)))
$$;

create or replace function press.ledger_sees(e press.ledger_entries, p_member uuid) returns boolean
language sql stable security definer set search_path = press, pg_temp as $$
  select p_member = any(e.parties) or e.created_by = p_member
      or (e.round_id is not null and press.ledger_in_round(e.round_id, p_member))
      or (e.tournament_id is not null and press.ledger_in_tour(e.tournament_id, p_member))
$$;

-- Everyone named must be an active member of the club; an entry for a round or tournament may name only people in
-- it, and its maker must be in it; any other entry must name its maker.
create or replace function press.ledger_check_people(m press.members, p_parties uuid[], p_round uuid, p_tour uuid) returns void
language plpgsql stable security definer set search_path = press, pg_temp as $$
begin
  if p_round is not null and p_tour is not null then raise exception 'An entry belongs to a round or a tournament, not both.'; end if;
  if cardinality(p_parties) < 2 then raise exception 'An entry needs at least two people.'; end if;
  if cardinality(p_parties) > 24 then raise exception 'An entry can name at most 24 people.'; end if;
  if exists (select 1 from unnest(p_parties) x where not exists (select 1 from press.members mm where mm.id = x and mm.club_id = m.club_id and mm.status = 'active')) then
    raise exception 'Everyone in an entry must be a member of the club.';
  end if;
  if p_round is not null then
    if not exists (select 1 from press.rounds r where r.id = p_round and r.club_id = m.club_id) then raise exception 'No such round.'; end if;
    if not press.ledger_in_round(p_round, m.id) then raise exception 'Only people in this round can add to its money.' using errcode = '42501'; end if;
    if exists (select 1 from unnest(p_parties) x where not press.ledger_in_round(p_round, x)) then raise exception 'Everyone in it must be in this round.'; end if;
  elsif p_tour is not null then
    if not exists (select 1 from press.tournaments t where t.id = p_tour and t.club_id = m.club_id) then raise exception 'No such tournament.'; end if;
    if not press.ledger_in_tour(p_tour, m.id) then raise exception 'Only people in this tournament can add to its money.' using errcode = '42501'; end if;
    if exists (select 1 from unnest(p_parties) x where not press.ledger_in_tour(p_tour, x)) then raise exception 'Everyone in it must be in this tournament.'; end if;
  elsif not (m.id = any(p_parties)) then
    raise exception 'You can only add entries you are part of.' using errcode = '42501';
  end if;
end $$;

create or replace function press.ledger_name(p_member uuid) returns text
language sql stable security definer set search_path = press, pg_temp as $$ select display_name from press.members where id = p_member $$;

create or replace function press.ledger_note(p_entry uuid, p_body text) returns void
language sql security definer set search_path = press, pg_temp as $$
  insert into press.ledger_comments (id, entry_id, member_id, body) values (gen_random_uuid(), p_entry, null, left(p_body, 500))
$$;

-- ------------------------------------------------------------------ the money (mirrors src/domain/ledger/ledger.ts)

create or replace function press.ledger_clean(p_net jsonb) returns jsonb
language sql immutable set search_path = press, pg_temp as $$
  select coalesce(jsonb_object_agg(k, v order by k collate "C"), '{}') from jsonb_each(p_net) as x(k, v) where (v #>> '{}')::bigint <> 0
$$;

create or replace function press.ledger_add_to(p_net jsonb, p_id text, p_cents bigint) returns jsonb
language sql immutable set search_path = press, pg_temp as $$
  select p_net || jsonb_build_object(p_id, coalesce((p_net->>p_id)::bigint, 0) + p_cents)
$$;

-- A bet's money: losers pay their stake; winners share the pot evenly, spare cents to the first winners by id.
create or replace function press.ledger_bet_net(p_sides jsonb, p_amount int, p_winner int) returns jsonb
language plpgsql immutable set search_path = press, pg_temp as $$
declare n jsonb := '{}'; won text[]; lost text[]; pot bigint; base bigint; spare int; i int := 0; x text;
begin
  if p_winner is null then return '{}'; end if;
  won := array(select w from jsonb_array_elements_text(p_sides->p_winner) as t(w) order by w collate "C");
  lost := array(select jsonb_array_elements_text(p_sides->(1 - p_winner)));
  foreach x in array lost loop n := press.ledger_add_to(n, x, -p_amount); end loop;
  pot := p_amount::bigint * cardinality(lost);
  base := pot / cardinality(won); spare := pot - base * cardinality(won);
  foreach x in array won loop n := press.ledger_add_to(n, x, base + case when i < spare then 1 else 0 end); i := i + 1; end loop;
  return press.ledger_clean(n);
end $$;

create or replace function press.ledger_balanced(p_net jsonb) returns boolean
language sql immutable set search_path = press, pg_temp as $$
  select coalesce(sum((v #>> '{}')::bigint), 0) = 0 from jsonb_each(p_net) as x(k, v)
$$;

-- ------------------------------------------------------------------ writes

create or replace function press.ledger_title(p text) returns text
language plpgsql immutable set search_path = press, pg_temp as $$
begin
  if p is null or char_length(btrim(p)) not between 1 and 80 then raise exception 'Give it a name of up to 80 characters.'; end if;
  return btrim(p);
end $$;

-- An entry with this id already made by this member: a retry, so the same answer again.
create or replace function press.ledger_retry(p_id uuid, p_member uuid, p_kind text) returns boolean
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare e press.ledger_entries;
begin
  select * into e from press.ledger_entries where id = p_id;
  if e.id is null then return false; end if;
  if e.created_by <> p_member or e.kind <> p_kind then raise exception 'That entry id is taken.'; end if;
  return true;
end $$;

create or replace function press.ledger_add_cost(p_id uuid, p_title text, p_amount int, p_payer uuid, p_shares jsonb, p_round uuid default null, p_tour uuid default null) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; parties uuid[]; n jsonb := '{}'; k text; v jsonb;
begin
  m := press.require_ledger();
  if press.ledger_retry(p_id, m.id, 'cost') then return press.ledger_entry(p_id); end if;
  if p_amount is null or p_amount not between 1 and 1000000 then raise exception 'Enter an amount above zero, up to $10,000.'; end if;
  if p_shares is null or jsonb_typeof(p_shares) <> 'object' or p_shares = '{}' then raise exception 'Pick who is splitting it.'; end if;
  for k, v in select * from jsonb_each(p_shares) loop
    if k !~ '^[0-9a-f-]{36}$' then raise exception 'Pick who is splitting it.'; end if;
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <> floor((v #>> '{}')::numeric) or (v #>> '{}')::numeric < 0 then raise exception 'A share must be whole cents, not below zero.'; end if;
    n := press.ledger_add_to(n, k, -(v #>> '{}')::bigint);
  end loop;
  if (select sum((v2 #>> '{}')::bigint) from jsonb_each(p_shares) as y(k2, v2)) <> p_amount then raise exception 'The shares must add up to the amount.'; end if;
  n := press.ledger_clean(press.ledger_add_to(n, p_payer::text, p_amount));
  parties := array(select distinct x::uuid from (select p_payer::text as x union select jsonb_object_keys(p_shares)) s);
  perform press.ledger_check_people(m, parties, p_round, p_tour);
  insert into press.ledger_entries (id, club_id, kind, title, amount_cents, data, net, parties, round_id, tournament_id, status, created_by)
  values (p_id, m.club_id, 'cost', press.ledger_title(p_title), p_amount, jsonb_build_object('payer', p_payer, 'shares', p_shares), n, parties, p_round, p_tour, 'final', m.id);
  return press.ledger_entry(p_id);
end $$;

create or replace function press.ledger_add_bet(p_id uuid, p_title text, p_amount int, p_sides jsonb, p_round uuid default null, p_tour uuid default null) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; parties uuid[];
begin
  m := press.require_ledger();
  if press.ledger_retry(p_id, m.id, 'bet') then return press.ledger_entry(p_id); end if;
  if p_amount is null or p_amount not between 1 and 1000000 then raise exception 'Enter a stake above zero, up to $10,000.'; end if;
  if jsonb_typeof(p_sides) <> 'array' or jsonb_array_length(p_sides) <> 2
     or jsonb_typeof(p_sides->0) <> 'array' or jsonb_typeof(p_sides->1) <> 'array'
     or jsonb_array_length(p_sides->0) not between 1 and 12 or jsonb_array_length(p_sides->1) not between 1 and 12 then
    raise exception 'A bet needs someone on each side (at most 12 a side).';
  end if;
  if exists (select 1 from jsonb_array_elements((p_sides->0) || (p_sides->1)) x where jsonb_typeof(x) <> 'string' or x #>> '{}' !~ '^[0-9a-f-]{36}$') then raise exception 'Pick who is on each side.'; end if;
  parties := array(select (x #>> '{}')::uuid from jsonb_array_elements((p_sides->0) || (p_sides->1)) x);
  if (select count(distinct x) from unnest(parties) x) <> cardinality(parties) then raise exception 'Someone is on both sides, or listed twice.'; end if;
  perform press.ledger_check_people(m, parties, p_round, p_tour);
  insert into press.ledger_entries (id, club_id, kind, title, amount_cents, data, net, parties, round_id, tournament_id, status, created_by)
  values (p_id, m.club_id, 'bet', press.ledger_title(p_title), p_amount, jsonb_build_object('sides', p_sides, 'winner', null, 'halved', false), '{}', parties, p_round, p_tour, 'open', m.id);
  return press.ledger_entry(p_id);
end $$;

-- Mark who won a bet (0 or 1: the side), or halved (p_winner null). Anyone in the bet, or whoever made it; a result
-- can be changed, and every change is noted in the thread.
create or replace function press.ledger_settle_bet(p_id uuid, p_winner int) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; e press.ledger_entries; what text;
begin
  m := press.require_ledger();
  select * into e from press.ledger_entries where id = p_id and club_id = m.club_id for update;
  if e.id is null or e.kind <> 'bet' then raise exception 'No such bet.'; end if;
  if e.status = 'void' then raise exception 'This bet was voided.'; end if;
  if not (m.id = any(e.parties) or e.created_by = m.id) then raise exception 'Only someone in the bet can mark the result.' using errcode = '42501'; end if;
  if p_winner is not null and p_winner not in (0, 1) then raise exception 'Pick a side.'; end if;
  if e.status = 'final' and (e.data->'winner') is not distinct from to_jsonb(p_winner) and (p_winner is not null or (e.data->>'halved')::boolean) then return press.ledger_entry(p_id); end if;
  what := case when p_winner is null then 'halved'
    else (select string_agg(press.ledger_name((x #>> '{}')::uuid), ' & ') from jsonb_array_elements(e.data->'sides'->p_winner) x) || ' won' end;
  update press.ledger_entries set status = 'final', net = press.ledger_bet_net(e.data->'sides', e.amount_cents, p_winner),
    data = e.data || jsonb_build_object('winner', p_winner, 'halved', p_winner is null), updated_at = now() where id = p_id;
  perform press.ledger_note(p_id, format('%s marked it %s%s.', m.display_name, what, case when e.status = 'final' then ' (changed)' else '' end));
  return press.ledger_entry(p_id);
end $$;

-- Someone paid someone back. Either of the two can record it.
create or replace function press.ledger_pay(p_id uuid, p_from uuid, p_to uuid, p_amount int, p_title text default 'Paid') returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_ledger();
  if press.ledger_retry(p_id, m.id, 'payment') then return press.ledger_entry(p_id); end if;
  if p_amount is null or p_amount not between 1 and 1000000 then raise exception 'Enter an amount above zero, up to $10,000.'; end if;
  if p_from = p_to then raise exception 'A payment is between two different people.'; end if;
  if m.id not in (p_from, p_to) then raise exception 'Only the two people in a payment can record it.' using errcode = '42501'; end if;
  perform press.ledger_check_people(m, array[p_from, p_to], null, null);
  insert into press.ledger_entries (id, club_id, kind, title, amount_cents, data, net, parties, status, created_by)
  values (p_id, m.club_id, 'payment', press.ledger_title(coalesce(p_title, 'Paid')), p_amount, jsonb_build_object('from', p_from, 'to', p_to),
    press.ledger_clean(jsonb_build_object(p_from::text, p_amount, p_to::text, -p_amount)), array[p_from, p_to], 'final', m.id);
  return press.ledger_entry(p_id);
end $$;

-- Take an entry out of every balance. Kept, with the reason, in everyone's history. Whoever made it can void it; a
-- game's money, the round's scorekeeper.
create or replace function press.ledger_void(p_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; e press.ledger_entries;
begin
  m := press.require_ledger();
  select * into e from press.ledger_entries where id = p_id and club_id = m.club_id for update;
  if e.id is null or not press.ledger_sees(e, m.id) then raise exception 'No such entry.'; end if;
  if e.status = 'void' then return press.ledger_entry(p_id); end if;
  if not (e.created_by = m.id or (e.kind = 'game' and exists (select 1 from press.rounds r where r.id = e.round_id and r.created_by = m.id))) then
    raise exception 'Only whoever added it can void it. Say what is wrong in its comments.' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 200 then raise exception 'Say why, in up to 200 characters.'; end if;
  update press.ledger_entries set status = 'void', void_by = m.id, void_reason = btrim(p_reason), updated_at = now() where id = p_id;
  perform press.ledger_note(p_id, format('%s voided it: %s', m.display_name, btrim(p_reason)));
  return press.ledger_entry(p_id);
end $$;

create or replace function press.ledger_comment(p_id uuid, p_entry uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; e press.ledger_entries;
begin
  m := press.require_ledger();
  select * into e from press.ledger_entries where id = p_entry and club_id = m.club_id;
  if e.id is null or not press.ledger_sees(e, m.id) then raise exception 'No such entry.'; end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 500 then raise exception 'A comment is 1 to 500 characters.'; end if;
  insert into press.ledger_comments (id, entry_id, member_id, body) values (p_id, p_entry, m.id, btrim(p_body)) on conflict (id) do nothing;
  return press.ledger_entry(p_entry);
end $$;

create or replace function press.ledger_set_venmo(p_handle text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_ledger();
  if p_handle is not null and btrim(p_handle) <> '' and btrim(ltrim(btrim(p_handle), '@')) !~ '^[A-Za-z0-9_-]{5,30}$' then
    raise exception 'A Venmo username is 5 to 30 letters, numbers, dashes or underscores.';
  end if;
  update press.members set venmo = nullif(btrim(ltrim(btrim(coalesce(p_handle, '')), '@')), ''), updated_at = now() where id = m.id;
end $$;

-- A stake on a game in a round: the scorekeeper sets it; every golfer in the game must be a member. null removes it.
create or replace function press.ledger_set_stake(p_round uuid, p_game uuid, p_cents int) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; g press.round_games;
begin
  m := press.require_ledger();
  select * into r from press.rounds where id = p_round and club_id = m.club_id;
  if r.id is null then raise exception 'No such round.'; end if;
  if r.created_by <> m.id then raise exception 'Only the scorekeeper can set a stake.' using errcode = '42501'; end if;
  if r.status <> 'in_progress' then raise exception 'Stakes are set before the round is finished.'; end if;
  select * into g from press.round_games where round_id = p_round and game_id = p_game;
  if g.game_id is null then raise exception 'No such game.'; end if;
  if g.format_id not in ('match', 'stroke', 'skins', 'nassau', 'stableford', 'wolf', 'vegas', 'snake', 'fourball', 'sixes') then raise exception 'This game cannot carry a stake.'; end if;
  if exists (select 1 from press.round_players p where p.round_id = p_round and p.pid = any(g.player_ids) and (p.kind <> 'member' or p.member_id is null)) then
    raise exception 'A stake needs every golfer in the game to be a member.';
  end if;
  if p_cents is null then delete from press.ledger_stakes where round_id = p_round and game_id = p_game;
  elsif p_cents not between 1 and 1000000 then raise exception 'Enter a stake above zero, up to $10,000.';
  else insert into press.ledger_stakes (round_id, game_id, cents, set_by) values (p_round, p_game, p_cents, m.id)
       on conflict (round_id, game_id) do update set cents = excluded.cents, set_by = excluded.set_by, set_at = now();
  end if;
  return press.ledger_stakes(p_round);
end $$;

-- The money from a staked game in a finished round, worked out by the `compete` server function from the round's
-- scores with the app's own game rules (src/domain/ledger). Written once per game; worked out again when the round
-- is finished again after a correction (the change is noted in its thread). A voided game's money stays void.
create or replace function press.ledger_put_game(p_actor uuid, p_round uuid, p_game uuid, p_title text, p_format text, p_points jsonb, p_net jsonb) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare r press.rounds; s press.ledger_stakes; e press.ledger_entries; parties uuid[];
begin
  if not press.feature_on('ledger') then raise exception 'The money ledger is not switched on.'; end if;
  select * into r from press.rounds where id = p_round;
  if r.id is null or r.status <> 'finished' then raise exception 'Game money is worked out once the round is finished.'; end if;
  if not press.ledger_in_round(p_round, p_actor) then raise exception 'Only people in this round can do that.'; end if;
  select * into s from press.ledger_stakes where round_id = p_round and game_id = p_game;
  if s.round_id is null then raise exception 'This game has no stake.'; end if;
  if not press.ledger_balanced(p_net) then raise exception 'A game''s money must balance.'; end if;
  parties := array(select p.member_id from press.round_games g join press.round_players p on p.round_id = g.round_id and p.pid = any(g.player_ids)
                   where g.round_id = p_round and g.game_id = p_game and p.member_id is not null);
  if exists (select 1 from jsonb_object_keys(p_net) k where not (k::uuid = any(parties))) then raise exception 'Game money can only name the game''s golfers.'; end if;
  select * into e from press.ledger_entries where round_id = p_round and game_id = p_game and kind = 'game' for update;
  if e.id is null then
    insert into press.ledger_entries (id, club_id, kind, title, amount_cents, data, net, parties, round_id, game_id, status, created_by)
    values (gen_random_uuid(), r.club_id, 'game', press.ledger_title(p_title), s.cents, jsonb_build_object('formatId', p_format, 'points', p_points),
      press.ledger_clean(p_net), parties, p_round, p_game, 'final', p_actor);
  elsif e.status <> 'void' and (e.net is distinct from press.ledger_clean(p_net) or e.amount_cents <> s.cents) then
    update press.ledger_entries set net = press.ledger_clean(p_net), amount_cents = s.cents, data = jsonb_build_object('formatId', p_format, 'points', p_points), updated_at = now() where id = e.id;
    perform press.ledger_note(e.id, 'The amounts changed: the round''s scores or the stake were corrected.');
  end if;
end $$;

-- ------------------------------------------------------------------ reads

create or replace function press.ledger_json(e press.ledger_entries) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select jsonb_build_object('id', e.id, 'kind', e.kind, 'title', e.title, 'amountCents', e.amount_cents, 'data', e.data, 'net', e.net,
    'parties', to_jsonb(e.parties), 'roundId', e.round_id, 'tournamentId', e.tournament_id, 'gameId', e.game_id, 'status', e.status,
    'createdBy', e.created_by, 'createdAt', e.created_at, 'updatedAt', e.updated_at, 'voidReason', e.void_reason,
    'context', case when e.round_id is not null then (select l.layout->>'courseName' || ' · ' || to_char(l.play_date, 'Mon FMDD') from press.rounds l where l.id = e.round_id)
                    when e.tournament_id is not null then (select t.doc->>'name' from press.tournaments t where t.id = e.tournament_id) end,
    'comments', (select count(*) from press.ledger_comments c where c.entry_id = e.id and c.member_id is not null))
$$;

create or replace function press.ledger_people(p_club uuid) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', display_name, 'venmo', venmo) order by display_name), '[]')
  from press.members where club_id = p_club and status = 'active'
$$;

-- One entry and its thread, for anyone who may see it.
create or replace function press.ledger_entry(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members; e press.ledger_entries;
begin
  m := press.require_ledger();
  select * into e from press.ledger_entries where id = p_id and club_id = m.club_id;
  if e.id is null or not press.ledger_sees(e, m.id) then raise exception 'No such entry.'; end if;
  return press.ledger_json(e) || jsonb_build_object('thread', coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'by', c.member_id, 'name', press.ledger_name(c.member_id), 'body', c.body, 'at', c.created_at) order by c.created_at, c.id)
    from press.ledger_comments c where c.entry_id = p_id), '[]'));
end $$;

-- Home: every entry I am named in or made (my balances come from these), and the club's people (with Venmo names).
create or replace function press.ledger_home() returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_ledger();
  return jsonb_build_object('me', m.id, 'people', press.ledger_people(m.club_id), 'entries', coalesce((
    select jsonb_agg(press.ledger_json(e) order by e.created_at desc, e.id) from press.ledger_entries e
    where e.club_id = m.club_id and (m.id = any(e.parties) or e.created_by = m.id)), '[]'));
end $$;

-- A round's or a tournament's money, for anyone in it.
create or replace function press.ledger_for(p_round uuid, p_tour uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_ledger();
  if (p_round is null) = (p_tour is null) then raise exception 'Pick a round or a tournament.'; end if;
  if p_round is not null and not press.ledger_in_round(p_round, m.id) then raise exception 'Only people in this round can see its money.' using errcode = '42501'; end if;
  if p_tour is not null and not press.ledger_in_tour(p_tour, m.id) then raise exception 'Only people in this tournament can see its money.' using errcode = '42501'; end if;
  return jsonb_build_object('me', m.id, 'people', press.ledger_people(m.club_id), 'entries', coalesce((
    select jsonb_agg(press.ledger_json(e) order by e.created_at desc, e.id) from press.ledger_entries e
    where e.club_id = m.club_id and ((p_round is not null and e.round_id = p_round) or (p_tour is not null and e.tournament_id = p_tour))), '[]'),
    'stakes', case when p_round is not null then press.ledger_stakes(p_round) else '[]' end);
end $$;

create or replace function press.ledger_stakes(p_round uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_ledger();
  if not press.can_view_round(p_round) then raise exception 'No such round.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('gameId', game_id, 'cents', cents) order by game_id) from press.ledger_stakes where round_id = p_round), '[]');
end $$;

revoke all on function press.require_ledger(), press.ledger_in_round(uuid, uuid), press.ledger_in_tour(uuid, uuid), press.ledger_sees(press.ledger_entries, uuid),
  press.ledger_check_people(press.members, uuid[], uuid, uuid), press.ledger_name(uuid), press.ledger_note(uuid, text), press.ledger_clean(jsonb),
  press.ledger_add_to(jsonb, text, bigint), press.ledger_bet_net(jsonb, int, int), press.ledger_balanced(jsonb), press.ledger_title(text),
  press.ledger_retry(uuid, uuid, text), press.ledger_add_cost(uuid, text, int, uuid, jsonb, uuid, uuid), press.ledger_add_bet(uuid, text, int, jsonb, uuid, uuid),
  press.ledger_settle_bet(uuid, int), press.ledger_pay(uuid, uuid, uuid, int, text), press.ledger_void(uuid, text), press.ledger_comment(uuid, uuid, text),
  press.ledger_set_venmo(text), press.ledger_set_stake(uuid, uuid, int), press.ledger_put_game(uuid, uuid, uuid, text, text, jsonb, jsonb),
  press.ledger_json(press.ledger_entries), press.ledger_people(uuid), press.ledger_entry(uuid), press.ledger_home(), press.ledger_for(uuid, uuid),
  press.ledger_stakes(uuid) from public;
grant execute on function press.ledger_add_cost(uuid, text, int, uuid, jsonb, uuid, uuid), press.ledger_add_bet(uuid, text, int, jsonb, uuid, uuid),
  press.ledger_settle_bet(uuid, int), press.ledger_pay(uuid, uuid, uuid, int, text), press.ledger_void(uuid, text), press.ledger_comment(uuid, uuid, text),
  press.ledger_set_venmo(text), press.ledger_set_stake(uuid, uuid, int), press.ledger_entry(uuid), press.ledger_home(), press.ledger_for(uuid, uuid),
  press.ledger_stakes(uuid) to authenticated;
-- Only the compete server function writes a game's money, after working it out from the round.
grant execute on function press.ledger_put_game(uuid, uuid, uuid, text, text, jsonb, jsonb) to service_role;
