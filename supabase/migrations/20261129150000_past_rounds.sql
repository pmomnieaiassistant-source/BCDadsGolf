-- Past rounds: a member's earlier rounds from outside the app (first, Paul's GHIN history), shown on the Rounds page
-- (tap the handicap under your name on the Clubhouse). Re-runnable.
--
-- One row per round as it was posted: the course and tees as text (these courses are not in the app's library, and many
-- GHIN rounds are 9-hole scores that do not fit a full course card), the adjusted gross score, rating, slope, the
-- differential, the index the member had going in, and optional hole-by-hole lists. Lists hold one entry per hole of
-- the side played, in hole order (front: holes 1-9, back: 10-18, all: 1-18); a NULL entry means not recorded or not played.
--
-- Members read everything (like the rest of the golf data). Nobody writes from the app yet: rows come in through migrations,
-- keyed on (member, source, source_ref) so a round is never loaded twice. Nothing here touches rounds, scores or the ledger.

create table if not exists public.past_rounds (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  played_on date not null,
  course_name text not null check (char_length(course_name) between 1 and 80),
  tee_name text check (char_length(tee_name) <= 40),
  side text not null check (side in ('front', 'back', 'all')),
  holes smallint not null check (holes in (9, 18)),
  holes_played smallint not null,
  gross smallint not null check (gross between 9 and 250),
  course_rating numeric(4,1) check (course_rating between 25 and 85),
  slope smallint check (slope between 55 and 155),
  differential numeric(4,1) check (differential between -30 and 80),
  index_before numeric(4,1) check (index_before between -10 and 54),
  pars smallint[], stroke_index smallint[], scores smallint[], putts smallint[], fairways boolean[], greens boolean[],
  source text not null check (source in ('ghin', 'manual', 'scan')),
  source_ref text check (char_length(source_ref) <= 64),
  created_at timestamptz not null default now(),
  unique (member_id, source, source_ref),
  check ((holes = 18) = (side = 'all')),
  check (holes_played between 1 and holes),
  check (pars is null or cardinality(pars) = holes),
  check (stroke_index is null or cardinality(stroke_index) = holes),
  check (scores is null or cardinality(scores) = holes),
  check (putts is null or cardinality(putts) = holes),
  check (fairways is null or cardinality(fairways) = holes),
  check (greens is null or cardinality(greens) = holes)
);
create index if not exists past_rounds_member on public.past_rounds (member_id, played_on desc);

alter table public.past_rounds enable row level security;
drop policy if exists past_rounds_read on public.past_rounds;
create policy past_rounds_read on public.past_rounds for select using (public.is_member());
grant select on public.past_rounds to authenticated;
revoke all on public.past_rounds from anon;

-- Paul's 37 GHIN rounds (April to November 2026), from data/rounds/paul-ghin.csv (scripts/rounds-csv-to-sql.mjs).
-- Paul is the group's admin. Scores are GHIN's adjusted gross (net double bogey), hole by hole and in total.
insert into public.past_rounds (member_id, played_on, course_name, tee_name, side, holes, holes_played, gross, course_rating, slope,
  differential, index_before, pars, stroke_index, scores, putts, fairways, greens, source, source_ref)
select m.id, v.* from (select id from public.members where is_admin order by created_at limit 1) m, (values
  ('2026-04-14'::date, 'Brookline Golf Course', 'Blue', 'back', 9, 9, 46, 35.3, 123, 9.8, 20.4, '{4,4,3,4,4,5,4,3,4}'::smallint[], '{6,7,9,3,1,4,5,8,2}'::smallint[], '{4,5,3,5,5,7,7,4,6}'::smallint[], '{2,2,2,3,3,NULL,NULL,2,2}'::smallint[], '{t,f,NULL,t,t,t,NULL,NULL,t}'::boolean[], '{t,f,t,t,t,NULL,NULL,f,f}'::boolean[], 'ghin', '1149494889'),
  ('2026-04-21'::date, 'Brookline Golf Course', 'White', 'back', 9, 9, 47, 34.1, 121, 12, 20.2, '{4,4,3,4,4,5,4,3,4}'::smallint[], '{6,7,9,3,1,4,5,8,2}'::smallint[], '{5,7,4,5,5,7,6,3,5}'::smallint[], null, null, null, 'ghin', '1151725986'),
  ('2026-04-23'::date, 'Brookline Golf Course', 'White', 'back', 9, 9, 50, 34.1, 121, 14.8, 20.2, '{4,4,3,4,4,5,4,3,4}'::smallint[], '{6,7,9,3,1,4,5,8,2}'::smallint[], '{6,6,6,5,6,6,5,5,5}'::smallint[], null, null, null, 'ghin', '1152419640'),
  ('2026-05-08'::date, 'Eastward Ho!', 'Blue 72', 'all', 18, 18, 96, 71, 138, 20.5, 20.4, '{4,4,4,3,5,4,3,4,4,3,5,4,4,4,3,4,5,5}'::smallint[], '{3,9,13,17,7,1,15,11,5,16,4,8,14,12,18,2,10,6}'::smallint[], '{6,5,4,6,6,7,6,6,5,4,6,6,3,4,5,7,5,5}'::smallint[], '{2,3,2,3,NULL,NULL,NULL,2,2,NULL,NULL,2,NULL,NULL,NULL,2,NULL,NULL}'::smallint[], '{f,t,t,NULL,t,NULL,NULL,f,t,NULL,NULL,f,NULL,NULL,NULL,t,NULL,NULL}'::boolean[], '{f,t,t,f,NULL,NULL,NULL,f,t,NULL,NULL,f,NULL,NULL,NULL,f,NULL,NULL}'::boolean[], 'ghin', '1157168534'),
  ('2026-05-27'::date, 'Myopia Hunt Club', 'Red', 'all', 18, 18, 104, 73.4, 142, 24.4, 20.1, '{4,5,3,4,4,4,4,5,3,4,4,4,4,4,5,3,4,4}'::smallint[], '{16,14,8,4,2,12,6,10,18,3,15,1,5,11,13,17,9,7}'::smallint[], '{5,5,4,7,7,6,7,5,5,5,6,5,7,6,7,4,7,6}'::smallint[], null, null, null, 'ghin', '1164006990'),
  ('2026-06-02'::date, 'Brookline Golf Course', 'White', 'back', 9, 9, 44, 34.1, 121, 9.2, 20.1, '{4,4,3,4,4,5,4,3,4}'::smallint[], '{6,7,9,3,1,4,5,8,2}'::smallint[], '{4,6,4,4,4,6,5,4,7}'::smallint[], '{2,2,2,2,2,2,3,2,2}'::smallint[], '{t,t,NULL,t,t,f,f,NULL,f}'::boolean[], '{t,f,f,t,t,f,t,f,f}'::boolean[], 'ghin', '1166108779'),
  ('2026-06-07'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 42, 31.2, 103, 10.8, 19.9, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,5,4,4,4,5,6,4,5}'::smallint[], null, null, null, 'ghin', '1168504510'),
  ('2026-07-16'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 44, 31.2, 103, 14, 19.9, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{4,6,3,5,7,6,4,4,5}'::smallint[], '{1,3,2,3,3,2,2,2,2}'::smallint[], '{t,t,NULL,NULL,f,f,f,f,t}'::boolean[], '{f,f,t,f,f,f,t,t,f}'::boolean[], 'ghin', '1182637312'),
  ('2026-07-21'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 43, 31.2, 103, 12.9, 19.9, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,6,3,4,5,5,6,5,4}'::smallint[], '{2,NULL,1,2,2,3,2,NULL,NULL}'::smallint[], '{f,NULL,NULL,NULL,t,f,t,NULL,NULL}'::boolean[], '{f,NULL,f,f,f,t,f,NULL,NULL}'::boolean[], 'ghin', '1186349154'),
  ('2026-07-25'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 41, 31.2, 103, 10.8, 19.9, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{4,4,5,4,5,4,4,4,7}'::smallint[], null, null, null, 'ghin', '1185931663'),
  ('2026-07-26'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 46, 31.2, 103, 16.2, 19.9, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,5,5,5,5,6,7,4,4}'::smallint[], null, null, null, 'ghin', '1186349333'),
  ('2026-07-28'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 42, 31.2, 103, 11.8, 20.1, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{4,4,4,5,5,6,5,4,5}'::smallint[], '{2,1,2,2,3,2,1,2,3}'::smallint[], '{t,f,NULL,NULL,t,f,t,t,t}'::boolean[], '{t,f,f,f,t,f,f,t,t}'::boolean[], 'ghin', '1187104203'),
  ('2026-07-29'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 41, 31.2, 103, 10.2, 20.1, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,6,3,4,5,5,5,4,4}'::smallint[], '{3,2,2,2,1,1,2,2,2}'::smallint[], '{t,f,NULL,NULL,f,f,t,t,t}'::boolean[], '{t,f,t,f,f,f,f,t,t}'::boolean[], 'ghin', '1187384452'),
  ('2026-07-30'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 39, 31.2, 103, 8.6, 20.1, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,5,4,4,5,4,4,4,4}'::smallint[], '{2,2,2,2,1,2,1,1,2}'::smallint[], '{t,f,NULL,NULL,t,t,t,f,t}'::boolean[], '{f,t,f,f,f,t,f,f,t}'::boolean[], 'ghin', '1187816648'),
  ('2026-07-31'::date, 'Chatham Seaside Links', 'White', 'front', 9, 9, 41, 31.1, 102, 11, 19.8, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,6,4,4,4,4,5,4,5}'::smallint[], '{2,3,2,1,2,2,2,1,2}'::smallint[], '{t,f,NULL,NULL,t,t,t,t,t}'::boolean[], '{f,f,f,f,t,t,f,f,f}'::boolean[], 'ghin', '1188098915'),
  ('2026-08-02'::date, 'Eastward Ho!', 'Blue 72', 'all', 18, 18, 98, 71, 138, 22.1, 19.8, '{4,4,4,3,5,4,3,4,4,3,5,4,4,4,3,4,5,5}'::smallint[], '{3,9,13,17,7,1,15,11,5,16,4,8,14,12,18,2,10,6}'::smallint[], '{5,5,6,4,7,5,5,5,7,5,6,5,5,7,4,4,6,7}'::smallint[], null, null, null, 'ghin', '1189222286'),
  ('2026-08-09'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 42, 31.2, 103, 11.8, 20.2, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,6,3,5,4,5,5,4,5}'::smallint[], '{2,2,1,3,2,1,NULL,1,2}'::smallint[], '{t,NULL,NULL,NULL,t,f,t,t,f}'::boolean[], '{f,f,t,f,t,f,NULL,f,f}'::boolean[], 'ghin', '1191380395'),
  ('2026-08-22'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 42, 31.2, 103, 11.8, 20.2, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{4,6,2,4,6,5,5,5,5}'::smallint[], '{2,2,0,2,2,NULL,1,2,3}'::smallint[], '{t,f,NULL,NULL,f,t,f,t,t}'::boolean[], '{t,f,t,f,f,NULL,f,f,t}'::boolean[], 'ghin', '1195863162'),
  ('2026-08-23'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 41, 31.2, 103, 10.8, 20.9, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,6,2,4,4,4,5,5,6}'::smallint[], '{NULL,2,1,2,1,2,2,2,2}'::smallint[], '{NULL,f,NULL,NULL,f,t,t,t,f}'::boolean[], '{NULL,f,t,f,f,t,f,f,f}'::boolean[], 'ghin', '1196252287'),
  ('2026-08-26'::date, 'Ocean Edge Golf Club', 'Blue/White', 'front', 9, 9, 48, 35.4, 132, 10.8, 20.9, '{4,4,3,5,4,4,4,3,5}'::smallint[], '{6,4,9,2,5,7,3,8,1}'::smallint[], '{5,6,6,6,5,5,5,3,7}'::smallint[], '{NULL,NULL,0,NULL,NULL,NULL,NULL,NULL,NULL}'::smallint[], null, '{NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL}'::boolean[], 'ghin', '1197238008'),
  ('2026-08-27'::date, 'Ocean Edge Golf Club', 'Blue/White', 'front', 9, 9, 47, 35.4, 132, 9.9, 21.5, '{4,4,3,5,4,4,4,3,5}'::smallint[], '{6,4,9,2,5,7,3,8,1}'::smallint[], '{4,6,3,6,5,7,5,5,6}'::smallint[], null, null, null, 'ghin', '1197897338'),
  ('2026-08-28'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 43, 31.2, 103, 12.9, 21.6, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,5,4,4,6,5,4,6,4}'::smallint[], '{3,2,2,2,2,1,2,3,2}'::smallint[], '{t,t,NULL,NULL,f,f,t,f,t}'::boolean[], '{t,f,f,f,f,f,t,f,t}'::boolean[], 'ghin', '1197904005'),
  ('2026-09-04'::date, 'Chatham Seaside Links', 'Black', 'front', 9, 9, 42, 31.2, 103, 11.8, 21.6, '{4,4,3,3,4,4,4,4,4}'::smallint[], '{4,5,9,7,1,6,3,8,2}'::smallint[], '{5,5,2,5,4,5,6,4,6}'::smallint[], '{2,2,1,3,1,3,3,2,2}'::smallint[], '{t,t,NULL,NULL,t,t,t,t,t}'::boolean[], '{f,f,t,f,f,f,f,t,f}'::boolean[], 'ghin', '1200175483'),
  ('2026-09-18'::date, 'Eastward Ho!', 'Black 72', 'all', 18, 18, 97, 73.2, 144, 18.7, 21.6, '{4,4,4,3,5,4,3,4,4,3,5,4,4,4,3,4,5,5}'::smallint[], '{3,9,13,17,7,1,15,11,5,16,4,8,14,12,18,2,10,6}'::smallint[], '{6,6,5,4,6,6,5,7,5,3,7,5,5,6,5,5,6,5}'::smallint[], null, null, null, 'ghin', '1204545253'),
  ('2026-09-20'::date, 'Black Rock Country Club', '1', 'all', 18, 18, 99, 73.5, 143, 20.2, 21.3, '{4,3,4,5,4,5,4,4,3,4,4,3,4,5,3,4,4,4}'::smallint[], '{11,17,3,13,1,5,9,7,15,16,8,14,12,6,18,2,10,4}'::smallint[], '{6,5,5,7,6,7,5,7,5,5,5,4,6,7,3,5,6,5}'::smallint[], null, null, null, 'ghin', '1205125783'),
  ('2026-10-01'::date, 'Brookline Golf Course', 'Blue', 'all', 18, 13, 60, 70.4, 121, -9.7, 21.1, '{4,4,3,4,3,5,4,4,4,4,4,3,4,4,5,4,3,4}'::smallint[], '{12,10,18,16,14,8,4,2,6,11,13,17,5,1,7,9,15,3}'::smallint[], '{4,4,4,5,4,8,4,5,6,4,4,4,4,NULL,NULL,NULL,NULL,NULL}'::smallint[], '{1,2,2,NULL,NULL,3,1,2,NULL,2,2,2,NULL,NULL,NULL,NULL,NULL,NULL}'::smallint[], '{t,t,NULL,NULL,NULL,t,t,f,NULL,t,t,NULL,NULL,NULL,NULL,NULL,NULL,NULL}'::boolean[], '{f,f,f,NULL,NULL,f,f,f,NULL,t,t,f,NULL,NULL,NULL,NULL,NULL,NULL}'::boolean[], 'ghin', '1207733849'),
  ('2026-10-01'::date, 'Brookline Golf Course', 'Blue', 'all', 18, 14, 64, 70.4, 121, -6, 21.1, '{4,4,3,4,3,5,4,4,4,4,4,3,4,4,5,4,3,4}'::smallint[], '{12,10,18,16,14,8,4,2,6,11,13,17,5,1,7,9,15,3}'::smallint[], '{4,4,4,5,4,8,4,5,6,4,4,4,4,4,NULL,NULL,NULL,NULL}'::smallint[], '{1,2,2,NULL,NULL,3,1,2,NULL,2,2,2,NULL,NULL,NULL,NULL,NULL,NULL}'::smallint[], '{t,t,NULL,NULL,NULL,t,t,f,NULL,t,t,NULL,NULL,NULL,NULL,NULL,NULL,NULL}'::boolean[], '{f,f,f,NULL,NULL,f,f,f,NULL,t,t,f,NULL,NULL,NULL,NULL,NULL,NULL}'::boolean[], 'ghin', '1207733955'),
  ('2026-10-09'::date, 'Eastward Ho!', 'Blue', 'all', 18, 18, 90, 70.8, 137, 15.8, 19.6, '{4,4,4,3,5,4,3,4,4,3,5,4,4,4,3,4,5,4}'::smallint[], '{3,9,13,17,7,1,15,11,5,16,4,8,14,12,18,2,10,6}'::smallint[], '{5,6,4,5,7,4,6,6,4,5,4,5,5,4,4,6,6,4}'::smallint[], null, null, null, 'ghin', '1209592467'),
  ('2026-10-10'::date, 'Wellesley Country Club', 'Blue', 'all', 18, 18, 99, 73.3, 132, 22, 18.8, null, null, null, null, null, null, 'ghin', '1209711266'),
  ('2026-10-10'::date, 'Eastward Ho!', 'Blue', 'front', 9, 9, 47, 34.9, 134, 10.2, 18.8, '{4,4,4,3,5,4,3,4,4}'::smallint[], '{2,5,7,9,4,1,8,6,3}'::smallint[], '{5,4,5,4,6,6,6,7,4}'::smallint[], null, null, null, 'ghin', '1209850738'),
  ('2026-10-15'::date, 'Brookline Golf Course', 'Blue', 'front', 9, 9, 44, 35.1, 118, 8.5, 18.7, '{4,4,3,4,3,5,4,4,4}'::smallint[], '{6,5,9,8,7,4,2,1,3}'::smallint[], '{5,5,4,5,4,7,6,4,4}'::smallint[], null, null, null, 'ghin', '1210809446'),
  ('2026-10-19'::date, 'Brookline Golf Course', 'Blue', 'front', 9, 9, 45, 35.1, 118, 10, 18.3, '{4,4,3,4,3,5,4,4,4}'::smallint[], '{6,5,9,8,7,4,2,1,3}'::smallint[], '{4,6,6,5,5,5,4,5,5}'::smallint[], null, null, null, 'ghin', '1211764745'),
  ('2026-10-23'::date, 'Eastward Ho!', 'Blue', 'all', 18, 18, 97, 70.8, 137, 21.6, 18.3, '{4,4,4,3,5,4,3,4,4,3,5,4,4,4,3,4,5,4}'::smallint[], '{3,9,13,17,7,1,15,11,5,16,4,8,14,12,18,2,10,6}'::smallint[], '{5,7,6,5,7,5,5,4,7,3,6,4,5,5,5,4,7,7}'::smallint[], '{NULL,NULL,NULL,NULL,NULL,NULL,NULL,2,NULL,2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL}'::smallint[], '{NULL,NULL,NULL,NULL,NULL,NULL,NULL,t,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL}'::boolean[], '{NULL,NULL,NULL,NULL,NULL,NULL,NULL,t,NULL,t,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL}'::boolean[], 'ghin', '1212580402'),
  ('2026-10-25'::date, 'Biltmore Golf Course', 'Black', 'front', 9, 9, 46, 36.3, 126, 8.7, 18.3, '{5,3,4,4,4,4,4,3,4}'::smallint[], '{8,6,5,9,2,3,1,4,7}'::smallint[], '{6,5,4,5,6,5,6,4,5}'::smallint[], '{2,2,1,2,3,3,2,2,2}'::smallint[], '{t,NULL,t,f,t,t,f,NULL,t}'::boolean[], '{f,f,f,f,f,t,f,f,f}'::boolean[], 'ghin', '1213235058'),
  ('2026-11-03'::date, 'Brookline Golf Course', 'Blue', 'front', 9, 9, 46, 35.1, 118, 10.4, 18.2, '{4,4,3,4,3,5,4,4,4}'::smallint[], '{6,5,9,8,7,4,2,1,3}'::smallint[], '{5,6,3,6,4,5,6,6,5}'::smallint[], '{2,2,1,2,3,2,1,2,2}'::smallint[], '{t,f,NULL,f,NULL,t,f,t,f}'::boolean[], '{f,f,f,f,t,t,f,f,f}'::boolean[], 'ghin', '1214998257'),
  ('2026-11-10'::date, 'Brookline Golf Course', 'Blue', 'front', 9, 9, 43, 35.1, 118, 8, 18.2, '{4,4,3,4,3,5,4,4,4}'::smallint[], '{6,5,9,8,7,4,2,1,3}'::smallint[], '{4,5,4,5,4,6,4,6,5}'::smallint[], '{1,2,2,0,2,2,2,2,3}'::smallint[], '{t,t,NULL,f,NULL,t,t,f,t}'::boolean[], '{f,f,f,f,f,f,t,f,t}'::boolean[], 'ghin', '1216329169'),
  ('2026-11-18'::date, 'Brookline Golf Course', 'Blue', 'front', 9, 9, 44, 35.1, 118, 8.5, 17.9, '{4,4,3,4,3,5,4,4,4}'::smallint[], '{6,5,9,8,7,4,2,1,3}'::smallint[], '{6,5,3,4,4,6,6,5,5}'::smallint[], '{2,2,1,2,2,2,2,2,2}'::smallint[], '{t,f,NULL,f,NULL,t,t,t,t}'::boolean[], '{f,f,f,t,f,t,f,f,f}'::boolean[], 'ghin', '1217701210')
) v(played_on, course_name, tee_name, side, holes, holes_played, gross, course_rating, slope, differential, index_before,
    pars, stroke_index, scores, putts, fairways, greens, source, source_ref)
on conflict (member_id, source, source_ref) do nothing;
