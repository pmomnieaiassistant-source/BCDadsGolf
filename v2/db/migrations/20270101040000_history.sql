-- The Press V2: course cards typed in by members, rounds imported from outside the app, the private round journal,
-- the handicap history read, and the club feed. Local tests only until the owner approves running it on the V2
-- staging project. Never applied to V1 (this folder is not supabase/migrations).

-- ------------------------------------------------------------------ course cards

/** A new course with its first tees, or more (or corrected) tees for an existing one, in one step. */
create or replace function press.save_course_card(p_course uuid, p_name text, p_place text, p_tee text, p_holes jsonb, p_rating numeric, p_slope int) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare c uuid := p_course; lid uuid;
begin
  perform press.require_member();
  if char_length(btrim(coalesce(p_tee, ''))) not between 1 and 30 then raise exception 'Name the tees (for example Blue or White).'; end if;
  if p_rating is not null and jsonb_typeof(p_holes) = 'array' then
    if jsonb_array_length(p_holes) = 9 and p_rating not between 27 and 40 then raise exception 'Course rating looks wrong for 9 holes.'; end if;
    if jsonb_array_length(p_holes) = 18 and p_rating not between 55 and 80 then raise exception 'Course rating looks wrong for 18 holes.'; end if;
  end if;
  if c is null then
    if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the course a name.'; end if;
    c := press.add_course(p_name, left(coalesce(p_place, ''), 80));
  end if;
  lid := press.save_layout(c, p_tee, p_holes, p_rating, p_slope);
  return jsonb_build_object('courseId', c, 'layoutId', lid);
end $$;

-- ------------------------------------------------------------------ imported rounds

-- Private to the golfer: no member grants at all; read and written only through the functions below.
create table press.past_rounds (
  id uuid primary key, -- made by the phone, so saving twice keeps one round
  member_id uuid not null references press.members(id),
  play_date date not null check (play_date >= date '1950-01-01'),
  course_name text not null check (char_length(course_name) between 1 and 80),
  tee_name text check (char_length(tee_name) between 1 and 30),
  layout_id uuid references press.layouts(id),
  holes_count int not null check (holes_count in (9, 18)),
  kind text not null check (kind in ('holes', 'total')),
  holes jsonb, -- the library card the hole scores belong to (copied from the layout, never from the phone)
  gross jsonb, -- hole id -> strokes
  total int,
  total_kind text not null check (total_kind in ('gross', 'adjusted')),
  index_at_play numeric(3,1) check (index_at_play between -10 and 54),
  source text not null check (source in ('paper', 'other_app', 'handicap_service', 'memory')),
  source_note text not null default '' check (char_length(source_note) <= 80),
  source_ref text check (char_length(source_ref) between 1 and 80),
  score_total int not null,
  complete boolean not null,
  saved_at timestamptz not null default now(),
  check ((kind = 'holes') = (holes is not null and gross is not null and layout_id is not null)),
  check (kind = 'holes' or (total is not null and total_kind in ('gross', 'adjusted'))),
  check (kind = 'total' or total_kind = 'gross')
);
create unique index past_rounds_ref on press.past_rounds (member_id, source, lower(source_ref)) where source_ref is not null;
alter table press.past_rounds enable row level security;

create or replace function press.clean_line(p text, p_max int) returns text language sql immutable set search_path = pg_catalog as $$
  select left(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '[\x00-\x1f\x7f]', ' ', 'g'), '\s+', ' ', 'g')), p_max)
$$;

/** Save (or edit) one of my imported rounds. The same checks as checkImport() in src/domain/history/history.ts. */
create or replace function press.save_import(p jsonb) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; rid uuid; d date; n int; k text; card jsonb; g jsonb := null; t int; tk text; idx numeric;
  src text; note text; ref text; course text; tee text; lid uuid := null; tot int; done boolean; h jsonb; v jsonb; cnt int := 0;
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
    if card is null or jsonb_array_length(card) <> n then raise exception 'Pick the course and tees from the library to enter hole by hole.'; end if;
    if tk <> 'gross' then raise exception 'Hole scores are the strokes taken.'; end if;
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

create or replace function press.import_json(x press.past_rounds) returns jsonb language sql immutable set search_path = pg_catalog as $$
  select jsonb_build_object('id', x.id, 'playDate', x.play_date, 'courseName', x.course_name, 'teeName', x.tee_name, 'layoutId', x.layout_id,
    'holesCount', x.holes_count, 'kind', x.kind, 'holes', x.holes, 'gross', x.gross, 'total', x.total, 'totalKind', x.total_kind,
    'indexAtPlay', x.index_at_play, 'source', x.source, 'sourceNote', x.source_note, 'sourceRef', x.source_ref,
    'savedAt', x.saved_at, 'scoreTotal', x.score_total, 'complete', x.complete)
$$;

create or replace function press.my_imports() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(press.import_json(x) order by x.play_date desc, x.saved_at desc), '[]')
  from press.past_rounds x where x.member_id = (press.require_member()).id
$$;

/** Remove one of my own imports. Rounds played in the app are never removed this way. */
create or replace function press.remove_import(p_id uuid) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  delete from press.past_rounds where id = p_id and member_id = m.id;
end $$;

-- ------------------------------------------------------------------ the private journal

-- Only the writer reads a note. A visible scorecard never makes the journal visible, so: no member grants.
create table press.journal_notes (
  id uuid primary key,
  member_id uuid not null references press.members(id),
  round_id uuid not null references press.rounds(id),
  hole_id text check (char_length(hole_id) between 1 and 64),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index journal_notes_round on press.journal_notes (member_id, round_id);
alter table press.journal_notes enable row level security;

/** Write, edit or (with empty text) remove my note on a round I play in. Safe to send twice. */
create or replace function press.save_journal_note(p_id uuid, p_round uuid, p_hole text, p_body text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; b text;
begin
  m := press.require_member();
  if p_id is null then raise exception 'The note needs an id.'; end if;
  if not exists (select 1 from press.round_players p where p.round_id = p_round and p.member_id = m.id) then raise exception 'No such round.'; end if;
  if exists (select 1 from press.journal_notes where id = p_id and (member_id <> m.id or round_id <> p_round)) then raise exception 'No such note.'; end if;
  if p_hole is not null and not exists (select 1 from press.rounds r, jsonb_array_elements(r.holes) h where r.id = p_round and h->>'id' = p_hole) then
    raise exception 'That hole is not in this round.';
  end if;
  b := btrim(regexp_replace(regexp_replace(replace(coalesce(p_body, ''), E'\r', ''), '[\x00-\x09\x0b-\x1f\x7f]', ' ', 'g'), E'\n{3,}', E'\n\n', 'g'));
  if b = '' then delete from press.journal_notes where id = p_id and member_id = m.id; return; end if;
  if char_length(b) > 2000 then raise exception 'A note is at most 2000 characters.'; end if;
  insert into press.journal_notes (id, member_id, round_id, hole_id, body) values (p_id, m.id, p_round, p_hole, b)
  on conflict (id) do update set body = excluded.body, hole_id = excluded.hole_id, updated_at = now();
end $$;

create or replace function press.my_journal(p_round uuid) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'roundId', n.round_id, 'holeId', n.hole_id, 'text', n.body, 'createdAt', n.created_at, 'updatedAt', n.updated_at)
    order by n.created_at), '[]')
  from press.journal_notes n where n.member_id = (press.require_member()).id and n.round_id = p_round
$$;

-- ------------------------------------------------------------------ handicap history and the feed

create or replace function press.my_index_history() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('index', h.index_value, 'effectiveOn', h.effective_on, 'source', h.source, 'recordedAt', h.recorded_at)
    order by h.effective_on desc, h.recorded_at desc), '[]')
  from press.handicap_history h where h.member_id = (press.require_member()).id
$$;

/**
 * Rounds my club can follow: shared with the club, in progress or finished, newest activity first. Private rounds
 * and rounds sealed in a challenge never appear (even to their own players here: the challenge screens show those).
 * Each round is the same projection as round_state, so a ghost's holes show only once revealed.
 */
create or replace function press.club_feed(p_limit int default 30) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('updatedAt', x.updated_at, 'round', press.round_state(x.id)) order by x.updated_at desc), '[]')
  from (
    select r.id, r.updated_at from press.rounds r
    where r.club_id = (press.require_member()).club_id and r.visibility = 'club' and r.status in ('in_progress', 'finished')
      and press.can_view_round(r.id)
      and not exists (select 1 from press.round_seals s where s.round_id = r.id and s.active)
    order by r.updated_at desc
    limit least(greatest(coalesce(p_limit, 30), 1), 50)
  ) x
$$;

revoke all on function press.save_course_card(uuid, text, text, text, jsonb, numeric, int), press.clean_line(text, int), press.save_import(jsonb),
  press.import_json(press.past_rounds), press.my_imports(), press.remove_import(uuid), press.save_journal_note(uuid, uuid, text, text),
  press.my_journal(uuid), press.my_index_history(), press.club_feed(int) from public;
grant execute on function press.save_course_card(uuid, text, text, text, jsonb, numeric, int), press.save_import(jsonb), press.my_imports(),
  press.remove_import(uuid), press.save_journal_note(uuid, uuid, text, text), press.my_journal(uuid), press.my_index_history(), press.club_feed(int)
  to authenticated;
