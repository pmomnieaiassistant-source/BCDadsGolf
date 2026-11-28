-- BC Dads Golf: tidy the Build board after the golf build (v0.6.0).
-- Re-runnable. Deletes nothing: hidden ideas keep their discussions and can be brought back (set archived_at back to null).
--
-- 1. Ideas can be hidden from the board (ideas.archived_at). Members cannot hide or un-hide ideas; only a migration
--    (that is, Paul's approval) can.
-- 2. The four ideas this build covers are marked Ready to build (by their author, so the assistant leaves them alone),
--    so Claude can move them to Building and then Built through the agent door, which adds their Features entries.
-- 3. The four ideas it does not cover are hidden.

alter table public.ideas add column if not exists archived_at timestamptz;

-- Same guard as before, plus: members cannot set or clear archived_at.
create or replace function public.ideas_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_toggle boolean := coalesce(current_setting('app.ready_toggle', true), '') = '1';
  v_spin   boolean := coalesce(current_setting('app.spin', true), '') = '1';
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.status := 'open';
      new.summary := null;
      new.open_questions := '[]'::jsonb;
      new.answered_qa := '[]'::jsonb;
      new.archived_at := null;
      new.spec := null;
      new.built_version := null;
      new.built_at := null;
      new.ai_updated_at := null;
      new.ready_by := null;
      if not v_spin then new.source_idea_id := null; new.source_comment_id := null; end if;
    else
      if not (v_toggle and old.status in ('open', 'ready') and new.status in ('open', 'ready')) then
        new.status := old.status;
        new.ready_by := old.ready_by;
      end if;
      new.summary := old.summary;
      new.open_questions := old.open_questions;
      new.answered_qa := old.answered_qa;
      new.archived_at := old.archived_at;
      new.spec := old.spec;
      new.built_version := old.built_version;
      new.built_at := old.built_at;
      new.ai_updated_at := old.ai_updated_at;
      new.author_id := old.author_id;
      new.source_idea_id := old.source_idea_id;
      new.source_comment_id := old.source_comment_id;
    end if;
  end if;
  return new;
end $$;

-- Covered by the build: In game play, Real time tracking, Wolf game, Ledger system for bet tracking.
update public.ideas set status = 'ready', ready_by = author_id
 where id in ('c9e38317-ee5b-47b9-8e62-234086c46726', 'e5830a3b-9db6-48b9-b1f1-974a4a90477b',
              '5736113c-82a1-4c22-917a-9c76de526838', '208af393-d53b-4d46-9653-eecc6d99e756')
   and status = 'open';

-- Not covered (hidden, kept): GHIN Connection, Challenge mode, Splitwise clone, Hole-by-hole Notes.
update public.ideas set archived_at = now()
 where id in ('772a13c1-4a26-40b1-975e-20411b7d2ab4', '48d04750-4b08-43ce-a68c-a175583a279d',
              '8ca39aab-ad20-4e4e-91c9-e6204d87c608', '2a5d0040-fe07-4116-afb9-f727ed5825f2')
   and archived_at is null;
