-- Hole-by-hole past rounds from a handicap service, and nines played on eighteen-hole cards.
-- 1. A past round entered hole by hole may say its hole scores are adjusted (GHIN posts each hole capped at net double
--    bogey). Only rounds from a handicap service may; they are labelled adjusted and kept out of averages, like an
--    adjusted total. Before this file a hole-by-hole round had to be the strokes taken.
-- 2. A nine played on an eighteen-hole tee can be entered hole by hole: give "side" (front or back) and the round keeps
--    just those nine holes of the library card.
-- 3. The ghost pool also lists your total-only past rounds, so the ghost sheet says why each cannot be a ghost.
-- Nothing is deleted. Existing past rounds are unchanged.

do $$
declare c text; n int := 0;
begin
  -- The old rule "hole by hole means strokes taken".
  for c in select conname from pg_constraint where conrelid = 'press.past_rounds'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) = 'CHECK (((kind = ''total''::text) OR (total_kind = ''gross''::text)))' loop
    execute format('alter table press.past_rounds drop constraint %I', c);
    n := n + 1;
  end loop;
  if n <> 1 then raise exception 'Expected one old rule on past_rounds, found %.', n; end if;
end $$;
alter table press.past_rounds add constraint past_rounds_adjusted_holes_from_service
  check (kind = 'total' or total_kind = 'gross' or source = 'handicap_service');

create or replace function press.save_import(p jsonb) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; rid uuid; d date; n int; k text; card jsonb; g jsonb := null; t int; tk text; idx numeric;
  src text; note text; ref text; course text; tee text; lid uuid := null; tot int; done boolean; side text; h jsonb; v jsonb; cnt int := 0;
begin
  m := press.require_member();
  begin rid := (p->>'id')::uuid; d := (p->>'playDate')::date; exception when others then raise exception 'Give the date the round was played.'; end;
  if rid is null then raise exception 'The round needs an id.'; end if;
  if exists (select 1 from press.past_rounds where id = rid and member_id <> m.id) then raise exception 'No such round.'; end if;
  if d is null or d > current_date + 1 then raise exception 'The date cannot be in the future.'; end if;
  if d < date '1950-01-01' then raise exception 'That date looks wrong.'; end if;
  course := press.clean_line(p->>'courseName', 80);
  if course = '' then raise exception 'Which course was it?'; end if;
  tee := nullif(press.clean_line(p->>'teeName', 30), '');
  n := (p->>'holesCount')::int;
  if n is null or n not in (9, 18) then raise exception 'A round is 9 or 18 holes.'; end if;
  idx := (p->>'indexAtPlay')::numeric;
  if idx is not null and idx not between -10 and 54 then raise exception 'A handicap index is from +10 to 54.'; end if;
  src := p->>'source';
  if src is null or src not in ('paper', 'other_app', 'handicap_service', 'memory') then raise exception 'Say where the score comes from.'; end if;
  note := press.clean_line(p->>'sourceNote', 80);
  if note = '' and src <> 'memory' then raise exception 'Say where the score comes from (for example "club card").'; end if;
  ref := nullif(press.clean_line(p->>'sourceRef', 80), '');
  k := p->>'kind';
  tk := coalesce(p->>'totalKind', 'gross');
  if k = 'holes' then
    lid := (p->>'layoutId')::uuid;
    select l.holes into card from press.layouts l join press.courses c on c.id = l.course_id where l.id = lid and c.club_id = m.club_id;
    -- A nine played on an eighteen-hole card keeps just that nine (front or back), so it is a 9-hole round.
    side := coalesce(p->>'side', 'all');
    if card is not null and n = 9 and jsonb_array_length(card) = 18 then
      if side not in ('front', 'back') then raise exception 'Say which nine was played.'; end if;
      select jsonb_agg(x order by (x->>'number')::int) into card from jsonb_array_elements(card) x
        where case side when 'front' then (x->>'number')::int <= 9 else (x->>'number')::int > 9 end;
    end if;
    if card is null or jsonb_array_length(card) <> n then raise exception 'Pick the course and tees from the library to enter hole by hole.'; end if;
    -- Hole scores are the strokes taken, or adjusted ones from a handicap service (labelled, and kept out of averages).
    if tk not in ('gross', 'adjusted') or (tk = 'adjusted' and src <> 'handicap_service') then raise exception 'Hole scores are the strokes taken.'; end if;
    g := coalesce(p->'gross', '{}'::jsonb);
    if jsonb_typeof(g) <> 'object' then raise exception 'Enter at least one hole score.'; end if;
    tot := 0;
    for k, v in select * from jsonb_each(g) loop
      if not exists (select 1 from jsonb_array_elements(card) x where x->>'id' = k) then raise exception 'A score is for a hole that is not on this card.'; end if;
      if jsonb_typeof(v) <> 'number' or (case when jsonb_typeof(v) = 'number' then (v::text)::numeric % 1 <> 0 or (v::text)::numeric not between 1 and 20 else true end) then
        select x->>'number' into note from jsonb_array_elements(card) x where x->>'id' = k;
        raise exception 'Hole %: a score is 1 to 20.', note;
      end if;
      tot := tot + (v::text)::int; cnt := cnt + 1;
    end loop;
    if cnt = 0 then raise exception 'Enter at least one hole score.'; end if;
    k := 'holes'; t := null; done := cnt = n;
  elsif k = 'total' then
    if tk not in ('gross', 'adjusted') then raise exception 'Say whether the total is the strokes taken or an adjusted score.'; end if;
    begin t := (p->>'total')::int; exception when others then t := null; end;
    if t is null then raise exception 'Enter the total score.'; end if;
    if (n = 9 and t not between 20 and 120) or (n = 18 and t not between 40 and 220) then
      raise exception 'A %-hole total is from % to %.', n, case n when 9 then 20 else 40 end, case n when 9 then 120 else 220 end;
    end if;
    card := null; tot := t; done := true;
  else raise exception 'Enter hole scores or a total.';
  end if;
  begin
    insert into press.past_rounds (id, member_id, play_date, course_name, tee_name, layout_id, holes_count, kind, holes, gross, total, total_kind,
        index_at_play, source, source_note, source_ref, score_total, complete)
      values (rid, m.id, d, course, tee, lid, n, k, card, g, t, tk, round(idx, 1), src, note, ref, tot, done)
    on conflict (id) do update set play_date = excluded.play_date, course_name = excluded.course_name, tee_name = excluded.tee_name,
      layout_id = excluded.layout_id, holes_count = excluded.holes_count, kind = excluded.kind, holes = excluded.holes, gross = excluded.gross,
      total = excluded.total, total_kind = excluded.total_kind, index_at_play = excluded.index_at_play, source = excluded.source,
      source_note = excluded.source_note, source_ref = excluded.source_ref, score_total = excluded.score_total, complete = excluded.complete
      where past_rounds.member_id = m.id;
  exception when unique_violation then raise exception 'That round from the same record is already saved.';
  end;
  return (select press.import_json(x) from press.past_rounds x where x.id = rid);
end $$;

/** As in 20270101160000, plus your total-only past rounds (source total_only, no holes), listed with the reason. */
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
    order by x.play_date desc, x.id limit 300),
  totals as (
    select x.* from press.past_rounds x
    where x.kind = 'total' and x.member_id = (select id from me)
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
      order by x.play_date desc, x.id) from mine x), '[]'::jsonb)
    -- Your total-only rounds too, so the sheet can say why each one cannot be a ghost instead of leaving it out.
    || coalesce((select jsonb_agg(jsonb_build_object(
      'id', x.id, 'ownerId', x.member_id, 'ownerName', (select display_name from press.members where id = x.member_id), 'playDate', x.play_date,
      'layoutId', coalesce(x.layout_id::text, ''), 'course', x.course_name || coalesce(' · ' || x.tee_name, ''), 'tee', null,
      'holes', '[]'::jsonb, 'indexAtPlay', x.index_at_play, 'source', 'total_only', 'shareable', false, 'gross', '{}'::jsonb, 'statsCoverage', 0)
      order by x.play_date desc, x.id) from totals x), '[]'::jsonb));
end $$;

revoke all on function press.save_import(jsonb) from public;
revoke all on function press.ghost_rounds_all() from public;
grant execute on function press.ghost_rounds_all() to authenticated;
grant execute on function press.save_import(jsonb) to authenticated;
