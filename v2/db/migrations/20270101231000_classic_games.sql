-- Stage classic formats OFF. The owner must approve enabling and deploying the matching edge/client code.
insert into press.game_formats (id, enabled, live_decisions) values
 ('nines',false,false),('quota',false,false),('lowhigh',false,false),('lowtotal',false,false),('team_nassau',false,false);

-- Enforce new game player counts and full-round scope on the server, without changing historical formats.
create function press.check_classic_game() returns trigger
language plpgsql security definer set search_path=press,pg_temp as $$
begin
  if new.format_id not in ('nines','quota','lowhigh','lowtotal','team_nassau') then return new; end if;
  if new.format_id='nines' and cardinality(new.player_ids)<>3 then raise exception 'Nines needs exactly 3 players.'; end if;
  if new.format_id in ('lowhigh','lowtotal','team_nassau') and cardinality(new.player_ids)<>4 then raise exception 'This team game needs exactly 4 players.'; end if;
  if new.format_id in ('quota','team_nassau') and cardinality(new.hole_ids)<>18 then raise exception 'This game needs all 18 holes.'; end if;
  if new.format_id='quota' and cardinality(new.player_ids) not between 2 and 8 then raise exception 'Quota needs 2 to 8 players.'; end if;
  if cardinality(new.hole_ids)=0 or (select count(distinct h) from unnest(new.hole_ids) h)<>cardinality(new.hole_ids) then raise exception 'Game holes must be distinct.'; end if;
  return new;
end $$;
revoke all on function press.check_classic_game() from public;
create trigger classic_game_check before insert on press.round_games for each row execute function press.check_classic_game();

create or replace function press.ledger_set_stake(p_round uuid, p_game uuid, p_cents int) returns jsonb
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; g press.round_games;
begin
  m := press.require_ledger();
  select * into r from press.rounds where id = p_round and club_id = m.club_id;
  if r.id is null then raise exception 'No such round.'; end if;
  if r.created_by <> m.id then raise exception 'Only the scorekeeper can set a stake.' using errcode = '42501'; end if;
  if r.status <> 'in_progress' then raise exception 'Stakes are set before the round is finished.'; end if;
  select * into g from press.round_games where round_id = p_round and game_id = p_game;
  if g.game_id is null then raise exception 'No such game.'; end if;
  if g.format_id not in ('match', 'stroke', 'skins', 'nassau', 'stableford', 'wolf', 'vegas', 'snake', 'fourball', 'sixes', 'nines', 'quota', 'lowhigh', 'lowtotal', 'team_nassau') then raise exception 'This game cannot carry a stake.'; end if;
  if exists (select 1 from press.round_players p where p.round_id = p_round and p.pid = any(g.player_ids) and (p.kind <> 'member' or p.member_id is null)) then
    raise exception 'A stake needs every golfer in the game to be a member.';
  end if;
  if p_cents is null then delete from press.ledger_stakes where round_id = p_round and game_id = p_game;
  elsif p_cents not between 1 and 1000000 then raise exception 'Enter a stake above zero, up to $10,000.';
  else insert into press.ledger_stakes (round_id, game_id, cents, set_by) values (p_round, p_game, p_cents, m.id)
       on conflict (round_id, game_id) do update set cents = excluded.cents, set_by = excluded.set_by, set_at = now();
  end if;
  return press.ledger_stakes(p_round);
end $$;

