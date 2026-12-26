-- 0007: first-time submissions must not clear the other member's confirmation.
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
   or (auth.uid()=v.captain_id and v.captain_team_version_id is not null and v.captain_team_version_id is distinct from p_team_version_id)
   or (auth.uid()=v.partner_id and v.partner_team_version_id is not null and v.partner_team_version_id is distinct from p_team_version_id);
 if auth.uid()=v.captain_id then
   update public.duo_teams set team_name=trim(p_team_name),captain_team_version_id=p_team_version_id,
     captain_confirmed=p_confirm,partner_confirmed=case when v_changed then false else partner_confirmed end,
     status='active',updated_at=now() where id=v.id;
 else
   update public.duo_teams set team_name=trim(p_team_name),partner_team_version_id=p_team_version_id,
     partner_confirmed=p_confirm,captain_confirmed=case when v_changed then false else captain_confirmed end,
     status='active',updated_at=now() where id=v.id;
 end if;
 select * into v from public.duo_teams where id=p_duo_team_id;
 if v.captain_confirmed and v.partner_confirmed and v.captain_team_version_id is not null and v.partner_team_version_id is not null then
   update public.duo_teams set status='submitted' where id=v.id;
   return jsonb_build_object('ready',true,'duo_team_id',v.id);
 end if;
 return jsonb_build_object('ready',false,'duo_team_id',v.id);
end $$;
commit;
