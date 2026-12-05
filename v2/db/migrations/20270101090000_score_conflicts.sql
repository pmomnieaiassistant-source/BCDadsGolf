-- The Press V2: safer syncing when two phones score the same round.
-- set_score takes what the phone saw before its change (p_before). A change made on top of an older value than the
-- card now holds is refused as a conflict instead of silently replacing the other phone's score; the app shows both
-- and the golfer chooses. Callers that send no p_before (older app versions, the compete function) work as before.

drop function press.set_score(uuid, text, text, jsonb, text, int);

create or replace function press.set_score(p_round uuid, p_pid text, p_hole text, p_patch jsonb, p_request text, p_expected int default null, p_before jsonb default null) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; pl press.round_players; h jsonb; par int; prev press.hole_scores; nxt press.hole_scores; k text; cur jsonb; had boolean;
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, p_expected);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  if r.status <> 'in_progress' then raise exception 'This round is finished. Reopen it to change a score.'; end if;
  select * into pl from press.round_players where round_id = p_round and pid = p_pid;
  if pl.pid is null or not pl.can_score or not (r.created_by = m.id or pl.member_id = m.id) then
    raise exception 'You cannot change this player''s card.' using errcode = '42501';
  end if;
  select x into h from jsonb_array_elements(r.holes) x where x->>'id' = p_hole;
  if h is null then raise exception 'That hole is not part of this round.'; end if;
  par := (h->>'par')::int;
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('gross', 'putts', 'penalties', 'bunkerShots', 'teeDirection', 'teeOutcome', 'gir') then raise exception 'Unknown score field.'; end if;
  end loop;
  if p_patch ? 'gross' and p_patch->'gross' <> 'null' and not (jsonb_typeof(p_patch->'gross') = 'number' and (p_patch->>'gross')::numeric between 1 and 99 and (p_patch->>'gross')::numeric % 1 = 0) then
    raise exception 'A score must be a whole number from 1 to 99.';
  end if;
  select * into prev from press.hole_scores where round_id = p_round and pid = p_pid and hole_id = p_hole;
  had := found;
  -- Two phones, one hole: p_before holds what this phone saw for each field it changes. If the card now holds
  -- something else for that field (another phone changed it since), and not the same new value, refuse: the golfer
  -- chooses which to keep. A retry of a request already applied returned above, so it never trips this.
  if p_before is not null and jsonb_typeof(p_before) = 'object' then
    cur := jsonb_build_object('gross', prev.gross, 'putts', prev.putts, 'penalties', prev.penalties, 'bunkerShots', prev.bunker_shots,
      'teeDirection', coalesce(prev.tee_direction, 'unknown'), 'teeOutcome', coalesce(prev.tee_outcome, 'unknown'));
    for k in select jsonb_object_keys(p_patch) loop
      continue when k not in ('gross', 'putts', 'penalties', 'bunkerShots', 'teeDirection', 'teeOutcome') or not (p_before ? k);
      if (cur->k) is distinct from (p_before->k) and (cur->k) is distinct from (p_patch->k) then
        raise exception 'Hole %: changed on another phone since you entered this. Choose which to keep.', h->>'number' using errcode = '40001';
      end if;
    end loop;
  end if;
  if had then nxt := prev;
  else nxt := row(p_round, p_pid, p_hole, null, null, null, null, 'unknown', 'unknown', null, 'unknown', 0, m.id, now())::press.hole_scores; end if;
  if p_patch ? 'gross' then nxt.gross := (p_patch->>'gross')::smallint; end if;
  if p_patch ? 'putts' then nxt.putts := (p_patch->>'putts')::smallint; end if;
  if p_patch ? 'penalties' then nxt.penalties := (p_patch->>'penalties')::smallint; end if;
  if p_patch ? 'bunkerShots' then nxt.bunker_shots := (p_patch->>'bunkerShots')::smallint; end if;
  if p_patch ? 'teeDirection' then nxt.tee_direction := p_patch->>'teeDirection'; end if;
  if p_patch ? 'teeOutcome' then nxt.tee_outcome := p_patch->>'teeOutcome'; end if;
  if p_patch ? 'gir' then
    nxt.gir_value := (p_patch->'gir'->>'value')::boolean;
    nxt.gir_source := case when nxt.gir_value is null then 'unknown' else 'explicit' end;
  end if;
  if par = 3 then nxt.tee_direction := 'na'; end if;
  if nxt.putts is not null and nxt.gross is not null and nxt.putts > nxt.gross then raise exception 'Putts cannot be more than the score.'; end if;
  if nxt.penalties is not null and nxt.gross is not null and nxt.penalties >= nxt.gross then raise exception 'Penalty strokes are part of the score, so they must be fewer than it.'; end if;
  if nxt.gir_source <> 'explicit' then
    if nxt.gross is not null and nxt.putts is not null then nxt.gir_value := nxt.gross - nxt.putts <= par - 2; nxt.gir_source := 'derived';
    else nxt.gir_value := null; nxt.gir_source := 'unknown'; end if;
  end if;
  nxt.revision := coalesce(prev.revision, 0) + 1; nxt.updated_by := m.id; nxt.updated_at := now();
  insert into press.hole_scores values (nxt.*)
    on conflict (round_id, pid, hole_id) do update set gross = excluded.gross, putts = excluded.putts, penalties = excluded.penalties,
      bunker_shots = excluded.bunker_shots, tee_direction = excluded.tee_direction, tee_outcome = excluded.tee_outcome,
      gir_value = excluded.gir_value, gir_source = excluded.gir_source, revision = excluded.revision, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, pid, hole_id, before, after) values (p_round, p_request, m.id, 'score', p_pid, p_hole, to_jsonb(prev.gross), to_jsonb(nxt.gross));
  update press.rounds set revision = revision + 1, updated_at = now() where id = p_round returning revision into r.revision;
  return r.revision;
end $$;

revoke all on function press.set_score(uuid, text, text, jsonb, text, int, jsonb) from public;
grant execute on function press.set_score(uuid, text, text, jsonb, text, int, jsonb) to authenticated;
