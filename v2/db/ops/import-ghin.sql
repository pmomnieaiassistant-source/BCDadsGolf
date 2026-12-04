-- Import the owner's past rounds and handicap index history from a GHIN export (see v2/scripts/ghin-import.mjs).
-- Run by the `V2 import rounds` job, in one transaction, with :'data' = the converter's JSON. Not a migration: data only.
-- The rounds go through press.save_import as the owner (the same checks as the app), so nothing skips a rule.
-- Safe to run twice: the round ids come from the GHIN ids, and an index entry from the import is never added twice.

select set_config('request.jwt.claim.sub', (select auth_user_id::text from press.members where role = 'owner' and status = 'active'), true);
select set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from press.members where role = 'owner' and status = 'active'), 'role', 'authenticated')::text, true);
set local role authenticated;
select 'Rounds saved: ' || count(press.save_import(x)) from jsonb_array_elements((:'data')::jsonb -> 'rounds') x;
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
