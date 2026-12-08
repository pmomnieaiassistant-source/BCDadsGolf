-- Require the putts and final tie calls that Snake needs; no historical data changes.
create or replace function press.set_round_status(p_round uuid, p_status text, p_request text) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds;
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, null);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  if r.created_by <> m.id then raise exception 'Only the scorekeeper can finish or reopen the round.' using errcode = '42501'; end if;
  if p_status not in ('in_progress', 'finished', 'abandoned') then raise exception 'Unknown status.'; end if;
  -- Check the actual game scope, not every golfer or hole in the entire round.
  if p_status = 'finished' and r.status <> 'finished' then
    if exists (
      select 1 from press.round_games g
      cross join lateral unnest(g.player_ids) p(pid)
      cross join lateral unnest(g.hole_ids) h(hid)
      left join press.hole_scores s on s.round_id = g.round_id and s.pid = p.pid and s.hole_id = h.hid
      where g.round_id = p_round and g.format_id = 'snake' and s.putts is null
    ) then raise exception 'Enter putts for every player and hole in Snake before finishing.'; end if;
    -- Existing Snake rules: most putts takes it; equal most putts require an explicit last-putter call.
    if exists (
      select 1 from press.round_games g
      cross join lateral unnest(g.hole_ids) h(hid)
      cross join lateral (
        select max(s.putts) max_putts from press.hole_scores s
        where s.round_id = g.round_id and s.hole_id = h.hid and s.pid = any(g.player_ids)
      ) mx
      where g.round_id = p_round and g.format_id = 'snake' and mx.max_putts >= 3
        and (select count(*) from press.hole_scores s where s.round_id = g.round_id and s.hole_id = h.hid and s.pid = any(g.player_ids) and s.putts = mx.max_putts) > 1
        and not exists (
          select 1 from press.hole_scores s where s.round_id = g.round_id and s.hole_id = h.hid and s.pid = any(g.player_ids) and s.putts = mx.max_putts
            and s.pid = (select e.event->>'holder' from press.game_events e where e.round_id = g.round_id and e.game_id = g.game_id and e.event->>'type' = 'snakeOrder' and e.event->>'holeId' = h.hid order by e.id desc limit 1)
        )
    ) then raise exception 'Resolve who putted last in Snake before finishing.'; end if;
  end if;
  update press.rounds set status = p_status, revision = revision + 1, updated_at = now() where id = p_round returning revision into r.revision;
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, before, after) values (p_round, p_request, m.id, 'status', to_jsonb(r.status), to_jsonb(p_status));
  return r.revision;
end $$;

