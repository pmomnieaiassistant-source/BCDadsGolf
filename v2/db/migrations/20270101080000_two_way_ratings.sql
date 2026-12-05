-- The Press V2: a second rating for tees with two-way holes. Some courses have a hole that plays as a par 4 or a
-- par 5 depending on the day (a sign at the entrance says which), and the club has the course rated both ways, so the
-- whole course is, say, a par 71 at one rating and a par 72 at another. A tee card can now carry that second rating;
-- Tee off asks which way the hole plays and uses the matching rating, and a par change during the round moves the
-- course handicaps with it. Additive: existing cards, rounds and scores are unchanged.

alter table press.layouts
  add column long_rating numeric(4,1) check (long_rating is null or long_rating between 25 and 85),
  add column long_slope int check (long_slope is null or long_slope between 55 and 155),
  add constraint layouts_long_pair check ((long_rating is null) = (long_slope is null)),
  add constraint layouts_long_needs_rating check (long_rating is null or rating is not null);

/** The tee as the app sees it. "long" (rating, slope and par with every two-way hole at its longer par) only when rated. */
create or replace function press.tee_json(l press.layouts) returns jsonb
language sql immutable set search_path = pg_catalog as $$
  select jsonb_build_object('teeId', l.id, 'name', l.tee_name, 'holes', l.holes_count, 'rating', l.rating, 'slope', l.slope, 'par', l.par)
    || case when l.long_rating is null then '{}'::jsonb else jsonb_build_object('long', jsonb_build_object('rating', l.long_rating, 'slope', l.long_slope,
         'par', l.par + (select count(*)::int from jsonb_array_elements(l.holes) h where jsonb_typeof(h->'altPar') = 'number'))) end
$$;

-- Must agree with ratingFor() in src/domain/golf/handicap.ts (a test checks both). p_played: the holes being played,
-- with this round's choices applied. The second rating applies only when every two-way hole being played is set long.
create or replace function press.rating_for(p_tee jsonb, p_played jsonb, out rating numeric, out slope int, out par int)
language plpgsql immutable set search_path = pg_catalog as $$
declare tw int; lng int;
begin
  if p_tee is null or jsonb_typeof(p_tee) <> 'object' then return; end if;
  select count(*), count(*) filter (where (h->>'par')::int = (h->>'altPar')::int) into tw, lng
    from jsonb_array_elements(coalesce(p_played, '[]')) h where jsonb_typeof(h->'altPar') = 'number';
  if jsonb_typeof(p_tee->'long') = 'object' and tw > 0 and lng = tw then
    rating := (p_tee->'long'->>'rating')::numeric; slope := (p_tee->'long'->>'slope')::int; par := (p_tee->'long'->>'par')::int;
  else
    rating := (p_tee->>'rating')::numeric; slope := (p_tee->>'slope')::int; par := (p_tee->>'par')::int;
  end if;
end $$;

-- ------------------------------------------------------------------ saving cards (two more optional values)

drop function press.save_course_card(uuid, text, text, text, jsonb, numeric, int);
drop function press.save_layout(uuid, text, jsonb, numeric, int);

-- Any member may add a tee card (it starts unverified); a change to a card makes a new version and never edits a played one.
create function press.save_layout(p_course uuid, p_tee text, p_holes jsonb, p_rating numeric default null, p_slope int default null,
  p_long_rating numeric default null, p_long_slope int default null) returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; prob text; v int; lid uuid; tpar int;
begin
  m := press.require_member();
  if not exists (select 1 from press.courses where id = p_course and club_id = m.club_id) then raise exception 'No such course.'; end if;
  prob := press.holes_problem(p_holes);
  if prob is not null then raise exception '%', prob; end if;
  if (p_rating is null) <> (p_slope is null) then raise exception 'Give both the rating and the slope, or neither.'; end if;
  if (p_long_rating is null) <> (p_long_slope is null) then raise exception 'Give both the second rating and its slope, or neither.'; end if;
  if p_long_rating is not null and p_rating is null then raise exception 'A second rating needs the normal rating too.'; end if;
  if p_long_rating is not null and not exists (select 1 from jsonb_array_elements(p_holes) h where jsonb_typeof(h->'altPar') = 'number') then
    raise exception 'A second rating is only for a card with a two-way hole (for example 4/5).';
  end if;
  select coalesce(max(version), 0) + 1 into v from press.layouts where course_id = p_course and tee_name = btrim(p_tee);
  select sum((h->>'par')::int) into tpar from jsonb_array_elements(p_holes) h;
  insert into press.layouts (course_id, tee_name, version, holes, holes_count, rating, slope, par, long_rating, long_slope, created_by)
    values (p_course, btrim(p_tee), v, p_holes, jsonb_array_length(p_holes), p_rating, p_slope, tpar, p_long_rating, p_long_slope, m.id) returning layouts.id into lid;
  update press.courses set verified = false where id = p_course and v > 1;
  return lid;
end $$;

/** A new course with its first tees, or more (or corrected) tees for an existing one, in one step. */
create function press.save_course_card(p_course uuid, p_name text, p_place text, p_tee text, p_holes jsonb, p_rating numeric, p_slope int,
  p_long_rating numeric default null, p_long_slope int default null) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare c uuid := p_course; lid uuid; r numeric;
begin
  perform press.require_member();
  if char_length(btrim(coalesce(p_tee, ''))) not between 1 and 30 then raise exception 'Name the tees (for example Blue or White).'; end if;
  if jsonb_typeof(p_holes) = 'array' then
    foreach r in array array[p_rating, p_long_rating] loop
      continue when r is null;
      if jsonb_array_length(p_holes) = 9 and r not between 27 and 40 then raise exception 'Course rating looks wrong for 9 holes.'; end if;
      if jsonb_array_length(p_holes) = 18 and r not between 55 and 80 then raise exception 'Course rating looks wrong for 18 holes.'; end if;
    end loop;
  end if;
  if c is null then
    if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the course a name.'; end if;
    c := press.add_course(p_name, left(coalesce(p_place, ''), 80));
  end if;
  lid := press.save_layout(c, p_tee, p_holes, p_rating, p_slope, p_long_rating, p_long_slope);
  return jsonb_build_object('courseId', c, 'layoutId', lid);
end $$;

-- ------------------------------------------------------------------ reading the library

/** Every course with the latest version of each tee card, in the app's Course shape. layoutId is what start_round takes. */
create or replace function press.course_library() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'place', c.place, 'verified', c.verified,
    'tees', (select coalesce(jsonb_agg(jsonb_build_object('layoutId', l.id, 'unrated', l.rating is null, 'holes', l.holes,
        'tee', press.tee_json(l)) order by l.tee_name), '[]')
      from press.layouts l where l.course_id = c.id and l.version = (select max(x.version) from press.layouts x where x.course_id = l.course_id and x.tee_name = l.tee_name)))
    order by lower(c.name)), '[]')
  from press.courses c where c.club_id = (press.require_member()).club_id
$$;

-- ------------------------------------------------------------------ tee off and the par of a two-way hole

/**
 * Tee off. As before, plus: on a tee with a second rating, every two-way hole being played needs a par choice, and
 * course handicaps use the rating that matches it (press.rating_for).
 */
create or replace function press.start_round(p jsonb) returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; l press.layouts; c press.courses; rid uuid := (p->>'id')::uuid; x jsonb; i int := 0;
  hs jsonb; un text[]; er numeric; es int; ep int; tw jsonb; tee jsonb; idx numeric; nm text; src press.rounds; sp press.round_players; n_live int := 0; g jsonb; hid text;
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
      select * into src from press.rounds where id = (x->>'ghost_round')::uuid;
      if src.id is null or not press.can_view_round(src.id) or src.status <> 'finished' then raise exception 'That past round cannot be used as a ghost.'; end if;
      if src.layout_id <> l.id then raise exception 'A ghost must have played the same course and tees.'; end if;
      select * into sp from press.round_players where round_id = src.id and kind <> 'ghost'
        and (pid = x->>'ghost_pid' or (x->>'ghost_pid' is null and member_id = (x->>'ghost_member')::uuid));
      if sp.pid is null then raise exception 'That past round cannot be used as a ghost.'; end if;
      if sp.member_id is distinct from m.id and src.visibility <> 'club' then raise exception 'Not shared by its owner.'; end if;
      insert into press.round_players (round_id, pid, kind, name, index_at_start, course_handicap, can_score, ghost_source, ghost_owner, ghost_date, ord)
        values (rid, x->>'pid', 'ghost', sp.name, sp.index_at_start,
          press.course_handicap(sp.index_at_start, er, es, ep, l.holes_count, jsonb_array_length(hs)), false, src.id, sp.name, src.play_date, i);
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
    update press.round_players set course_handicap = press.course_handicap(index_at_start, er, es, ep, (r.layout->'tee'->>'holes')::int, jsonb_array_length(hs))
      where round_id = p_round;
  end if;
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, hole_id, after) values (p_round, p_request, m.id, 'par', p_hole, to_jsonb(p_par));
  return r.revision;
end $$;

revoke all on function press.tee_json(press.layouts), press.rating_for(jsonb, jsonb),
  press.save_layout(uuid, text, jsonb, numeric, int, numeric, int), press.save_course_card(uuid, text, text, text, jsonb, numeric, int, numeric, int) from public;
grant execute on function press.rating_for(jsonb, jsonb), press.save_layout(uuid, text, jsonb, numeric, int, numeric, int),
  press.save_course_card(uuid, text, text, text, jsonb, numeric, int, numeric, int) to authenticated;
