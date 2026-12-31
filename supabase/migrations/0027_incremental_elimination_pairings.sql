-- Create one fixed-slot elimination match without locking the round against later additions.
begin;

create or replace function public.publish_elimination_pairing_incrementally(
  p_round_id uuid,
  p_entry_a uuid,
  p_entry_b uuid,
  p_pairing_order integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_round_status text;
  v_stage_type text;
  v_round_number smallint;
  v_best_of smallint;
  v_match_id uuid;
  v_match_number integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_entry_a is null or p_entry_b is null or p_entry_a = p_entry_b then
    raise exception 'A match requires two different entries';
  end if;
  if p_pairing_order < 1 then raise exception 'Pairing order must be positive'; end if;

  select t.id,t.organizer_id,r.status::text,s.stage_type::text,r.round_number,t.best_of
    into v_tournament_id,v_organizer_id,v_round_status,v_stage_type,v_round_number,v_best_of
  from public.tournament_rounds r
  join public.tournament_stages s on s.id=r.stage_id
  join public.tournaments t on t.id=s.tournament_id
  where r.id=p_round_id
  for update of r;

  if v_tournament_id is null then raise exception 'Round not found'; end if;
  if v_stage_type <> 'single_elimination' then raise exception 'Incremental pairings are only for single elimination'; end if;
  if v_organizer_id <> auth.uid() and not public.has_role('admin') and not public.has_role('judge') then
    raise exception 'Only the organizer, judge, or admin may publish pairings';
  end if;
  if v_round_status not in ('pending','pairings_published') then
    raise exception 'Round is not open for incremental pairings';
  end if;

  if not exists (
    select 1 from public.tournament_entries
    where id=p_entry_a and tournament_id=v_tournament_id and participation_status='active'
  ) or not exists (
    select 1 from public.tournament_entries
    where id=p_entry_b and tournament_id=v_tournament_id and participation_status='active'
  ) then raise exception 'Pairing contains a non-active or foreign entry'; end if;

  if exists (
    select 1 from public.round_pairings
    where round_id=p_round_id and pairing_order=p_pairing_order
  ) then
    return (select match_id from public.round_pairings where round_id=p_round_id and pairing_order=p_pairing_order);
  end if;

  if exists (
    select 1 from public.round_pairings
    where round_id=p_round_id and (
      entry_a in (p_entry_a,p_entry_b) or entry_b in (p_entry_a,p_entry_b)
    )
  ) then raise exception 'An entry is already assigned in this round'; end if;

  select coalesce(max(match_number),0)+1 into v_match_number
  from public.matches where round_id=p_round_id;

  insert into public.matches(round_id,match_number,status,best_of)
  values(p_round_id,v_match_number,'pending',v_best_of)
  returning id into v_match_id;

  insert into public.match_participants(match_id,entry_id,side)
  values(v_match_id,p_entry_a,1),(v_match_id,p_entry_b,2);

  insert into public.match_team_snapshots(match_id,entry_id,team_data)
  select v_match_id,e.id,e.submitted_team_snapshot
  from public.tournament_entries e where e.id in (p_entry_a,p_entry_b);

  insert into public.round_pairings(
    round_id,match_id,entry_a,entry_b,pairing_status,pairing_order,pairing_source
  ) values (
    p_round_id,v_match_id,p_entry_a,p_entry_b,'paired',p_pairing_order,'system'
  );

  update public.tournament_rounds
  set status='pairings_published',pairings_published_at=coalesce(pairings_published_at,now())
  where id=p_round_id;

  insert into public.tournament_audit_logs(
    tournament_id,actor_id,action,target_type,target_id,after_data
  ) values (
    v_tournament_id,auth.uid(),'publish_pairing_incrementally','round',p_round_id,
    jsonb_build_object('match_id',v_match_id,'pairing_order',p_pairing_order,'entry_a',p_entry_a,'entry_b',p_entry_b)
  );

  return v_match_id;
end;
$$;

grant execute on function public.publish_elimination_pairing_incrementally(uuid,uuid,uuid,integer) to authenticated;

commit;

-- Unlike the standard round creator, this permits a fixed bracket round to
-- receive matches while other matches in the feeder round are still pending.
begin;
create or replace function public.create_elimination_round_incrementally(
  p_stage_id uuid,
  p_round_number smallint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round_id uuid;
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_stage_type text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_round_number < 2 then raise exception 'Incremental rounds must follow the first round'; end if;
  select t.id,t.organizer_id,s.stage_type::text
    into v_tournament_id,v_organizer_id,v_stage_type
  from public.tournament_stages s
  join public.tournaments t on t.id=s.tournament_id
  where s.id=p_stage_id;
  if v_tournament_id is null then raise exception 'Tournament stage not found'; end if;
  if v_stage_type <> 'single_elimination' then raise exception 'Only single elimination supports incremental rounds'; end if;
  if v_organizer_id <> auth.uid() and not public.has_role('admin') and not public.has_role('judge') then
    raise exception 'Only the organizer, judge, or admin may create a round';
  end if;
  select id into v_round_id from public.tournament_rounds
  where stage_id=p_stage_id and round_number=p_round_number;
  if v_round_id is not null then return v_round_id; end if;
  insert into public.tournament_rounds(stage_id,round_number,status)
  values(p_stage_id,p_round_number,'pending')
  returning id into v_round_id;
  update public.tournament_stages set status='ongoing'
  where id=p_stage_id and status='pending';
  update public.tournaments set status='ongoing',updated_at=now()
  where id=v_tournament_id and status in ('registration','check_in');
  return v_round_id;
end;
$$;
grant execute on function public.create_elimination_round_incrementally(uuid,smallint) to authenticated;
commit;
