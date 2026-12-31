-- Organizer winner selection does not require a reason; audit note remains optional.
begin;

create or replace function public.organizer_set_match_winner(
  p_match_id uuid,
  p_winner_entry_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $organizer_winner$
declare
  v_match public.matches%rowtype;
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_stage_id uuid;
  v_stage_type text;
  v_round_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select m.* into v_match
  from public.matches m
  where m.id=p_match_id
  for update;
  if v_match.id is null then raise exception 'Match not found'; end if;

  select t.id,t.organizer_id,s.id,s.stage_type::text,r.id
    into v_tournament_id,v_organizer_id,v_stage_id,v_stage_type,v_round_id
  from public.tournament_rounds r
  join public.tournament_stages s on s.id=r.stage_id
  join public.tournaments t on t.id=s.tournament_id
  where r.id=v_match.round_id;

  if v_tournament_id is null then raise exception 'Tournament not found'; end if;
  if v_organizer_id<>auth.uid() and not public.has_role('judge') and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may decide the winner';
  end if;
  if v_stage_type<>'single_elimination' then
    raise exception 'Organizer click-to-advance is only enabled for single-elimination matches';
  end if;
  if not exists (
    select 1 from public.match_participants mp
    where mp.match_id=p_match_id and mp.entry_id=p_winner_entry_id
  ) then raise exception 'Winner must be one of the assigned match participants'; end if;
  if v_match.status='completed' then raise exception 'This match already has a confirmed result'; end if;

  insert into public.match_results(
    match_id,winner_entry_id,result_type,score_entry_a,score_entry_b,
    reported_by,confirmed_by,confirmed_at,judge_note
  ) values (
    p_match_id,p_winner_entry_id,'normal',null,null,
    auth.uid(),auth.uid(),now(),nullif(trim(p_reason),'')
  )
  on conflict(match_id) do update set
    winner_entry_id=excluded.winner_entry_id,
    result_type=excluded.result_type,
    score_entry_a=excluded.score_entry_a,
    score_entry_b=excluded.score_entry_b,
    reported_by=excluded.reported_by,
    confirmed_by=excluded.confirmed_by,
    confirmed_at=excluded.confirmed_at,
    judge_note=excluded.judge_note;

  update public.match_reports
  set status='rejected'
  where match_id=p_match_id and status='pending';

  update public.matches set status='completed',updated_at=now()
  where id=p_match_id;

  perform public.recalculate_tournament_standings(v_tournament_id,v_stage_id);

  if not exists (
    select 1 from public.matches where round_id=v_round_id and status<>'completed'
  ) then
    update public.tournament_rounds set status='completed',completed_at=now()
    where id=v_round_id;
    insert into public.standings_history(
      round_id,entry_id,match_points,wins,losses,draws,byes,rank,tiebreakers
    )
    select v_round_id,ts.entry_id,ts.match_points,ts.wins,ts.losses,ts.draws,
           ts.byes,ts.rank,jsonb_build_object('omw_percent',ts.omw_percent)
    from public.tournament_standings ts
    where ts.stage_id=v_stage_id
    on conflict(round_id,entry_id) do update set
      match_points=excluded.match_points,wins=excluded.wins,losses=excluded.losses,
      draws=excluded.draws,byes=excluded.byes,rank=excluded.rank,
      tiebreakers=excluded.tiebreakers,captured_at=now();
    if (select count(*) from public.round_pairings where round_id=v_round_id)=1 then
      update public.tournament_stages set status='completed' where id=v_stage_id;
      update public.tournaments set status='completed',updated_at=now()
      where id=v_tournament_id;
    end if;
  end if;

  insert into public.tournament_audit_logs(
    tournament_id,actor_id,action,target_type,target_id,reason,
    after_data
  ) values (
    v_tournament_id,auth.uid(),'organizer_set_match_winner','match',p_match_id,
    nullif(trim(p_reason),''),jsonb_build_object('winner_entry_id',p_winner_entry_id)
  );

  return jsonb_build_object('match_id',p_match_id,'winner_entry_id',p_winner_entry_id);
end;
$organizer_winner$;

revoke all on function public.organizer_set_match_winner(uuid,uuid,text) from public,anon;
grant execute on function public.organizer_set_match_winner(uuid,uuid,text) to authenticated;

notify pgrst, 'reload schema';
commit;
