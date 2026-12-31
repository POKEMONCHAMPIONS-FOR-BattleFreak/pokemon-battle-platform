-- Lightweight single-elimination bracket: store only the winner on a bracket slot.
begin;

alter table public.round_pairings
  add column if not exists winner_entry_id uuid references public.tournament_entries(id);

create or replace function public.set_elimination_bracket_winner(
  p_stage_id uuid,
  p_round_number smallint,
  p_pairing_order integer,
  p_entry_a uuid,
  p_entry_b uuid,
  p_winner_entry_id uuid
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_round_id uuid;
  v_pairing_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_pairing_order < 1 or p_round_number < 1 then raise exception 'Invalid bracket position'; end if;
  if p_entry_a is null or p_entry_b is null or p_entry_a = p_entry_b then raise exception 'Both bracket slots must contain different entries'; end if;
  if p_winner_entry_id not in (p_entry_a,p_entry_b) then raise exception 'Winner must be one of the two entries'; end if;

  select t.id,t.organizer_id into v_tournament_id,v_organizer_id
  from public.tournament_stages s
  join public.tournaments t on t.id=s.tournament_id
  where s.id=p_stage_id and s.stage_type::text='single_elimination';
  if v_tournament_id is null then raise exception 'Single-elimination stage not found'; end if;
  if v_organizer_id <> auth.uid() and not public.has_role('admin') and not public.has_role('judge') then
    raise exception 'Only organizer, judge, or admin may set bracket winners';
  end if;

  if not exists(select 1 from public.tournament_entries where id=p_entry_a and tournament_id=v_tournament_id)
     or not exists(select 1 from public.tournament_entries where id=p_entry_b and tournament_id=v_tournament_id) then
    raise exception 'Entry does not belong to this tournament';
  end if;

  select id into v_round_id from public.tournament_rounds
  where stage_id=p_stage_id and round_number=p_round_number;
  if v_round_id is null then
    insert into public.tournament_rounds(stage_id,round_number,status)
    values(p_stage_id,p_round_number,'pairings_published')
    returning id into v_round_id;
  end if;

  select id into v_pairing_id from public.round_pairings
  where round_id=v_round_id and pairing_order=p_pairing_order;
  if v_pairing_id is null then
    insert into public.round_pairings(round_id,match_id,entry_a,entry_b,pairing_status,pairing_order,pairing_source,winner_entry_id)
    values(v_round_id,null,p_entry_a,p_entry_b,'paired',p_pairing_order,'system',p_winner_entry_id)
    returning id into v_pairing_id;
  else
    update public.round_pairings
    set entry_a=p_entry_a,entry_b=p_entry_b,winner_entry_id=p_winner_entry_id
    where id=v_pairing_id;
  end if;

  update public.tournament_rounds set status='pairings_published'
  where id=v_round_id and status='pending';
  update public.tournament_stages set status='ongoing' where id=p_stage_id and status='pending';
  update public.tournaments set status='ongoing',updated_at=now()
  where id=v_tournament_id and status in ('registration','check_in');

  return v_pairing_id;
end;
$$;

grant execute on function public.set_elimination_bracket_winner(uuid,smallint,integer,uuid,uuid,uuid) to authenticated;
create or replace function public.publish_elimination_bracket_pairings(
  p_round_id uuid,
  p_pairings jsonb
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_stage_type text;
  v_item jsonb;
  v_count integer := 0;
  v_order integer := 0;
  v_a uuid;
  v_b uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select t.id,t.organizer_id,s.stage_type::text into v_tournament_id,v_organizer_id,v_stage_type
  from public.tournament_rounds r
  join public.tournament_stages s on s.id=r.stage_id
  join public.tournaments t on t.id=s.tournament_id
  where r.id=p_round_id;
  if v_tournament_id is null or v_stage_type <> 'single_elimination' then raise exception 'Single-elimination round not found'; end if;
  if v_organizer_id <> auth.uid() and not public.has_role('admin') and not public.has_role('judge') then raise exception 'Only organizer, judge, or admin may publish bracket'; end if;
  for v_item in select value from jsonb_array_elements(p_pairings)
  loop
    v_order := v_order + 1;
    v_a := nullif(v_item->>'entry_a','')::uuid;
    v_b := nullif(v_item->>'entry_b','')::uuid;
    if v_a is null and v_b is null then continue; end if;
    if v_a is not null and not exists(select 1 from public.tournament_entries where id=v_a and tournament_id=v_tournament_id) then raise exception 'Invalid bracket entry'; end if;
    if v_b is not null and not exists(select 1 from public.tournament_entries where id=v_b and tournament_id=v_tournament_id) then raise exception 'Invalid bracket entry'; end if;
    insert into public.round_pairings(round_id,match_id,entry_a,entry_b,pairing_status,pairing_order,pairing_source,winner_entry_id)
    values(p_round_id,null,v_a,v_b,case when v_a is null or v_b is null then 'bye' else 'paired' end,v_order,'system',case when v_a is null then v_b when v_b is null then v_a else null end)
    on conflict do nothing;
    v_count := v_count + 1;
  end loop;
  update public.tournament_rounds set status='pairings_published' where id=p_round_id;
  return v_count;
end;
$$;
grant execute on function public.publish_elimination_bracket_pairings(uuid,jsonb) to authenticated;
commit;
