-- Let both members of a registered duo view their match snapshots.
begin;

drop policy if exists "match snapshots readable by match participants or organizer" on public.match_team_snapshots;
create policy "match snapshots readable by match participants or organizer"
on public.match_team_snapshots for select
using (
  exists (
    select 1
    from public.match_participants mp
    join public.tournament_entries e on e.id = mp.entry_id
    where mp.match_id = match_team_snapshots.match_id
      and (
        e.user_id = auth.uid()
        or coalesce(e.submitted_team_snapshot->'members','[]'::jsonb)
             @> jsonb_build_array(auth.uid()::text)
      )
  )
  or exists (
    select 1
    from public.matches m
    join public.tournament_rounds r on r.id = m.round_id
    join public.tournament_stages s on s.id = r.stage_id
    join public.tournaments t on t.id = s.tournament_id
    where m.id = match_team_snapshots.match_id
      and t.organizer_id = auth.uid()
  )
  or public.has_role('admin')
);

drop policy if exists "duo partners can read their tournament entry" on public.tournament_entries;
create policy "duo partners can read their tournament entry"
on public.tournament_entries for select to authenticated
using (
  coalesce(submitted_team_snapshot->'members','[]'::jsonb)
    @> jsonb_build_array(auth.uid()::text)
);

notify pgrst, 'reload schema';
commit;
