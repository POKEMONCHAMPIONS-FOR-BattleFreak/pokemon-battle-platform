-- 0006: preserve the first member's confirmation and authorize either duo member in match reports.
begin;

create or replace function public.save_duo_team_submission(
 p_duo_team_id uuid,p_team_name text,p_team_version_id uuid,p_confirm boolean
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v public.duo_teams%rowtype; v_owner uuid; v_t public.tournaments%rowtype; v_changed boolean;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into v from public.duo_teams where id=p_duo_team_id for update;
 if v.id is null or auth.uid() not in (v.captain_id,v.partner_id) or v.status not in ('active','submitted') then raise exception 'Duo team is not editable'; end if;
 select * into v_t from public.tournaments where id=v.tournament_id;
 if v_t.status<>'registration' or (v_t.registration_closes_at is not null and v_t.registration_closes_at<=now()) then raise exception 'Registration is closed'; end if;
 select t.owner_id into v_owner from public.team_versions tv join public.teams t on t.id=tv.team_id where tv.id=p_team_version_id;
 if v_owner<>auth.uid() then raise exception 'You may only submit your own team'; end if;
 v_changed := trim(coalesce(p_team_name,''))<>v.team_name
   or (auth.uid()=v.captain_id and v.captain_team_version_id is distinct from p_team_version_id)
   or (auth.uid()=v.partner_id and v.partner_team_version_id is distinct from p_team_version_id);
 if auth.uid()=v.captain_id then
   update public.duo_teams set team_name=trim(p_team_name),captain_team_version_id=p_team_version_id,
     captain_confirmed=p_confirm,
     partner_confirmed=case when v_changed then false else partner_confirmed end,
     status='active',updated_at=now() where id=v.id;
 else
   update public.duo_teams set team_name=trim(p_team_name),partner_team_version_id=p_team_version_id,
     partner_confirmed=p_confirm,
     captain_confirmed=case when v_changed then false else captain_confirmed end,
     status='active',updated_at=now() where id=v.id;
 end if;
 select * into v from public.duo_teams where id=p_duo_team_id;
 if v.captain_confirmed and v.partner_confirmed and v.captain_team_version_id is not null and v.partner_team_version_id is not null then
   update public.duo_teams set status='submitted' where id=v.id;
   return jsonb_build_object('ready',true,'duo_team_id',v.id);
 end if;
 return jsonb_build_object('ready',false,'duo_team_id',v.id);
end $$;

create or replace function public.report_match_result(
  p_match_id uuid,p_winner_entry_id uuid,p_score_a smallint,p_score_b smallint,p_report_note text default null
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_report_id uuid; v_match_status public.match_status;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if p_score_a<0 or p_score_b<0 then raise exception 'Scores cannot be negative'; end if;
 if not exists (
   select 1 from public.match_participants mp
   join public.tournament_entries e on e.id=mp.entry_id
   left join public.duo_teams d on d.id=e.duo_team_id
   where mp.match_id=p_match_id and (e.user_id=auth.uid() or d.captain_id=auth.uid() or d.partner_id=auth.uid())
 ) then raise exception 'Only assigned players may report this match'; end if;
 if p_winner_entry_id is not null and not exists (
   select 1 from public.match_participants mp where mp.match_id=p_match_id and mp.entry_id=p_winner_entry_id
 ) then raise exception 'Winner must be a participant'; end if;
 select status into v_match_status from public.matches where id=p_match_id for update;
 if v_match_status is null or v_match_status not in ('pending','reported','disputed') then raise exception 'This match is not accepting a report'; end if;
 if exists(select 1 from public.match_reports where match_id=p_match_id and status='pending') then raise exception 'A pending report already exists'; end if;
 insert into public.match_reports(match_id,reported_by,reported_winner_entry_id,reported_score_a,reported_score_b,report_note)
 values(p_match_id,auth.uid(),p_winner_entry_id,p_score_a,p_score_b,p_report_note) returning id into v_report_id;
 update public.matches set status='reported',updated_at=now() where id=p_match_id;
 return v_report_id;
end $$;

drop policy if exists "match snapshots readable by match participants or organizer" on public.match_team_snapshots;
create policy "match snapshots readable by match participants or organizer"
on public.match_team_snapshots for select
using (
 exists (
  select 1 from public.match_participants mp
  join public.tournament_entries e on e.id=mp.entry_id
  left join public.duo_teams d on d.id=e.duo_team_id
  where mp.match_id=match_team_snapshots.match_id
    and (e.user_id=auth.uid() or d.captain_id=auth.uid() or d.partner_id=auth.uid())
 )
 or exists (
  select 1 from public.matches m
  join public.tournament_rounds r on r.id=m.round_id
  join public.tournament_stages s on s.id=r.stage_id
  join public.tournaments t on t.id=s.tournament_id
  where m.id=match_team_snapshots.match_id and t.organizer_id=auth.uid()
 )
 or public.has_role('admin')
);

commit;
