-- Live scores: a tiny "this round changed" ping, so the other phones in a round see a score within a second or so
-- instead of waiting for their next check (every few seconds).
-- The ping holds only the round's new version number, never a score or a name. A phone that gets it asks for the round
-- the ordinary way (press.round_state), so everything a golfer must not see (a sealed round, a ghost's unrevealed
-- holes) is still filtered by the server exactly as before.
-- Only people who may see a round may listen to its channel (the same rule as reading the round).
-- Nothing is deleted or changed in existing data. Needs Supabase Realtime (it is part of every Supabase project);
-- where the realtime schema does not exist (the local test database) the ping is quietly skipped.

create or replace function press.ping_round() returns trigger
language plpgsql security definer set search_path = press, pg_temp as $$
begin
  if new.revision is distinct from old.revision and to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    begin
      execute 'select realtime.send($1, $2, $3, true)'
        using jsonb_build_object('revision', new.revision), 'revision', 'press-round:' || new.id::text;
    exception when others then
      null; -- a failed ping must never stop a score being saved; the phones still check every few seconds
    end;
  end if;
  return null;
end $$;
revoke all on function press.ping_round() from public, anon, authenticated;

drop trigger if exists rounds_ping on press.rounds;
create trigger rounds_ping after update of revision on press.rounds for each row execute function press.ping_round();

-- Who may listen: channels named press-round:<id>, only for a round the member may see.
do $$
begin
  if to_regclass('realtime.messages') is not null then
    drop policy if exists press_round_listen on realtime.messages;
    create policy press_round_listen on realtime.messages for select to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and case when (select realtime.topic()) ~ '^press-round:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 then press.can_view_round(substring((select realtime.topic()) from 13)::uuid) else false end
      );
  end if;
end $$;
