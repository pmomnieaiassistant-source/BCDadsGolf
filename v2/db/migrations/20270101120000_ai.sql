-- The Press V2, Phase 2: switches the server enforces, and the AI usage log. Waiting for the owner's yes.
-- Nothing here turns anything on: every switch starts off. No AI request content (notes, scores, answers) is stored;
-- the log keeps only who, which task, which model, how many tokens, the cost estimate, how long and how it ended.

-- On/off switches checked by the server functions (hiding a button in the app is not enough). Members may read
-- them (the app shows what is on); only the owner changes them, through the database job.
create table press.features (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{1,40}$'),
  enabled boolean not null default false,
  note text not null default '' check (char_length(note) <= 200),
  changed_at timestamptz not null default now()
);
alter table press.features enable row level security;
create policy features_read on press.features for select to authenticated using (true);
grant select on press.features to authenticated, service_role;

insert into press.features (id, note) values
  ('ai', 'The AI service as a whole. Off: every AI task is refused.'),
  ('ai_check', 'The owner''s one-line test that the saved key works.'),
  ('ai_notes', 'Read a golfer''s own round notes and suggest facts (never changes a score by itself).'),
  ('ai_recap', 'A short recap of a round, from what the reader may already see.'),
  ('ai_scan', 'Read a scorecard photo (not built yet).'),
  ('ai_coach', 'Coach (not built yet).');

-- One row per AI request. Content is never stored.
create table press.ai_usage (
  id bigint generated always as identity primary key,
  member_id uuid not null references press.members(id),
  task text not null check (char_length(task) between 1 and 40),
  model text not null check (char_length(model) between 1 and 60),
  status text not null check (status in ('ok', 'refused', 'invalid_output', 'timeout', 'rate_limited', 'provider_error', 'not_configured')),
  input_tokens int not null default 0 check (input_tokens >= 0),
  output_tokens int not null default 0 check (output_tokens >= 0),
  cost_micro_usd bigint not null default 0 check (cost_micro_usd >= 0),
  ms int not null default 0 check (ms >= 0),
  at timestamptz not null default now()
);
create index ai_usage_member_day on press.ai_usage (member_id, at);
alter table press.ai_usage enable row level security;
grant select, insert on press.ai_usage to service_role;
grant usage on sequence press.ai_usage_id_seq to service_role;

-- The AI function reads a member's role (the owner-only key check) and their own notes through checked functions.
grant select on press.members to service_role;
