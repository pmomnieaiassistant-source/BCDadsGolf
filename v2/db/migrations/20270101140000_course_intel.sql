-- Course intelligence and assets (brief Phase 2, item 6), behind the server switch `course_intel`, seeded OFF.
--   course_geometry  where things are on a hole (tees, green front/centre/back, hazards, fairway), one revision per
--                    proposal; the newest accepted revision of a hole is the one in use.
--   course_assets    artwork and photos: metadata only (where the file lives, size, checksum, licence). No storage
--                    bucket is created here; uploading needs a separate yes.
--   course_enrichment a queue of "please work this out" requests for a future AI or survey job. Nothing reads it yet.
-- Nothing is ever overwritten: a revision's body, provenance, version and place never change after it is saved
-- (a trigger refuses), and a review decides a proposal once. Only a club admin reviews. The AI proposes only through
-- press.ai_propose_geometry, which members cannot call, and its proposals are always marked as the AI's.
-- The full checks are geometryProblems() in src/domain/courses/geometry.ts; press.geometry_problem is the server's
-- lighter guard (shape, places on the map, sizes).

insert into press.features (id, enabled, note) values
  ('course_intel', false, 'Course geometry, artwork and enrichment proposals')
on conflict (id) do nothing;

create table press.course_geometry (
  id uuid primary key, -- made by the phone (or the AI job), so a retry adds nothing
  course_id uuid not null references press.courses(id),
  hole int not null check (hole between 1 and 18),
  version int not null check (version >= 1),
  body jsonb not null check (octet_length(body::text) <= 40000),
  provenance jsonb not null check (octet_length(provenance::text) <= 1000),
  state text not null default 'proposed' check (state in ('proposed', 'accepted', 'rejected')),
  proposed_by uuid not null references press.members(id),
  reviewed_by uuid references press.members(id),
  reviewed_at timestamptz,
  review_note text not null default '' check (char_length(review_note) <= 200),
  created_at timestamptz not null default now(),
  unique (course_id, hole, version),
  check ((state = 'proposed') = (reviewed_by is null))
);

create table press.course_assets (
  id uuid primary key,
  course_id uuid not null references press.courses(id),
  hole int check (hole between 1 and 18), -- null: the whole course
  kind text not null check (kind in ('hole_art', 'course_map', 'logo', 'photo')),
  version int not null check (version >= 1),
  -- Where the file lives in storage (a bucket is not set up yet), and what it is.
  path text not null check (path ~ '^[a-z0-9][a-z0-9/_.-]{0,199}$' and path !~ '\.\.'),
  content_type text not null check (content_type in ('image/png', 'image/jpeg', 'image/webp', 'image/svg+xml')),
  bytes int not null check (bytes between 1 and 5000000),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  width int check (width between 1 and 8000), height int check (height between 1 and 8000),
  licence text not null check (char_length(btrim(licence)) between 1 and 120), -- "our own drawing", "CC BY 4.0", ...
  -- Which geometry revision the picture was drawn from, if any: artwork follows geometry, never the other way.
  drawn_from uuid references press.course_geometry(id),
  provenance jsonb not null check (octet_length(provenance::text) <= 1000),
  state text not null default 'proposed' check (state in ('proposed', 'accepted', 'rejected', 'retired')),
  proposed_by uuid not null references press.members(id),
  reviewed_by uuid references press.members(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (course_id, hole, kind, version)
);

create table press.course_enrichment (
  id uuid primary key,
  course_id uuid not null references press.courses(id),
  kind text not null check (kind in ('geometry', 'hazards', 'yardages', 'artwork', 'card_check')),
  hole int check (hole between 1 and 18),
  state text not null default 'queued' check (state in ('queued', 'running', 'proposed', 'done', 'failed', 'cancelled')),
  requested_by uuid not null references press.members(id),
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index course_enrichment_one_open on press.course_enrichment (course_id, kind, coalesce(hole, 0)) where state in ('queued', 'running');

alter table press.course_geometry enable row level security;
alter table press.course_assets enable row level security;
alter table press.course_enrichment enable row level security;
-- No policies and no table grants for members: only the checked functions below.

/** Saved revisions never change; a review moves a proposal on once (and an accepted picture can later be retired). */
create or replace function press.course_rev_guard() returns trigger
language plpgsql set search_path = press, pg_temp as $$
begin
  if tg_op = 'DELETE' then raise exception 'Course revisions are kept.' using errcode = 'P0001'; end if;
  if (to_jsonb(new) - array['state', 'reviewed_by', 'reviewed_at', 'review_note']) is distinct from (to_jsonb(old) - array['state', 'reviewed_by', 'reviewed_at', 'review_note']) then
    raise exception 'A saved revision cannot be changed. Propose a new one.' using errcode = 'P0001';
  end if;
  if not (old.state = 'proposed' and new.state in ('accepted', 'rejected') or old.state = 'accepted' and new.state = 'retired' and tg_table_name = 'course_assets') then
    raise exception 'That has already been reviewed.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger course_geometry_guard before update or delete on press.course_geometry for each row execute function press.course_rev_guard();
create trigger course_assets_guard before update or delete on press.course_assets for each row execute function press.course_rev_guard();

create or replace function press.require_course_intel() returns press.members
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  if not press.feature_on('course_intel') then raise exception 'This is switched off.' using errcode = 'P0001'; end if;
  return m;
end $$;

create or replace function press.point_ok(p jsonb) returns boolean language sql immutable set search_path = pg_catalog as $$
  select case when jsonb_typeof(p) = 'object' and jsonb_typeof(p->'lat') = 'number' and jsonb_typeof(p->'lng') = 'number'
    then abs((p->>'lat')::numeric) <= 90 and abs((p->>'lng')::numeric) <= 180 else false end
$$;
create or replace function press.outline_ok(p jsonb) returns boolean language sql immutable set search_path = press, pg_catalog as $$
  select p is null or jsonb_typeof(p) = 'null' or (jsonb_typeof(p) = 'array' and jsonb_array_length(p) between 3 and 200
    and not exists (select 1 from jsonb_array_elements(p) x where not press.point_ok(x)))
$$;

/** The server's guard on a hole's geometry: null when it may be saved, otherwise the first problem in words. */
create or replace function press.geometry_problem(p jsonb, p_hole int, p_holes int) returns text
language plpgsql immutable set search_path = press, pg_catalog as $$
declare h jsonb;
begin
  if jsonb_typeof(p) <> 'object' then return 'The hole details are missing.'; end if;
  if p_hole < 1 or p_hole > p_holes or (p->>'hole') is distinct from p_hole::text then return format('The hole number must be 1 to %s.', p_holes); end if;
  if not press.point_ok(p->'green'->'center') then return 'The middle of the green is needed.'; end if;
  if (p->'green'->'front' is not null and jsonb_typeof(p->'green'->'front') <> 'null' and not press.point_ok(p->'green'->'front'))
    or (p->'green'->'back' is not null and jsonb_typeof(p->'green'->'back') <> 'null' and not press.point_ok(p->'green'->'back')) then
    return 'The green has a point that is not a place on the map.';
  end if;
  if not press.outline_ok(p->'green'->'outline') or not press.outline_ok(p->'fairway') then return 'An outline needs 3 to 200 places on the map.'; end if;
  if jsonb_typeof(coalesce(p->'tees', '{}')) <> 'object' or (select count(*) from jsonb_each(coalesce(p->'tees', '{}'))) > 12
    or exists (select 1 from jsonb_each(coalesce(p->'tees', '{}')) t where not press.point_ok(t.value) or char_length(t.key) not between 1 and 30) then
    return 'The tees are not places on the map.';
  end if;
  if jsonb_typeof(coalesce(p->'hazards', '[]')) <> 'array' or jsonb_array_length(coalesce(p->'hazards', '[]')) > 40 then return 'At most 40 hazards.'; end if;
  for h in select * from jsonb_array_elements(coalesce(p->'hazards', '[]')) loop
    if (h->>'kind') is null or (h->>'kind') not in ('bunker', 'water', 'trees', 'out_of_bounds', 'penalty_area', 'other') then return 'A hazard has an unknown kind.'; end if;
    if not ((h->'point' is not null and press.point_ok(h->'point')) or (jsonb_typeof(h->'outline') = 'array' and press.outline_ok(h->'outline'))) then return 'A hazard needs a point or an outline.'; end if;
    if char_length(coalesce(h->>'note', '')) > 120 then return 'A hazard''s note is too long.'; end if;
  end loop;
  return null;
end $$;

create or replace function press.provenance_problem(p jsonb, p_ai boolean) returns text
language sql immutable set search_path = pg_catalog as $$
  select case
    when jsonb_typeof(p) <> 'object' or (p->>'source') is null or (p->>'source') not in ('member', 'scorecard', 'survey', 'import', 'ai') then 'Say where this came from.'
    when (p->>'source') = 'ai' and not p_ai then 'Only the AI service can mark a proposal as the AI’s.'
    when (p->>'source') <> 'ai' and p_ai then 'The AI service’s proposals are always marked as the AI’s.'
    when (p->>'source') = 'ai' and coalesce(p->>'task', '') = '' then 'An AI proposal names the task that made it.'
    when (p->>'source') <> 'ai' and jsonb_typeof(p->'task') not in ('null') and p ? 'task' then 'Only an AI proposal has a task.'
    when char_length(coalesce(p->>'reference', '')) > 200 then 'The reference is too long.'
    else null end
$$;

/** Shared by the member and AI paths: checks, next version, insert. A retry with the same id returns the same row. */
create or replace function press.save_geometry(p_by press.members, p_id uuid, p_course uuid, p_hole int, p_body jsonb, p_prov jsonb, p_ai boolean) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare c press.courses; holes int; problem text; v int; got press.course_geometry;
begin
  select * into got from press.course_geometry where id = p_id;
  if found then
    if got.proposed_by <> p_by.id or got.course_id <> p_course or got.hole <> p_hole then raise exception 'That request was already used.' using errcode = 'P0001'; end if;
    return jsonb_build_object('id', got.id, 'version', got.version, 'state', got.state);
  end if;
  select * into c from press.courses where id = p_course and club_id = p_by.club_id for update;
  if not found then raise exception 'That course is not in the library.' using errcode = 'P0001'; end if;
  holes := coalesce((select max(holes_count) from press.layouts where course_id = c.id), 18);
  problem := coalesce(press.geometry_problem(p_body, p_hole, holes), press.provenance_problem(p_prov, p_ai));
  if problem is not null then raise exception '%', problem using errcode = 'P0001'; end if;
  if (select count(*) from press.course_geometry g where g.proposed_by = p_by.id and g.created_at > now() - interval '1 day') >= 100 then
    raise exception 'That is a lot of proposals for one day. Try again tomorrow.' using errcode = 'P0001';
  end if;
  v := coalesce((select max(version) from press.course_geometry where course_id = c.id and hole = p_hole), 0) + 1;
  insert into press.course_geometry (id, course_id, hole, version, body, provenance, proposed_by)
  values (p_id, c.id, p_hole, v, p_body, jsonb_build_object('source', p_prov->>'source', 'reference', coalesce(p_prov->>'reference', ''), 'task', p_prov->'task'), p_by.id);
  return jsonb_build_object('id', p_id, 'version', v, 'state', 'proposed');
end $$;

create or replace function press.propose_geometry(p_id uuid, p_course uuid, p_hole int, p_body jsonb, p_provenance jsonb) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
begin return press.save_geometry(press.require_course_intel(), p_id, p_course, p_hole, p_body, p_provenance, false); end $$;

/** The AI job's only way in (server key only): it proposes on behalf of the member who asked, marked as the AI's. */
create or replace function press.ai_propose_geometry(p_for uuid, p_id uuid, p_course uuid, p_hole int, p_body jsonb, p_provenance jsonb) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  if not (press.feature_on('course_intel') and press.feature_on('ai')) then raise exception 'This is switched off.' using errcode = 'P0001'; end if;
  select * into m from press.members where id = p_for and status = 'active';
  if not found then raise exception 'Members only.' using errcode = '42501'; end if;
  return press.save_geometry(m, p_id, p_course, p_hole, p_body, p_provenance, true);
end $$;

create or replace function press.review_geometry(p_revision uuid, p_accept boolean, p_note text default '') returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare a press.members; g press.course_geometry;
begin
  a := press.require_course_intel();
  if a.role not in ('owner', 'admin') then raise exception 'Only a club admin can review course details.' using errcode = '42501'; end if;
  select g2.* into g from press.course_geometry g2 join press.courses c on c.id = g2.course_id and c.club_id = a.club_id where g2.id = p_revision for update of g2;
  if not found then raise exception 'That proposal is not available.' using errcode = 'P0001'; end if;
  if g.state <> 'proposed' then raise exception 'That has already been reviewed.' using errcode = 'P0001'; end if;
  update press.course_geometry set state = case when p_accept then 'accepted' else 'rejected' end, reviewed_by = a.id, reviewed_at = now(),
    review_note = press.clean_line(p_note, 200) where id = p_revision;
  insert into press.audit (club_id, actor, action, subject, detail)
  values (a.club_id, a.id, 'review_geometry', p_revision, jsonb_build_object('accepted', p_accept, 'course', g.course_id, 'hole', g.hole, 'version', g.version, 'source', g.provenance->>'source'));
  return press.course_geometry_view(g.course_id);
end $$;

/** The geometry in use for each hole, and (for admins) proposals waiting for review. */
create or replace function press.course_geometry_view(p_course uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members := press.require_course_intel();
begin
  if not exists (select 1 from press.courses where id = p_course and club_id = m.club_id) then raise exception 'That course is not in the library.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'courseId', p_course,
    'holes', coalesce((select jsonb_agg(jsonb_build_object('hole', g.hole, 'id', g.id, 'version', g.version, 'body', g.body, 'provenance', g.provenance) order by g.hole)
      from (select distinct on (hole) * from press.course_geometry where course_id = p_course and state = 'accepted' order by hole, version desc) g), '[]'),
    'waiting', case when m.role in ('owner', 'admin') then coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'hole', g.hole, 'version', g.version, 'body', g.body,
        'provenance', g.provenance, 'proposedBy', pm.display_name, 'at', g.created_at) order by g.created_at)
      from press.course_geometry g join press.members pm on pm.id = g.proposed_by where g.course_id = p_course and g.state = 'proposed'), '[]')
      else to_jsonb((select count(*) from press.course_geometry g where g.course_id = p_course and g.state = 'proposed' and g.proposed_by = m.id)) end);
end $$;

/** Record a picture's details (the file itself is uploaded separately, once storage is set up). */
create or replace function press.propose_asset(p_id uuid, p_course uuid, p_hole int, p_kind text, p_meta jsonb, p_provenance jsonb) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members := press.require_course_intel(); c press.courses; problem text; v int; got press.course_assets;
begin
  select * into got from press.course_assets where id = p_id;
  if found then
    if got.proposed_by <> m.id then raise exception 'That request was already used.' using errcode = 'P0001'; end if;
    return jsonb_build_object('id', got.id, 'version', got.version, 'state', got.state);
  end if;
  select * into c from press.courses where id = p_course and club_id = m.club_id for update;
  if not found then raise exception 'That course is not in the library.' using errcode = 'P0001'; end if;
  problem := press.provenance_problem(p_provenance, false);
  if problem is not null then raise exception '%', problem using errcode = 'P0001'; end if;
  if p_meta->>'drawnFrom' is not null and not exists (select 1 from press.course_geometry g where g.id = (p_meta->>'drawnFrom')::uuid and g.course_id = c.id and g.state = 'accepted') then
    raise exception 'A picture can only be drawn from accepted course details.' using errcode = 'P0001';
  end if;
  v := coalesce((select max(version) from press.course_assets where course_id = c.id and hole is not distinct from p_hole and kind = p_kind), 0) + 1;
  insert into press.course_assets (id, course_id, hole, kind, version, path, content_type, bytes, sha256, width, height, licence, drawn_from, provenance, proposed_by)
  values (p_id, c.id, p_hole, p_kind, v, p_meta->>'path', p_meta->>'contentType', (p_meta->>'bytes')::int, p_meta->>'sha256',
    (p_meta->>'width')::int, (p_meta->>'height')::int, press.clean_line(p_meta->>'licence', 120), (p_meta->>'drawnFrom')::uuid,
    jsonb_build_object('source', p_provenance->>'source', 'reference', coalesce(p_provenance->>'reference', ''), 'task', null), m.id);
  return jsonb_build_object('id', p_id, 'version', v, 'state', 'proposed');
end $$;

create or replace function press.review_asset(p_asset uuid, p_state text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare a press.members := press.require_course_intel(); x press.course_assets;
begin
  if a.role not in ('owner', 'admin') then raise exception 'Only a club admin can review course details.' using errcode = '42501'; end if;
  select x2.* into x from press.course_assets x2 join press.courses c on c.id = x2.course_id and c.club_id = a.club_id where x2.id = p_asset for update of x2;
  if not found then raise exception 'That picture is not available.' using errcode = 'P0001'; end if;
  if p_state not in ('accepted', 'rejected', 'retired') then raise exception 'Unknown decision.' using errcode = 'P0001'; end if;
  update press.course_assets set state = p_state, reviewed_by = a.id, reviewed_at = now() where id = p_asset;
  insert into press.audit (club_id, actor, action, subject, detail) values (a.club_id, a.id, 'review_asset', p_asset, jsonb_build_object('state', p_state));
end $$;

create or replace function press.request_enrichment(p_id uuid, p_course uuid, p_kind text, p_hole int default null, p_note text default '') returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members := press.require_course_intel();
begin
  if not exists (select 1 from press.courses where id = p_course and club_id = m.club_id) then raise exception 'That course is not in the library.' using errcode = 'P0001'; end if;
  if p_kind not in ('geometry', 'hazards', 'yardages', 'artwork', 'card_check') then raise exception 'Unknown request.' using errcode = 'P0001'; end if;
  insert into press.course_enrichment (id, course_id, kind, hole, requested_by, note) values (p_id, p_course, p_kind, p_hole, m.id, press.clean_line(p_note, 200))
  on conflict do nothing;
  return jsonb_build_object('id', coalesce((select id from press.course_enrichment where id = p_id),
    (select id from press.course_enrichment where course_id = p_course and kind = p_kind and coalesce(hole, 0) = coalesce(p_hole, 0) and state in ('queued', 'running'))), 'state', 'queued');
end $$;

revoke all on function press.course_rev_guard(), press.require_course_intel(), press.point_ok(jsonb), press.outline_ok(jsonb),
  press.geometry_problem(jsonb, int, int), press.provenance_problem(jsonb, boolean),
  press.save_geometry(press.members, uuid, uuid, int, jsonb, jsonb, boolean), press.propose_geometry(uuid, uuid, int, jsonb, jsonb),
  press.ai_propose_geometry(uuid, uuid, uuid, int, jsonb, jsonb), press.review_geometry(uuid, boolean, text), press.course_geometry_view(uuid),
  press.propose_asset(uuid, uuid, int, text, jsonb, jsonb), press.review_asset(uuid, text), press.request_enrichment(uuid, uuid, text, int, text) from public;
grant execute on function press.propose_geometry(uuid, uuid, int, jsonb, jsonb), press.review_geometry(uuid, boolean, text), press.course_geometry_view(uuid),
  press.propose_asset(uuid, uuid, int, text, jsonb, jsonb), press.review_asset(uuid, text), press.request_enrichment(uuid, uuid, text, int, text) to authenticated;
grant execute on function press.ai_propose_geometry(uuid, uuid, uuid, int, jsonb, jsonb) to service_role;
