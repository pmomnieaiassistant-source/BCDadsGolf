-- Add courses to the club's library from data/courses (see v2/scripts/courses-import.mjs). Run by the `V2 add courses`
-- job, in one transaction, with :'data' = the converter's JSON. Not a migration: data only.
-- Each course and tee goes through press.add_course and press.save_layout as the owner (the same checks as the app's
-- course editor). A course whose name is already in the library is left exactly as it is, so running it twice adds
-- nothing. The log shows counts only (no course names). New courses start as "not yet checked", like any card a member types in.

select set_config('request.jwt.claim.sub', (select auth_user_id::text from press.members where role = 'owner' and status = 'active'), true);
select set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from press.members where role = 'owner' and status = 'active'), 'role', 'authenticated')::text, true);
set local role authenticated;

select set_config('press.course_data', :'data', true);
do $$
declare c jsonb; t jsonb; cid uuid; added int := 0; kept int := 0; tees int := 0;
begin
  for c in select * from jsonb_array_elements((current_setting('press.course_data'))::jsonb -> 'courses') loop
    if exists (select 1 from press.courses where lower(btrim(name)) = lower(btrim(c ->> 'name'))) then
      kept := kept + 1;
      continue;
    end if;
    cid := press.add_course(c ->> 'name', c ->> 'place');
    added := added + 1;
    for t in select * from jsonb_array_elements(c -> 'tees') loop
      perform press.save_layout(cid, t ->> 'tee', t -> 'holes', (t ->> 'rating')::numeric, (t ->> 'slope')::int,
        (t ->> 'longRating')::numeric, (t ->> 'longSlope')::int);
      tees := tees + 1;
    end loop;
  end loop;
  raise notice 'Courses added: % (% tees). Already in the library and left as they are: %.', added, tees, kept;
end $$;
reset role;

select 'Courses in the library now: ' || count(*) || ', tees: ' || (select count(*) from press.layouts) from press.courses;
