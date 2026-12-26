-- 0009: securely return both submitted team versions to members of the same duo.
begin;

create or replace function public.get_duo_team_submissions(p_duo_team_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  v public.duo_teams%rowtype;
  a jsonb;
  b jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select * into v
  from public.duo_teams
  where id = p_duo_team_id
    and (captain_id = auth.uid() or partner_id = auth.uid());

  if v.id is null then
    raise exception 'Duo team not found or access denied';
  end if;

  if v.captain_team_version_id is not null then
    select jsonb_build_object('id',tv.id,'version',tv.version,'team_data',tv.team_data)
      into a
    from public.team_versions tv
    where tv.id = v.captain_team_version_id;
  end if;

  if v.partner_team_version_id is not null then
    select jsonb_build_object('id',tv.id,'version',tv.version,'team_data',tv.team_data)
      into b
    from public.team_versions tv
    where tv.id = v.partner_team_version_id;
  end if;

  return jsonb_build_object('captain_team',a,'partner_team',b);
end;
$$;

revoke all on function public.get_duo_team_submissions(uuid) from public, anon;
grant execute on function public.get_duo_team_submissions(uuid) to authenticated;

commit;
