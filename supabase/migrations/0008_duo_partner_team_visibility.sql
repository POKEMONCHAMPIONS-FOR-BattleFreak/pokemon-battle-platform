-- 0008: allow duo members to inspect only the two submitted team versions in their own duo.
begin;

alter table public.team_versions enable row level security;

drop policy if exists "duo members can read submitted partner team versions" on public.team_versions;
create policy "duo members can read submitted partner team versions"
on public.team_versions
for select
to authenticated
using (
  exists (
    select 1
    from public.duo_teams d
    where (d.captain_id = auth.uid() or d.partner_id = auth.uid())
      and (team_versions.id = d.captain_team_version_id
        or team_versions.id = d.partner_team_version_id)
      and d.status in ('active','submitted')
  )
);

commit;
