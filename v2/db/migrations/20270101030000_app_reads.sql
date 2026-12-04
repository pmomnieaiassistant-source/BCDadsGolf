-- The Press V2: the reads the app makes at start-up (profile, club directory, course library). Local tests only until approved.

/** The signed-in member as the app needs it: {id, name, index, role}. */
create or replace function press.my_profile() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select jsonb_build_object('id', m.id, 'name', m.display_name, 'index', press.current_index(m.id), 'role', m.role) from press.require_member() m
$$;

/** Active members of my club, for adding a member to a round or a challenge. Never auth ids or emails. */
create or replace function press.club_members() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.display_name, 'index', press.current_index(x.id)) order by lower(x.display_name)), '[]')
  from press.members x where x.club_id = (press.require_member()).club_id and x.status = 'active'
$$;

/** Every course with the latest version of each tee card, in the app's Course shape. layoutId is what start_round takes. */
create or replace function press.course_library() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'place', c.place, 'verified', c.verified,
    'tees', (select coalesce(jsonb_agg(jsonb_build_object('layoutId', l.id, 'unrated', l.rating is null, 'holes', l.holes,
        'tee', jsonb_build_object('teeId', l.id, 'name', l.tee_name, 'holes', l.holes_count, 'rating', l.rating, 'slope', l.slope, 'par', l.par)) order by l.tee_name), '[]')
      from press.layouts l where l.course_id = c.id and l.version = (select max(x.version) from press.layouts x where x.course_id = l.course_id and x.tee_name = l.tee_name)))
    order by lower(c.name)), '[]')
  from press.courses c where c.club_id = (press.require_member()).club_id
$$;

revoke all on function press.my_profile(), press.club_members(), press.course_library() from public;
grant execute on function press.my_profile(), press.club_members(), press.course_library() to authenticated;

/**
 * Finished rounds on one tee card that I may replay as a ghost: my own, and club members' rounds they shared.
 * One entry per golfer in the round (not guests or ghosts), with their hole scores. Sealed rounds are excluded by
 * can_view_round. The app shows why any round cannot be used rather than hiding it.
 */
create or replace function press.ghost_rounds(p_layout uuid) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'ownerId', p.member_id, 'ownerName', p.name, 'playDate', r.play_date, 'layoutId', r.layout_id, 'tee', r.layout->'tee',
      'holes', r.holes, 'indexAtPlay', p.index_at_start, 'source', 'app',
      'shareable', r.visibility = 'club',
      'gross', coalesce((select jsonb_object_agg(s.hole_id, s.gross) from press.hole_scores s where s.round_id = r.id and s.pid = p.pid and s.gross is not null), '{}'),
      'statsCoverage', coalesce((select count(*) filter (where s.putts is not null or s.tee_outcome <> 'unknown' or s.gir_source = 'explicit')::numeric / greatest(jsonb_array_length(r.holes), 1)
          from press.hole_scores s where s.round_id = r.id and s.pid = p.pid), 0))
    order by r.play_date desc, r.id), '[]')
  from press.rounds r join press.round_players p on p.round_id = r.id and p.kind = 'member'
  where r.layout_id = p_layout and r.status = 'finished' and press.can_view_round(r.id)
    and (p.member_id = (press.require_member()).id or r.visibility = 'club')
$$;
revoke all on function press.ghost_rounds(uuid) from public;
grant execute on function press.ghost_rounds(uuid) to authenticated;
