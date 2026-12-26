-- Fix tournament deletion order: remove match and pairing dependents before entries.
begin;

create or replace function public.delete_tournament_cascade(p_tournament_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments%rowtype;
  v_round_ids uuid[];
  v_match_ids uuid[];
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v_tournament
  from public.tournaments
  where id = p_tournament_id
  for update;

  if v_tournament.id is null then
    raise exception 'Tournament not found';
  end if;

  if v_tournament.organizer_id <> auth.uid()
     and not public.has_role('admin') then
    raise exception 'Only the organizer or admin may delete this tournament';
  end if;

  select coalesce(array_agg(r.id), '{}'::uuid[])
    into v_round_ids
  from public.tournament_rounds r
  join public.tournament_stages s on s.id = r.stage_id
  where s.tournament_id = p_tournament_id;

  select coalesce(array_agg(m.id), '{}'::uuid[])
    into v_match_ids
  from public.matches m
  where m.round_id = any(v_round_ids);

  -- Match children first.
  delete from public.match_games
    where match_id = any(v_match_ids);
  delete from public.match_results
    where match_id = any(v_match_ids);
  delete from public.match_reports
    where match_id = any(v_match_ids);
  delete from public.match_team_snapshots
    where match_id = any(v_match_ids);

  -- Both foreign keys from match_participants (match_id and entry_id).
  delete from public.match_participants
    where match_id = any(v_match_ids)
       or entry_id in (
         select e.id from public.tournament_entries e
         where e.tournament_id = p_tournament_id
       );

  -- Pairings reference entries and matches.
  delete from public.round_pairings
    where round_id = any(v_round_ids)
       or match_id = any(v_match_ids)
       or entry_a in (
         select e.id from public.tournament_entries e
         where e.tournament_id = p_tournament_id
       )
       or entry_b in (
         select e.id from public.tournament_entries e
         where e.tournament_id = p_tournament_id
       );

  delete from public.matches where id = any(v_match_ids);

  -- Historical and current standings reference entries/rounds.
  delete from public.standings_history
    where round_id = any(v_round_ids)
       or entry_id in (
         select e.id from public.tournament_entries e
         where e.tournament_id = p_tournament_id
       );
  delete from public.tournament_standings
    where tournament_id = p_tournament_id
       or entry_id in (
         select e.id from public.tournament_entries e
         where e.tournament_id = p_tournament_id
       );

  delete from public.tournament_audit_logs
    where tournament_id = p_tournament_id;

  delete from public.tournament_rounds
    where id = any(v_round_ids);

  delete from public.tournament_entries
    where tournament_id = p_tournament_id;

  delete from public.duo_teams
    where tournament_id = p_tournament_id;

  delete from public.tournament_stages
    where tournament_id = p_tournament_id;

  delete from public.tournaments
    where id = p_tournament_id;

  return jsonb_build_object(
    'deleted', true,
    'tournament_id', p_tournament_id
  );
end;
$$;

revoke all on function public.delete_tournament_cascade(uuid) from public, anon;
grant execute on function public.delete_tournament_cascade(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
