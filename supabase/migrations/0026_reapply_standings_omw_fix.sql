-- 0026: reapply the corrected standings upsert column reference required by organizer winner decisions.
begin;

create or replace function public.recalculate_tournament_standings(
  p_tournament_id uuid,
  p_stage_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $standings$
declare
  v_win smallint;
  v_draw smallint;
  v_loss smallint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.is_tournament_organizer(p_tournament_id)
     and not public.has_role('judge') and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may recalculate standings';
  end if;

  select win_points, draw_points, loss_points into v_win, v_draw, v_loss
  from public.tournaments where id = p_tournament_id;

  delete from public.tournament_standings ts
  using public.tournament_entries e
  where ts.stage_id = p_stage_id and ts.entry_id = e.id
    and e.tournament_id = p_tournament_id
    and e.participation_status <> 'active';

  with entry_results as (
    select e.id as entry_id,
      count(*) filter (where mr.winner_entry_id = e.id)::integer as wins,
      count(*) filter (where mr.winner_entry_id is not null and mr.winner_entry_id <> e.id)::integer as losses,
      count(*) filter (where mr.match_id is not null and mr.winner_entry_id is null)::integer as draws
    from public.tournament_entries e
    left join public.match_participants mp on mp.entry_id = e.id
    left join public.matches m on m.id = mp.match_id
    left join public.tournament_rounds r on r.id = m.round_id and r.stage_id = p_stage_id
    left join public.match_results mr on mr.match_id = m.id
    where e.tournament_id = p_tournament_id and e.participation_status = 'active'
      and (m.id is null or r.id is not null)
    group by e.id
  ),
  bye_results as (
    select coalesce(rp.entry_a,rp.entry_b) as entry_id, count(*)::integer as byes
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'bye'
    group by coalesce(rp.entry_a,rp.entry_b)
  ),
  base as (
    select er.entry_id, er.wins, er.losses, er.draws, coalesce(br.byes,0) as byes,
      er.wins*v_win + er.draws*v_draw + er.losses*v_loss + coalesce(br.byes,0)*v_win as points,
      (er.wins + er.draws*0.5 + coalesce(br.byes,0))::numeric /
        greatest(er.wins + er.losses + er.draws + coalesce(br.byes,0),1) as mwr
    from entry_results er left join bye_results br on br.entry_id = er.entry_id
  ),
  opponents as (
    select rp.entry_a as entry_id, rp.entry_b as opponent_id
    from public.round_pairings rp join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'paired'
    union all
    select rp.entry_b, rp.entry_a
    from public.round_pairings rp join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'paired'
  ),
  omw as (
    select o.entry_id, avg(greatest(0.25,b.mwr)) as omw
    from opponents o join base b on b.entry_id = o.opponent_id
    group by o.entry_id
  ),
  ranked as (
    select b.*, coalesce(o.omw,0)::numeric(6,5) as omw,
      row_number() over (
        order by b.points desc, coalesce(o.omw,0) desc, b.wins desc, b.losses asc, b.entry_id
      )::integer as rank
    from base b left join omw o on o.entry_id = b.entry_id
  )
  insert into public.tournament_standings (
    tournament_id,stage_id,entry_id,match_points,wins,losses,draws,byes,omw_percent,rank,updated_at
  )
  select p_tournament_id,p_stage_id,entry_id,points,wins,losses,draws,byes,omw,rank,now()
  from ranked
  on conflict (stage_id,entry_id) do update set
    match_points=excluded.match_points,wins=excluded.wins,losses=excluded.losses,
    draws=excluded.draws,byes=excluded.byes,omw_percent=excluded.omw_percent,
    rank=excluded.rank,updated_at=now();
end;
$standings$;

notify pgrst, 'reload schema';
commit;
