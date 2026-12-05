-- Bring courses already in the club's library up to date with data/courses (see v2/scripts/courses-import.mjs). Run by
-- the `V2 add courses` job in mode `update`, in one transaction, with :'data' = the converter's JSON. Data only.
-- For each course in the file that is already in the library (same name):
--   * a tee whose card differs from the file (pars, two-way holes, stroke index, yards, rating, slope or second rating)
--     gets a new version through press.save_layout as the owner. Rounds already played keep the version they used.
--   * a tee in the file that the library does not have is added.
--   * a tee named in the course's "removeTees" is deleted, every version of it, but only when nothing was ever played or
--     planned on it (no round, imported round, challenge, season or tournament mentions it). Otherwise it is left as it
--     is and counted.
--   * every other tee in the library is left alone (tees members added in the app are never touched).
-- Courses not yet in the library are skipped (mode `apply` adds those). Running it twice changes nothing the second
-- time. The log shows counts only (no course names).

select set_config('request.jwt.claim.sub', (select auth_user_id::text from press.members where role = 'owner' and status = 'active'), true);
select set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from press.members where role = 'owner' and status = 'active'), 'role', 'authenticated')::text, true);
select set_config('press.course_data', :'data', true);
set local role authenticated;

do $$
declare c jsonb; t jsonb; cid uuid; l press.layouts; newer int := 0; added int := 0; same int := 0; skipped int := 0;
begin
  for c in select * from jsonb_array_elements((current_setting('press.course_data'))::jsonb -> 'courses') loop
    select id into cid from press.courses where lower(btrim(name)) = lower(btrim(c ->> 'name'));
    if cid is null then skipped := skipped + 1; continue; end if;
    for t in select * from jsonb_array_elements(c -> 'tees') loop
      select * into l from press.layouts x where x.course_id = cid and x.tee_name = btrim(t ->> 'tee') order by x.version desc limit 1;
      if l.id is not null and l.holes = t -> 'holes'
        and l.rating is not distinct from (t ->> 'rating')::numeric and l.slope is not distinct from (t ->> 'slope')::int
        and l.long_rating is not distinct from (t ->> 'longRating')::numeric and l.long_slope is not distinct from (t ->> 'longSlope')::int then
        same := same + 1;
        continue;
      end if;
      perform press.save_layout(cid, t ->> 'tee', t -> 'holes', (t ->> 'rating')::numeric, (t ->> 'slope')::int,
        (t ->> 'longRating')::numeric, (t ->> 'longSlope')::int);
      if l.id is null then added := added + 1; else newer := newer + 1; end if;
    end loop;
  end loop;
  raise notice 'Tees updated: %. Tees added: %. Tees already up to date: %. Courses not in the library (left for apply): %.', newer, added, same, skipped;
end $$;

reset role;

-- Removing replaced tees needs more than a member may do, so it runs as the job's database user, with these checks.
do $$
declare c jsonb; r text; cid uuid; ids uuid[]; removed int := 0; kept int := 0;
begin
  for c in select * from jsonb_array_elements((current_setting('press.course_data'))::jsonb -> 'courses') loop
    select id into cid from press.courses where lower(btrim(name)) = lower(btrim(c ->> 'name'));
    continue when cid is null;
    for r in select * from jsonb_array_elements_text(coalesce(c -> 'removeTees', '[]')) loop
      select array_agg(id) into ids from press.layouts where course_id = cid and tee_name = btrim(r);
      continue when ids is null;
      if exists (select 1 from press.rounds where layout_id = any(ids))
        or exists (select 1 from press.past_rounds where layout_id = any(ids))
        or exists (select 1 from press.challenges x, unnest(ids) i where x::text like '%' || i::text || '%')
        or exists (select 1 from press.seasons x, unnest(ids) i where x::text like '%' || i::text || '%')
        or exists (select 1 from press.tournaments x, unnest(ids) i where x::text like '%' || i::text || '%') then
        kept := kept + 1;
        continue;
      end if;
      delete from press.layouts where id = any(ids);
      removed := removed + 1;
    end loop;
  end loop;
  raise notice 'Replaced tees removed: %. Replaced tees kept because something was played or planned on them: %.', removed, kept;
end $$;

select 'Courses in the library now: ' || count(*) || ', tees: ' || (select count(*) from (select distinct course_id, tee_name from press.layouts) x) from press.courses;
