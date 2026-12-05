-- Import the owner's past rounds and handicap index history from a GHIN export (see v2/scripts/ghin-import.mjs).
-- Run by the `V2 import rounds` job, in one transaction, with :'data' = the converter's JSON. Not a migration: data only.
-- The rounds go through press.save_import as the owner (the same checks as the app), so nothing skips a rule.
-- Safe to run twice: the round ids come from the GHIN ids, and an index entry from the import is never added twice.
-- The job's check mode runs this file and rolls it back, to show what would be saved.

select set_config('request.jwt.claim.sub', (select auth_user_id::text from press.members where role = 'owner' and status = 'active'), true);
select set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from press.members where role = 'owner' and status = 'active'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- A round whose every hole was scored is saved hole by hole when the club's library has that course and tee with the
-- same pars (the newest version of the tee); its hole scores are GHIN's adjusted ones, labelled so. Any other round,
-- or one whose course or pars do not match, is saved as its adjusted total, as before. Saving again with holes turns
-- an earlier total-only copy of the same round into the hole-by-hole one; the score stays the same (the holes add up
-- to the posted score, checked by the converter).
select 'Rounds saved: ' || count(press.save_import(q.p)) || '; hole by hole: ' || count(*) filter (where q.p ->> 'kind' = 'holes')
from (
  select case when l.id is null then x - 'card' else (x - 'card') || jsonb_build_object(
      'kind', 'holes', 'layoutId', l.id, 'side', x -> 'card' ->> 'side', 'totalKind', 'adjusted', 'total', null,
      'gross', (select jsonb_object_agg(z.h ->> 'id', (x -> 'card' -> 'scores' ->> (z.o - 1)::int)::int)
        from (select h, row_number() over (order by (h ->> 'number')::int) o from jsonb_array_elements(l.holes) h
              where x -> 'card' ->> 'side' = 'all' or (x -> 'card' ->> 'side' = 'front') = ((h ->> 'number')::int <= 9)) z)) end p
  from jsonb_array_elements((:'data')::jsonb -> 'rounds') x
  left join lateral (
    select l.id, l.holes from press.layouts l join press.courses c on c.id = l.course_id
    where x ? 'card' and lower(c.name) = lower(x ->> 'courseName') and lower(l.tee_name) = lower(x -> 'card' ->> 'tee')
      and l.holes_count in (9, 18) and (x ->> 'holesCount')::int <= l.holes_count
      and array(select (h ->> 'par')::int from jsonb_array_elements(l.holes) h
                where x -> 'card' ->> 'side' = 'all' or (x -> 'card' ->> 'side' = 'front') = ((h ->> 'number')::int <= 9)
                order by (h ->> 'number')::int)
        = array(select v::int from jsonb_array_elements_text(x -> 'card' -> 'pars') with ordinality t(v, o) order by o)
    order by l.version desc limit 1) l on true
) q;
reset role;

with owner as (select id from press.members where role = 'owner' and status = 'active'),
added as (
  insert into press.handicap_history (member_id, index_value, effective_on, source)
  select o.id, (x ->> 'index')::numeric, (x ->> 'effectiveOn')::date, 'import'
  from owner o, jsonb_array_elements((:'data')::jsonb -> 'index') x
  where not exists (select 1 from press.handicap_history h where h.member_id = o.id and h.source = 'import' and h.effective_on = (x ->> 'effectiveOn')::date)
  returning 1
)
select 'Index entries added: ' || count(*) from added;

select 'Past rounds now: ' || (select count(*) from press.past_rounds p where p.member_id = o.id) || ', index now: ' || coalesce(press.current_index(o.id)::text, 'none')
from press.members o where o.role = 'owner' and o.status = 'active';
