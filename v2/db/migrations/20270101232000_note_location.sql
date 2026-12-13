-- Private voice note GPS. Existing save RPC stays compatible with earlier clients.
alter table press.journal_notes add column location jsonb;
create or replace function press.save_journal_note_located(p_id uuid, p_round uuid, p_hole text, p_body text, p_location jsonb) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; fix_time timestamptz;
begin
  m := press.require_member();
  if jsonb_typeof(p_location) is distinct from 'object'
    or jsonb_typeof(p_location->'lat') is distinct from 'number'
    or jsonb_typeof(p_location->'lng') is distinct from 'number'
    or jsonb_typeof(p_location->'accuracyM') is distinct from 'number'
    or jsonb_typeof(p_location->'capturedAt') is distinct from 'string'
    or (p_location - array['lat','lng','accuracyM','capturedAt']) <> '{}'::jsonb then
    raise exception 'Invalid note GPS location.' using errcode = '22023';
  end if;
  if abs((p_location->>'lat')::numeric)>90 or abs((p_location->>'lng')::numeric)>180
    or (p_location->>'accuracyM')::numeric not between 0 and 50 then
    raise exception 'Invalid note GPS location.' using errcode = '22023';
  end if;
  fix_time := (p_location->>'capturedAt')::timestamptz;
  if not isfinite(fix_time) or fix_time > now() + interval '5 minutes' then
    raise exception 'Invalid note GPS timestamp.' using errcode = '22023';
  end if;
  perform press.save_journal_note(p_id,p_round,p_hole,p_body);
  update press.journal_notes set location=coalesce(location,p_location)
    where id=p_id and member_id=m.id and round_id=p_round;
end $$;
revoke all on function press.save_journal_note_located(uuid,uuid,text,text,jsonb) from public,anon;
grant execute on function press.save_journal_note_located(uuid,uuid,text,text,jsonb) to authenticated;
create or replace function press.my_journal(p_round uuid) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'roundId', n.round_id, 'holeId', n.hole_id, 'text', n.body, 'createdAt', n.created_at, 'updatedAt', n.updated_at)
    || case when n.location is null then '{}'::jsonb else jsonb_build_object('location',n.location) end
    order by n.created_at), '[]')
  from press.journal_notes n where n.member_id = (press.require_member()).id and n.round_id = p_round
$$;
