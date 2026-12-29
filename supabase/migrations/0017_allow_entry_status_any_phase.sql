-- 0017: Allow organizer withdrawal/disqualification at any tournament phase.
-- Keeps existing match records intact; this operation changes entry eligibility/status only.
begin;

create or replace function public.set_tournament_entry_status(
  p_entry_id uuid,
  p_new_status public.participation_status,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $entry_status$
declare
  v_entry public.tournament_entries%rowtype;
  v_tournament public.tournaments%rowtype;
  v_stage_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_new_status not in ('withdrawn','disqualified') then
    raise exception 'Only withdrawn or disqualified status is allowed';
  end if;
  if coalesce(trim(p_reason),'')='' then raise exception 'A reason is required'; end if;

  select * into v_entry
  from public.tournament_entries
  where id=p_entry_id
  for update;

  if v_entry.id is null then raise exception 'Tournament entry not found'; end if;

  select * into v_tournament
  from public.tournaments
  where id=v_entry.tournament_id;

  if auth.uid()<>v_tournament.organizer_id
     and not public.has_role('judge') and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may change entry status';
  end if;

  if v_entry.participation_status<>'active' then
    raise exception 'Entry is no longer active';
  end if;

  -- Deliberately no match-status guard: organizers may withdraw/disqualify
  -- an active entry before, during, or after tournament play has begun.
  update public.tournament_entries
  set participation_status=p_new_status,
      status_reason=trim(p_reason),
      withdrawn_at=case when p_new_status='withdrawn' then now() else withdrawn_at end,
      disqualified_at=case when p_new_status='disqualified' then now() else disqualified_at end
  where id=p_entry_id;

  for v_stage_id in
    select id from public.tournament_stages
    where tournament_id=v_entry.tournament_id
  loop
    perform public.recalculate_tournament_standings(v_entry.tournament_id,v_stage_id);
  end loop;

  insert into public.tournament_audit_logs(
    tournament_id,actor_id,action,target_type,target_id,reason,before_data,after_data
  ) values (
    v_entry.tournament_id,auth.uid(),
    case when p_new_status='withdrawn' then 'withdraw_entry' else 'disqualify_entry' end,
    'tournament_entry',p_entry_id,trim(p_reason),
    jsonb_build_object('status',v_entry.participation_status),
    jsonb_build_object('status',p_new_status)
  );

  return jsonb_build_object('entry_id',p_entry_id,'status',p_new_status);
end;
$entry_status$;

revoke all on function public.set_tournament_entry_status(uuid,public.participation_status,text) from public,anon;
grant execute on function public.set_tournament_entry_status(uuid,public.participation_status,text) to authenticated;

notify pgrst, 'reload schema';
commit;
