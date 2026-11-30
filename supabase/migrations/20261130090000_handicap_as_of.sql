-- A handicap index now carries the date it applies from ("as of"), and every update is kept in a history.
-- The Clubhouse shows the number under the member's name; tapping it opens a small window to update it with that date.
-- Re-runnable. Members still change only their own index; nobody writes the history directly.

alter table public.members add column if not exists handicap_as_of date;

create table if not exists public.handicap_history (
  id bigserial primary key,
  member_id uuid not null references public.members(id) on delete cascade,
  handicap_index numeric(4,1) check (handicap_index between -10 and 54),
  as_of date not null,
  set_at timestamptz not null default now()
);
create index if not exists handicap_history_member on public.handicap_history (member_id, as_of desc);
alter table public.handicap_history enable row level security;
drop policy if exists handicap_history_read on public.handicap_history;
create policy handicap_history_read on public.handicap_history for select using (public.is_member());
grant select on public.handicap_history to authenticated;
revoke all on public.handicap_history from anon;

-- The new way to set it: the index (null clears it) and the date it applies from (today when left out).
create or replace function public.set_my_handicap(p_index numeric, p_as_of date) returns void
language plpgsql security definer set search_path = public as $$
declare v_as_of date := coalesce(p_as_of, current_date);
begin
  if not public.is_member() then raise exception 'Only members can do this.'; end if;
  if p_index is not null and (p_index < -10 or p_index > 54) then raise exception 'A handicap index is between +10 and 54.'; end if;
  if v_as_of > current_date + 1 then raise exception 'The date cannot be in the future.'; end if;
  if v_as_of < date '1990-01-01' then raise exception 'That date is too far back.'; end if;
  update public.members set handicap_index = round(p_index, 1), handicap_as_of = case when p_index is null then null else v_as_of end
   where id = auth.uid();
  insert into public.handicap_history (member_id, handicap_index, as_of) values (auth.uid(), round(p_index, 1), v_as_of);
end $$;
revoke all on function public.set_my_handicap(numeric, date) from public, anon;
grant execute on function public.set_my_handicap(numeric, date) to authenticated;

-- The older one-number version still works (as of today), so phones on an older app keep working.
create or replace function public.set_my_handicap(p_index numeric) returns void
language sql security definer set search_path = public as $$ select public.set_my_handicap(p_index, null::date) $$;
