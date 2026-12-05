-- Feed and following (brief Phase 2, item 4): follows, comments and reactions on a round, club feed events and a
-- notification outbox. Everything is behind the server switch `social` in press.features, seeded OFF: while it is
-- off every function here refuses and the triggers record nothing. No push is sent from here; `sent_at` is for a
-- future sender.
--
-- Concealment: a sealed round (an active row in round_seals) takes no comments or reactions, and every read here
-- (events, comments, notifications) is filtered at read time by press.round_open(), so a round that is sealed
-- later disappears from them until it is revealed. Events and notifications carry no scores; scores are only ever
-- read through round_state, which keeps its own rules.
-- Member text (comments) is cleaned to one line of at most 500 characters and is never interpreted.

insert into press.features (id, enabled, note) values
  ('social', false, 'Following, comments, reactions, feed events and notifications')
on conflict (id) do nothing;

create or replace function press.feature_on(p_id text) returns boolean
language sql stable security definer set search_path = press, pg_temp as $$
  select coalesce((select f.enabled from press.features f where f.id = p_id), false)
$$;

create or replace function press.require_social() returns press.members
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  if not press.feature_on('social') then raise exception 'This is switched off.' using errcode = 'P0001'; end if;
  return m;
end $$;

/** The caller may see this round and it is not sealed in a challenge. */
create or replace function press.round_open(p_round uuid) returns boolean
language sql stable security definer set search_path = press, pg_temp as $$
  select press.can_view_round(p_round) and not exists (select 1 from press.round_seals s where s.round_id = p_round and s.active)
$$;

create table press.follows (
  follower uuid not null references press.members(id),
  followee uuid not null references press.members(id),
  live_alerts boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index follows_followee on press.follows (followee);

create table press.round_comments (
  id uuid primary key, -- made by the phone, so a retry adds nothing
  round_id uuid not null references press.rounds(id),
  author uuid not null references press.members(id),
  body text not null,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references press.members(id),
  -- A removed comment keeps no text.
  check ((removed_at is null and char_length(body) between 1 and 500) or (removed_at is not null and body = ''))
);
create index round_comments_round on press.round_comments (round_id, created_at);
create index round_comments_author on press.round_comments (author, created_at);

create table press.round_reactions (
  round_id uuid not null references press.rounds(id),
  member_id uuid not null references press.members(id),
  kind text not null check (kind in ('nice', 'wow', 'ouch', 'clap')),
  created_at timestamptz not null default now(),
  primary key (round_id, member_id, kind)
);

create table press.feed_events (
  id bigint generated always as identity primary key,
  club_id uuid not null references press.clubs(id),
  kind text not null check (kind in ('round_started', 'round_finished', 'challenge_decided')),
  round_id uuid references press.rounds(id),
  challenge_id uuid references press.challenges(id),
  actor uuid references press.members(id),
  at timestamptz not null default now(),
  check ((kind like 'round_%') = (round_id is not null) and (kind = 'challenge_decided') = (challenge_id is not null))
);
-- A round starts and finishes once in the feed; a challenge is decided once.
create unique index feed_events_round_once on press.feed_events (kind, round_id) where round_id is not null;
create unique index feed_events_challenge_once on press.feed_events (kind, challenge_id) where challenge_id is not null;
create index feed_events_club on press.feed_events (club_id, id desc);

create table press.notifications (
  id bigint generated always as identity primary key,
  member_id uuid not null references press.members(id),
  kind text not null check (kind in ('comment', 'followed_started', 'followed_finished')),
  round_id uuid not null references press.rounds(id),
  actor uuid references press.members(id),
  comment_id uuid references press.round_comments(id),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  sent_at timestamptz -- for a future push sender; nothing sets it yet
);
create index notifications_member on press.notifications (member_id, id desc);
create unique index notifications_follow_once on press.notifications (member_id, kind, round_id, actor) where kind <> 'comment';

alter table press.follows enable row level security;
alter table press.round_comments enable row level security;
alter table press.round_reactions enable row level security;
alter table press.feed_events enable row level security;
alter table press.notifications enable row level security;
-- No policies and no table grants: members reach these only through the checked functions below.

-- ------------------------------------------------------------------ recording (triggers; nothing while switched off)

/** Followers of the round's members who have live alerts on, are active, may see the round and are not in it. */
create or replace function press.notify_followers(p_round uuid, p_kind text) returns void
language sql security definer set search_path = press, pg_temp as $$
  insert into press.notifications (member_id, kind, round_id, actor)
  select distinct on (f.follower) f.follower, p_kind, p_round, p.member_id
  from press.round_players p
  join press.follows f on f.followee = p.member_id and f.live_alerts
  join press.members fm on fm.id = f.follower and fm.status = 'active'
  join press.rounds r on r.id = p_round and r.club_id = fm.club_id
  where p.round_id = p_round and p.kind = 'member'
    and not exists (select 1 from press.round_players q where q.round_id = p_round and q.member_id = f.follower)
  order by f.follower, p.ord
  on conflict do nothing
$$;

/** Record where a club round now stands (started or finished), once each, and tell followers. */
create or replace function press.record_round(p_round uuid) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare r press.rounds;
begin
  if not press.feature_on('social') then return; end if;
  select * into r from press.rounds where id = p_round;
  if not found or r.visibility <> 'club' or exists (select 1 from press.round_seals s where s.round_id = r.id and s.active) then return; end if;
  if r.status = 'in_progress' then
    insert into press.feed_events (club_id, kind, round_id, actor) values (r.club_id, 'round_started', r.id, r.created_by) on conflict do nothing;
    if found then perform press.notify_followers(r.id, 'followed_started'); end if;
  elsif r.status = 'finished' then
    insert into press.feed_events (club_id, kind, round_id, actor) values (r.club_id, 'round_finished', r.id, r.created_by) on conflict do nothing;
    if found then perform press.notify_followers(r.id, 'followed_finished'); end if;
  end if;
end $$;

-- Deferred to the end of the transaction, so Tee off has added the players before anyone is told.
create or replace function press.round_feed_trigger() returns trigger
language plpgsql security definer set search_path = press, pg_temp as $$
begin perform press.record_round(new.id); return null; end $$;
create constraint trigger rounds_feed after insert or update of status, visibility on press.rounds
  deferrable initially deferred for each row execute function press.round_feed_trigger();

-- A round sealed in a challenge joins the feed when the seal is lifted (it may have finished meanwhile).
create or replace function press.seal_feed_trigger() returns trigger
language plpgsql security definer set search_path = press, pg_temp as $$
begin if old.active and not new.active then perform press.record_round(new.round_id); end if; return null; end $$;
create trigger round_seals_feed after update of active on press.round_seals for each row execute function press.seal_feed_trigger();

create or replace function press.challenge_feed_trigger() returns trigger
language plpgsql security definer set search_path = press, pg_temp as $$
begin
  if new.status = 'decided' and old.status is distinct from 'decided' and press.feature_on('social') then
    insert into press.feed_events (club_id, kind, challenge_id) values (new.club_id, 'challenge_decided', new.id) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger challenges_feed after update of status on press.challenges for each row execute function press.challenge_feed_trigger();

-- ------------------------------------------------------------------ member functions (all need `social` on)

create or replace function press.follow(p_member uuid, p_on boolean, p_live_alerts boolean default true) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare me press.members := press.require_social();
begin
  if p_member = me.id then raise exception 'You cannot follow yourself.' using errcode = 'P0001'; end if;
  if not exists (select 1 from press.members m where m.id = p_member and m.club_id = me.club_id and m.status = 'active') then
    raise exception 'That golfer is not in the club.' using errcode = 'P0001';
  end if;
  if p_on then
    insert into press.follows (follower, followee, live_alerts) values (me.id, p_member, coalesce(p_live_alerts, true))
    on conflict (follower, followee) do update set live_alerts = excluded.live_alerts;
  else
    delete from press.follows where follower = me.id and followee = p_member;
  end if;
  return press.my_follows();
end $$;

create or replace function press.my_follows() returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  with me as (select * from press.require_social())
  select jsonb_build_object(
    'following', coalesce((select jsonb_agg(jsonb_build_object('memberId', f.followee, 'name', m.display_name, 'liveAlerts', f.live_alerts) order by m.display_name)
      from press.follows f join press.members m on m.id = f.followee and m.status = 'active', me where f.follower = me.id), '[]'),
    'followers', (select count(*) from press.follows f join press.members m on m.id = f.follower and m.status = 'active', me where f.followee = me.id))
$$;

create or replace function press.add_comment(p_id uuid, p_round uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare me press.members := press.require_social(); body text := press.clean_line(p_body, 500); got press.round_comments;
begin
  select * into got from press.round_comments where id = p_id;
  if found then
    if got.author <> me.id or got.round_id <> p_round then raise exception 'That request was already used.' using errcode = 'P0001'; end if;
    return press.round_social(p_round);
  end if;
  if not press.round_open(p_round) then raise exception 'That round is not available.' using errcode = 'P0001'; end if;
  if body = '' then raise exception 'Write something first.' using errcode = 'P0001'; end if;
  if (select count(*) from press.round_comments c where c.author = me.id and c.created_at > now() - interval '1 day') >= 200 then
    raise exception 'That is a lot of comments for one day. Try again tomorrow.' using errcode = 'P0001';
  end if;
  insert into press.round_comments (id, round_id, author, body) values (p_id, p_round, me.id, body);
  -- Tell the round's golfers (and whoever started it), but not the writer.
  insert into press.notifications (member_id, kind, round_id, actor, comment_id)
  select distinct x.id, 'comment', p_round, me.id, p_id from (
    select p.member_id id from press.round_players p where p.round_id = p_round and p.kind = 'member'
    union select r.created_by from press.rounds r where r.id = p_round) x
  join press.members m on m.id = x.id and m.status = 'active'
  where x.id <> me.id;
  return press.round_social(p_round);
end $$;

/** The writer, or a club admin, removes a comment. Its text is deleted, not hidden. */
create or replace function press.remove_comment(p_id uuid) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare me press.members := press.require_social(); c press.round_comments;
begin
  select * into c from press.round_comments where id = p_id;
  if not found or not press.can_view_round(c.round_id) then raise exception 'That comment is not available.' using errcode = 'P0001'; end if;
  if c.author <> me.id and me.role not in ('owner', 'admin') then raise exception 'Only the writer or a club admin can remove a comment.' using errcode = '42501'; end if;
  update press.round_comments set body = '', removed_at = coalesce(removed_at, now()), removed_by = coalesce(removed_by, me.id) where id = p_id;
  return press.round_social(c.round_id);
end $$;

create or replace function press.react(p_round uuid, p_kind text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare me press.members := press.require_social();
begin
  if not press.round_open(p_round) then raise exception 'That round is not available.' using errcode = 'P0001'; end if;
  if p_kind not in ('nice', 'wow', 'ouch', 'clap') then raise exception 'Unknown reaction.' using errcode = 'P0001'; end if;
  if p_on then insert into press.round_reactions (round_id, member_id, kind) values (p_round, me.id, p_kind) on conflict do nothing;
  else delete from press.round_reactions where round_id = p_round and member_id = me.id and kind = p_kind; end if;
  return press.round_social(p_round);
end $$;

/** Comments (oldest first, at most the last 200) and reaction counts for a round the caller may see. */
create or replace function press.round_social(p_round uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare me press.members := press.require_social();
begin
  if not press.round_open(p_round) then raise exception 'That round is not available.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'roundId', p_round,
    'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'author', m.display_name, 'mine', c.author = me.id,
        'body', c.body, 'removed', c.removed_at is not null, 'at', c.created_at) order by c.created_at, c.id)
      from (select * from press.round_comments where round_id = p_round order by created_at desc, id desc limit 200) c
      join press.members m on m.id = c.author), '[]'),
    'reactions', coalesce((select jsonb_object_agg(k.kind, jsonb_build_object('n', k.n, 'mine', k.mine))
      from (select x.kind, count(*) n, bool_or(x.member_id = me.id) mine from press.round_reactions x where x.round_id = p_round group by x.kind) k), '{}'));
end $$;

/** Club feed events, newest first, that the caller may see now. Pass the last id to page back. */
create or replace function press.club_events(p_before bigint default null, p_limit int default 30) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  with me as (select * from press.require_social())
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'at', e.at, 'roundId', e.round_id, 'challengeId', e.challenge_id,
      'actor', a.display_name, 'comments', (select count(*) from press.round_comments c where c.round_id = e.round_id and c.removed_at is null),
      'reactions', (select count(*) from press.round_reactions x where x.round_id = e.round_id)) order by e.id desc), '[]')
  from (
    select e.* from press.feed_events e, me
    where e.club_id = me.club_id and (p_before is null or e.id < p_before)
      and case when e.round_id is not null then press.round_open(e.round_id)
               -- Challenges are private to their two golfers.
               else exists (select 1 from press.challenges ch where ch.id = e.challenge_id and me.id in (ch.proposer, ch.opponent)) end
    order by e.id desc
    limit least(greatest(coalesce(p_limit, 30), 1), 50)
  ) e
  left join press.members a on a.id = e.actor
$$;

create or replace function press.my_notifications(p_limit int default 30) returns jsonb
language sql stable security definer set search_path = press, pg_temp as $$
  with me as (select * from press.require_social())
  select jsonb_build_object(
    'unread', (select count(*) from press.notifications n, me where n.member_id = me.id and n.read_at is null and press.round_open(n.round_id)),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'roundId', n.round_id, 'actor', a.display_name,
        'course', r.layout->>'courseName', 'at', n.created_at, 'read', n.read_at is not null) order by n.id desc)
      from (select n.* from press.notifications n, me where n.member_id = me.id and press.round_open(n.round_id)
            order by n.id desc limit least(greatest(coalesce(p_limit, 30), 1), 100)) n
      join press.rounds r on r.id = n.round_id
      left join press.members a on a.id = n.actor), '[]'))
$$;

create or replace function press.mark_notifications_read(p_upto bigint) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare me press.members := press.require_social();
begin
  update press.notifications set read_at = now() where member_id = me.id and id <= p_upto and read_at is null;
  return press.my_notifications(30);
end $$;

revoke all on function press.feature_on(text), press.require_social(), press.round_open(uuid), press.notify_followers(uuid, text),
  press.record_round(uuid), press.round_feed_trigger(), press.seal_feed_trigger(), press.challenge_feed_trigger(), press.follow(uuid, boolean, boolean), press.my_follows(),
  press.add_comment(uuid, uuid, text), press.remove_comment(uuid), press.react(uuid, text, boolean), press.round_social(uuid),
  press.club_events(bigint, int), press.my_notifications(int), press.mark_notifications_read(bigint) from public;
grant execute on function press.feature_on(text), press.follow(uuid, boolean, boolean), press.my_follows(),
  press.add_comment(uuid, uuid, text), press.remove_comment(uuid), press.react(uuid, text, boolean), press.round_social(uuid),
  press.club_events(bigint, int), press.my_notifications(int), press.mark_notifications_read(bigint) to authenticated;
-- notify_followers, record_round, the three trigger functions, require_social and round_open are internal: no grant.
