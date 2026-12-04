-- The Press V2: what the club admin screen reads. Admins (and the owner) only; ordinary members get "Admins only".
-- Emails are shown to admins because they typed them in; member emails are not shown. Local tests only until approved.

create or replace function press.admin_members() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.display_name, 'role', m.role, 'status', m.status, 'joinedAt', m.created_at)
    order by m.status, lower(m.display_name)), '[]')
  from press.members m where m.club_id = (press.require_admin()).club_id
$$;

/** Invitations of the last 90 days and every open one. An open one past its date reads as expired. Never the token. */
create or replace function press.admin_invitations() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'email', x.email, 'name', x.intended_name,
      'state', case when x.state = 'pending' and x.expires_at <= now() then 'expired' else x.state end,
      'issuedAt', x.issued_at, 'expiresAt', x.expires_at, 'resent', x.rotations)
    order by x.issued_at desc), '[]')
  from press.invitations x
  where x.club_id = (press.require_admin()).club_id and (x.state = 'pending' or x.issued_at > now() - interval '90 days')
$$;

/** Members' requests to invite someone, still open. */
create or replace function press.admin_invite_requests() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'guestName', r.guest_name, 'email', r.email, 'note', r.note, 'requestedBy', m.display_name, 'at', r.created_at)
    order by r.created_at), '[]')
  from press.invite_requests r join press.members m on m.id = r.requested_by
  where r.club_id = (press.require_admin()).club_id and r.state = 'open'
$$;

/** Close a request: invited (the admin sent an invitation) or declined. */
create or replace function press.close_invite_request(p_request uuid, p_state text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare a press.members;
begin
  a := press.require_admin();
  if p_state not in ('invited', 'declined') then raise exception 'Unknown answer.'; end if;
  update press.invite_requests set state = p_state where id = p_request and club_id = a.club_id and state = 'open';
  if not found then raise exception 'That request is already answered.'; end if;
  insert into press.audit (club_id, actor, action, subject, detail) values (a.club_id, a.id, 'close_invite_request', p_request, jsonb_build_object('state', p_state));
end $$;

revoke all on function press.admin_members(), press.admin_invitations(), press.admin_invite_requests(), press.close_invite_request(uuid, text) from public;
grant execute on function press.admin_members(), press.admin_invitations(), press.admin_invite_requests(), press.close_invite_request(uuid, text) to authenticated;
