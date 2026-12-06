-- The Press V2: guest scorecards (part 1: rounds). A golfer who is not a member (a guest in a round) gets a link of their own. With it,
-- and no sign-in, they see the round (every card, the games and the standings) and enter their own scores only.
-- Waiting for the owner's yes; the switch `guest_links` starts off and every guest function refuses while it is off.
--
--   * The link carries a random token. Only its SHA-256 is stored (like invitations); the token is shown once, to the
--     member who made it. Sending a new link for the same guest turns the old one off.
--   * Who may make one: the round's scorekeeper or a member playing in it. Who may turn one off: the scorekeeper or
--     whoever made it. Never for a sealed match round.
--   * How long it works (owner's decision, 2026-12-06): scores can be entered while the round is in progress; the
--     link stops working 30 days after the round is finished, at once if the round is deleted, and 30 days after
--     the play date for a round never finished.
--   * A guest's score goes through the same checks as a member's (one shared function, below) and is recorded in the
--     audit history with the link it came through. Finished rounds stay closed: a guest can never reopen one.
--   * What a guest sees holds no member ids: the round's scorekeeper and every golfer's member id are left out.
--   * Fix found while building this: set_score let any member who could see a round change a guest's score (a null
--     comparison). Only the round's scorekeeper can now, which is what the app has always shown.

insert into press.features (id, enabled, note) values
  ('guest_links', false, 'Scorecard links for guests: no sign-in, see the round, enter only their own scores')
on conflict (id) do nothing;

create table press.guest_links (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references press.clubs(id),
  round_id uuid not null references press.rounds(id),
  pid text not null,
  token_hash bytea not null unique, -- sha256 of the token; the token itself is never stored or logged
  created_by uuid not null references press.members(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references press.members(id),
  last_used_at timestamptz,
  foreign key (round_id, pid) references press.round_players(round_id, pid)
);
create unique index guest_links_live on press.guest_links (round_id, pid) where revoked_at is null;
alter table press.guest_links enable row level security;
revoke all on press.guest_links from public, anon, authenticated;

-- A guest's change is recorded against the member who made the link, with the link itself named here.
alter table press.round_audit add column guest_link uuid references press.guest_links(id);

-- ------------------------------------------------------------------ one way to write a score

/**
 * The checks and the write shared by a member's score (set_score) and a guest's (guest_set_score). The caller has
 * locked the round, checked the request is new, that the round is in progress and that this card is theirs to change.
 * No grants: only those two functions run it.
 */
create or replace function press.score_apply(p_round uuid, p_pid text, p_hole text, p_patch jsonb, p_request text, p_before jsonb, p_actor uuid, p_guest uuid)
returns int language plpgsql security definer set search_path = press, pg_temp as $$
declare r press.rounds; h jsonb; par int; prev press.hole_scores; nxt press.hole_scores; k text; cur jsonb; had boolean; rev int;
begin
  select * into r from press.rounds where id = p_round;
  select x into h from jsonb_array_elements(r.holes) x where x->>'id' = p_hole;
  if h is null then raise exception 'That hole is not part of this round.'; end if;
  par := (h->>'par')::int;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'Unknown score field.'; end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('gross', 'putts', 'penalties', 'bunkerShots', 'teeDirection', 'teeOutcome', 'gir') then raise exception 'Unknown score field.'; end if;
  end loop;
  if p_patch ? 'gross' and p_patch->'gross' <> 'null' and not (jsonb_typeof(p_patch->'gross') = 'number' and (p_patch->>'gross')::numeric between 1 and 99 and (p_patch->>'gross')::numeric % 1 = 0) then
    raise exception 'A score must be a whole number from 1 to 99.';
  end if;
  select * into prev from press.hole_scores where round_id = p_round and pid = p_pid and hole_id = p_hole;
  had := found;
  -- Two phones, one hole: p_before holds what this phone saw for each field it changes. If the card now holds
  -- something else for that field (another phone changed it since), and not the same new value, refuse: the golfer
  -- chooses which to keep.
  if p_before is not null and jsonb_typeof(p_before) = 'object' then
    cur := jsonb_build_object('gross', prev.gross, 'putts', prev.putts, 'penalties', prev.penalties, 'bunkerShots', prev.bunker_shots,
      'teeDirection', coalesce(prev.tee_direction, 'unknown'), 'teeOutcome', coalesce(prev.tee_outcome, 'unknown'));
    for k in select jsonb_object_keys(p_patch) loop
      continue when k not in ('gross', 'putts', 'penalties', 'bunkerShots', 'teeDirection', 'teeOutcome') or not (p_before ? k);
      if (cur->k) is distinct from (p_before->k) and (cur->k) is distinct from (p_patch->k) then
        raise exception 'Hole %: changed on another phone since you entered this. Choose which to keep.', h->>'number' using errcode = '40001';
      end if;
    end loop;
  end if;
  if had then nxt := prev;
  else nxt := row(p_round, p_pid, p_hole, null, null, null, null, 'unknown', 'unknown', null, 'unknown', 0, p_actor, now())::press.hole_scores; end if;
  if p_patch ? 'gross' then nxt.gross := (p_patch->>'gross')::smallint; end if;
  if p_patch ? 'putts' then nxt.putts := (p_patch->>'putts')::smallint; end if;
  if p_patch ? 'penalties' then nxt.penalties := (p_patch->>'penalties')::smallint; end if;
  if p_patch ? 'bunkerShots' then nxt.bunker_shots := (p_patch->>'bunkerShots')::smallint; end if;
  if p_patch ? 'teeDirection' then nxt.tee_direction := p_patch->>'teeDirection'; end if;
  if p_patch ? 'teeOutcome' then nxt.tee_outcome := p_patch->>'teeOutcome'; end if;
  if p_patch ? 'gir' then
    nxt.gir_value := (p_patch->'gir'->>'value')::boolean;
    nxt.gir_source := case when nxt.gir_value is null then 'unknown' else 'explicit' end;
  end if;
  if par = 3 then nxt.tee_direction := 'na'; end if;
  if nxt.putts is not null and nxt.gross is not null and nxt.putts > nxt.gross then raise exception 'Putts cannot be more than the score.'; end if;
  if nxt.penalties is not null and nxt.gross is not null and nxt.penalties >= nxt.gross then raise exception 'Penalty strokes are part of the score, so they must be fewer than it.'; end if;
  if nxt.gir_source <> 'explicit' then
    if nxt.gross is not null and nxt.putts is not null then nxt.gir_value := nxt.gross - nxt.putts <= par - 2; nxt.gir_source := 'derived';
    else nxt.gir_value := null; nxt.gir_source := 'unknown'; end if;
  end if;
  nxt.revision := coalesce(prev.revision, 0) + 1; nxt.updated_by := p_actor; nxt.updated_at := now();
  insert into press.hole_scores values (nxt.*)
    on conflict (round_id, pid, hole_id) do update set gross = excluded.gross, putts = excluded.putts, penalties = excluded.penalties,
      bunker_shots = excluded.bunker_shots, tee_direction = excluded.tee_direction, tee_outcome = excluded.tee_outcome,
      gir_value = excluded.gir_value, gir_source = excluded.gir_source, revision = excluded.revision, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, pid, hole_id, before, after, guest_link)
    values (p_round, p_request, p_actor, 'score', p_pid, p_hole, to_jsonb(prev.gross), to_jsonb(nxt.gross), p_guest);
  update press.rounds set revision = revision + 1, updated_at = now() where id = p_round returning revision into rev;
  return rev;
end $$;

/** A member's score: the same checks and answers as before (one fix, below); the write itself is score_apply. */
create or replace function press.set_score(p_round uuid, p_pid text, p_hole text, p_patch jsonb, p_request text, p_expected int default null, p_before jsonb default null) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; pl press.round_players;
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, p_expected);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  if r.status <> 'in_progress' then raise exception 'This round is finished. Reopen it to change a score.'; end if;
  select * into pl from press.round_players where round_id = p_round and pid = p_pid;
  -- Fixed here: a guest has no member id, and "null = m.id" is neither true nor false, so the old test let any member
  -- who could see the round change a guest's card. Now only the scorekeeper can (as the app always said).
  if pl.pid is null or not pl.can_score or not (r.created_by = m.id or coalesce(pl.member_id = m.id, false)) then
    raise exception 'You cannot change this player''s card.' using errcode = '42501';
  end if;
  return press.score_apply(p_round, p_pid, p_hole, p_patch, p_request, p_before, m.id, null);
end $$;

-- ------------------------------------------------------------------ one way to read a round

/** The round in the app's Round shape, for a caller already checked. No grants: round_state and guest_view run it. */
create or replace function press.round_json(p_round uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare r press.rounds; live text[]; out jsonb;
begin
  select * into r from press.rounds where id = p_round;
  select array_agg(pid) into live from press.round_players where round_id = p_round and can_score;
  select jsonb_build_object(
    'schema', 1, 'id', r.id, 'createdBy', r.created_by, 'createdAt', r.created_at, 'playDate', r.play_date, 'timeZone', r.time_zone,
    'status', r.status, 'visibility', r.visibility, 'layout', r.layout, 'scope', r.scope, 'holes', r.holes, 'unresolved', to_jsonb(r.unresolved),
    'parChoices', r.par_choices, 'revision', r.revision, 'audit', '[]'::jsonb, 'seen', '[]'::jsonb,
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', p.pid, 'kind', p.kind, 'name', p.name, 'memberId', p.member_id, 'index', p.index_at_start,
        'courseHandicap', p.course_handicap, 'canScore', p.can_score) order by p.ord) from press.round_players p where p.round_id = r.id), '[]'),
    'scores', coalesce((select jsonb_object_agg(p.pid, coalesce((select jsonb_object_agg(s.hole_id, jsonb_build_object('holeId', s.hole_id, 'gross', s.gross, 'putts', s.putts,
        'penalties', s.penalties, 'bunkerShots', s.bunker_shots, 'teeDirection', s.tee_direction, 'teeOutcome', s.tee_outcome,
        'gir', jsonb_build_object('value', s.gir_value, 'source', s.gir_source), 'revision', s.revision)) from press.hole_scores s where s.round_id = r.id and s.pid = p.pid), '{}'))
        from press.round_players p where p.round_id = r.id and p.kind <> 'ghost'), '{}'),
    'games', coalesce((select jsonb_agg(jsonb_build_object('id', g.game_id, 'formatId', g.format_id, 'rulesetVersion', g.ruleset, 'settings', g.settings,
        'playerIds', to_jsonb(g.player_ids), 'holeIds', to_jsonb(g.hole_ids), 'createdAt', g.created_at,
        'events', coalesce((select jsonb_agg(e.event order by e.id) from press.game_events e where e.round_id = r.id and e.game_id = g.game_id), '[]')) order by g.created_at, g.game_id)
        from press.round_games g where g.round_id = r.id), '[]'),
    'ghosts', coalesce((select jsonb_object_agg(p.pid, jsonb_build_object('roundId', coalesce(p.ghost_source, p.ghost_past), 'ownerId', '', 'ownerName', p.ghost_owner, 'playDate', p.ghost_date,
        'indexAtPlay', p.index_at_start, 'strokes', p.ghost_strokes,
        'policy', coalesce(p.ghost_draw->'policy', jsonb_build_object('kind', 'specific', 'roundId', coalesce(p.ghost_source, p.ghost_past))),
        'seed', coalesce(p.ghost_draw->>'seed', p.ghost_sim->>'seed', ''), 'candidates', '[]'::jsonb,
        'tier', coalesce(p.ghost_tier, 'same_tees'), 'course', p.ghost_course, 'map', p.ghost_map, 'rated', p.ghost_rated, 'sim', p.ghost_sim,
        'gross', coalesce((select jsonb_object_agg(c.hole_id, c.gross) from press.ghost_cards c
            where c.round_id = r.id and c.pid = p.pid
              and not exists (select 1 from unnest(live) lp where not exists (select 1 from press.hole_scores s where s.round_id = r.id and s.pid = lp and s.hole_id = c.hole_id and s.gross is not null))), '{}')))
        from press.round_players p where p.round_id = r.id and p.kind = 'ghost'), '{}')
  ) into out;
  return out;
end $$;

/** The whole round for a member allowed to see it: unchanged for the app. */
create or replace function press.round_state(p_round uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
begin
  if not press.can_view_round(p_round) then raise exception 'No such round.'; end if;
  return press.round_json(p_round);
end $$;

-- ------------------------------------------------------------------ guest links

/**
 * When a round's guest links stop working: 30 days after it was finished; at once when it was deleted (the app's
 * "Delete round" sets the status abandoned); 30 days after its play date while it is still in progress.
 */
create or replace function press.guest_link_until(p_round uuid) returns timestamptz
language sql stable security definer set search_path = press, pg_temp as $$
  select case when r.status = 'in_progress' then (r.play_date + 31)::timestamp at time zone 'UTC'
    when r.status = 'abandoned' then coalesce((select max(a.at) from press.round_audit a where a.round_id = r.id and a.kind = 'status'), r.updated_at)
    else coalesce((select max(a.at) from press.round_audit a where a.round_id = r.id and a.kind = 'status'), r.updated_at) + interval '30 days' end
  from press.rounds r where r.id = p_round
$$;

create or replace function press.round_sealed(p_round uuid) returns boolean
language sql stable security definer set search_path = press, pg_temp as $$
  select exists (select 1 from press.round_seals s where s.round_id = p_round and s.active)
$$;

/** The live link for a token, or a refusal in plain words. Every reason gives the same answer to the guest. */
create or replace function press.guest_link_for(p_token text) returns press.guest_links
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare l press.guest_links;
begin
  if not press.feature_on('guest_links') then raise exception 'Guest scorecards are switched off.' using errcode = 'P0001'; end if;
  if p_token is not null and p_token ~ '^[0-9a-f]{64}$' then
    select * into l from press.guest_links where token_hash = press.token_hash(p_token);
  end if;
  if l.id is null or l.revoked_at is not null or now() > press.guest_link_until(l.round_id) or press.round_sealed(l.round_id)
     or not exists (select 1 from press.members m where m.id = l.created_by and m.status = 'active') then
    raise exception 'This scorecard link has expired or been turned off. Ask for a new one.' using errcode = 'P0001';
  end if;
  return l;
end $$;

/**
 * What a guest sees: which card is theirs, until when the link works, and the round. Member ids are left out (the
 * scorekeeper, each golfer's member id and who made each game decision).
 */
create or replace function press.guest_view(p_token text) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare l press.guest_links; s jsonb;
begin
  l := press.guest_link_for(p_token);
  update press.guest_links set last_used_at = now() where id = l.id and (last_used_at is null or last_used_at < now() - interval '5 minutes');
  return jsonb_build_object('pid', l.pid, 'until', press.guest_link_until(l.round_id), 'round', press.round_for_guest(l.round_id));
end $$;

/** The round as a guest may see it: everything but member ids (the scorekeeper, golfers' ids, who made each decision). */
create or replace function press.round_for_guest(p_round uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare s jsonb := press.round_json(p_round);
begin
  return s || jsonb_build_object('createdBy', '',
    'participants', coalesce((select jsonb_agg(p || jsonb_build_object('memberId', null) order by i) from jsonb_array_elements(s->'participants') with ordinality x(p, i)), '[]'),
    'games', coalesce((select jsonb_agg(g || jsonb_build_object('events', coalesce((select jsonb_agg(case when jsonb_typeof(e) = 'object' and e ? 'by' then e || jsonb_build_object('by', '') else e end order by j)
        from jsonb_array_elements(g->'events') with ordinality y(e, j)), '[]')) order by i) from jsonb_array_elements(s->'games') with ordinality x(g, i)), '[]'));
end $$;

/** A guest enters their own score. Only their own card, only while the round is in progress. Answers with guest_view. */
create or replace function press.guest_set_score(p_token text, p_hole text, p_patch jsonb, p_request text, p_before jsonb default null) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare l press.guest_links; r press.rounds; pl press.round_players;
begin
  l := press.guest_link_for(p_token);
  select * into r from press.rounds where id = l.round_id for update;
  if not exists (select 1 from press.round_requests where round_id = r.id and request_id = p_request) then
    if r.status <> 'in_progress' then raise exception 'This round is finished, so scores can no longer change.' using errcode = 'P0001'; end if;
    select * into pl from press.round_players where round_id = r.id and pid = l.pid;
    if pl.pid is null or not pl.can_score or pl.kind <> 'guest' then raise exception 'You cannot change this card.' using errcode = '42501'; end if;
    perform press.score_apply(r.id, l.pid, p_hole, p_patch, p_request, p_before, l.created_by, l.id);
  end if;
  return press.guest_view(p_token);
end $$;

/** A member makes a link for a guest in the round. Returns the token, once. A new link turns the old one off. */
create or replace function press.guest_link_create(p_round uuid, p_pid text) returns text
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; pl press.round_players; t text := press.new_token();
begin
  m := press.require_member();
  if not press.feature_on('guest_links') then raise exception 'Guest scorecards are switched off.' using errcode = 'P0001'; end if;
  select * into r from press.rounds where id = p_round for update;
  if r.id is null or not press.can_view_round(p_round) then raise exception 'No such round.'; end if;
  if not (r.created_by = m.id or exists (select 1 from press.round_players p where p.round_id = r.id and p.member_id = m.id)) then
    raise exception 'Only the scorekeeper or a golfer in this round can send a guest their card.' using errcode = '42501';
  end if;
  if press.round_sealed(p_round) then raise exception 'A sealed match round cannot be shared.'; end if;
  select * into pl from press.round_players where round_id = p_round and pid = p_pid;
  if pl.pid is null or pl.kind <> 'guest' then raise exception 'Only a guest gets a scorecard link. Members sign in.'; end if;
  if now() > press.guest_link_until(p_round) then raise exception 'This round finished more than 30 days ago.'; end if;
  update press.guest_links set revoked_at = now(), revoked_by = m.id where round_id = p_round and pid = p_pid and revoked_at is null;
  insert into press.guest_links (club_id, round_id, pid, token_hash, created_by) values (r.club_id, r.id, p_pid, press.token_hash(t), m.id);
  return t;
end $$;

/** The round's live guest links, for a member who can see the round: who has one, who made it, when it was last opened. */
create or replace function press.guest_link_list(p_round uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  if not press.feature_on('guest_links') then raise exception 'Guest scorecards are switched off.' using errcode = 'P0001'; end if;
  if not press.can_view_round(p_round) then raise exception 'No such round.'; end if;
  return jsonb_build_object('until', press.guest_link_until(p_round), 'links', coalesce((select jsonb_agg(jsonb_build_object('pid', l.pid, 'createdAt', l.created_at,
      'by', mm.display_name, 'mine', l.created_by = m.id, 'lastUsedAt', l.last_used_at) order by l.created_at)
    from press.guest_links l join press.members mm on mm.id = l.created_by where l.round_id = p_round and l.revoked_at is null), '[]'));
end $$;

/** Turn a guest's link off: the round's scorekeeper or whoever made it. */
create or replace function press.guest_link_stop(p_round uuid, p_pid text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  update press.guest_links l set revoked_at = now(), revoked_by = m.id
    where l.round_id = p_round and l.pid = p_pid and l.revoked_at is null
      and (l.created_by = m.id or exists (select 1 from press.rounds r where r.id = p_round and r.created_by = m.id));
  if not found then raise exception 'There is no link you can turn off for this guest.' using errcode = '42501'; end if;
end $$;

revoke all on function press.score_apply(uuid, text, text, jsonb, text, jsonb, uuid, uuid), press.round_json(uuid), press.round_for_guest(uuid),
  press.guest_link_until(uuid), press.round_sealed(uuid), press.guest_link_for(text) from public, anon, authenticated;
revoke all on function press.guest_view(text), press.guest_set_score(text, text, jsonb, text, jsonb),
  press.guest_link_create(uuid, text), press.guest_link_list(uuid), press.guest_link_stop(uuid, text) from public, anon, authenticated;
grant execute on function press.guest_view(text), press.guest_set_score(text, text, jsonb, text, jsonb) to anon, authenticated;
grant execute on function press.guest_link_create(uuid, text), press.guest_link_list(uuid), press.guest_link_stop(uuid, text) to authenticated;
