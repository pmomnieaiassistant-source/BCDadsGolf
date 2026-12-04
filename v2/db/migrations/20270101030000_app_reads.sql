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
