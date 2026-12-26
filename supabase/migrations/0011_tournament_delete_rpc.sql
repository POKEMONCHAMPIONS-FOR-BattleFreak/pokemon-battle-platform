-- Secure organizer deletion for tournaments in every lifecycle state.
begin;

create or replace function public.delete_tournament_cascade(p_tournament_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments%rowtype;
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

  -- Remove dependent records explicitly, then remove the tournament.
  delete from public.tournament_audit_logs where tournament_id = p_tournament_id;
  delete from public.tournament_entries where tournament_id = p_tournament_id;
  delete from public.duo_teams where tournament_id = p_tournament_id;
  delete from public.tournament_stages where tournament_id = p_tournament_id;
  delete from public.tournaments where id = p_tournament_id;

  return jsonb_build_object('deleted', true, 'tournament_id', p_tournament_id);
end;
$$;

revoke all on function public.delete_tournament_cascade(uuid) from public, anon;
grant execute on function public.delete_tournament_cascade(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
