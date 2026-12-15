-- Load the club's green positions (front / middle / back per hole) from data/course-geometry (made by
-- v2/scripts/greens-from-osm.mjs from OpenStreetMap, ODbL). Run by the `V2 add courses` job in one transaction, with
-- :'data' = the file. Not a migration: data only. Paul approved accepting these greens on 2026-12-13.
-- For each hole: a green already accepted is left exactly as it is; a waiting proposal for the same green (middle within
-- 5 m, e.g. the earlier pilot import) is accepted as it is; otherwise the file's green is added as a new accepted
-- revision. Every green passes press.geometry_problem first, and every acceptance is written to the audit log as the
-- owner's review. Nothing is changed or removed. Running it twice changes nothing. The log shows counts only.
-- Tees (added 2026-12-15): when the accepted green has no tees, the file has some, and the two greens' middles are
-- within 5 m (the same green, as for a waiting proposal), a new accepted revision is added: the accepted body exactly as it is, plus the file's tees. Tees someone
-- already set, or a green that has since moved, are left alone. The earlier revision stays as history.

select set_config('press.greens', :'data', true);
do $$
declare
  d jsonb := current_setting('press.greens')::jsonb;
  c jsonb; h jsonb; owner press.members; cid uuid; holes int; n int; prop press.course_geometry; gid uuid; v int; body jsonb;
  prov jsonb := jsonb_build_object('source', 'import', 'reference', 'OpenStreetMap contributors (ODbL 1.0), club green import', 'task', null);
  accepted int := 0; added int := 0; kept int := 0; failed int := 0; missing int := 0; teed int := 0;
begin
  if press.provenance_problem(prov, false) is not null then raise exception '%', press.provenance_problem(prov, false); end if;
  select * into owner from press.members where role = 'owner' and status = 'active';
  if not found then raise exception 'The owner is not set up.'; end if;
  for c in select * from jsonb_array_elements(d -> 'courses') loop
    select id into cid from press.courses where club_id = owner.club_id and lower(btrim(name)) = lower(btrim(c ->> 'name'));
    if not found then missing := missing + 1; continue; end if;
    holes := coalesce((select max(holes_count) from press.layouts where course_id = cid), 18);
    for h in select * from jsonb_array_elements(c -> 'holes') loop
      n := (h ->> 'hole')::int;
      select g.* into prop from press.course_geometry g where g.course_id = cid and g.hole = n and g.state = 'accepted' order by g.version desc limit 1;
      if found then
        if coalesce(prop.body -> 'tees', '{}') = '{}' and coalesce(h #> '{body,tees}', '{}') <> '{}'
           and sqrt(power(((prop.body #>> '{green,center,lat}')::float8 - (h #>> '{body,green,center,lat}')::float8) * 111195, 2)
                  + power(((prop.body #>> '{green,center,lng}')::float8 - (h #>> '{body,green,center,lng}')::float8) * 111195
                          * cos(radians((h #>> '{body,green,center,lat}')::float8)), 2)) < 5 then
          body := prop.body || jsonb_build_object('tees', h #> '{body,tees}');
          if press.geometry_problem(body, n, holes) is not null then failed := failed + 1; continue; end if;
          v := (select max(version) from press.course_geometry where course_id = cid and hole = n) + 1;
          gid := md5(cid::text || ':' || n || ':' || body::text)::uuid;
          insert into press.course_geometry (id, course_id, hole, version, body, provenance, state, proposed_by, reviewed_by, reviewed_at, review_note)
            values (gid, cid, n, v, body, prov, 'accepted', owner.id, owner.id, now(), 'Club tee import');
          insert into press.audit (club_id, actor, action, subject, detail)
            values (owner.club_id, owner.id, 'review_geometry', gid, jsonb_build_object('accepted', true, 'course', cid, 'hole', n, 'version', v, 'source', 'import', 'tees', true));
          teed := teed + 1;
        else
          kept := kept + 1;
        end if;
        continue;
      end if;
      if press.geometry_problem(h -> 'body', n, holes) is not null then failed := failed + 1; continue; end if;
      select g.* into prop from press.course_geometry g
        where g.course_id = cid and g.hole = n and g.state = 'proposed'
          and sqrt(power(((g.body #>> '{green,center,lat}')::float8 - (h #>> '{body,green,center,lat}')::float8) * 111195, 2)
                 + power(((g.body #>> '{green,center,lng}')::float8 - (h #>> '{body,green,center,lng}')::float8) * 111195
                         * cos(radians((h #>> '{body,green,center,lat}')::float8)), 2)) < 5
        order by g.version desc limit 1;
      if found then
        update press.course_geometry set state = 'accepted', reviewed_by = owner.id, reviewed_at = now(), review_note = 'Accepted with the club green import'
          where id = prop.id;
        gid := prop.id; v := prop.version; accepted := accepted + 1;
      else
        v := coalesce((select max(version) from press.course_geometry where course_id = cid and hole = n), 0) + 1;
        gid := md5(cid::text || ':' || n || ':' || (h -> 'body')::text)::uuid;
        insert into press.course_geometry (id, course_id, hole, version, body, provenance, state, proposed_by, reviewed_by, reviewed_at, review_note)
          values (gid, cid, n, v, h -> 'body', prov, 'accepted', owner.id, owner.id, now(), 'Club green import');
        added := added + 1;
      end if;
      insert into press.audit (club_id, actor, action, subject, detail)
        values (owner.club_id, owner.id, 'review_geometry', gid, jsonb_build_object('accepted', true, 'course', cid, 'hole', n, 'version', v, 'source', 'import'));
    end loop;
  end loop;
  raise notice 'Greens: % waiting proposals accepted, % added, % accepted greens given their tees, % already accepted and left alone, % failed the checks; courses not in the library: %.',
    accepted, added, teed, kept, failed, missing;
  if failed > 0 then raise exception 'Some greens failed the checks; nothing was saved.'; end if;
end $$;
