-- The Press V2: guest scorecards, part 2: tournaments. A guest on a tournament team (a golfer who is not a member,
-- listed in the tournament's own `guests`) gets one link. With it, and no sign-in, they see the whole tournament
-- (teams, sessions, pairings, results, the team score, and how each match being scored from a round stands), and
-- open their own scorecard in any round their match is scored from, where they enter only their own scores.
-- Needs 20270101190000_guest_links (one write and one read shared with members' scores) and the same switch,
-- `guest_links`, which starts off. Waiting for the owner's yes.
--
--   * Only a hash of the token is stored; the token is shown once to whoever made the link; a new link for the same
--     guest turns the old one off. Made by the organiser, a captain or a member on a team; turned off by the
--     organiser or whoever made it.
--   * How long it works (owner's decision, 2026-12-06: 30 days after the last round is finished): 30 days after the
--     later of the tournament's last day and the last time one of its rounds was finished.
--   * Their own card: the round a match of theirs is linked to, at the place the member who linked it gave them (a
--     guest in that round, never a member). The same checks as any score; recorded with the link it came through.
--   * What a guest sees holds no member ids: every member id in the answer is swapped for a label ("member-0001")
--     with a list of the labels' names. Rounds show only the golfers playing in the tournament, and a sealed round
--     shows nothing.

create table press.tour_guest_links (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references press.clubs(id),
  tournament_id uuid not null references press.tournaments(id),
  guest_id text not null check (guest_id ~ '^guest-[a-z0-9]{8}$'),
  token_hash bytea not null unique, -- sha256 of the token; the token itself is never stored or logged
  created_by uuid not null references press.members(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references press.members(id),
  last_used_at timestamptz
);
create unique index tour_guest_links_live on press.tour_guest_links (tournament_id, guest_id) where revoked_at is null;
alter table press.tour_guest_links enable row level security;
revoke all on press.tour_guest_links from public, anon, authenticated;

alter table press.round_audit add column tour_guest_link uuid references press.tour_guest_links(id);

-- ------------------------------------------------------------------ helpers (no grants)

/** The rounds the tournament's matches are scored from. */
create or replace function press.tour_rounds(p_doc jsonb) returns setof uuid
language sql immutable set search_path = pg_catalog as $$
  select distinct (m->>'roundId')::uuid
  from jsonb_array_elements(coalesce(p_doc->'sessions', '[]')) s, jsonb_array_elements(coalesce(s->'matches', '[]')) m
  where m->>'roundId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

/** When a tournament's guest links stop: 30 days after the later of its last day and its last round being finished. */
create or replace function press.tour_link_until(p_tour uuid) returns timestamptz
language sql stable security definer set search_path = press, pg_temp as $$
  select greatest(((t.doc->>'endDate')::date + 1)::timestamp at time zone 'UTC',
      coalesce((select max(a.at) from press.round_audit a join press.rounds r on r.id = a.round_id
        where a.kind = 'status' and r.status = 'finished' and a.round_id in (select press.tour_rounds(t.doc))), '-infinity'::timestamptz)) + interval '30 days'
  from press.tournaments t where t.id = p_tour
$$;

/** The live link for a token, or the same plain refusal whatever the reason. */
create or replace function press.tour_link_for(p_token text) returns press.tour_guest_links
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare l press.tour_guest_links; d jsonb;
begin
  if not press.feature_on('guest_links') then raise exception 'Guest scorecards are switched off.' using errcode = 'P0001'; end if;
  if p_token is not null and p_token ~ '^[0-9a-f]{64}$' then
    select * into l from press.tour_guest_links where token_hash = press.token_hash(p_token);
  end if;
  if l.id is not null then select doc into d from press.tournaments where id = l.tournament_id; end if;
  if l.id is null or l.revoked_at is not null or now() > press.tour_link_until(l.tournament_id)
     or not exists (select 1 from jsonb_array_elements(coalesce(d->'guests', '[]')) g where g->>'id' = l.guest_id)
     or not exists (select 1 from press.members m where m.id = l.created_by and m.status = 'active') then
    raise exception 'This scorecard link has expired or been turned off. Ask for a new one.' using errcode = 'P0001';
  end if;
  return l;
end $$;

/** The guest's place in a round of the tournament (from the match that links it), or null. */
create or replace function press.tour_guest_pid(p_doc jsonb, p_guest text, p_round uuid) returns text
language sql immutable set search_path = pg_catalog as $$
  select m->'guestPids'->>p_guest
  from jsonb_array_elements(coalesce(p_doc->'sessions', '[]')) s, jsonb_array_elements(coalesce(s->'matches', '[]')) m
  where m->>'roundId' = p_round::text and m->'guestPids' ? p_guest
  limit 1
$$;

/** Swap every member id of the club in the answer for a label, and say whose each label is. */
create or replace function press.tour_scrub(p_club uuid, p_out jsonb) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare txt text := p_out::text; r record; n int := 0; lbl text; names jsonb := '{}';
begin
  for r in select id, display_name from press.members where club_id = p_club order by created_at, id loop
    if position(r.id::text in txt) > 0 then
      n := n + 1; lbl := 'member-' || lpad(n::text, 4, '0');
      txt := replace(txt, r.id::text, lbl);
      names := names || jsonb_build_object(lbl, r.display_name);
    end if;
  end loop;
  return txt::jsonb || jsonb_build_object('names', names);
end $$;

-- ------------------------------------------------------------------ what the guest calls (no sign-in)

/**
 * The whole tournament, for a guest: the tournament itself, which of their matches have a round to score in, and,
 * for each match still being played from a round, that round's scores for the golfers in the tournament only (so the
 * app works out how the match stands with the same rules the club's screens use). Sealed rounds show nothing.
 */
create or replace function press.tour_guest_view(p_token text) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare l press.tour_guest_links; t press.tournaments; golfers text[]; rounds jsonb; cards jsonb;
begin
  l := press.tour_link_for(p_token);
  update press.tour_guest_links set last_used_at = now() where id = l.id and (last_used_at is null or last_used_at < now() - interval '5 minutes');
  select * into t from press.tournaments where id = l.tournament_id;
  select array_agg(x) into golfers from (select jsonb_array_elements_text(tm->'players') x from jsonb_array_elements(t.doc->'teams') tm) y;
  -- Rounds of matches with no result yet: only the tournament's golfers in them.
  select coalesce(jsonb_object_agg(r.id, case when press.round_sealed(r.id) then jsonb_build_object('id', r.id, 'sealed', true) else jsonb_build_object(
      'id', r.id, 'scope', r.scope, 'status', r.status, 'holes', r.holes, 'sealed', false,
      'players', coalesce((select jsonb_agg(jsonb_build_object('pid', p.pid, 'memberId', p.member_id, 'name', p.name, 'courseHandicap', p.course_handicap) order by p.ord)
        from press.round_players p where p.round_id = r.id and p.kind <> 'ghost' and (p.member_id::text = any(golfers) or (p.member_id is null and p.pid in (
          select m->'guestPids'->>g from jsonb_array_elements(t.doc->'sessions') s, jsonb_array_elements(s->'matches') m, jsonb_object_keys(coalesce(m->'guestPids', '{}')) g where m->>'roundId' = r.id::text)))), '[]'),
      'gross', '{}'::jsonb, 'pickups', '[]'::jsonb) end), '{}')
    into rounds
    from press.rounds r
    where r.club_id = t.club_id and r.id in (select (m->>'roundId')::uuid from jsonb_array_elements(t.doc->'sessions') s, jsonb_array_elements(s->'matches') m
      where m->>'roundId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and coalesce(m->'result', 'null'::jsonb) = 'null'::jsonb);
  -- Scores and pick-ups for those golfers only.
  select coalesce(jsonb_object_agg(k, v || jsonb_build_object(
      'gross', coalesce((select jsonb_object_agg(pp->>'pid', coalesce((select jsonb_object_agg(h.hole_id, h.gross) from press.hole_scores h where h.round_id = (k)::uuid and h.pid = pp->>'pid' and h.gross is not null), '{}'))
        from jsonb_array_elements(v->'players') pp), '{}'),
      'pickups', coalesce((select jsonb_agg(jsonb_build_object('player', e.event->>'player', 'holeId', e.event->>'holeId')) from press.game_events e
        where e.round_id = (k)::uuid and e.event->>'type' = 'pickup' and e.event->>'player' in (select pp->>'pid' from jsonb_array_elements(v->'players') pp)), '[]'))
    ) filter (where not (v->>'sealed')::boolean), '{}') || coalesce(jsonb_object_agg(k, v) filter (where (v->>'sealed')::boolean), '{}')
    into rounds from jsonb_each(rounds) x(k, v);
  -- The guest's own cards: each match of theirs with a round, and their place in it.
  select coalesce(jsonb_agg(jsonb_build_object('matchId', m->>'id', 'session', s->>'name', 'roundId', m->>'roundId', 'pid', m->'guestPids'->>l.guest_id)), '[]') into cards
    from jsonb_array_elements(t.doc->'sessions') s, jsonb_array_elements(s->'matches') m
    where m->'guestPids' ? l.guest_id and m->>'roundId' is not null;
  return press.tour_scrub(t.club_id, jsonb_build_object('guestId', l.guest_id, 'until', press.tour_link_until(t.id),
    'tournament', (t.doc - 'seen'), 'rounds', rounds, 'cards', cards));
end $$;

/** A round of the guest's own match, to see and score: their place in it and the round, as a guest sees rounds. */
create or replace function press.tour_guest_round(p_token text, p_round uuid) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare l press.tour_guest_links; t press.tournaments; v_pid text;
begin
  l := press.tour_link_for(p_token);
  select * into t from press.tournaments where id = l.tournament_id;
  v_pid := press.tour_guest_pid(t.doc, l.guest_id, p_round);
  if v_pid is null or press.round_sealed(p_round) or not exists (select 1 from press.rounds r where r.id = p_round and r.club_id = t.club_id and r.status <> 'abandoned') then
    raise exception 'This round is not one of your matches.' using errcode = 'P0001';
  end if;
  return jsonb_build_object('pid', v_pid, 'until', press.tour_link_until(t.id), 'round', press.round_for_guest(p_round));
end $$;

/** The guest enters their own score in a round of their match, while it is in progress. Answers with tour_guest_round. */
create or replace function press.tour_guest_set_score(p_token text, p_round uuid, p_hole text, p_patch jsonb, p_request text, p_before jsonb default null) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare l press.tour_guest_links; t press.tournaments; r press.rounds; pl press.round_players; v_pid text;
begin
  l := press.tour_link_for(p_token);
  select * into t from press.tournaments where id = l.tournament_id;
  v_pid := press.tour_guest_pid(t.doc, l.guest_id, p_round);
  select * into r from press.rounds where id = p_round for update;
  if v_pid is null or r.id is null or r.club_id <> t.club_id or press.round_sealed(p_round) then
    raise exception 'This round is not one of your matches.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from press.round_requests where round_id = r.id and request_id = p_request) then
    if r.status <> 'in_progress' then raise exception 'This round is finished, so scores can no longer change.' using errcode = 'P0001'; end if;
    select * into pl from press.round_players x where x.round_id = r.id and x.pid = v_pid;
    if pl.pid is null or not pl.can_score or pl.kind <> 'guest' then raise exception 'You cannot change this card.' using errcode = '42501'; end if;
    perform press.score_apply(r.id, v_pid, p_hole, p_patch, p_request, p_before, l.created_by, null);
    update press.round_audit set tour_guest_link = l.id where round_id = r.id and request_id = p_request;
  end if;
  return press.tour_guest_round(p_token, p_round);
end $$;

-- ------------------------------------------------------------------ what members call

/** Make a link for a guest on the tournament. Returns the token, once. A new link turns the old one off. */
create or replace function press.tour_guest_link_create(p_tour uuid, p_guest text) returns text
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; t press.tournaments; tok text := press.new_token();
begin
  m := press.require_member();
  if not press.feature_on('guest_links') then raise exception 'Guest scorecards are switched off.' using errcode = 'P0001'; end if;
  select * into t from press.tournaments where id = p_tour for update;
  if t.id is null or t.club_id <> m.club_id then raise exception 'No such tournament.'; end if;
  if not (t.organizer = m.id or exists (select 1 from jsonb_array_elements(t.doc->'teams') tm where tm->>'captain' = m.id::text or tm->'players' ? m.id::text)) then
    raise exception 'Only the organiser, a captain or a golfer in the tournament can send a guest their link.' using errcode = '42501';
  end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(t.doc->'guests', '[]')) g where g->>'id' = p_guest) then raise exception 'That guest is not in this tournament.'; end if;
  if now() > press.tour_link_until(p_tour) then raise exception 'This tournament finished more than 30 days ago.'; end if;
  update press.tour_guest_links set revoked_at = now(), revoked_by = m.id where tournament_id = p_tour and guest_id = p_guest and revoked_at is null;
  insert into press.tour_guest_links (club_id, tournament_id, guest_id, token_hash, created_by) values (t.club_id, t.id, p_guest, press.token_hash(tok), m.id);
  return tok;
end $$;

/** The tournament's live guest links, for a member of its club. */
create or replace function press.tour_guest_link_list(p_tour uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  if not press.feature_on('guest_links') then raise exception 'Guest scorecards are switched off.' using errcode = 'P0001'; end if;
  if not exists (select 1 from press.tournaments t where t.id = p_tour and t.club_id = m.club_id) then raise exception 'No such tournament.'; end if;
  return jsonb_build_object('until', press.tour_link_until(p_tour), 'links', coalesce((select jsonb_agg(jsonb_build_object('pid', l.guest_id, 'createdAt', l.created_at,
      'by', mm.display_name, 'mine', l.created_by = m.id, 'lastUsedAt', l.last_used_at) order by l.created_at)
    from press.tour_guest_links l join press.members mm on mm.id = l.created_by where l.tournament_id = p_tour and l.revoked_at is null), '[]'));
end $$;

/** Turn a guest's link off: the organiser or whoever made it. */
create or replace function press.tour_guest_link_stop(p_tour uuid, p_guest text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  update press.tour_guest_links l set revoked_at = now(), revoked_by = m.id
    where l.tournament_id = p_tour and l.guest_id = p_guest and l.revoked_at is null
      and (l.created_by = m.id or exists (select 1 from press.tournaments t where t.id = p_tour and t.organizer = m.id));
  if not found then raise exception 'There is no link you can turn off for this guest.' using errcode = '42501'; end if;
end $$;

revoke all on function press.tour_rounds(jsonb), press.tour_link_until(uuid), press.tour_link_for(text), press.tour_guest_pid(jsonb, text, uuid),
  press.tour_scrub(uuid, jsonb) from public, anon, authenticated;
revoke all on function press.tour_guest_view(text), press.tour_guest_round(text, uuid), press.tour_guest_set_score(text, uuid, text, jsonb, text, jsonb),
  press.tour_guest_link_create(uuid, text), press.tour_guest_link_list(uuid), press.tour_guest_link_stop(uuid, text) from public, anon, authenticated;
grant execute on function press.tour_guest_view(text), press.tour_guest_round(text, uuid), press.tour_guest_set_score(text, uuid, text, jsonb, text, jsonb) to anon, authenticated;
grant execute on function press.tour_guest_link_create(uuid, text), press.tour_guest_link_list(uuid), press.tour_guest_link_stop(uuid, text) to authenticated;
