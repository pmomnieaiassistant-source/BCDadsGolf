-- The Press V2: a ghost from anywhere (the owner asked for it, 2026-12-05). There is always a ghost to play:
--   * a round on these tees (as before);
--   * a round on other tees of this course: hole for hole by number, its handicap worked out for the tees it played;
--   * a round on another course: each hole here matched one to one with a hole it played (the app's cross-course
--     pairing, by par and difficulty), its handicap worked out for that course;
--   * a simulated golfer of a chosen handicap: a made-up card from a seed and a stated model (press-sim-1).
-- For a real round the scores are always copied here from that round, never taken from the phone. A ghost's handicap
-- from elsewhere is its course handicap where it played plus the par of the holes it plays minus the par here, so it
-- stays fair against par here. Ghosts still never count in anyone's handicap, statistics or results.
-- Rounds already played are unchanged (their ghosts are on these tees).

alter table press.round_players
  add column ghost_tier text check (ghost_tier in ('same_tees', 'other_tees', 'other_course', 'simulated')),
  add column ghost_course text check (ghost_course is null or char_length(ghost_course) <= 120),
  add column ghost_map jsonb check (ghost_map is null or (jsonb_typeof(ghost_map) = 'object' and pg_column_size(ghost_map) < 4000)),
  add column ghost_rated jsonb check (ghost_rated is null or (jsonb_typeof(ghost_rated) = 'object' and pg_column_size(ghost_rated) < 12000)),
  add column ghost_sim jsonb check (ghost_sim is null or (jsonb_typeof(ghost_sim) = 'object' and pg_column_size(ghost_sim) < 500));
alter table press.round_players drop constraint round_players_ghost_one_source;
alter table press.round_players add constraint round_players_ghost_one_source
  check ((kind = 'ghost') = (num_nonnulls(ghost_source, ghost_past, ghost_sim) = 1));
alter table press.round_players add constraint round_players_ghost_fields_only_ghosts
  check (kind = 'ghost' or num_nonnulls(ghost_tier, ghost_course, ghost_map, ghost_rated, ghost_sim) = 0);

/**
 * A ghost's course handicap here when it played other tees or another course: its course handicap for the tees it
 * played (over the holes it plays here), plus the par of those holes, minus the par here. Null without a rating or index.
 */
create or replace function press.ghost_ch(p_index numeric, p_rated jsonb, p_live jsonb) returns int
language plpgsql immutable set search_path = press, pg_temp as $$
declare rr numeric; rs int; rp int; ch int;
begin
  select * into rr, rs, rp from press.rating_for(p_rated->'tee', p_rated->'holes');
  ch := press.course_handicap(p_index, rr, rs, rp, (p_rated->'tee'->>'holes')::int, jsonb_array_length(p_live));
  if ch is null then return null; end if;
  return ch + (select coalesce(sum((h->>'par')::int), 0) from jsonb_array_elements(p_rated->'holes') h)
            - (select coalesce(sum((h->>'par')::int), 0) from jsonb_array_elements(p_live) h);
end $$;

/**
 * Tee off. As before, plus a ghost from other tees or another course (ghost_map: which hole it played for each hole
 * here), or a simulated golfer (ghost_sim).
 */
create or replace function press.start_round(p jsonb) returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; l press.layouts; c press.courses; rid uuid := (p->>'id')::uuid; x jsonb; i int := 0;
  hs jsonb; un text[]; er numeric; es int; ep int; tw jsonb; tee jsonb; idx numeric; nm text; src press.rounds; sp press.round_players; pr press.past_rounds; gs int; gch int; n_live int := 0; g jsonb; hid text;
  sl press.layouts; sim jsonb; src_holes jsonb; src_scores jsonb; src_tee jsonb; gmap jsonb; rated jsonb; tier text; gdate date;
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
      if x ? 'ghost_sim' then
        -- A simulated golfer: a made-up card of a chosen handicap, made on the phone from a seed and a stated model,
        -- checked here for shape and range. It is only ever this golfer's own practice opponent and counts nowhere.
        sim := x->'ghost_sim';
        if sim->>'model' is distinct from 'press-sim-1' then raise exception 'Unknown simulated golfer.'; end if;
        if jsonb_typeof(sim->'index') <> 'number' or (sim->>'index')::numeric not between -10 and 54 then raise exception 'A handicap index is a number from +10.0 to 54.0.'; end if;
        if jsonb_typeof(sim->'seed') <> 'string' or char_length(sim->>'seed') not between 1 and 100 then raise exception 'A simulated golfer needs its seed.'; end if;
        if jsonb_typeof(sim->'gross') <> 'object' or (select count(*) from jsonb_object_keys(sim->'gross')) <> jsonb_array_length(hs) then raise exception 'A simulated card covers every hole of this round.'; end if;
        idx := round((sim->>'index')::numeric, 1);
        gch := press.course_handicap(idx, er, es, ep, l.holes_count, jsonb_array_length(hs));
        if gs <> 0 and gch is null then raise exception 'A ghost without a handicap on this tee cannot get extra strokes.'; end if;
        insert into press.round_players (round_id, pid, kind, name, index_at_start, course_handicap, can_score, ghost_owner, ghost_date, ghost_strokes, ghost_tier, ghost_sim, ord)
          values (rid, x->>'pid', 'ghost', 'Simulated', idx, gch + gs, false, 'Simulated', coalesce((p->>'play_date')::date, current_date), gs, 'simulated',
            jsonb_build_object('model', sim->>'model', 'index', idx, 'seed', sim->>'seed'), i);
        for hid in select h->>'id' from jsonb_array_elements(hs) h loop
          if jsonb_typeof(sim->'gross'->hid) <> 'number' or (sim->'gross'->>hid)::numeric not between 1 and 15 or (sim->'gross'->>hid)::numeric % 1 <> 0 then
            raise exception 'A simulated card covers every hole of this round.';
          end if;
          insert into press.ghost_cards (round_id, pid, hole_id, gross) values (rid, x->>'pid', hid, (sim->'gross'->>hid)::int);
        end loop;
        continue;
      end if;
      src := null; pr := null;
      if x ? 'ghost_past' then
        -- One of my own rounds added by hand, hole by hole. Never someone else's: they are private.
        select * into pr from press.past_rounds where id = (x->>'ghost_past')::uuid and member_id = m.id;
        if pr.id is null or pr.kind <> 'holes' then raise exception 'That past round cannot be used as a ghost.'; end if;
        select * into sl from press.layouts where id = pr.layout_id;
        src_holes := pr.holes; src_scores := pr.gross; idx := pr.index_at_play; nm := m.display_name; gdate := pr.play_date;
        src_tee := case when sl.rating is null then null else press.tee_json(sl) end;
      else
        select * into src from press.rounds where id = (x->>'ghost_round')::uuid;
        if src.id is null or not press.can_view_round(src.id) or src.status <> 'finished' then raise exception 'That past round cannot be used as a ghost.'; end if;
        select * into sp from press.round_players where round_id = src.id and kind <> 'ghost'
          and (pid = x->>'ghost_pid' or (x->>'ghost_pid' is null and member_id = (x->>'ghost_member')::uuid));
        if sp.pid is null then raise exception 'That past round cannot be used as a ghost.'; end if;
        if sp.member_id is distinct from m.id and src.visibility <> 'club' then raise exception 'Not shared by its owner.'; end if;
        select * into sl from press.layouts where id = src.layout_id;
        src_holes := src.holes; idx := sp.index_at_start; nm := sp.name; gdate := src.play_date; src_tee := src.layout->'tee';
        src_scores := coalesce((select jsonb_object_agg(s.hole_id, s.gross) from press.hole_scores s where s.round_id = src.id and s.pid = sp.pid and s.gross is not null), '{}');
      end if;
      -- Which hole it played for each hole here. These tees: the same holes. Other tees here: the same hole numbers.
      -- Another course: any one-to-one match the phone worked out (by par and difficulty); the scores still come from
      -- the real round, here, never from the phone.
      if sl.id = l.id then
        tier := 'same_tees';
        gmap := (select jsonb_object_agg(h->>'id', h->>'id') from jsonb_array_elements(hs) h);
      else
        tier := case when sl.course_id = l.course_id then 'other_tees' else 'other_course' end;
        gmap := x->'ghost_map';
        if jsonb_typeof(gmap) <> 'object' or (select count(*) from jsonb_object_keys(gmap)) <> jsonb_array_length(hs)
          or (select count(distinct v) from jsonb_each_text(gmap) e(k, v)) <> jsonb_array_length(hs)
          or exists (select 1 from jsonb_array_elements(hs) h where jsonb_typeof(gmap->(h->>'id')) is distinct from 'string')
          or exists (select 1 from jsonb_each_text(gmap) e(k, v) where not exists (select 1 from jsonb_array_elements(src_holes) sh where sh->>'id' = e.v)) then
          raise exception 'That round cannot be matched to these holes.';
        end if;
        if tier = 'other_tees' and exists (select 1 from jsonb_array_elements(hs) h join jsonb_array_elements(src_holes) sh on sh->>'id' = gmap->>(h->>'id')
            where (sh->>'number') <> (h->>'number')) then
          raise exception 'On other tees of this course a ghost plays the same hole numbers.';
        end if;
      end if;
      rated := case when tier = 'same_tees' then null else jsonb_build_object('tee', src_tee,
        'holes', (select jsonb_agg(sh order by h.ord) from jsonb_array_elements(hs) with ordinality h(v, ord) join jsonb_array_elements(src_holes) sh on sh->>'id' = gmap->>(h.v->>'id'))) end;
      gch := case when rated is null then press.course_handicap(idx, er, es, ep, l.holes_count, jsonb_array_length(hs)) else press.ghost_ch(idx, rated, hs) end;
      if gs <> 0 and gch is null then raise exception 'A ghost without a handicap on this tee cannot get extra strokes.'; end if;
      insert into press.round_players (round_id, pid, kind, name, index_at_start, course_handicap, can_score, ghost_source, ghost_past, ghost_owner, ghost_date, ghost_strokes, ghost_draw,
          ghost_tier, ghost_course, ghost_map, ghost_rated, ord)
        values (rid, x->>'pid', 'ghost', nm, idx, gch + gs, false, src.id, pr.id, nm, gdate, gs, press.ghost_draw(x->'ghost_draw'),
          tier, case when tier = 'same_tees' then null else (select c2.name || ' · ' || sl.tee_name from press.courses c2 where c2.id = sl.course_id) end,
          case when tier = 'same_tees' then null else gmap end, rated, i);
      for hid in select h->>'id' from jsonb_array_elements(hs) h loop
        if jsonb_typeof(src_scores->(gmap->>hid)) <> 'number' or (src_scores->>(gmap->>hid))::int not between 1 and 99 then raise exception 'That past round does not cover every hole of this round.'; end if;
        insert into press.ghost_cards (round_id, pid, hole_id, gross) values (rid, x->>'pid', hid, (src_scores->>(gmap->>hid))::int);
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
      where round_id = p_round and ghost_rated is null;
  end if;
  -- A ghost from other tees or another course compares its par with the par here, so it follows every par choice.
  update press.round_players set course_handicap = press.ghost_ch(index_at_start, ghost_rated, hs) + ghost_strokes
    where round_id = p_round and ghost_rated is not null;
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, hole_id, after) values (p_round, p_request, m.id, 'par', p_hole, to_jsonb(p_par));
  return r.revision;
end $$;

/** The round as the app sees it. As before, plus where a ghost played, how its holes were matched, and a simulated golfer. */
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
        'seed', coalesce(p.ghost_draw->>'seed', p.ghost_sim->>'seed', ''), 'candidates', '[]'::jsonb,
        'tier', coalesce(p.ghost_tier, 'same_tees'), 'course', p.ghost_course, 'map', p.ghost_map, 'rated', p.ghost_rated, 'sim', p.ghost_sim,
        'gross', coalesce((select jsonb_object_agg(c.hole_id, c.gross) from press.ghost_cards c
            where c.round_id = r.id and c.pid = p.pid
              and not exists (select 1 from unnest(live) lp where not exists (select 1 from press.hole_scores s where s.round_id = r.id and s.pid = lp and s.hole_id = c.hole_id and s.gross is not null))), '{}')))
        from press.round_players p where p.round_id = r.id and p.kind = 'ghost'), '{}')
  ) into out;
  return out;
end $$;

/**
 * Every round I could play as a ghost, from any course: club and own finished app rounds, then my own hole-by-hole
 * past rounds; the newest 300 of each. The app sorts them by how close a match they are to the round being set up.
 */
create or replace function press.ghost_rounds_all() returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member(); -- first, so a stranger or a suspended member is refused, not answered with an empty list
  return (
  with me as (select m.id id),
  app as (
    select r.id, p.member_id, p.name, p.pid, r.play_date, r.layout_id, r.layout, r.holes, p.index_at_start, r.visibility, l.course_id, c.name course_name, l.tee_name
    from press.rounds r join press.round_players p on p.round_id = r.id and p.kind = 'member'
      join press.layouts l on l.id = r.layout_id join press.courses c on c.id = l.course_id
    where r.status = 'finished' and press.can_view_round(r.id) and (p.member_id = (select id from me) or r.visibility = 'club')
    order by r.play_date desc, r.id limit 300),
  mine as (
    select x.*, l.course_id, c.name lib_course, l.tee_name tee_label, case when l.rating is null then null else press.tee_json(l) end tee
    from press.past_rounds x join press.layouts l on l.id = x.layout_id join press.courses c on c.id = l.course_id
    where x.kind = 'holes' and x.member_id = (select id from me)
    order by x.play_date desc, x.id limit 300)
  select coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'ownerId', a.member_id, 'ownerName', a.name, 'playDate', a.play_date, 'layoutId', a.layout_id, 'courseId', a.course_id,
      'course', a.course_name || ' · ' || a.tee_name, 'tee', a.layout->'tee', 'holes', a.holes, 'indexAtPlay', a.index_at_start, 'source', 'app',
      'shareable', a.visibility = 'club',
      'gross', coalesce((select jsonb_object_agg(s.hole_id, s.gross) from press.hole_scores s where s.round_id = a.id and s.pid = a.pid and s.gross is not null), '{}'),
      'statsCoverage', coalesce((select count(*) filter (where s.putts is not null or s.tee_outcome <> 'unknown' or s.gir_source = 'explicit')::numeric / greatest(jsonb_array_length(a.holes), 1)
          from press.hole_scores s where s.round_id = a.id and s.pid = a.pid), 0)) order by a.play_date desc, a.id) from app a), '[]'::jsonb)
    || coalesce((select jsonb_agg(jsonb_build_object(
      'id', x.id, 'ownerId', x.member_id, 'ownerName', (select display_name from press.members where id = x.member_id), 'playDate', x.play_date,
      'layoutId', x.layout_id, 'courseId', x.course_id, 'course', x.lib_course || ' · ' || x.tee_label, 'tee', x.tee,
      'holes', x.holes, 'indexAtPlay', x.index_at_play, 'source', 'import_holes', 'shareable', false, 'gross', x.gross, 'statsCoverage', 0)
      order by x.play_date desc, x.id) from mine x), '[]'::jsonb));
end $$;

revoke all on function press.ghost_ch(numeric, jsonb, jsonb) from public;
revoke all on function press.ghost_rounds_all() from public;
grant execute on function press.ghost_rounds_all() to authenticated;
