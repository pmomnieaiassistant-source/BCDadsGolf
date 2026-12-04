-- The Press V2: tournaments (spec §12). A short team event, Ryder Cup style: two teams, sessions of matches and the
-- team score. Like a championship, a tournament is one document: the rules live once, in TypeScript
-- (src/domain/competition/tournament.ts), and the `compete` server function loads, applies and saves it with a
-- revision check. Results are entered on the tournament itself (who won and by how much), not played through a
-- sealed match.
-- Members never read or write this table directly; the server function shows every club member the tournament (teams,
-- pairings, results and the score: nothing secret).
-- No stakes: there is no money field anywhere.

create table press.tournaments (
  id uuid primary key,
  club_id uuid not null references press.clubs(id),
  organizer uuid not null references press.members(id),
  doc jsonb not null check (octet_length(doc::text) <= 500000), -- the Tournament object from tournament.ts
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tournaments_club on press.tournaments (club_id, created_at desc);

alter table press.tournaments enable row level security;
revoke all on press.tournaments from public, anon, authenticated;
grant select, insert, update on press.tournaments to service_role;
