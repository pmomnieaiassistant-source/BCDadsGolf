-- Accounts: an admin-only list of every member account, and merging a duplicate account into the admin's own.
-- Why: the app has no passwords, so each phone or browser that joined got its own account; people (Paul first) ended up
-- with several. Re-runnable. Deletes nothing: a merged account stays, marked merged_into, and owns nothing any more.
--
-- The merge moves what the old account owns (ideas, comments, likes, votes, photos, polls, invites, courses it added,
-- rounds it started, ledger entries, past rounds, handicap history). It refuses an account that has played rounds in the
-- app: scores are never rewritten here. Rows that would clash (the same like twice, the same imported round twice) stay
-- where they are and are counted as skipped.

alter table public.members add column if not exists merged_into uuid references public.members(id);

create or replace function public.admin_accounts()
returns table (id uuid, name text, is_admin boolean, joined_at timestamptz, last_seen timestamptz, has_email boolean,
               merged_into uuid, app_rounds int, past_rounds int, posts int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'Only the admin can see the accounts.'; end if;
  return query
    select m.id, m.name, m.is_admin, m.created_at, u.last_sign_in_at, coalesce(u.email, '') <> '', m.merged_into,
      (select count(*)::int from public.round_players rp where rp.member_id = m.id),
      (select count(*)::int from public.past_rounds pr where pr.member_id = m.id),
      ((select count(*) from public.ideas i where i.author_id = m.id) + (select count(*) from public.comments c where c.author_id = m.id))::int
    from public.members m left join auth.users u on u.id = m.id
    order by m.created_at;
end $$;
revoke all on function public.admin_accounts() from public, anon;
grant execute on function public.admin_accounts() to authenticated;

create or replace function public.admin_merge_accounts(p_from uuid, p_into uuid) returns json
language plpgsql security definer set search_path = public as $$
declare
  r record; rr record; moved int := 0; skipped int := 0;
begin
  if not public.is_admin() then raise exception 'Only the admin can merge accounts.'; end if;
  if p_from is null or p_into is null or p_from = p_into then raise exception 'Choose two different accounts.'; end if;
  if not exists (select 1 from public.members where id = p_from) or not exists (select 1 from public.members where id = p_into) then
    raise exception 'That account was not found.'; end if;
  if (select merged_into from public.members where id = p_from) is not null then raise exception 'That account was already merged.'; end if;
  if (select merged_into from public.members where id = p_into) is not null then raise exception 'The account to keep was itself merged.'; end if;
  if exists (select 1 from public.round_players where member_id = p_from)
     or exists (select 1 from public.wolf_holes where wolf = p_from or partner = p_from)
     or exists (select 1 from public.round_games where p_from = any(players)) then
    raise exception 'That account has played rounds in the app, so it is not merged here (scores are never rewritten). Ask Claude to move them by hand.';
  end if;
  if exists (select 1 from public.ledger_entries where (from_member = p_from and to_member = p_into) or (from_member = p_into and to_member = p_from)) then
    raise exception 'Those two accounts have ledger entries with each other, so they are not merged automatically.';
  end if;

  for r in select * from (values
      ('ideas', 'author_id'), ('ideas', 'ready_by'), ('comments', 'author_id'), ('attachments', 'uploader_id'),
      ('polls', 'created_by'), ('poll_votes', 'voter_id'), ('idea_likes', 'member_id'), ('comment_likes', 'member_id'),
      ('ai_runs', 'member_id'), ('invites', 'created_by'), ('splash_hidden', 'member_id'), ('courses', 'created_by'),
      ('course_edits', 'member_id'), ('rounds', 'created_by'), ('ledger_entries', 'from_member'), ('ledger_entries', 'to_member'),
      ('ledger_entries', 'created_by'), ('past_rounds', 'member_id'), ('handicap_history', 'member_id')) v(tbl, col)
  loop
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = r.tbl and column_name = r.col) then
      continue;
    end if;
    for rr in execute format('select ctid as t from public.%I where %I = $1', r.tbl, r.col) using p_from loop
      begin
        execute format('update public.%I set %I = $1 where ctid = $2', r.tbl, r.col) using p_into, rr.t;
        moved := moved + 1;
      exception when unique_violation or check_violation then
        skipped := skipped + 1;
      end;
    end loop;
  end loop;

  -- Keep a handicap if the account being kept has none.
  update public.members k set handicap_index = f.handicap_index, handicap_as_of = f.handicap_as_of
    from public.members f where k.id = p_into and f.id = p_from and k.handicap_index is null and f.handicap_index is not null;
  update public.members set merged_into = p_into where id = p_from;
  return json_build_object('moved', moved, 'skipped', skipped);
end $$;
revoke all on function public.admin_merge_accounts(uuid, uuid) from public, anon;
grant execute on function public.admin_merge_accounts(uuid, uuid) to authenticated;
