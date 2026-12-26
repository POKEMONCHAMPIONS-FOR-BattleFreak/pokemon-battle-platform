-- 0005: lightweight duo registration support, reusing tournament_entries for standings/pairings.
begin;

alter table public.tournaments
  add column if not exists participation_mode text not null default 'solo'
  check (participation_mode in ('solo','duo'));

alter table public.tournament_entries
  add column if not exists duo_team_id uuid;

create table if not exists public.duo_teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  captain_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid references auth.users(id) on delete cascade,
  team_name text not null default '',
  captain_team_version_id uuid references public.team_versions(id),
  partner_team_version_id uuid references public.team_versions(id),
  captain_confirmed boolean not null default false,
  partner_confirmed boolean not null default false,
  status text not null default 'invited' check (status in ('invited','active','submitted','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint duo_teams_distinct_members check (partner_id is null or partner_id <> captain_id),
  constraint duo_teams_unique_tournament_member unique (tournament_id,captain_id)
);

create unique index if not exists duo_teams_partner_unique
  on public.duo_teams(tournament_id,partner_id) where partner_id is not null;

alter table public.tournament_entries
  add constraint tournament_entries_duo_team_fk
  foreign key (duo_team_id) references public.duo_teams(id) on delete set null;

create index if not exists tournament_entries_duo_team_idx
  on public.tournament_entries(duo_team_id);

alter table public.duo_teams enable row level security;
drop policy if exists "duo members can read own teams" on public.duo_teams;
create policy "duo members can read own teams" on public.duo_teams
  for select to authenticated
  using (auth.uid()=captain_id or auth.uid()=partner_id);

grant select on public.duo_teams to authenticated;
revoke insert,update,delete on public.duo_teams from anon,authenticated;

create or replace function public.invite_duo_partner(p_tournament_id uuid,p_partner_username text,p_team_name text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_partner uuid; v_id uuid; v_t public.tournaments%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into v_t from public.tournaments where id=p_tournament_id for update;
 if v_t.id is null or v_t.status<>'registration' or v_t.participation_mode<>'duo' then raise exception 'This tournament is not accepting duo registrations'; end if;
 if v_t.registration_closes_at is not null and v_t.registration_closes_at<=now() then raise exception 'Registration is closed'; end if;
 select id into v_partner from public.profiles where lower(username)=lower(trim(p_partner_username)) limit 1;
 if v_partner is null then raise exception 'Player ID not found'; end if;
 if v_partner=auth.uid() then raise exception 'You cannot invite yourself'; end if;
 if exists(select 1 from public.duo_teams d where d.tournament_id=p_tournament_id and d.status<>'cancelled' and (d.captain_id in (auth.uid(),v_partner) or d.partner_id in (auth.uid(),v_partner))) then
   raise exception 'One of the players already belongs to a duo team in this tournament';
 end if;
 insert into public.duo_teams(tournament_id,captain_id,partner_id,team_name,status)
 values(p_tournament_id,auth.uid(),v_partner,trim(p_team_name),'invited') returning id into v_id;
 return v_id;
end $$;

create or replace function public.accept_duo_invite(p_duo_team_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v public.duo_teams%rowtype; v_t public.tournaments%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into v from public.duo_teams where id=p_duo_team_id for update;
 if v.id is null or v.partner_id<>auth.uid() or v.status<>'invited' then raise exception 'Invitation not found'; end if;
 select * into v_t from public.tournaments where id=v.tournament_id;
 if v_t.status<>'registration' or (v_t.registration_closes_at is not null and v_t.registration_closes_at<=now()) then raise exception 'Registration is closed'; end if;
 update public.duo_teams set status='active',updated_at=now() where id=v.id;
 return v.id;
end $$;

create or replace function public.save_duo_team_submission(
 p_duo_team_id uuid,p_team_name text,p_team_version_id uuid,p_confirm boolean
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v public.duo_teams%rowtype; v_owner uuid; v_t public.tournaments%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into v from public.duo_teams where id=p_duo_team_id for update;
 if v.id is null or auth.uid() not in (v.captain_id,v.partner_id) or v.status not in ('active','submitted') then raise exception 'Duo team is not editable'; end if;
 select * into v_t from public.tournaments where id=v.tournament_id;
 if v_t.status<>'registration' or (v_t.registration_closes_at is not null and v_t.registration_closes_at<=now()) then raise exception 'Registration is closed'; end if;
 select t.owner_id into v_owner from public.team_versions tv join public.teams t on t.id=tv.team_id where tv.id=p_team_version_id;
 if v_owner<>auth.uid() then raise exception 'You may only submit your own team'; end if;
 if auth.uid()=v.captain_id then
   update public.duo_teams set team_name=trim(p_team_name),captain_team_version_id=p_team_version_id,
     captain_confirmed=p_confirm,partner_confirmed=false,status='active',updated_at=now() where id=v.id;
 else
   update public.duo_teams set team_name=trim(p_team_name),partner_team_version_id=p_team_version_id,
     partner_confirmed=p_confirm,captain_confirmed=false,status='active',updated_at=now() where id=v.id;
 end if;
 select * into v from public.duo_teams where id=p_duo_team_id;
 if v.captain_confirmed and v.partner_confirmed and v.captain_team_version_id is not null and v.partner_team_version_id is not null then
   update public.duo_teams set status='submitted' where id=v.id;
   return jsonb_build_object('ready',true,'duo_team_id',v.id);
 end if;
 return jsonb_build_object('ready',false,'duo_team_id',v.id);
end $$;

create or replace function public.register_duo_tournament_entry(p_duo_team_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v public.duo_teams%rowtype; v_t public.tournaments%rowtype; a jsonb; b jsonb; v_entry uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into v from public.duo_teams where id=p_duo_team_id for update;
 if v.id is null or auth.uid() not in (v.captain_id,v.partner_id) or v.status<>'submitted'
   or not v.captain_confirmed or not v.partner_confirmed then raise exception 'Both players must confirm their teams'; end if;
 select * into v_t from public.tournaments where id=v.tournament_id for update;
 if v_t.status<>'registration' or (v_t.registration_closes_at is not null and v_t.registration_closes_at<=now()) then raise exception 'Registration is closed'; end if;
 select team_data into a from public.team_versions where id=v.captain_team_version_id;
 select team_data into b from public.team_versions where id=v.partner_team_version_id;
 if jsonb_array_length(a->'pokemon')<>6 or jsonb_array_length(b->'pokemon')<>6 then raise exception 'Both teams must contain six Pokemon'; end if;
 if exists(
   select 1 from (
    select lower(coalesce(p->>'species','')) species from jsonb_array_elements(a->'pokemon') p
    union all select lower(coalesce(p->>'species','')) from jsonb_array_elements(b->'pokemon') p
   ) s group by species having count(*)>1
 ) then raise exception 'Duplicate Pokemon species across the 12 Pokemon'; end if;
 if exists(
   select 1 from (
    select lower(coalesce(p->>'item','')) item from jsonb_array_elements(a->'pokemon') p
    union all select lower(coalesce(p->>'item','')) from jsonb_array_elements(b->'pokemon') p
   ) s where item<>'' group by item having count(*)>1
 ) then raise exception 'Duplicate held items across the 12 Pokemon'; end if;
 if exists(select 1 from public.tournament_entries where tournament_id=v.tournament_id and duo_team_id=v.id) then raise exception 'Duo team is already registered'; end if;
 if v_t.capacity is not null and (select count(*) from public.tournament_entries where tournament_id=v.tournament_id and participation_status='active')>=v_t.capacity then raise exception 'Tournament is full'; end if;
 insert into public.tournament_entries(tournament_id,user_id,team_version_id,submitted_team_snapshot,duo_team_id,participation_status)
 values(v.tournament_id,v.captain_id,v.captain_team_version_id,
   jsonb_build_object('pokemon',coalesce(a->'pokemon','[]'::jsonb),'duo_team_name',v.team_name,
     'members',jsonb_build_array(v.captain_id,v.partner_id),
     'partner_team',b),v.id,'active') returning id into v_entry;
 return v_entry;
end $$;

revoke all on function public.invite_duo_partner(uuid,text,text) from public,anon;
revoke all on function public.accept_duo_invite(uuid) from public,anon;
revoke all on function public.save_duo_team_submission(uuid,text,uuid,boolean) from public,anon;
revoke all on function public.register_duo_tournament_entry(uuid) from public,anon;
grant execute on function public.invite_duo_partner(uuid,text,text) to authenticated;
grant execute on function public.accept_duo_invite(uuid) to authenticated;
grant execute on function public.save_duo_team_submission(uuid,text,uuid,boolean) to authenticated;
grant execute on function public.register_duo_tournament_entry(uuid) to authenticated;

commit;
