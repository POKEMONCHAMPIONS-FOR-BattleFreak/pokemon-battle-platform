-- 0029: Per-tournament team visibility and in-event team updates.
begin;

alter table public.tournaments
  add column if not exists allow_team_changes_during_event boolean not null default false,
  add column if not exists team_visibility_open boolean not null default true;

create or replace function public.update_tournament_entry_team(
  p_tournament_id uuid,
  p_team_version_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $update_team$
declare
  v_actor uuid := auth.uid();
  v_tournament public.tournaments%rowtype;
  v_version public.team_versions%rowtype;
  v_entry public.tournament_entries%rowtype;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;

  select * into v_tournament
  from public.tournaments
  where id = p_tournament_id
  for update;

  if v_tournament.id is null then raise exception 'Tournament not found'; end if;
  if v_tournament.status <> 'ongoing' then
    raise exception 'Team updates are only available while the tournament is ongoing';
  end if;
  if not v_tournament.allow_team_changes_during_event then
    raise exception 'The organizer has disabled team updates during this tournament';
  end if;

  select * into v_entry
  from public.tournament_entries
  where tournament_id = p_tournament_id and user_id = v_actor
  for update;

  if v_entry.id is null then raise exception 'Tournament entry not found'; end if;
  if v_entry.participation_status <> 'active' then
    raise exception 'Only active participants may update their team';
  end if;

  select tv.* into v_version
  from public.team_versions tv
  join public.teams tm on tm.id = tv.team_id
  where tv.id = p_team_version_id and tm.owner_id = v_actor
  for share of tv;

  if v_version.id is null then
    raise exception 'Team version not found or not owned by this player';
  end if;
  if jsonb_typeof(v_version.team_data->'pokemon') <> 'array'
     or jsonb_array_length(v_version.team_data->'pokemon') <> 6 then
    raise exception 'Team update requires exactly six Pokemon';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_version.team_data->'pokemon') p
    where coalesce(trim(p->>'species'),'') = ''
  ) then raise exception 'All six Pokemon slots must be filled'; end if;

  update public.tournament_entries
  set team_version_id = p_team_version_id,
      submitted_team_snapshot = v_version.team_data
  where id = v_entry.id;

  -- Refresh snapshots for this participant's matches that have not completed yet.
  update public.match_team_snapshots mts
  set team_data = v_version.team_data
  from public.match_participants mp
  join public.matches m on m.id = mp.match_id
  where mp.match_id = mts.match_id
    and mp.entry_id = v_entry.id
    and mts.entry_id = v_entry.id
    and m.status <> 'completed';

  insert into public.tournament_audit_logs(
    tournament_id, actor_id, action, target_type, target_id, before_data, after_data
  ) values (
    p_tournament_id, v_actor, 'update_entry_team', 'tournament_entry', v_entry.id,
    jsonb_build_object('team_version_id',v_entry.team_version_id),
    jsonb_build_object('team_version_id',p_team_version_id)
  );

  return v_entry.id;
end;
$update_team$;

revoke all on function public.update_tournament_entry_team(uuid,uuid) from public, anon;
grant execute on function public.update_tournament_entry_team(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
