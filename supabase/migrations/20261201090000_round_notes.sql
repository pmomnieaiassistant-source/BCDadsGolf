-- Notes: short notes a golfer dictates during a round. The assistant turns each one into scorecard facts for the hole
-- (applied by the app to the member's own card, with an Undo) and the note is kept for later notesing. Re-runnable.
--
-- Private to the member: only they can read their notes. Nobody writes the table from the app: the assistant function
-- (service role) saves each note after it has checked the member is a player in the round. Nothing here touches scores,
-- rounds or the ledger.

create table if not exists public.round_notes (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  hole_number smallint not null check (hole_number between 1 and 18), -- the hole they were on when they wrote it
  body text not null check (char_length(body) between 1 and 2000),
  result jsonb,                                                          -- what the assistant read from it (null if it could not)
  created_at timestamptz not null default now()
);
create index if not exists round_notes_round on public.round_notes (round_id, member_id, created_at);

alter table public.round_notes enable row level security;
drop policy if exists round_notes_read on public.round_notes;
create policy round_notes_read on public.round_notes for select using (member_id = auth.uid());
grant select on public.round_notes to authenticated;
revoke all on public.round_notes from anon;
revoke insert, update, delete on public.round_notes from authenticated;
grant select, insert on public.round_notes to service_role; -- the assistant function saves the notes

-- The assistant's run log has its own kind of run for notes (separate limits).
alter table public.ai_runs drop constraint if exists ai_runs_kind_check;
alter table public.ai_runs add constraint ai_runs_kind_check check (kind is null or kind in ('idea', 'brainstorm', 'scan', 'notes'));
