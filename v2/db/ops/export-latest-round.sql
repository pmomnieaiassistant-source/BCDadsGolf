-- Reads only. The owner's most recent round, for the owner's own review: the card, the owner's own scores, the
-- owner's own notes (with their GPS points), when each score was changed, and the course's accepted geometry.
-- Other golfers in the round appear only as "other" (no names, no scores). Run by `V2 import rounds`, mode
-- export-latest, which encrypts the output to a key the owner's session holds; the log shows counts only.
with o as (select * from press.members where role = 'owner' and status = 'active'),
r as (
  select r.* from press.rounds r, o
  where r.status <> 'abandoned' and exists (select 1 from press.round_players p where p.round_id = r.id and p.member_id = o.id)
  order by r.created_at desc limit 1
),
me as (select p.pid from press.round_players p, r, o where p.round_id = r.id and p.member_id = o.id)
select jsonb_build_object(
  'round', (select jsonb_build_object('playDate', r.play_date, 'timeZone', r.time_zone, 'status', r.status, 'scope', r.scope,
     'createdAt', r.created_at, 'updatedAt', r.updated_at, 'layout', r.layout, 'holes', r.holes, 'parChoices', r.par_choices) from r),
  'players', (select count(*) from press.round_players p, r where p.round_id = r.id),
  'scores', (select coalesce(jsonb_agg(jsonb_build_object('holeId', s.hole_id, 'gross', s.gross, 'putts', s.putts, 'penalties', s.penalties,
     'bunkerShots', s.bunker_shots, 'teeDirection', s.tee_direction, 'teeOutcome', s.tee_outcome, 'gir', s.gir_value, 'revision', s.revision,
     'updatedAt', s.updated_at)), '[]') from press.hole_scores s, r, me where s.round_id = r.id and s.pid = me.pid),
  'changes', (select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'holeId', a.hole_id, 'mine', a.pid is not distinct from me.pid,
     'before', case when a.pid is not distinct from me.pid or a.pid is null then a.before end,
     'after', case when a.pid is not distinct from me.pid or a.pid is null then a.after end, 'at', a.at) order by a.at, a.id), '[]')
     from press.round_audit a, r, me, o where a.round_id = r.id and a.actor = o.id),
  'notes', (select coalesce(jsonb_agg(jsonb_build_object('holeId', n.hole_id, 'text', n.body, 'createdAt', n.created_at, 'updatedAt', n.updated_at,
     'location', n.location) order by n.created_at), '[]') from press.journal_notes n, r, o where n.round_id = r.id and n.member_id = o.id),
  'geometry', (select coalesce(jsonb_agg(jsonb_build_object('hole', g.hole, 'body', g.body) order by g.hole), '[]')
     from r join press.layouts l on l.id = r.layout_id
     join lateral (select distinct on (hole) * from press.course_geometry where course_id = l.course_id and state = 'accepted' order by hole, version desc) g on true)
);
