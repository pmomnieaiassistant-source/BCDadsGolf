-- The Press V2, Phase 2: more ways to choose a ghost. Waiting for the owner's yes before it runs on the live database.
--   * A golfer's own past round added hole by hole (Home -> past rounds) can be a ghost on the same card. Rounds added
--     as a total only never can. Past rounds are private, so only their owner can use them.
--   * Agreed extra strokes for a ghost (-18 to 18) go on its course handicap at tee off, and stay with a par change.
--   * How the ghost was chosen (the way, the seed) is kept with the round for the record.
-- Rounds already played are not changed: existing ghosts get 0 extra strokes and keep their source.

alter table press.round_players
  add column ghost_past uuid references press.past_rounds(id),
  add column ghost_strokes int not null default 0 check (ghost_strokes between -18 and 18),
  add column ghost_draw jsonb check (ghost_draw is null or (jsonb_typeof(ghost_draw) = 'object' and pg_column_size(ghost_draw) < 2000));

-- A ghost replays exactly one past round: an app round or one of the owner's own past rounds.
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'press.round_players'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%ghost_source IS NOT NULL%' loop
    execute format('alter table press.round_players drop constraint %I', c);
  end loop;
end $$;
alter table press.round_players add constraint round_players_ghost_one_source
  check ((kind = 'ghost') = (num_nonnulls(ghost_source, ghost_past) = 1));
alter table press.round_players add constraint round_players_ghost_strokes_only_ghosts check (kind = 'ghost' or ghost_strokes = 0);

/** Keep only the plain facts of how a ghost was chosen: the way (one of five) and its seed. Anything else is dropped. */
create or replace function press.ghost_draw(p jsonb) returns jsonb
language sql immutable set search_path = pg_catalog as $$
  select case when jsonb_typeof(p) = 'object' and jsonb_typeof(p->'policy') = 'object'
      and p->'policy'->>'kind' in ('specific', 'random_recent', 'random_best_recorded', 'random_best_scores', 'weighted_recent') then
    jsonb_strip_nulls(jsonb_build_object(
      'policy', jsonb_strip_nulls(jsonb_build_object('kind', p->'policy'->>'kind',
        'n', case when jsonb_typeof(p->'policy'->'n') = 'number' then least(greatest((p->'policy'->>'n')::numeric::int, 1), 50) end,
        'of', case when jsonb_typeof(p->'policy'->'of') = 'number' then least(greatest((p->'policy'->>'of')::numeric::int, 1), 50) end)),
      'seed', left(p->>'seed', 120)))
  end
$$;

/**
 * Tee off. As before, plus: a ghost may replay one of my own hole-by-hole past rounds (ghost_past), may get agreed
 * extra strokes (ghost_strokes), and how it was chosen is kept (ghost_draw).
 */
create or replace function press.start_round(p jsonb) returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; l press.layouts; c press.courses; rid uuid := (p->>'id')::uuid; x jsonb; i int := 0;
  hs jsonb; un text[]; er numeric; es int; ep int; tw jsonb; tee jsonb; idx numeric; nm text; src press.rounds; sp press.round_players; pr press.past_rounds; gs int; gch int; n_live int := 0; g jsonb; hid text;
begin
  m := press.require_member();
  if rid is null then raise exception 'A round needs an id.'; end if;
  if exists (select 1 from press.rounds where id = rid) then
    if exists (select 1 from press.rounds where id = rid and created_by = m.id) then return rid; end if;
    raise exception 'That round id is already used.';
  end if;
  select * into l from press.layouts where id = (p->>'layout_id')::uuid;
  select * into c from press.courses where id = l.course_id and club_id = m.club_id;
  if c.id is null then raise exception 'Pick a course from the library.'; end if;
  select * into hs, un from press.holes_for(l.holes, coalesce(p->>'scope', 'all'), coalesce(p->'par_choices', '{}'));
  -- A tee with a second rating for its two-way holes: the choice changes the rating, so it is needed before tee off.
  if l.long_rating is not null then
    select h into tw from jsonb_array_elements(hs) h where jsonb_typeof(h->'altPar') = 'number' and (h->>'id') = any(un) limit 1;
    if tw is not null then
      raise exception 'Say whether hole % plays as par % or par % today. It changes the course rating.', tw->>'number', tw->>'par', tw->>'altPar';
    end if;
  end if;
  tee := case when l.rating is null then null else press.tee_json(l) end;
  select * into er, es, ep from press.rating_for(tee, hs);
  if jsonb_array_length(coalesce(p->'players', '[]')) not between 1 and 8 then raise exception 'A round has 1 to 8 players.'; end if;
  insert into press.rounds (id, club_id, created_by, layout_id, layout, scope, holes, par_choices, unresolved, play_date, time_zone, visibility)
    values (rid, m.club_id, m.id, l.id,
      jsonb_build_object('layoutId', l.id, 'version', l.version, 'courseName', c.name, 'holes', l.holes,
        'tee', tee),
      coalesce(p->>'scope', 'all'), hs, coalesce(p->'par_choices', '{}'), un,
      coalesce((p->>'play_date')::date, current_date), coalesce(p->>'time_zone', 'UTC'), coalesce(p->>'visibility', 'private'));
  for x in select * from jsonb_array_elements(p->'players') loop
    i := i + 1;
    if x->>'kind' = 'member' then
      select display_name into nm from press.members where id = (x->>'member_id')::uuid and club_id = m.club_id and status = 'active';
      if nm is null then raise exception 'A player is not an active member.'; end if;
      idx := press.current_index((x->>'member_id')::uuid);
      insert into press.round_players (round_id, pid, kind, member_id, name, index_at_start, course_handicap, can_score, ord)
        values (rid, x->>'pid', 'member', (x->>'member_id')::uuid, nm, idx, press.course_handicap(idx, er, es, ep, l.holes_count, jsonb_array_length(hs)), true, i);
      n_live := n_live + 1;
    elsif x->>'kind' = 'guest' then
      idx := (x->>'index')::numeric;
      if idx is not null and (idx < -10 or idx > 54) then raise exception 'A guest''s handicap index is from +10 to 54.'; end if;
      insert into press.round_players (round_id, pid, kind, name, index_at_start, course_handicap, can_score, ord)
        values (rid, x->>'pid', 'guest', btrim(x->>'name'), idx, press.course_handicap(idx, er, es, ep, l.holes_count, jsonb_array_length(hs)), true, i);
      n_live := n_live + 1;
    elsif x->>'kind' = 'ghost' then
      gs := coalesce((x->>'ghost_strokes')::int, 0);
      if gs not between -18 and 18 then raise exception 'Extra strokes for a ghost are a whole number from -18 to 18.'; end if;
      if x ? 'ghost_past' then
        -- One of my own rounds added by hand, hole by hole, on this same card. Never someone else's: they are private.
        select * into pr from press.past_rounds where id = (x->>'ghost_past')::uuid and member_id = m.id;
        if pr.id is null or pr.kind <> 'holes' then raise exception 'That past round cannot be used as a ghost.'; end if;
        if pr.layout_id <> l.id then raise exception 'A ghost must have played the same course and tees.'; end if;
        gch := press.course_handicap(pr.index_at_play, er, es, ep, l.holes_count, jsonb_array_length(hs));
        if gs <> 0 and gch is null then raise exception 'A ghost without a handicap on this tee cannot get extra strokes.'; end if;
        insert into press.round_players (round_id, pid, kind, name, index_at_start, course_handicap, can_score, ghost_past, ghost_owner, ghost_date, ghost_strokes, ghost_draw, ord)
          values (rid, x->>'pid', 'ghost', m.display_name, pr.index_at_play, gch + gs, false, pr.id, m.display_name, pr.play_date, gs, press.ghost_draw(x->'ghost_draw'), i);
        for hid in select h->>'id' from jsonb_array_elements(hs) h loop
          if jsonb_typeof(pr.gross->hid) <> 'number' or (pr.gross->>hid)::int not between 1 and 99 then raise exception 'That past round does not cover every hole of this round.'; end if;
          insert into press.ghost_cards (round_id, pid, hole_id, gross) values (rid, x->>'pid', hid, (pr.gross->>hid)::int);
        end loop;
        continue;
      end if;
      select * into src from press.rounds where id = (x->>'ghost_round')::uuid;
      if src.id is null or not press.can_view_round(src.id) or src.status <> 'finished' then raise exception 'That past round cannot be used as a ghost.'; end if;
      if src.layout_id <> l.id then raise exception 'A ghost must have played the same course and tees.'; end if;
      select * into sp from press.round_players where round_id = src.id and kind <> 'ghost'
        and (pid = x->>'ghost_pid' or (x->>'ghost_pid' is null and member_id = (x->>'ghost_member')::uuid));
      if sp.pid is null then raise exception 'That past round cannot be used as a ghost.'; end if;
      if sp.member_id is distinct from m.id and src.visibility <> 'club' then raise exception 'Not shared by its owner.'; end if;
      gch := press.course_handicap(sp.index_at_start, er, es, ep, l.holes_count, jsonb_array_length(hs));
      if gs <> 0 and gch is null then raise exception 'A ghost without a handicap on this tee cannot get extra strokes.'; end if;
      insert into press.round_players (round_id, pid, kind, name, index_at_start, course_handicap, can_score, ghost_source, ghost_owner, ghost_date, ghost_strokes, ghost_draw, ord)
        values (rid, x->>'pid', 'ghost', sp.name, sp.index_at_start, gch + gs, false, src.id, sp.name, src.play_date, gs, press.ghost_draw(x->'ghost_draw'), i);
      for hid in select h->>'id' from jsonb_array_elements(hs) h loop
        insert into press.ghost_cards (round_id, pid, hole_id, gross)
          select rid, x->>'pid', hid, s.gross from press.hole_scores s where s.round_id = src.id and s.pid = sp.pid and s.hole_id = hid and s.gross is not null;
        if not found then raise exception 'That past round does not cover every hole of this round.'; end if;
      end loop;
    else
      raise exception 'Unknown kind of player.';
    end if;
  end loop;
  if n_live = 0 then raise exception 'A ghost needs someone to play against.'; end if;
  for g in select * from jsonb_array_elements(coalesce(p->'games', '[]')) loop
    perform press.add_game(rid, (g->>'game_id')::uuid, g->>'format_id', g->>'ruleset', g->'settings',
      array(select jsonb_array_elements_text(g->'player_ids')), case when g ? 'hole_ids' then array(select jsonb_array_elements_text(g->'hole_ids')) end, 'start:' || (g->>'game_id'));
  end loop;
  update press.rounds set revision = 1 where id = rid; -- games chosen at Tee off are part of the first version
  return rid;
end $$;

create or replace function press.choose_par(p_round uuid, p_hole text, p_par int, p_request text) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; ch jsonb; hs jsonb; un text[]; er numeric; es int; ep int;
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, null);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  if r.created_by <> m.id then raise exception 'Only the scorekeeper can change the round''s par.' using errcode = '42501'; end if;
  if r.status <> 'in_progress' then raise exception 'This round is finished.'; end if;
  ch := r.par_choices || jsonb_build_object(p_hole, p_par);
  select * into hs, un from press.holes_for(r.layout->'holes', r.scope, ch);
  update press.rounds set holes = hs, unresolved = un, par_choices = ch, revision = revision + 1, updated_at = now() where id = p_round returning revision into r.revision;
  -- A tee with a second rating: the course handicaps follow the choice (each player's index at the start, the new rating).
  if jsonb_typeof(r.layout->'tee'->'long') = 'object' then
    select * into er, es, ep from press.rating_for(r.layout->'tee', hs);
    update press.round_players set course_handicap = press.course_handicap(index_at_start, er, es, ep, (r.layout->'tee'->>'holes')::int, jsonb_array_length(hs)) + ghost_strokes
      where round_id = p_round;
  end if;
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, hole_id, after) values (p_round, p_request, m.id, 'par', p_hole, to_jsonb(p_par));
  return r.revision;
end $$;

/** The round as the app sees it. As before, plus a ghost's extra strokes and how it was chosen. */
create or replace function press.round_state(p_round uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare r press.rounds; live text[]; out jsonb;
begin
  if not press.can_view_round(p_round) then raise exception 'No such round.'; end if;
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
        'seed', coalesce(p.ghost_draw->>'seed', ''), 'candidates', '[]'::jsonb,
        'gross', coalesce((select jsonb_object_agg(c.hole_id, c.gross) from press.ghost_cards c
            where c.round_id = r.id and c.pid = p.pid
              and not exists (select 1 from unnest(live) lp where not exists (select 1 from press.hole_scores s where s.round_id = r.id and s.pid = lp and s.hole_id = c.hole_id and s.gross is not null))), '{}')))
        from press.round_players p where p.round_id = r.id and p.kind = 'ghost'), '{}')
  ) into out;
  return out;
end $$;

-- The pool of rounds a ghost can replay: club and own app rounds (as before), then my own hole-by-hole past rounds.
create or replace function press.ghost_rounds_app(p_layout uuid) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'ownerId', p.member_id, 'ownerName', p.name, 'playDate', r.play_date, 'layoutId', r.layout_id, 'tee', r.layout->'tee',
      'holes', r.holes, 'indexAtPlay', p.index_at_start, 'source', 'app',
      'shareable', r.visibility = 'club',
      'gross', coalesce((select jsonb_object_agg(s.hole_id, s.gross) from press.hole_scores s where s.round_id = r.id and s.pid = p.pid and s.gross is not null), '{}'),
      'statsCoverage', coalesce((select count(*) filter (where s.putts is not null or s.tee_outcome <> 'unknown' or s.gir_source = 'explicit')::numeric / greatest(jsonb_array_length(r.holes), 1)
          from press.hole_scores s where s.round_id = r.id and s.pid = p.pid), 0))
    order by r.play_date desc, r.id), '[]')
  from press.rounds r join press.round_players p on p.round_id = r.id and p.kind = 'member'
  where r.layout_id = p_layout and r.status = 'finished' and press.can_view_round(r.id)
    and (p.member_id = (press.require_member()).id or r.visibility = 'club')
$$;

create or replace function press.ghost_rounds(p_layout uuid) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select press.ghost_rounds_app(p_layout) || coalesce((select jsonb_agg(jsonb_build_object(
      'id', x.id, 'ownerId', x.member_id, 'ownerName', m.display_name, 'playDate', x.play_date, 'layoutId', x.layout_id,
      'tee', (select case when l.rating is null then null else press.tee_json(l) end from press.layouts l where l.id = x.layout_id),
      'holes', x.holes, 'indexAtPlay', x.index_at_play, 'source', 'import_holes', 'shareable', false,
      'gross', x.gross, 'statsCoverage', 0) order by x.play_date desc, x.id)
    from press.past_rounds x join press.members m on m.id = x.member_id
    where x.layout_id = p_layout and x.kind = 'holes' and x.member_id = (press.require_member()).id), '[]'::jsonb)
$$;

revoke all on function press.ghost_draw(jsonb), press.ghost_rounds_app(uuid) from public;
revoke all on function press.ghost_rounds(uuid) from public;
grant execute on function press.ghost_rounds(uuid) to authenticated;
