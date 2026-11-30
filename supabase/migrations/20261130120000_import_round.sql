-- Import a round: a member adds one of their own past rounds (typed in, or read from a photo of the scorecard and then
-- checked). It goes in public.past_rounds with source 'manual' or 'scan', next to the GHIN history. Re-runnable.
--
-- The member sends the round; the database works out what can be worked out (holes played, the gross from the hole scores,
-- the differential from the rating and slope) so a typed total can never disagree with the holes. The index going in is
-- the member's current one. A member can remove a round they imported (a typo, a duplicate); GHIN rounds cannot be removed.

-- A jsonb array of numbers (or nulls) as smallint[]; anything that is not a whole number becomes null.
create or replace function public.jsonb_smallints(p jsonb) returns smallint[]
language sql immutable as $$
  select case when p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then null else
    (select array_agg(case when jsonb_typeof(x) = 'number' and (x::text)::numeric = trunc((x::text)::numeric)
                            and abs((x::text)::numeric) < 1000 then (x::text)::smallint end order by i)
       from jsonb_array_elements(p) with ordinality t(x, i)) end;
$$;
create or replace function public.jsonb_bools(p jsonb) returns boolean[]
language sql immutable as $$
  select case when p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then null else
    (select array_agg(case when jsonb_typeof(x) = 'boolean' then x::text::boolean end order by i)
       from jsonb_array_elements(p) with ordinality t(x, i)) end;
$$;

create or replace function public.add_past_round(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_source text := coalesce(p->>'source', 'manual');
  v_side text := p->>'side';
  v_holes int;
  v_date date;
  v_course text := btrim(coalesce(p->>'course_name', ''));
  v_tee text := nullif(btrim(coalesce(p->>'tee_name', '')), '');
  v_rating numeric := nullif(p->>'course_rating', '')::numeric;
  v_slope int := nullif(p->>'slope', '')::int;
  v_pars smallint[] := public.jsonb_smallints(p->'pars');
  v_si smallint[] := public.jsonb_smallints(p->'stroke_index');
  v_scores smallint[] := public.jsonb_smallints(p->'scores');
  v_putts smallint[] := public.jsonb_smallints(p->'putts');
  v_fw boolean[] := public.jsonb_bools(p->'fairways');
  v_gir boolean[] := public.jsonb_bools(p->'greens');
  v_played int;
  v_gross int;
  v_diff numeric;
  v_id uuid;
begin
  if not public.is_member() then raise exception 'Only members can do this.'; end if;
  if (select merged_into from public.members where id = v_uid) is not null then raise exception 'This account was merged into another one.'; end if;
  if v_source not in ('manual', 'scan') then raise exception 'A round is typed in or scanned.'; end if;
  if v_side not in ('front', 'back', 'all') then raise exception 'Choose 18 holes, the front 9 or the back 9.'; end if;
  v_holes := case when v_side = 'all' then 18 else 9 end;
  begin v_date := (p->>'played_on')::date; exception when others then raise exception 'Give the date it was played.'; end;
  if v_date is null then raise exception 'Give the date it was played.'; end if;
  if v_date > current_date + 1 then raise exception 'The date cannot be in the future.'; end if;
  if v_date < date '1990-01-01' then raise exception 'That date is too far back.'; end if;
  if char_length(v_course) < 2 or char_length(v_course) > 80 then raise exception 'Give the course name.'; end if;
  if (select count(*) from public.past_rounds where member_id = v_uid and source in ('manual', 'scan') and created_at > now() - interval '1 day') >= 40 then
    raise exception 'That is a lot of rounds for one day. Try again tomorrow.';
  end if;
  if v_rating is not null and (v_rating < 25 or v_rating > 85) then raise exception 'The course rating looks wrong.'; end if;
  if v_slope is not null and (v_slope < 55 or v_slope > 155) then raise exception 'The slope is between 55 and 155.'; end if;
  if exists (select 1 from unnest(v_pars) x where x is not null and (x < 3 or x > 6)) then raise exception 'Each par is 3 to 6.'; end if;
  if exists (select 1 from unnest(v_si) x where x is not null and (x < 1 or x > 18)) then raise exception 'Stroke indexes are 1 to 18.'; end if;
  if exists (select 1 from unnest(v_scores) x where x is not null and (x < 1 or x > 20)) then raise exception 'Each score is 1 to 20.'; end if;
  if exists (select 1 from unnest(v_putts) x where x is not null and (x < 0 or x > 10)) then raise exception 'Putts are 0 to 10.'; end if;

  if v_scores is not null then
    if cardinality(v_scores) <> v_holes then raise exception 'Give one score box per hole.'; end if;
    select count(x), sum(x) into v_played, v_gross from unnest(v_scores) x;
    if v_played = 0 then raise exception 'Give at least one hole score, or just the total.'; end if;
  else
    v_played := v_holes;
    v_gross := nullif(p->>'gross', '')::int;
    if v_gross is null or v_gross < 9 or v_gross > 250 then raise exception 'Give the total score.'; end if;
    v_pars := null; v_si := null; v_putts := null; v_fw := null; v_gir := null; -- no holes, no hole details
  end if;
  if v_rating is not null and v_slope is not null and v_played = v_holes then
    v_diff := round((113.0 / v_slope) * (v_gross - v_rating), 1);
    if v_diff < -30 or v_diff > 80 then v_diff := null; end if;
  end if;

  insert into public.past_rounds (member_id, played_on, course_name, tee_name, side, holes, holes_played, gross, course_rating, slope,
    differential, index_before, pars, stroke_index, scores, putts, fairways, greens, source, source_ref)
  values (v_uid, v_date, v_course, v_tee, v_side, v_holes, v_played, v_gross, round(v_rating, 1), v_slope,
    v_diff, (select handicap_index from public.members where id = v_uid), v_pars, v_si, v_scores, v_putts, v_fw, v_gir, v_source, null)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.add_past_round(jsonb) from public, anon;
grant execute on function public.add_past_round(jsonb) to authenticated;

-- Remove a round you imported yourself (typed or scanned). GHIN rounds and other members' rounds are never removed here.
create or replace function public.remove_past_round(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'Only members can do this.'; end if;
  if not exists (select 1 from public.past_rounds where id = p_id and member_id = auth.uid() and source in ('manual', 'scan')) then
    raise exception 'Only a round you imported yourself can be removed.';
  end if;
  delete from public.past_rounds where id = p_id and member_id = auth.uid() and source in ('manual', 'scan');
end $$;
revoke all on function public.remove_past_round(uuid) from public, anon;
grant execute on function public.remove_past_round(uuid) to authenticated;
