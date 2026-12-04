-- The Press V2: championships (spec §13). A season is one document, like a challenge: the rules live once, in
-- TypeScript (src/domain/competition/season.ts), and the `compete` server function loads, applies and saves it with a
-- revision check. Each fixture is played as an ordinary accepted challenge between its two golfers.
-- Members never read or write this table directly; the server function shows every club member the season (names,
-- fixtures, results and standings: nothing secret, since a sealed match has no result until it is decided).
-- No stakes: there is no money field anywhere.

create table press.seasons (
  id uuid primary key,
  club_id uuid not null references press.clubs(id),
  organizer uuid not null references press.members(id),
  status text not null check (status in ('regular', 'playoffs', 'finished')),
  doc jsonb not null check (octet_length(doc::text) <= 500000), -- the Season object from season.ts
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index seasons_club on press.seasons (club_id, created_at desc);

alter table press.seasons enable row level security;
revoke all on press.seasons from public, anon, authenticated;
grant select, insert, update on press.seasons to service_role;

-- A fixture's challenge points back at its season, so a decided match can update the standings.
create index challenges_season on press.challenges ((doc->'season'->>'id')) where doc ? 'season';
