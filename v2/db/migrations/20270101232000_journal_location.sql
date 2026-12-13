-- Private GPS metadata on a voice note. Existing clients keep using the old RPC.
-- No new table grants; the writer-only journal read remains the only read path.
alter table press.journal_notes add column location jsonb;

create or replace function press.save_journal_note_location(p_id uuid, p_round uuid, p_hole text, p_body text, p_location jsonb) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; loc jsonb; captured timestamptz;
begin
  m := press.require_member();
  -- Validate and reconstruct only the allowed fields. Never accept extra private payloads.
  if jsonb_typeof(p_location) is distinct from 'object'
    or jsonb_typeof(p_location->'lat') is distinct from 'number'
    or jsonb_typeof(p_location->'lng') is distinct from 'number'
    or jsonb_typeof(p_location->'accuracyM') is distinct from 'number'
    or jsonb_typeof(p_location->'capturedAt') is distinct from 'string'
    or (p_location->>'lat')::numeric not between -90 and 90
    or (p_location->>'lng')::numeric not between -180 and 180
    or (p_location->>'accuracyM')::numeric not between 0 and 100
    or (p_location->>'capturedAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,3})?Z
  then raise exception 'Invalid note location.' using errcode = '22023'; end if;
  captured := (p_location->>'capturedAt')::timestamptz;
  loc := jsonb_build_object('lat',p_location->'lat','lng',p_location->'lng','accuracyM',p_location->'accuracyM','capturedAt',p_location->>'capturedAt');
  -- Reuse the existing round membership, note ownership, hole and body checks.
  perform press.save_journal_note(p_id,p_round,p_hole,p_body);
  update press.journal_notes set location = coalesce(location,loc)
    where id = p_id and member_id = m.id and round_id = p_round;
end $$;

revoke all on function press.save_journal_note_location(uuid,uuid,text,text,jsonb) from public;
grant execute on function press.save_journal_note_location(uuid,uuid,text,text,jsonb) to authenticated;

create or replace function press.my_journal(p_round uuid) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'roundId', n.round_id, 'holeId', n.hole_id, 'text', n.body, 'createdAt', n.created_at, 'updatedAt', n.updated_at, 'location', n.location)
    order by n.created_at), '[]')
  from press.journal_notes n where n.member_id = (press.require_member()).id and n.round_id = p_round
$$;



  then raise exception 'Invalid note location.' using errcode = '22023'; end if;
  captured := (p_location->>'capturedAt')::timestamptz;
  loc := jsonb_build_object('lat',p_location->'lat','lng',p_location->'lng','accuracyM',p_location->'accuracyM','capturedAt',p_location->>'capturedAt');
  -- Reuse the existing round membership, note ownership, hole and body checks.
  perform press.save_journal_note(p_id,p_round,p_hole,p_body);
  update press.journal_notes set location = coalesce(location,loc)
    where id = p_id and member_id = m.id and round_id = p_round;
end $$;

revoke all on function press.save_journal_note_location(uuid,uuid,text,text,jsonb) from public;
grant execute on function press.save_journal_note_location(uuid,uuid,text,text,jsonb) to authenticated;

create or replace function press.my_journal(p_round uuid) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'roundId', n.round_id, 'holeId', n.hole_id, 'text', n.body, 'createdAt', n.created_at, 'updatedAt', n.updated_at, 'location', n.location)
    order by n.created_at), '[]')
  from press.journal_notes n where n.member_id = (press.require_member()).id and n.round_id = p_round
$$;


