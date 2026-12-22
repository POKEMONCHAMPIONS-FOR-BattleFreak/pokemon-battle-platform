-- 0002_api_permissions_and_tournament_workflows.sql
-- Apply once in Supabase SQL Editor to the existing project.
-- This patch does not drop, recreate, or truncate application tables.
-- Row Level Security remains enabled; grants only allow the existing RLS policies
-- to evaluate requests made through the Supabase Data API.

begin;

alter table public.round_pairings add column if not exists pairing_order integer;

grant usage on schema public to anon, authenticated;

-- Public reference catalogue. RLS controls which rows are visible.
grant select on public.rulesets, public.pokemon, public.pokemon_forms,
  public.moves, public.abilities, public.items, public.natures,
  public.pokemon_learnsets, public.ruleset_pokemon, public.ruleset_items
to anon, authenticated;

-- Player identity and preferences.
grant select on public.profiles to anon, authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url, bio, is_public, updated_at) on public.profiles to authenticated;
grant select on public.user_roles to authenticated;
grant select, update on public.user_settings to authenticated;

-- Teams: owners can manage their own team/version/set data according to RLS.
grant select on public.teams, public.team_versions, public.team_pokemon,
  public.team_pokemon_moves to anon, authenticated;
grant insert, update, delete on public.teams to authenticated;
grant insert on public.team_versions to authenticated;
grant insert, update, delete on public.team_pokemon to authenticated;
grant insert, update, delete on public.team_pokemon_moves to authenticated;

-- Tournament data is readable only where the existing public/participant/organizer
-- policies allow it. Client writes are deliberately limited to tournament setup,
-- registration, and match reports. Pairings/results/standings use trusted RPCs.
grant select on public.tournaments, public.tournament_stages,
  public.tournament_entries, public.tournament_rounds, public.matches,
  public.match_participants, public.round_pairings, public.match_games,
  public.match_results, public.match_reports, public.match_team_snapshots,
  public.tournament_standings, public.standings_history,
  public.tournament_audit_logs
to anon, authenticated;

grant insert, update on public.tournaments to authenticated;
grant insert, update, delete on public.tournament_stages to authenticated;
revoke insert, update on public.tournament_entries from anon, authenticated;
revoke insert, update, delete on public.match_reports from anon, authenticated;
revoke insert, update, delete on public.tournament_rounds, public.matches,
  public.match_participants, public.round_pairings, public.match_games,
  public.match_results, public.match_team_snapshots, public.tournament_standings,
  public.standings_history, public.tournament_audit_logs
from anon, authenticated;

-- A community host may create and manage their own tournament. They do not gain
-- judge/admin privileges or access to another organizer's private tournament.
drop policy if exists "authenticated users create tournaments" on public.tournaments;
create policy "authenticated users create own tournaments"
on public.tournaments for insert
with check ((select auth.uid()) = organizer_id);

drop policy if exists "users update own tournaments" on public.tournaments;
create policy "users update own tournaments"
on public.tournaments for update
using (organizer_id = (select auth.uid()))
with check (organizer_id = (select auth.uid()));

-- Registration is allowed only while the tournament is accepting entries.
drop policy if exists "users register themselves" on public.tournament_entries;
create policy "users register during open registration"
on public.tournament_entries for insert
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.tournaments t
    where t.id = tournament_id
      and t.status = 'registration'
      and (t.registration_opens_at is null or t.registration_opens_at <= now())
      and (t.registration_closes_at is null or t.registration_closes_at >= now())
      and (
        t.capacity is null
        or (select count(*) from public.tournament_entries e
            where e.tournament_id = t.id
              and e.participation_status = 'active') < t.capacity
      )
  )
  and (
    team_version_id is null
    or exists (
      select 1
      from public.team_versions tv
      join public.teams tm on tm.id = tv.team_id
      where tv.id = team_version_id
        and tm.owner_id = (select auth.uid())
    )
  )
);

-- A report must come from a player actually assigned to that match.
drop policy if exists "participants submit own reports" on public.match_reports;
create policy "assigned players submit match reports"
on public.match_reports for insert
with check (
  reported_by = (select auth.uid())
  and exists (
    select 1
    from public.match_participants mp
    join public.tournament_entries e on e.id = mp.entry_id
    where mp.match_id = match_reports.match_id
      and e.user_id = (select auth.uid())
  )
);

-- Custom placeholder ruleset keeps tournament creation available until the owner
-- imports/configures the official regulation data. It is explicitly not an official rule.
insert into public.rulesets
  (name, game_title, generation, regulation, format, rules_version, rules_data, is_active)
select
  '自訂 VGC 雙打規則（待設定）',
  '自訂規則',
  0,
  'Custom',
  'VGC Doubles',
  'custom-1',
  '{"is_placeholder": true, "notice": "請由主辦方補上實際遊戲與規則限制。"}'::jsonb,
  true
where not exists (
  select 1 from public.rulesets where rules_version = 'custom-1'
);

-- A player assigned to a match may see both submitted team snapshots for that
-- match after pairings are published. Unrelated players cannot inspect them.
drop policy if exists "match snapshots readable by participants or organizer" on public.match_team_snapshots;
create policy "match snapshots readable by match participants or organizer"
on public.match_team_snapshots for select
using (
  exists (
    select 1
    from public.match_participants viewer_mp
    join public.tournament_entries viewer_entry on viewer_entry.id = viewer_mp.entry_id
    where viewer_mp.match_id = match_team_snapshots.match_id
      and viewer_entry.user_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.matches m
    join public.tournament_rounds r on r.id = m.round_id
    join public.tournament_stages s on s.id = r.stage_id
    join public.tournaments t on t.id = s.tournament_id
    where m.id = match_team_snapshots.match_id
      and t.organizer_id = (select auth.uid())
  )
  or public.has_role('admin')
);

-- Atomic registration: lock the tournament row so simultaneous signups cannot
-- exceed capacity; verify team ownership and the exact six-Pokemon snapshot.
create or replace function public.register_tournament_entry(
  p_tournament_id uuid,
  p_team_version_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $register$
declare
  v_actor uuid := auth.uid();
  v_tournament public.tournaments%rowtype;
  v_team_version public.team_versions%rowtype;
  v_entry_id uuid;
  v_pokemon jsonb;
  v_ev_total integer;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select * into v_tournament
  from public.tournaments
  where id = p_tournament_id
  for update;

  if v_tournament.id is null then
    raise exception 'Tournament not found';
  end if;
  if v_tournament.status <> 'registration' then
    raise exception 'Registration is closed';
  end if;
  if v_tournament.registration_opens_at is not null
     and v_tournament.registration_opens_at > now() then
    raise exception 'Registration has not opened yet';
  end if;
  if v_tournament.registration_closes_at is not null
     and v_tournament.registration_closes_at < now() then
    raise exception 'Registration has closed';
  end if;
  if exists (
    select 1 from public.tournament_entries
    where tournament_id = p_tournament_id and user_id = v_actor
  ) then
    raise exception 'You have already registered for this tournament';
  end if;
  if v_tournament.capacity is not null and (
    select count(*) from public.tournament_entries
    where tournament_id = p_tournament_id and participation_status = 'active'
  ) >= v_tournament.capacity then
    raise exception 'Tournament capacity has been reached';
  end if;

  select tv.* into v_team_version
  from public.team_versions tv
  join public.teams tm on tm.id = tv.team_id
  where tv.id = p_team_version_id and tm.owner_id = v_actor
  for share of tv;

  if v_team_version.id is null then
    raise exception 'Team version not found or not owned by this player';
  end if;
  if jsonb_typeof(v_team_version.team_data->'pokemon') <> 'array'
     or jsonb_array_length(v_team_version.team_data->'pokemon') <> 6 then
    raise exception 'A tournament registration requires exactly six Pokemon';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(v_team_version.team_data->'pokemon') p
    where coalesce(trim(p->>'species'), '') = ''
  ) then
    raise exception 'All six Pokemon slots must have a species';
  end if;

  for v_pokemon in
    select value from jsonb_array_elements(v_team_version.team_data->'pokemon')
  loop
    if jsonb_typeof(v_pokemon->'moves') <> 'array'
       or (select count(*)
           from jsonb_array_elements(v_pokemon->'moves') m
           where coalesce(trim(m #>> '{}'), '') <> '') > 4 then
      raise exception 'Each Pokemon may have at most four moves';
    end if;

    v_ev_total :=
      coalesce((v_pokemon->'evs'->>'hp')::integer, 0) +
      coalesce((v_pokemon->'evs'->>'atk')::integer, 0) +
      coalesce((v_pokemon->'evs'->>'def')::integer, 0) +
      coalesce((v_pokemon->'evs'->>'spa')::integer, 0) +
      coalesce((v_pokemon->'evs'->>'spd')::integer, 0) +
      coalesce((v_pokemon->'evs'->>'spe')::integer, 0);
    if v_ev_total > 510 then
      raise exception 'A Pokemon EV total cannot exceed 510';
    end if;
    if exists (
      select 1 from jsonb_each_text(coalesce(v_pokemon->'evs', '{}'::jsonb)) e
      where case when e.value ~ '^[0-9]+$'
                 then e.value::integer > 252
                 else true end
    ) then
      raise exception 'Each EV stat must be an integer between 0 and 252';
    end if;
    if exists (
      select 1 from jsonb_each_text(coalesce(v_pokemon->'ivs', '{}'::jsonb)) i
      where case when i.value ~ '^[0-9]+$'
                 then i.value::integer > 31
                 else true end
    ) then
      raise exception 'Each IV stat must be an integer between 0 and 31';
    end if;
    if coalesce((v_pokemon->>'level')::integer, 50) not between 1 and 100 then
      raise exception 'Pokemon level must be between 1 and 100';
    end if;
  end loop;

  insert into public.tournament_entries (
    tournament_id, user_id, team_version_id, submitted_team_snapshot,
    participation_status
  )
  values (
    p_tournament_id, v_actor, p_team_version_id,
    v_team_version.team_data, 'active'
  )
  returning id into v_entry_id;

  return v_entry_id;
end;
$register$;

create or replace function public.create_tournament_round(
  p_stage_id uuid,
  p_round_number smallint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round_id uuid;
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_stage_order smallint;
  v_stage_type public.stage_type;
  v_tournament_format public.tournament_format;
  v_swiss_rounds smallint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select t.id, t.organizer_id, s.stage_order, s.stage_type, t.swiss_rounds, t.format
    into v_tournament_id, v_organizer_id, v_stage_order, v_stage_type, v_swiss_rounds, v_tournament_format
  from public.tournament_stages s
  join public.tournaments t on t.id = s.tournament_id
  where s.id = p_stage_id;

  if v_tournament_id is null then
    raise exception 'Tournament stage not found';
  end if;
  if v_organizer_id <> auth.uid() and not public.has_role('admin') and not public.has_role('judge') then
    raise exception 'Only the organizer, judge, or admin may create a round';
  end if;
  if p_round_number < 1 then
    raise exception 'Round number must be positive';
  end if;
  if exists (
    select 1 from public.tournament_rounds
    where stage_id = p_stage_id and round_number = p_round_number
  ) then
    raise exception 'This round already exists';
  end if;
  if exists (
    select 1 from public.tournament_rounds
    where stage_id = p_stage_id
      and round_number < p_round_number
      and status <> 'completed'
  ) then
    raise exception 'Complete the previous round before creating another';
  end if;
  if v_stage_type = 'swiss' and v_swiss_rounds is not null and p_round_number > v_swiss_rounds then
    raise exception 'Configured Swiss round count has been reached';
  end if;
  if v_stage_type = 'single_elimination' and exists (
    select 1
    from public.tournament_stages previous_stage
    where previous_stage.tournament_id = v_tournament_id
      and previous_stage.stage_order < v_stage_order
      and previous_stage.status <> 'completed'
  ) then
    raise exception 'The previous tournament stage must be completed first';
  end if;

  insert into public.tournament_rounds (stage_id, round_number, status)
  values (p_stage_id, p_round_number, 'pending')
  returning id into v_round_id;

  update public.tournament_stages set status = 'ongoing'
  where id = p_stage_id and status = 'pending';
  update public.tournaments set status = 'ongoing', updated_at = now()
  where id = v_tournament_id and status in ('registration','check_in');

  return v_round_id;
end;
$$;

-- Publish a complete round. The browser sends only the proposed pairings;
-- this SECURITY DEFINER function validates organizer authority, tournament
-- membership, no duplicate player, no self-pairing, and then writes atomically.
create or replace function public.publish_round_pairings(
  p_round_id uuid,
  p_pairings jsonb,
  p_override_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_round_status public.round_status;
  v_pairing jsonb;
  v_status public.pairing_status;
  v_entry_a uuid;
  v_entry_b uuid;
  v_match_id uuid;
  v_match_number integer := 0;
  v_order integer := 0;
  v_count integer := 0;
  v_best_of smallint := 3;
  v_stage_type public.stage_type;
  v_round_number smallint;
  v_tournament_format public.tournament_format;
  v_actor uuid := auth.uid();
  v_override boolean := false;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select t.id, t.organizer_id, r.status, t.best_of, s.stage_type, r.round_number, t.format
    into v_tournament_id, v_organizer_id, v_round_status, v_best_of, v_stage_type, v_round_number, v_tournament_format
  from public.tournament_rounds r
  join public.tournament_stages s on s.id = r.stage_id
  join public.tournaments t on t.id = s.tournament_id
  where r.id = p_round_id
  for update of r;

  if v_tournament_id is null then
    raise exception 'Round not found';
  end if;
  if v_organizer_id <> v_actor and not public.has_role('admin') and not public.has_role('judge') then
    raise exception 'Only the organizer, judge, or admin may publish pairings';
  end if;
  if v_round_status <> 'pending' then
    raise exception 'Pairings can only be published for a pending round';
  end if;
  if jsonb_typeof(p_pairings) <> 'array' or jsonb_array_length(p_pairings) = 0 then
    raise exception 'Pairings must be a non-empty JSON array';
  end if;

  -- Validate every participant belongs to this tournament and is active.
  if exists (
    select 1
    from jsonb_array_elements(p_pairings) p
    cross join lateral (
      values (nullif(p->>'entry_a', '')::uuid),
             (nullif(p->>'entry_b', '')::uuid)
    ) v(entry_id)
    where v.entry_id is not null
      and not exists (
        select 1 from public.tournament_entries e
        where e.id = v.entry_id
          and e.tournament_id = v_tournament_id
          and e.participation_status = 'active'
      )
  ) then
    raise exception 'Every paired player must be an active entry in this tournament';
  end if;

  -- A player may appear once at most, including byes.
  if exists (
    select v.entry_id
    from jsonb_array_elements(p_pairings) p
    cross join lateral (
      values (nullif(p->>'entry_a', '')::uuid),
             (nullif(p->>'entry_b', '')::uuid)
    ) v(entry_id)
    where v.entry_id is not null
    group by v.entry_id
    having count(*) > 1
  ) then
    raise exception 'A player appears in more than one pairing';
  end if;

  -- Swiss and a first-round single-elimination bracket must include all eligible players.
  -- Later elimination rounds intentionally contain only players who advanced.
  if v_stage_type = 'swiss'
     or (v_stage_type = 'single_elimination' and v_round_number = 1 and v_tournament_format = 'single_elimination') then
    if (
      select count(*)
      from jsonb_array_elements(p_pairings) p
      cross join lateral (
        values (nullif(p->>'entry_a', '')::uuid),
               (nullif(p->>'entry_b', '')::uuid)
      ) v(entry_id)
      where v.entry_id is not null
    ) <> (
      select count(*) from public.tournament_entries e
      where e.tournament_id = v_tournament_id and e.participation_status = 'active'
    ) then
      raise exception 'Every eligible player must appear exactly once in the published pairings';
    end if;
  end if;

  for v_pairing in select value from jsonb_array_elements(p_pairings)
  loop
    v_status := coalesce(nullif(v_pairing->>'pairing_status',''), 'paired')::public.pairing_status;
    v_entry_a := nullif(v_pairing->>'entry_a', '')::uuid;
    v_entry_b := nullif(v_pairing->>'entry_b', '')::uuid;
    v_order := v_order + 1;

    if v_status = 'paired' then
      if v_entry_a is null or v_entry_b is null or v_entry_a = v_entry_b then
        raise exception 'A paired match requires two different players';
      end if;

      v_match_number := v_match_number + 1;
      insert into public.matches (round_id, match_number, status, best_of)
      values (p_round_id, v_match_number, 'pending', v_best_of)
      returning id into v_match_id;

      insert into public.match_participants (match_id, entry_id, side)
      values (v_match_id, v_entry_a, 1), (v_match_id, v_entry_b, 2);

      insert into public.match_team_snapshots (match_id, entry_id, team_data)
      select v_match_id, e.id, e.submitted_team_snapshot
      from public.tournament_entries e
      where e.id in (v_entry_a, v_entry_b);

      insert into public.round_pairings (
        round_id, match_id, entry_a, entry_b, pairing_status, pairing_order,
        pairing_source, override_reason, override_by
      )
      values (
        p_round_id, v_match_id, v_entry_a, v_entry_b, 'paired', v_order,
        case when coalesce(p_override_reason,'') <> '' then 'admin_override' else 'system' end,
        nullif(p_override_reason,''), case when coalesce(p_override_reason,'') <> '' then v_actor else null end
      );
    elsif v_status = 'bye' then
      if (v_entry_a is null) = (v_entry_b is null) then
        raise exception 'A bye requires exactly one player';
      end if;
      insert into public.round_pairings (
        round_id, entry_a, entry_b, pairing_status, pairing_order,
        pairing_source, override_reason, override_by
      )
      values (
        p_round_id, v_entry_a, v_entry_b, 'bye', v_order,
        case when coalesce(p_override_reason,'') <> '' then 'admin_override' else 'system' end,
        nullif(p_override_reason,''), case when coalesce(p_override_reason,'') <> '' then v_actor else null end
      );
    else
      raise exception 'Only paired and bye pairings may be published';
    end if;

    if coalesce(p_override_reason,'') <> '' then
      v_override := true;
    end if;
    v_count := v_count + 1;
  end loop;

  update public.tournament_rounds
  set status = 'pairings_published', pairings_published_at = now()
  where id = p_round_id;

  insert into public.tournament_audit_logs
    (tournament_id, actor_id, action, target_type, target_id, reason, after_data)
  values (
    v_tournament_id, v_actor, 'publish_pairings', 'round', p_round_id,
    nullif(p_override_reason,''),
    jsonb_build_object('pairing_count', v_count, 'override', v_override)
  );

  return jsonb_build_object('round_id', p_round_id, 'pairing_count', v_count);
end;
$$;

-- Players submit a proposed result; the result is not official until a host/judge
-- accepts it through resolve_match_report.
create or replace function public.report_match_result(
  p_match_id uuid,
  p_winner_entry_id uuid,
  p_score_a smallint,
  p_score_b smallint,
  p_report_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report_id uuid;
  v_match_status public.match_status;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;
  if p_score_a < 0 or p_score_b < 0 then
    raise exception 'Scores cannot be negative';
  end if;
  if not exists (
    select 1
    from public.match_participants mp
    join public.tournament_entries e on e.id = mp.entry_id
    where mp.match_id = p_match_id and e.user_id = v_actor
  ) then
    raise exception 'Only a player assigned to this match may report the result';
  end if;
  if p_winner_entry_id is not null and not exists (
    select 1 from public.match_participants mp
    where mp.match_id = p_match_id and mp.entry_id = p_winner_entry_id
  ) then
    raise exception 'Winner must be one of the two match participants';
  end if;
  select m.status into v_match_status
  from public.matches m where m.id = p_match_id for update;
  if v_match_status is null or v_match_status not in ('pending','reported','disputed') then
    raise exception 'This match is not accepting a new report';
  end if;
  if exists (
    select 1 from public.match_reports mr
    where mr.match_id = p_match_id and mr.status = 'pending'
  ) then
    raise exception 'A pending result report already exists for this match';
  end if;

  insert into public.match_reports (
    match_id, reported_by, reported_winner_entry_id,
    reported_score_a, reported_score_b, report_note
  )
  values (
    p_match_id, v_actor, p_winner_entry_id, p_score_a, p_score_b, p_report_note
  )
  returning id into v_report_id;

  update public.matches set status = 'reported', updated_at = now() where id = p_match_id;
  return v_report_id;
end;
$$;

-- Organizer/judge confirmation is the only path that writes official match results.
create or replace function public.resolve_match_report(
  p_report_id uuid,
  p_accept boolean,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.match_reports%rowtype;
  v_match public.matches%rowtype;
  v_tournament_id uuid;
  v_stage_id uuid;
  v_round_id uuid;
  v_round_number smallint;
  v_swiss_rounds smallint;
  v_stage_type public.stage_type;
  v_format public.tournament_format;
  v_organizer_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select mr.* into v_report
  from public.match_reports mr
  where mr.id = p_report_id
  for update;
  if v_report.id is null then
    raise exception 'Match report not found';
  end if;
  if v_report.status <> 'pending' then
    raise exception 'This report has already been resolved';
  end if;

  select m.* into v_match from public.matches m where m.id = v_report.match_id for update;
  select t.id, t.organizer_id, s.id, r.id, r.round_number,
         t.swiss_rounds, s.stage_type, t.format
    into v_tournament_id, v_organizer_id, v_stage_id, v_round_id,
         v_round_number, v_swiss_rounds, v_stage_type, v_format
  from public.tournaments t
  join public.tournament_stages s on s.tournament_id = t.id
  join public.tournament_rounds r on r.stage_id = s.id
  where r.id = v_match.round_id
  limit 1;

  if v_actor <> v_organizer_id
     and not public.has_role('judge')
     and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may resolve a match report';
  end if;

  if p_accept then
    if v_report.reported_winner_entry_id is null and exists (
      select 1
      from public.tournament_stages s
      join public.tournament_rounds r on r.stage_id = s.id
      where r.id = v_match.round_id and s.stage_type = 'single_elimination'
    ) then
      raise exception 'Elimination matches require a declared winner. Reject this report or submit a judge decision.';
    end if;

    insert into public.match_results (
      match_id, winner_entry_id, result_type, score_entry_a, score_entry_b,
      reported_by, confirmed_by, confirmed_at, judge_note
    )
    values (
      v_report.match_id, v_report.reported_winner_entry_id, 'normal',
      v_report.reported_score_a, v_report.reported_score_b,
      v_report.reported_by, v_actor, now(), p_reason
    )
    on conflict (match_id) do update set
      winner_entry_id = excluded.winner_entry_id,
      result_type = excluded.result_type,
      score_entry_a = excluded.score_entry_a,
      score_entry_b = excluded.score_entry_b,
      reported_by = excluded.reported_by,
      confirmed_by = excluded.confirmed_by,
      confirmed_at = excluded.confirmed_at,
      judge_note = excluded.judge_note;

    update public.match_reports set status = 'accepted' where id = p_report_id;
    update public.matches set status = 'completed', updated_at = now() where id = v_report.match_id;
    perform public.recalculate_tournament_standings(v_tournament_id, v_stage_id);

    if not exists (
      select 1 from public.matches m
      where m.round_id = v_round_id and m.status <> 'completed'
    ) then
      update public.tournament_rounds set status = 'completed', completed_at = now()
      where id = v_round_id;

      insert into public.standings_history
        (round_id, entry_id, match_points, wins, losses, draws, byes, rank, tiebreakers)
      select v_round_id, ts.entry_id, ts.match_points, ts.wins, ts.losses,
             ts.draws, ts.byes, ts.rank,
             jsonb_build_object('omw_percent', ts.omw_percent, 'oowm_percent', ts.oowm_percent)
      from public.tournament_standings ts
      where ts.stage_id = v_stage_id
      on conflict (round_id, entry_id) do update set
        match_points = excluded.match_points,
        wins = excluded.wins,
        losses = excluded.losses,
        draws = excluded.draws,
        byes = excluded.byes,
        rank = excluded.rank,
        tiebreakers = excluded.tiebreakers,
        captured_at = now();

      if v_stage_type = 'swiss'
         and (v_swiss_rounds is null or v_round_number >= v_swiss_rounds) then
        update public.tournament_stages set status = 'completed' where id = v_stage_id;
        if v_format = 'swiss' then
          update public.tournaments set status = 'completed', updated_at = now()
          where id = v_tournament_id;
        end if;
      elsif v_stage_type = 'single_elimination'
         and (
           select count(*) from public.round_pairings rp
           where rp.round_id = v_round_id
         ) = 1 then
        update public.tournament_stages set status = 'completed' where id = v_stage_id;
        update public.tournaments set status = 'completed', updated_at = now()
        where id = v_tournament_id;
      end if;
    end if;
  else
    update public.match_reports set status = 'rejected' where id = p_report_id;
    update public.matches set status = 'disputed', updated_at = now() where id = v_report.match_id;
  end if;

  insert into public.tournament_audit_logs
    (tournament_id, actor_id, action, target_type, target_id, reason, before_data, after_data)
  values (
    v_tournament_id, v_actor,
    case when p_accept then 'confirm_match_result' else 'reject_match_report' end,
    'match_report', p_report_id, p_reason,
    jsonb_build_object('status', v_report.status),
    jsonb_build_object('status', case when p_accept then 'accepted' else 'rejected' end)
  );

  return jsonb_build_object('report_id', p_report_id, 'accepted', p_accept);
end;
$$;

create or replace function public.recalculate_tournament_standings(
  p_tournament_id uuid,
  p_stage_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_win_points smallint;
  v_draw_points smallint;
  v_loss_points smallint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not public.is_tournament_organizer(p_tournament_id)
     and not public.has_role('judge')
     and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may recalculate standings';
  end if;

  select win_points, draw_points, loss_points
    into v_win_points, v_draw_points, v_loss_points
  from public.tournaments where id = p_tournament_id;

  delete from public.tournament_standings ts
  using public.tournament_entries e
  where ts.stage_id = p_stage_id
    and ts.entry_id = e.id
    and e.tournament_id = p_tournament_id
    and e.participation_status <> 'active';

  with entry_results as (
    select
      e.id as entry_id,
      count(*) filter (where mr.winner_entry_id = e.id)::integer as wins,
      count(*) filter (where mr.winner_entry_id is not null and mr.winner_entry_id <> e.id)::integer as losses,
      count(*) filter (where mr.match_id is not null and mr.winner_entry_id is null)::integer as draws
    from public.tournament_entries e
    left join public.match_participants mp on mp.entry_id = e.id
    left join public.matches m on m.id = mp.match_id
    left join public.tournament_rounds r on r.id = m.round_id and r.stage_id = p_stage_id
    left join public.match_results mr on mr.match_id = m.id
    where e.tournament_id = p_tournament_id
      and e.participation_status = 'active'
      and (m.id is null or r.id is not null)
    group by e.id
  ),
  bye_results as (
    select coalesce(rp.entry_a, rp.entry_b) as entry_id, count(*)::integer as byes
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'bye'
    group by coalesce(rp.entry_a, rp.entry_b)
  ),
  base as (
    select
      er.entry_id, er.wins, er.losses, er.draws, coalesce(br.byes,0) as byes,
      er.wins * v_win_points + er.draws * v_draw_points + er.losses * v_loss_points + coalesce(br.byes,0) * v_win_points as points,
      (er.wins + er.draws * 0.5 + coalesce(br.byes,0))::numeric
        / greatest(er.wins + er.losses + er.draws + coalesce(br.byes,0), 1) as mwr
    from entry_results er
    left join bye_results br on br.entry_id = er.entry_id
  ),
  opponents as (
    select rp.entry_a as entry_id, rp.entry_b as opponent_id
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'paired'
    union all
    select rp.entry_b as entry_id, rp.entry_a as opponent_id
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'paired'
  ),
  omw as (
    select o.entry_id, avg(greatest(0.25, b.mwr)) as omw
    from opponents o
    join base b on b.entry_id = o.opponent_id
    group by o.entry_id
  ),
  ranked as (
    select
      b.*,
      coalesce(o.omw, 0)::numeric(6,5) as omw,
      row_number() over (
        order by b.points desc, coalesce(o.omw,0) desc, b.wins desc, b.losses asc, b.entry_id
      )::integer as rank
    from base b
    left join omw o on o.entry_id = b.entry_id
  )
  insert into public.tournament_standings (
    tournament_id, stage_id, entry_id, match_points,
    wins, losses, draws, byes, omw_percent, rank, updated_at
  )
  select
    p_tournament_id, p_stage_id, entry_id, points,
    wins, losses, draws, byes, omw, rank, now()
  from ranked
  on conflict (stage_id, entry_id) do update set
    match_points = excluded.match_points,
    wins = excluded.wins,
    losses = excluded.losses,
    draws = excluded.draws,
    byes = excluded.byes,
    omw_percent = excluded.omw_percent,
    rank = excluded.rank,
    updated_at = now();
end;
$$;

-- Organizer-only pairing override. It is permitted only before any result/report
-- has been filed; the whole delete-and-republish transaction rolls back on failure.
create or replace function public.override_round_pairings(
  p_round_id uuid,
  p_pairings jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;
  if coalesce(trim(p_reason),'') = '' then
    raise exception 'An override reason is required';
  end if;

  select t.id, t.organizer_id
    into v_tournament_id, v_organizer_id
  from public.tournament_rounds r
  join public.tournament_stages s on s.id = r.stage_id
  join public.tournaments t on t.id = s.tournament_id
  where r.id = p_round_id
  for update of r;

  if v_tournament_id is null then
    raise exception 'Round not found';
  end if;
  if v_actor <> v_organizer_id and not public.has_role('judge') and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may override pairings';
  end if;
  if exists (
    select 1
    from public.matches m
    left join public.match_results mr on mr.match_id = m.id
    left join public.match_reports rep on rep.match_id = m.id
    where m.round_id = p_round_id
      and (mr.id is not null or rep.id is not null)
  ) then
    raise exception 'Pairings cannot be changed after a result report has been submitted';
  end if;

  delete from public.matches where round_id = p_round_id;
  delete from public.round_pairings where round_id = p_round_id;
  update public.tournament_rounds
  set status = 'pending', pairings_published_at = null
  where id = p_round_id;

  return public.publish_round_pairings(p_round_id, p_pairings, trim(p_reason));
end;
$$;

-- Withdraw/disqualify an entry. A reason is mandatory and unfinished current-round
-- matches must be resolved first. The change is audited and affects future pairings.
create or replace function public.set_tournament_entry_status(
  p_entry_id uuid,
  p_new_status public.participation_status,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.tournament_entries%rowtype;
  v_tournament public.tournaments%rowtype;
  v_actor uuid := auth.uid();
  v_stage record;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;
  if p_new_status not in ('withdrawn','disqualified') then
    raise exception 'Only withdrawn or disqualified status is allowed';
  end if;
  if coalesce(trim(p_reason),'') = '' then
    raise exception 'A reason is required';
  end if;

  select * into v_entry
  from public.tournament_entries
  where id = p_entry_id
  for update;
  if v_entry.id is null then
    raise exception 'Tournament entry not found';
  end if;

  select * into v_tournament from public.tournaments where id = v_entry.tournament_id;
  if v_actor <> v_tournament.organizer_id and not public.has_role('judge') and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may change entry status';
  end if;
  if v_entry.participation_status <> 'active' then
    raise exception 'This entry is no longer active';
  end if;
  if exists (
    select 1
    from public.match_participants mp
    join public.matches m on m.id = mp.match_id
    join public.tournament_rounds r on r.id = m.round_id
    join public.tournament_stages s on s.id = r.stage_id
    where mp.entry_id = p_entry_id
      and s.tournament_id = v_entry.tournament_id
      and m.status <> 'completed'
  ) then
    raise exception 'Resolve the player’s current round match before withdrawing or disqualifying';
  end if;

  update public.tournament_entries
  set participation_status = p_new_status,
      status_reason = trim(p_reason),
      withdrawn_at = case when p_new_status = 'withdrawn' then now() else withdrawn_at end,
      disqualified_at = case when p_new_status = 'disqualified' then now() else disqualified_at end
  where id = p_entry_id;

  for v_stage in
    select id from public.tournament_stages where tournament_id = v_entry.tournament_id
  loop
    perform public.recalculate_tournament_standings(v_entry.tournament_id, v_stage.id);
  end loop;

  insert into public.tournament_audit_logs
    (tournament_id, actor_id, action, target_type, target_id, reason, before_data, after_data)
  values (
    v_entry.tournament_id, v_actor,
    case when p_new_status = 'withdrawn' then 'withdraw_entry' else 'disqualify_entry' end,
    'tournament_entry', p_entry_id, trim(p_reason),
    jsonb_build_object('participation_status', v_entry.participation_status),
    jsonb_build_object('participation_status', p_new_status)
  );

  return jsonb_build_object('entry_id', p_entry_id, 'status', p_new_status);
end;
$$;

-- SECURITY DEFINER RPCs must never remain executable by PUBLIC/anon.
revoke all on function public.register_tournament_entry(uuid, uuid) from public, anon;
revoke all on function public.create_tournament_round(uuid, smallint) from public, anon;
revoke all on function public.publish_round_pairings(uuid, jsonb, text) from public, anon;
revoke all on function public.override_round_pairings(uuid, jsonb, text) from public, anon;
revoke all on function public.report_match_result(uuid, uuid, smallint, smallint, text) from public, anon;
revoke all on function public.resolve_match_report(uuid, boolean, text) from public, anon;
revoke all on function public.set_tournament_entry_status(uuid, public.participation_status, text) from public, anon;
revoke all on function public.recalculate_tournament_standings(uuid, uuid) from public, anon;

grant execute on function public.register_tournament_entry(uuid, uuid) to authenticated;
grant execute on function public.create_tournament_round(uuid, smallint) to authenticated;
grant execute on function public.publish_round_pairings(uuid, jsonb, text) to authenticated;
grant execute on function public.override_round_pairings(uuid, jsonb, text) to authenticated;
grant execute on function public.report_match_result(uuid, uuid, smallint, smallint, text) to authenticated;
grant execute on function public.resolve_match_report(uuid, boolean, text) to authenticated;
grant execute on function public.set_tournament_entry_status(uuid, public.participation_status, text) to authenticated;
grant execute on function public.recalculate_tournament_standings(uuid, uuid) to authenticated;
grant execute on function public.recalculate_tournament_standings(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
 or e.value::integer > 252
    ) then
      raise exception 'Each EV stat must be between 0 and 252';
    end if;
    if exists (
      select 1 from jsonb_each_text(coalesce(v_pokemon->'ivs','{}'::jsonb)) i
      where i.value !~ '^[0-9]+
-- on tournament_rounds and cannot skip an unfinished round.
create or replace function public.create_tournament_round(
  p_stage_id uuid,
  p_round_number smallint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round_id uuid;
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_stage_order smallint;
  v_stage_type public.stage_type;
  v_tournament_format public.tournament_format;
  v_swiss_rounds smallint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select t.id, t.organizer_id, s.stage_order, s.stage_type, t.swiss_rounds, t.format
    into v_tournament_id, v_organizer_id, v_stage_order, v_stage_type, v_swiss_rounds, v_tournament_format
  from public.tournament_stages s
  join public.tournaments t on t.id = s.tournament_id
  where s.id = p_stage_id;

  if v_tournament_id is null then
    raise exception 'Tournament stage not found';
  end if;
  if v_organizer_id <> auth.uid() and not public.has_role('admin') and not public.has_role('judge') then
    raise exception 'Only the organizer, judge, or admin may create a round';
  end if;
  if p_round_number < 1 then
    raise exception 'Round number must be positive';
  end if;
  if exists (
    select 1 from public.tournament_rounds
    where stage_id = p_stage_id and round_number = p_round_number
  ) then
    raise exception 'This round already exists';
  end if;
  if exists (
    select 1 from public.tournament_rounds
    where stage_id = p_stage_id
      and round_number < p_round_number
      and status <> 'completed'
  ) then
    raise exception 'Complete the previous round before creating another';
  end if;
  if v_stage_type = 'swiss' and v_swiss_rounds is not null and p_round_number > v_swiss_rounds then
    raise exception 'Configured Swiss round count has been reached';
  end if;
  if v_stage_type = 'single_elimination' and exists (
    select 1
    from public.tournament_stages previous_stage
    where previous_stage.tournament_id = v_tournament_id
      and previous_stage.stage_order < v_stage_order
      and previous_stage.status <> 'completed'
  ) then
    raise exception 'The previous tournament stage must be completed first';
  end if;

  insert into public.tournament_rounds (stage_id, round_number, status)
  values (p_stage_id, p_round_number, 'pending')
  returning id into v_round_id;

  update public.tournament_stages set status = 'ongoing'
  where id = p_stage_id and status = 'pending';
  update public.tournaments set status = 'ongoing', updated_at = now()
  where id = v_tournament_id and status in ('registration','check_in');

  return v_round_id;
end;
$$;

-- Publish a complete round. The browser sends only the proposed pairings;
-- this SECURITY DEFINER function validates organizer authority, tournament
-- membership, no duplicate player, no self-pairing, and then writes atomically.
create or replace function public.publish_round_pairings(
  p_round_id uuid,
  p_pairings jsonb,
  p_override_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_round_status public.round_status;
  v_pairing jsonb;
  v_status public.pairing_status;
  v_entry_a uuid;
  v_entry_b uuid;
  v_match_id uuid;
  v_match_number integer := 0;
  v_order integer := 0;
  v_count integer := 0;
  v_best_of smallint := 3;
  v_stage_type public.stage_type;
  v_round_number smallint;
  v_tournament_format public.tournament_format;
  v_actor uuid := auth.uid();
  v_override boolean := false;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select t.id, t.organizer_id, r.status, t.best_of, s.stage_type, r.round_number, t.format
    into v_tournament_id, v_organizer_id, v_round_status, v_best_of, v_stage_type, v_round_number, v_tournament_format
  from public.tournament_rounds r
  join public.tournament_stages s on s.id = r.stage_id
  join public.tournaments t on t.id = s.tournament_id
  where r.id = p_round_id
  for update of r;

  if v_tournament_id is null then
    raise exception 'Round not found';
  end if;
  if v_organizer_id <> v_actor and not public.has_role('admin') and not public.has_role('judge') then
    raise exception 'Only the organizer, judge, or admin may publish pairings';
  end if;
  if v_round_status <> 'pending' then
    raise exception 'Pairings can only be published for a pending round';
  end if;
  if jsonb_typeof(p_pairings) <> 'array' or jsonb_array_length(p_pairings) = 0 then
    raise exception 'Pairings must be a non-empty JSON array';
  end if;

  -- Validate every participant belongs to this tournament and is active.
  if exists (
    select 1
    from jsonb_array_elements(p_pairings) p
    cross join lateral (
      values (nullif(p->>'entry_a', '')::uuid),
             (nullif(p->>'entry_b', '')::uuid)
    ) v(entry_id)
    where v.entry_id is not null
      and not exists (
        select 1 from public.tournament_entries e
        where e.id = v.entry_id
          and e.tournament_id = v_tournament_id
          and e.participation_status = 'active'
      )
  ) then
    raise exception 'Every paired player must be an active entry in this tournament';
  end if;

  -- A player may appear once at most, including byes.
  if exists (
    select v.entry_id
    from jsonb_array_elements(p_pairings) p
    cross join lateral (
      values (nullif(p->>'entry_a', '')::uuid),
             (nullif(p->>'entry_b', '')::uuid)
    ) v(entry_id)
    where v.entry_id is not null
    group by v.entry_id
    having count(*) > 1
  ) then
    raise exception 'A player appears in more than one pairing';
  end if;

  -- Swiss and a first-round single-elimination bracket must include all eligible players.
  -- Later elimination rounds intentionally contain only players who advanced.
  if v_stage_type = 'swiss'
     or (v_stage_type = 'single_elimination' and v_round_number = 1 and v_tournament_format = 'single_elimination') then
    if (
      select count(*)
      from jsonb_array_elements(p_pairings) p
      cross join lateral (
        values (nullif(p->>'entry_a', '')::uuid),
               (nullif(p->>'entry_b', '')::uuid)
      ) v(entry_id)
      where v.entry_id is not null
    ) <> (
      select count(*) from public.tournament_entries e
      where e.tournament_id = v_tournament_id and e.participation_status = 'active'
    ) then
      raise exception 'Every eligible player must appear exactly once in the published pairings';
    end if;
  end if;

  for v_pairing in select value from jsonb_array_elements(p_pairings)
  loop
    v_status := coalesce(nullif(v_pairing->>'pairing_status',''), 'paired')::public.pairing_status;
    v_entry_a := nullif(v_pairing->>'entry_a', '')::uuid;
    v_entry_b := nullif(v_pairing->>'entry_b', '')::uuid;
    v_order := v_order + 1;

    if v_status = 'paired' then
      if v_entry_a is null or v_entry_b is null or v_entry_a = v_entry_b then
        raise exception 'A paired match requires two different players';
      end if;

      v_match_number := v_match_number + 1;
      insert into public.matches (round_id, match_number, status, best_of)
      values (p_round_id, v_match_number, 'pending', v_best_of)
      returning id into v_match_id;

      insert into public.match_participants (match_id, entry_id, side)
      values (v_match_id, v_entry_a, 1), (v_match_id, v_entry_b, 2);

      insert into public.match_team_snapshots (match_id, entry_id, team_data)
      select v_match_id, e.id, e.submitted_team_snapshot
      from public.tournament_entries e
      where e.id in (v_entry_a, v_entry_b);

      insert into public.round_pairings (
        round_id, match_id, entry_a, entry_b, pairing_status, pairing_order,
        pairing_source, override_reason, override_by
      )
      values (
        p_round_id, v_match_id, v_entry_a, v_entry_b, 'paired', v_order,
        case when coalesce(p_override_reason,'') <> '' then 'admin_override' else 'system' end,
        nullif(p_override_reason,''), case when coalesce(p_override_reason,'') <> '' then v_actor else null end
      );
    elsif v_status = 'bye' then
      if (v_entry_a is null) = (v_entry_b is null) then
        raise exception 'A bye requires exactly one player';
      end if;
      insert into public.round_pairings (
        round_id, entry_a, entry_b, pairing_status, pairing_order,
        pairing_source, override_reason, override_by
      )
      values (
        p_round_id, v_entry_a, v_entry_b, 'bye', v_order,
        case when coalesce(p_override_reason,'') <> '' then 'admin_override' else 'system' end,
        nullif(p_override_reason,''), case when coalesce(p_override_reason,'') <> '' then v_actor else null end
      );
    else
      raise exception 'Only paired and bye pairings may be published';
    end if;

    if coalesce(p_override_reason,'') <> '' then
      v_override := true;
    end if;
    v_count := v_count + 1;
  end loop;

  update public.tournament_rounds
  set status = 'pairings_published', pairings_published_at = now()
  where id = p_round_id;

  insert into public.tournament_audit_logs
    (tournament_id, actor_id, action, target_type, target_id, reason, after_data)
  values (
    v_tournament_id, v_actor, 'publish_pairings', 'round', p_round_id,
    nullif(p_override_reason,''),
    jsonb_build_object('pairing_count', v_count, 'override', v_override)
  );

  return jsonb_build_object('round_id', p_round_id, 'pairing_count', v_count);
end;
$$;

-- Players submit a proposed result; the result is not official until a host/judge
-- accepts it through resolve_match_report.
create or replace function public.report_match_result(
  p_match_id uuid,
  p_winner_entry_id uuid,
  p_score_a smallint,
  p_score_b smallint,
  p_report_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;
  if p_score_a < 0 or p_score_b < 0 then
    raise exception 'Scores cannot be negative';
  end if;
  if not exists (
    select 1
    from public.match_participants mp
    join public.tournament_entries e on e.id = mp.entry_id
    where mp.match_id = p_match_id and e.user_id = v_actor
  ) then
    raise exception 'Only a player assigned to this match may report the result';
  end if;
  if p_winner_entry_id is not null and not exists (
    select 1 from public.match_participants mp
    where mp.match_id = p_match_id and mp.entry_id = p_winner_entry_id
  ) then
    raise exception 'Winner must be one of the two match participants';
  end if;
  if not exists (select 1 from public.matches m where m.id = p_match_id and m.status in ('pending','reported','disputed')) then
    raise exception 'This match is not accepting a new report';
  end if;
  if exists (
    select 1 from public.match_reports mr
    where mr.match_id = p_match_id and mr.status = 'pending'
  ) then
    raise exception 'A pending result report already exists for this match';
  end if;

  insert into public.match_reports (
    match_id, reported_by, reported_winner_entry_id,
    reported_score_a, reported_score_b, report_note
  )
  values (
    p_match_id, v_actor, p_winner_entry_id, p_score_a, p_score_b, p_report_note
  )
  returning id into v_report_id;

  update public.matches set status = 'reported', updated_at = now() where id = p_match_id;
  return v_report_id;
end;
$$;

-- Organizer/judge confirmation is the only path that writes official match results.
create or replace function public.resolve_match_report(
  p_report_id uuid,
  p_accept boolean,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.match_reports%rowtype;
  v_match public.matches%rowtype;
  v_tournament_id uuid;
  v_stage_id uuid;
  v_round_id uuid;
  v_round_number smallint;
  v_swiss_rounds smallint;
  v_stage_type public.stage_type;
  v_format public.tournament_format;
  v_organizer_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select mr.* into v_report
  from public.match_reports mr
  where mr.id = p_report_id
  for update;
  if v_report.id is null then
    raise exception 'Match report not found';
  end if;
  if v_report.status <> 'pending' then
    raise exception 'This report has already been resolved';
  end if;

  select m.* into v_match from public.matches m where m.id = v_report.match_id for update;
  select t.id, t.organizer_id, s.id, r.id, r.round_number,
         t.swiss_rounds, s.stage_type, t.format
    into v_tournament_id, v_organizer_id, v_stage_id, v_round_id,
         v_round_number, v_swiss_rounds, v_stage_type, v_format
  from public.tournaments t
  join public.tournament_stages s on s.tournament_id = t.id
  join public.tournament_rounds r on r.stage_id = s.id
  where r.id = v_match.round_id
  limit 1;

  if v_actor <> v_organizer_id
     and not public.has_role('judge')
     and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may resolve a match report';
  end if;

  if p_accept then
    if v_report.reported_winner_entry_id is null and exists (
      select 1
      from public.tournament_stages s
      join public.tournament_rounds r on r.stage_id = s.id
      where r.id = v_match.round_id and s.stage_type = 'single_elimination'
    ) then
      raise exception 'Elimination matches require a declared winner. Reject this report or submit a judge decision.';
    end if;

    insert into public.match_results (
      match_id, winner_entry_id, result_type, score_entry_a, score_entry_b,
      reported_by, confirmed_by, confirmed_at, judge_note
    )
    values (
      v_report.match_id, v_report.reported_winner_entry_id, 'normal',
      v_report.reported_score_a, v_report.reported_score_b,
      v_report.reported_by, v_actor, now(), p_reason
    )
    on conflict (match_id) do update set
      winner_entry_id = excluded.winner_entry_id,
      result_type = excluded.result_type,
      score_entry_a = excluded.score_entry_a,
      score_entry_b = excluded.score_entry_b,
      reported_by = excluded.reported_by,
      confirmed_by = excluded.confirmed_by,
      confirmed_at = excluded.confirmed_at,
      judge_note = excluded.judge_note;

    update public.match_reports set status = 'accepted' where id = p_report_id;
    update public.matches set status = 'completed', updated_at = now() where id = v_report.match_id;
    perform public.recalculate_tournament_standings(v_tournament_id, v_stage_id);

    if not exists (
      select 1 from public.matches m
      where m.round_id = v_round_id and m.status <> 'completed'
    ) then
      update public.tournament_rounds set status = 'completed', completed_at = now()
      where id = v_round_id;

      insert into public.standings_history
        (round_id, entry_id, match_points, wins, losses, draws, byes, rank, tiebreakers)
      select v_round_id, ts.entry_id, ts.match_points, ts.wins, ts.losses,
             ts.draws, ts.byes, ts.rank,
             jsonb_build_object('omw_percent', ts.omw_percent, 'oowm_percent', ts.oowm_percent)
      from public.tournament_standings ts
      where ts.stage_id = v_stage_id
      on conflict (round_id, entry_id) do update set
        match_points = excluded.match_points,
        wins = excluded.wins,
        losses = excluded.losses,
        draws = excluded.draws,
        byes = excluded.byes,
        rank = excluded.rank,
        tiebreakers = excluded.tiebreakers,
        captured_at = now();

      if v_stage_type = 'swiss'
         and (v_swiss_rounds is null or v_round_number >= v_swiss_rounds) then
        update public.tournament_stages set status = 'completed' where id = v_stage_id;
        if v_format = 'swiss' then
          update public.tournaments set status = 'completed', updated_at = now()
          where id = v_tournament_id;
        end if;
      elsif v_stage_type = 'single_elimination'
         and (
           select count(*) from public.round_pairings rp
           where rp.round_id = v_round_id
         ) = 1 then
        update public.tournament_stages set status = 'completed' where id = v_stage_id;
        update public.tournaments set status = 'completed', updated_at = now()
        where id = v_tournament_id;
      end if;
    end if;
  else
    update public.match_reports set status = 'rejected' where id = p_report_id;
    update public.matches set status = 'disputed', updated_at = now() where id = v_report.match_id;
  end if;

  insert into public.tournament_audit_logs
    (tournament_id, actor_id, action, target_type, target_id, reason, before_data, after_data)
  values (
    v_tournament_id, v_actor,
    case when p_accept then 'confirm_match_result' else 'reject_match_report' end,
    'match_report', p_report_id, p_reason,
    jsonb_build_object('status', v_report.status),
    jsonb_build_object('status', case when p_accept then 'accepted' else 'rejected' end)
  );

  return jsonb_build_object('report_id', p_report_id, 'accepted', p_accept);
end;
$$;

create or replace function public.recalculate_tournament_standings(
  p_tournament_id uuid,
  p_stage_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_win_points smallint;
  v_draw_points smallint;
  v_loss_points smallint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not public.is_tournament_organizer(p_tournament_id)
     and not public.has_role('judge')
     and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may recalculate standings';
  end if;

  select win_points, draw_points, loss_points
    into v_win_points, v_draw_points, v_loss_points
  from public.tournaments where id = p_tournament_id;

  delete from public.tournament_standings ts
  using public.tournament_entries e
  where ts.stage_id = p_stage_id
    and ts.entry_id = e.id
    and e.tournament_id = p_tournament_id
    and e.participation_status <> 'active';

  with entry_results as (
    select
      e.id as entry_id,
      count(*) filter (where mr.winner_entry_id = e.id)::integer as wins,
      count(*) filter (where mr.winner_entry_id is not null and mr.winner_entry_id <> e.id)::integer as losses,
      count(*) filter (where mr.match_id is not null and mr.winner_entry_id is null)::integer as draws
    from public.tournament_entries e
    left join public.match_participants mp on mp.entry_id = e.id
    left join public.matches m on m.id = mp.match_id
    left join public.tournament_rounds r on r.id = m.round_id and r.stage_id = p_stage_id
    left join public.match_results mr on mr.match_id = m.id
    where e.tournament_id = p_tournament_id
      and e.participation_status = 'active'
      and (m.id is null or r.id is not null)
    group by e.id
  ),
  bye_results as (
    select coalesce(rp.entry_a, rp.entry_b) as entry_id, count(*)::integer as byes
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'bye'
    group by coalesce(rp.entry_a, rp.entry_b)
  ),
  base as (
    select
      er.entry_id, er.wins, er.losses, er.draws, coalesce(br.byes,0) as byes,
      er.wins * v_win_points + er.draws * v_draw_points + er.losses * v_loss_points + coalesce(br.byes,0) * v_win_points as points,
      (er.wins + er.draws * 0.5 + coalesce(br.byes,0))::numeric
        / greatest(er.wins + er.losses + er.draws + coalesce(br.byes,0), 1) as mwr
    from entry_results er
    left join bye_results br on br.entry_id = er.entry_id
  ),
  opponents as (
    select rp.entry_a as entry_id, rp.entry_b as opponent_id
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'paired'
    union all
    select rp.entry_b as entry_id, rp.entry_a as opponent_id
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'paired'
  ),
  omw as (
    select o.entry_id, avg(greatest(0.25, b.mwr)) as omw
    from opponents o
    join base b on b.entry_id = o.opponent_id
    group by o.entry_id
  ),
  ranked as (
    select
      b.*,
      coalesce(o.omw, 0)::numeric(6,5) as omw,
      row_number() over (
        order by b.points desc, coalesce(o.omw,0) desc, b.wins desc, b.losses asc, b.entry_id
      )::integer as rank
    from base b
    left join omw o on o.entry_id = b.entry_id
  )
  insert into public.tournament_standings (
    tournament_id, stage_id, entry_id, match_points,
    wins, losses, draws, byes, omw_percent, rank, updated_at
  )
  select
    p_tournament_id, p_stage_id, entry_id, points,
    wins, losses, draws, byes, omw, rank, now()
  from ranked
  on conflict (stage_id, entry_id) do update set
    match_points = excluded.match_points,
    wins = excluded.wins,
    losses = excluded.losses,
    draws = excluded.draws,
    byes = excluded.byes,
    omw_percent = excluded.omw_percent,
    rank = excluded.rank,
    updated_at = now();
end;
$$;

-- Organizer-only pairing override. It is permitted only before any result/report
-- has been filed; the whole delete-and-republish transaction rolls back on failure.
create or replace function public.override_round_pairings(
  p_round_id uuid,
  p_pairings jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;
  if coalesce(trim(p_reason),'') = '' then
    raise exception 'An override reason is required';
  end if;

  select t.id, t.organizer_id
    into v_tournament_id, v_organizer_id
  from public.tournament_rounds r
  join public.tournament_stages s on s.id = r.stage_id
  join public.tournaments t on t.id = s.tournament_id
  where r.id = p_round_id
  for update of r;

  if v_tournament_id is null then
    raise exception 'Round not found';
  end if;
  if v_actor <> v_organizer_id and not public.has_role('judge') and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may override pairings';
  end if;
  if exists (
    select 1
    from public.matches m
    left join public.match_results mr on mr.match_id = m.id
    left join public.match_reports rep on rep.match_id = m.id
    where m.round_id = p_round_id
      and (mr.id is not null or rep.id is not null)
  ) then
    raise exception 'Pairings cannot be changed after a result report has been submitted';
  end if;

  delete from public.matches where round_id = p_round_id;
  delete from public.round_pairings where round_id = p_round_id;
  update public.tournament_rounds
  set status = 'pending', pairings_published_at = null
  where id = p_round_id;

  return public.publish_round_pairings(p_round_id, p_pairings, trim(p_reason));
end;
$$;

-- Withdraw/disqualify an entry. A reason is mandatory and unfinished current-round
-- matches must be resolved first. The change is audited and affects future pairings.
create or replace function public.set_tournament_entry_status(
  p_entry_id uuid,
  p_new_status public.participation_status,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.tournament_entries%rowtype;
  v_tournament public.tournaments%rowtype;
  v_actor uuid := auth.uid();
  v_stage record;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;
  if p_new_status not in ('withdrawn','disqualified') then
    raise exception 'Only withdrawn or disqualified status is allowed';
  end if;
  if coalesce(trim(p_reason),'') = '' then
    raise exception 'A reason is required';
  end if;

  select * into v_entry
  from public.tournament_entries
  where id = p_entry_id
  for update;
  if v_entry.id is null then
    raise exception 'Tournament entry not found';
  end if;

  select * into v_tournament from public.tournaments where id = v_entry.tournament_id;
  if v_actor <> v_tournament.organizer_id and not public.has_role('judge') and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may change entry status';
  end if;
  if v_entry.participation_status <> 'active' then
    raise exception 'This entry is no longer active';
  end if;
  if exists (
    select 1
    from public.match_participants mp
    join public.matches m on m.id = mp.match_id
    join public.tournament_rounds r on r.id = m.round_id
    join public.tournament_stages s on s.id = r.stage_id
    where mp.entry_id = p_entry_id
      and s.tournament_id = v_entry.tournament_id
      and m.status <> 'completed'
  ) then
    raise exception 'Resolve the player’s current round match before withdrawing or disqualifying';
  end if;

  update public.tournament_entries
  set participation_status = p_new_status,
      status_reason = trim(p_reason),
      withdrawn_at = case when p_new_status = 'withdrawn' then now() else withdrawn_at end,
      disqualified_at = case when p_new_status = 'disqualified' then now() else disqualified_at end
  where id = p_entry_id;

  for v_stage in
    select id from public.tournament_stages where tournament_id = v_entry.tournament_id
  loop
    perform public.recalculate_tournament_standings(v_entry.tournament_id, v_stage.id);
  end loop;

  insert into public.tournament_audit_logs
    (tournament_id, actor_id, action, target_type, target_id, reason, before_data, after_data)
  values (
    v_entry.tournament_id, v_actor,
    case when p_new_status = 'withdrawn' then 'withdraw_entry' else 'disqualify_entry' end,
    'tournament_entry', p_entry_id, trim(p_reason),
    jsonb_build_object('participation_status', v_entry.participation_status),
    jsonb_build_object('participation_status', p_new_status)
  );

  return jsonb_build_object('entry_id', p_entry_id, 'status', p_new_status);
end;
$$;

-- SECURITY DEFINER RPCs must never remain executable by PUBLIC/anon.
revoke all on function public.create_tournament_round(uuid, smallint) from public, anon;
revoke all on function public.publish_round_pairings(uuid, jsonb, text) from public, anon;
revoke all on function public.override_round_pairings(uuid, jsonb, text) from public, anon;
revoke all on function public.report_match_result(uuid, uuid, smallint, smallint, text) from public, anon;
revoke all on function public.resolve_match_report(uuid, boolean, text) from public, anon;
revoke all on function public.set_tournament_entry_status(uuid, public.participation_status, text) from public, anon;
revoke all on function public.recalculate_tournament_standings(uuid, uuid) from public, anon;

grant execute on function public.create_tournament_round(uuid, smallint) to authenticated;
grant execute on function public.publish_round_pairings(uuid, jsonb, text) to authenticated;
grant execute on function public.override_round_pairings(uuid, jsonb, text) to authenticated;
grant execute on function public.report_match_result(uuid, uuid, smallint, smallint, text) to authenticated;
grant execute on function public.resolve_match_report(uuid, boolean, text) to authenticated;
grant execute on function public.set_tournament_entry_status(uuid, public.participation_status, text) to authenticated;
grant execute on function public.recalculate_tournament_standings(uuid, uuid) to authenticated;
grant execute on function public.recalculate_tournament_standings(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
 or i.value::integer > 31
    ) then
      raise exception 'Each IV stat must be between 0 and 31';
    end if;
  end loop;

  insert into public.tournament_entries (
    tournament_id, user_id, team_version_id, submitted_team_snapshot,
    participation_status
  )
  values (
    p_tournament_id, v_actor, p_team_version_id,
    v_team_version.team_data, 'active'
  )
  returning id into v_entry_id;

  return v_entry_id;
end;
$$;

-- Create the next round through a trusted operation; clients have no direct INSERT grant
-- on tournament_rounds and cannot skip an unfinished round.
create or replace function public.create_tournament_round(
  p_stage_id uuid,
  p_round_number smallint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round_id uuid;
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_stage_order smallint;
  v_stage_type public.stage_type;
  v_tournament_format public.tournament_format;
  v_swiss_rounds smallint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select t.id, t.organizer_id, s.stage_order, s.stage_type, t.swiss_rounds, t.format
    into v_tournament_id, v_organizer_id, v_stage_order, v_stage_type, v_swiss_rounds, v_tournament_format
  from public.tournament_stages s
  join public.tournaments t on t.id = s.tournament_id
  where s.id = p_stage_id;

  if v_tournament_id is null then
    raise exception 'Tournament stage not found';
  end if;
  if v_organizer_id <> auth.uid() and not public.has_role('admin') and not public.has_role('judge') then
    raise exception 'Only the organizer, judge, or admin may create a round';
  end if;
  if p_round_number < 1 then
    raise exception 'Round number must be positive';
  end if;
  if exists (
    select 1 from public.tournament_rounds
    where stage_id = p_stage_id and round_number = p_round_number
  ) then
    raise exception 'This round already exists';
  end if;
  if exists (
    select 1 from public.tournament_rounds
    where stage_id = p_stage_id
      and round_number < p_round_number
      and status <> 'completed'
  ) then
    raise exception 'Complete the previous round before creating another';
  end if;
  if v_stage_type = 'swiss' and v_swiss_rounds is not null and p_round_number > v_swiss_rounds then
    raise exception 'Configured Swiss round count has been reached';
  end if;
  if v_stage_type = 'single_elimination' and exists (
    select 1
    from public.tournament_stages previous_stage
    where previous_stage.tournament_id = v_tournament_id
      and previous_stage.stage_order < v_stage_order
      and previous_stage.status <> 'completed'
  ) then
    raise exception 'The previous tournament stage must be completed first';
  end if;

  insert into public.tournament_rounds (stage_id, round_number, status)
  values (p_stage_id, p_round_number, 'pending')
  returning id into v_round_id;

  update public.tournament_stages set status = 'ongoing'
  where id = p_stage_id and status = 'pending';
  update public.tournaments set status = 'ongoing', updated_at = now()
  where id = v_tournament_id and status in ('registration','check_in');

  return v_round_id;
end;
$$;

-- Publish a complete round. The browser sends only the proposed pairings;
-- this SECURITY DEFINER function validates organizer authority, tournament
-- membership, no duplicate player, no self-pairing, and then writes atomically.
create or replace function public.publish_round_pairings(
  p_round_id uuid,
  p_pairings jsonb,
  p_override_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_round_status public.round_status;
  v_pairing jsonb;
  v_status public.pairing_status;
  v_entry_a uuid;
  v_entry_b uuid;
  v_match_id uuid;
  v_match_number integer := 0;
  v_order integer := 0;
  v_count integer := 0;
  v_best_of smallint := 3;
  v_stage_type public.stage_type;
  v_round_number smallint;
  v_tournament_format public.tournament_format;
  v_actor uuid := auth.uid();
  v_override boolean := false;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select t.id, t.organizer_id, r.status, t.best_of, s.stage_type, r.round_number, t.format
    into v_tournament_id, v_organizer_id, v_round_status, v_best_of, v_stage_type, v_round_number, v_tournament_format
  from public.tournament_rounds r
  join public.tournament_stages s on s.id = r.stage_id
  join public.tournaments t on t.id = s.tournament_id
  where r.id = p_round_id
  for update of r;

  if v_tournament_id is null then
    raise exception 'Round not found';
  end if;
  if v_organizer_id <> v_actor and not public.has_role('admin') and not public.has_role('judge') then
    raise exception 'Only the organizer, judge, or admin may publish pairings';
  end if;
  if v_round_status <> 'pending' then
    raise exception 'Pairings can only be published for a pending round';
  end if;
  if jsonb_typeof(p_pairings) <> 'array' or jsonb_array_length(p_pairings) = 0 then
    raise exception 'Pairings must be a non-empty JSON array';
  end if;

  -- Validate every participant belongs to this tournament and is active.
  if exists (
    select 1
    from jsonb_array_elements(p_pairings) p
    cross join lateral (
      values (nullif(p->>'entry_a', '')::uuid),
             (nullif(p->>'entry_b', '')::uuid)
    ) v(entry_id)
    where v.entry_id is not null
      and not exists (
        select 1 from public.tournament_entries e
        where e.id = v.entry_id
          and e.tournament_id = v_tournament_id
          and e.participation_status = 'active'
      )
  ) then
    raise exception 'Every paired player must be an active entry in this tournament';
  end if;

  -- A player may appear once at most, including byes.
  if exists (
    select v.entry_id
    from jsonb_array_elements(p_pairings) p
    cross join lateral (
      values (nullif(p->>'entry_a', '')::uuid),
             (nullif(p->>'entry_b', '')::uuid)
    ) v(entry_id)
    where v.entry_id is not null
    group by v.entry_id
    having count(*) > 1
  ) then
    raise exception 'A player appears in more than one pairing';
  end if;

  -- Swiss and a first-round single-elimination bracket must include all eligible players.
  -- Later elimination rounds intentionally contain only players who advanced.
  if v_stage_type = 'swiss'
     or (v_stage_type = 'single_elimination' and v_round_number = 1 and v_tournament_format = 'single_elimination') then
    if (
      select count(*)
      from jsonb_array_elements(p_pairings) p
      cross join lateral (
        values (nullif(p->>'entry_a', '')::uuid),
               (nullif(p->>'entry_b', '')::uuid)
      ) v(entry_id)
      where v.entry_id is not null
    ) <> (
      select count(*) from public.tournament_entries e
      where e.tournament_id = v_tournament_id and e.participation_status = 'active'
    ) then
      raise exception 'Every eligible player must appear exactly once in the published pairings';
    end if;
  end if;

  for v_pairing in select value from jsonb_array_elements(p_pairings)
  loop
    v_status := coalesce(nullif(v_pairing->>'pairing_status',''), 'paired')::public.pairing_status;
    v_entry_a := nullif(v_pairing->>'entry_a', '')::uuid;
    v_entry_b := nullif(v_pairing->>'entry_b', '')::uuid;
    v_order := v_order + 1;

    if v_status = 'paired' then
      if v_entry_a is null or v_entry_b is null or v_entry_a = v_entry_b then
        raise exception 'A paired match requires two different players';
      end if;

      v_match_number := v_match_number + 1;
      insert into public.matches (round_id, match_number, status, best_of)
      values (p_round_id, v_match_number, 'pending', v_best_of)
      returning id into v_match_id;

      insert into public.match_participants (match_id, entry_id, side)
      values (v_match_id, v_entry_a, 1), (v_match_id, v_entry_b, 2);

      insert into public.match_team_snapshots (match_id, entry_id, team_data)
      select v_match_id, e.id, e.submitted_team_snapshot
      from public.tournament_entries e
      where e.id in (v_entry_a, v_entry_b);

      insert into public.round_pairings (
        round_id, match_id, entry_a, entry_b, pairing_status, pairing_order,
        pairing_source, override_reason, override_by
      )
      values (
        p_round_id, v_match_id, v_entry_a, v_entry_b, 'paired', v_order,
        case when coalesce(p_override_reason,'') <> '' then 'admin_override' else 'system' end,
        nullif(p_override_reason,''), case when coalesce(p_override_reason,'') <> '' then v_actor else null end
      );
    elsif v_status = 'bye' then
      if (v_entry_a is null) = (v_entry_b is null) then
        raise exception 'A bye requires exactly one player';
      end if;
      insert into public.round_pairings (
        round_id, entry_a, entry_b, pairing_status, pairing_order,
        pairing_source, override_reason, override_by
      )
      values (
        p_round_id, v_entry_a, v_entry_b, 'bye', v_order,
        case when coalesce(p_override_reason,'') <> '' then 'admin_override' else 'system' end,
        nullif(p_override_reason,''), case when coalesce(p_override_reason,'') <> '' then v_actor else null end
      );
    else
      raise exception 'Only paired and bye pairings may be published';
    end if;

    if coalesce(p_override_reason,'') <> '' then
      v_override := true;
    end if;
    v_count := v_count + 1;
  end loop;

  update public.tournament_rounds
  set status = 'pairings_published', pairings_published_at = now()
  where id = p_round_id;

  insert into public.tournament_audit_logs
    (tournament_id, actor_id, action, target_type, target_id, reason, after_data)
  values (
    v_tournament_id, v_actor, 'publish_pairings', 'round', p_round_id,
    nullif(p_override_reason,''),
    jsonb_build_object('pairing_count', v_count, 'override', v_override)
  );

  return jsonb_build_object('round_id', p_round_id, 'pairing_count', v_count);
end;
$$;

-- Players submit a proposed result; the result is not official until a host/judge
-- accepts it through resolve_match_report.
create or replace function public.report_match_result(
  p_match_id uuid,
  p_winner_entry_id uuid,
  p_score_a smallint,
  p_score_b smallint,
  p_report_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;
  if p_score_a < 0 or p_score_b < 0 then
    raise exception 'Scores cannot be negative';
  end if;
  if not exists (
    select 1
    from public.match_participants mp
    join public.tournament_entries e on e.id = mp.entry_id
    where mp.match_id = p_match_id and e.user_id = v_actor
  ) then
    raise exception 'Only a player assigned to this match may report the result';
  end if;
  if p_winner_entry_id is not null and not exists (
    select 1 from public.match_participants mp
    where mp.match_id = p_match_id and mp.entry_id = p_winner_entry_id
  ) then
    raise exception 'Winner must be one of the two match participants';
  end if;
  if not exists (select 1 from public.matches m where m.id = p_match_id and m.status in ('pending','reported','disputed')) then
    raise exception 'This match is not accepting a new report';
  end if;
  if exists (
    select 1 from public.match_reports mr
    where mr.match_id = p_match_id and mr.status = 'pending'
  ) then
    raise exception 'A pending result report already exists for this match';
  end if;

  insert into public.match_reports (
    match_id, reported_by, reported_winner_entry_id,
    reported_score_a, reported_score_b, report_note
  )
  values (
    p_match_id, v_actor, p_winner_entry_id, p_score_a, p_score_b, p_report_note
  )
  returning id into v_report_id;

  update public.matches set status = 'reported', updated_at = now() where id = p_match_id;
  return v_report_id;
end;
$$;

-- Organizer/judge confirmation is the only path that writes official match results.
create or replace function public.resolve_match_report(
  p_report_id uuid,
  p_accept boolean,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.match_reports%rowtype;
  v_match public.matches%rowtype;
  v_tournament_id uuid;
  v_stage_id uuid;
  v_round_id uuid;
  v_round_number smallint;
  v_swiss_rounds smallint;
  v_stage_type public.stage_type;
  v_format public.tournament_format;
  v_organizer_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select mr.* into v_report
  from public.match_reports mr
  where mr.id = p_report_id
  for update;
  if v_report.id is null then
    raise exception 'Match report not found';
  end if;
  if v_report.status <> 'pending' then
    raise exception 'This report has already been resolved';
  end if;

  select m.* into v_match from public.matches m where m.id = v_report.match_id for update;
  select t.id, t.organizer_id, s.id, r.id, r.round_number,
         t.swiss_rounds, s.stage_type, t.format
    into v_tournament_id, v_organizer_id, v_stage_id, v_round_id,
         v_round_number, v_swiss_rounds, v_stage_type, v_format
  from public.tournaments t
  join public.tournament_stages s on s.tournament_id = t.id
  join public.tournament_rounds r on r.stage_id = s.id
  where r.id = v_match.round_id
  limit 1;

  if v_actor <> v_organizer_id
     and not public.has_role('judge')
     and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may resolve a match report';
  end if;

  if p_accept then
    if v_report.reported_winner_entry_id is null and exists (
      select 1
      from public.tournament_stages s
      join public.tournament_rounds r on r.stage_id = s.id
      where r.id = v_match.round_id and s.stage_type = 'single_elimination'
    ) then
      raise exception 'Elimination matches require a declared winner. Reject this report or submit a judge decision.';
    end if;

    insert into public.match_results (
      match_id, winner_entry_id, result_type, score_entry_a, score_entry_b,
      reported_by, confirmed_by, confirmed_at, judge_note
    )
    values (
      v_report.match_id, v_report.reported_winner_entry_id, 'normal',
      v_report.reported_score_a, v_report.reported_score_b,
      v_report.reported_by, v_actor, now(), p_reason
    )
    on conflict (match_id) do update set
      winner_entry_id = excluded.winner_entry_id,
      result_type = excluded.result_type,
      score_entry_a = excluded.score_entry_a,
      score_entry_b = excluded.score_entry_b,
      reported_by = excluded.reported_by,
      confirmed_by = excluded.confirmed_by,
      confirmed_at = excluded.confirmed_at,
      judge_note = excluded.judge_note;

    update public.match_reports set status = 'accepted' where id = p_report_id;
    update public.matches set status = 'completed', updated_at = now() where id = v_report.match_id;
    perform public.recalculate_tournament_standings(v_tournament_id, v_stage_id);

    if not exists (
      select 1 from public.matches m
      where m.round_id = v_round_id and m.status <> 'completed'
    ) then
      update public.tournament_rounds set status = 'completed', completed_at = now()
      where id = v_round_id;

      insert into public.standings_history
        (round_id, entry_id, match_points, wins, losses, draws, byes, rank, tiebreakers)
      select v_round_id, ts.entry_id, ts.match_points, ts.wins, ts.losses,
             ts.draws, ts.byes, ts.rank,
             jsonb_build_object('omw_percent', ts.omw_percent, 'oowm_percent', ts.oowm_percent)
      from public.tournament_standings ts
      where ts.stage_id = v_stage_id
      on conflict (round_id, entry_id) do update set
        match_points = excluded.match_points,
        wins = excluded.wins,
        losses = excluded.losses,
        draws = excluded.draws,
        byes = excluded.byes,
        rank = excluded.rank,
        tiebreakers = excluded.tiebreakers,
        captured_at = now();

      if v_stage_type = 'swiss'
         and (v_swiss_rounds is null or v_round_number >= v_swiss_rounds) then
        update public.tournament_stages set status = 'completed' where id = v_stage_id;
        if v_format = 'swiss' then
          update public.tournaments set status = 'completed', updated_at = now()
          where id = v_tournament_id;
        end if;
      elsif v_stage_type = 'single_elimination'
         and (
           select count(*) from public.round_pairings rp
           where rp.round_id = v_round_id
         ) = 1 then
        update public.tournament_stages set status = 'completed' where id = v_stage_id;
        update public.tournaments set status = 'completed', updated_at = now()
        where id = v_tournament_id;
      end if;
    end if;
  else
    update public.match_reports set status = 'rejected' where id = p_report_id;
    update public.matches set status = 'disputed', updated_at = now() where id = v_report.match_id;
  end if;

  insert into public.tournament_audit_logs
    (tournament_id, actor_id, action, target_type, target_id, reason, before_data, after_data)
  values (
    v_tournament_id, v_actor,
    case when p_accept then 'confirm_match_result' else 'reject_match_report' end,
    'match_report', p_report_id, p_reason,
    jsonb_build_object('status', v_report.status),
    jsonb_build_object('status', case when p_accept then 'accepted' else 'rejected' end)
  );

  return jsonb_build_object('report_id', p_report_id, 'accepted', p_accept);
end;
$$;

create or replace function public.recalculate_tournament_standings(
  p_tournament_id uuid,
  p_stage_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_win_points smallint;
  v_draw_points smallint;
  v_loss_points smallint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not public.is_tournament_organizer(p_tournament_id)
     and not public.has_role('judge')
     and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may recalculate standings';
  end if;

  select win_points, draw_points, loss_points
    into v_win_points, v_draw_points, v_loss_points
  from public.tournaments where id = p_tournament_id;

  delete from public.tournament_standings ts
  using public.tournament_entries e
  where ts.stage_id = p_stage_id
    and ts.entry_id = e.id
    and e.tournament_id = p_tournament_id
    and e.participation_status <> 'active';

  with entry_results as (
    select
      e.id as entry_id,
      count(*) filter (where mr.winner_entry_id = e.id)::integer as wins,
      count(*) filter (where mr.winner_entry_id is not null and mr.winner_entry_id <> e.id)::integer as losses,
      count(*) filter (where mr.match_id is not null and mr.winner_entry_id is null)::integer as draws
    from public.tournament_entries e
    left join public.match_participants mp on mp.entry_id = e.id
    left join public.matches m on m.id = mp.match_id
    left join public.tournament_rounds r on r.id = m.round_id and r.stage_id = p_stage_id
    left join public.match_results mr on mr.match_id = m.id
    where e.tournament_id = p_tournament_id
      and e.participation_status = 'active'
      and (m.id is null or r.id is not null)
    group by e.id
  ),
  bye_results as (
    select coalesce(rp.entry_a, rp.entry_b) as entry_id, count(*)::integer as byes
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'bye'
    group by coalesce(rp.entry_a, rp.entry_b)
  ),
  base as (
    select
      er.entry_id, er.wins, er.losses, er.draws, coalesce(br.byes,0) as byes,
      er.wins * v_win_points + er.draws * v_draw_points + er.losses * v_loss_points + coalesce(br.byes,0) * v_win_points as points,
      (er.wins + er.draws * 0.5 + coalesce(br.byes,0))::numeric
        / greatest(er.wins + er.losses + er.draws + coalesce(br.byes,0), 1) as mwr
    from entry_results er
    left join bye_results br on br.entry_id = er.entry_id
  ),
  opponents as (
    select rp.entry_a as entry_id, rp.entry_b as opponent_id
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'paired'
    union all
    select rp.entry_b as entry_id, rp.entry_a as opponent_id
    from public.round_pairings rp
    join public.tournament_rounds r on r.id = rp.round_id
    where r.stage_id = p_stage_id and rp.pairing_status = 'paired'
  ),
  omw as (
    select o.entry_id, avg(greatest(0.25, b.mwr)) as omw
    from opponents o
    join base b on b.entry_id = o.opponent_id
    group by o.entry_id
  ),
  ranked as (
    select
      b.*,
      coalesce(o.omw, 0)::numeric(6,5) as omw,
      row_number() over (
        order by b.points desc, coalesce(o.omw,0) desc, b.wins desc, b.losses asc, b.entry_id
      )::integer as rank
    from base b
    left join omw o on o.entry_id = b.entry_id
  )
  insert into public.tournament_standings (
    tournament_id, stage_id, entry_id, match_points,
    wins, losses, draws, byes, omw_percent, rank, updated_at
  )
  select
    p_tournament_id, p_stage_id, entry_id, points,
    wins, losses, draws, byes, omw, rank, now()
  from ranked
  on conflict (stage_id, entry_id) do update set
    match_points = excluded.match_points,
    wins = excluded.wins,
    losses = excluded.losses,
    draws = excluded.draws,
    byes = excluded.byes,
    omw_percent = excluded.omw_percent,
    rank = excluded.rank,
    updated_at = now();
end;
$$;

-- Organizer-only pairing override. It is permitted only before any result/report
-- has been filed; the whole delete-and-republish transaction rolls back on failure.
create or replace function public.override_round_pairings(
  p_round_id uuid,
  p_pairings jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament_id uuid;
  v_organizer_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;
  if coalesce(trim(p_reason),'') = '' then
    raise exception 'An override reason is required';
  end if;

  select t.id, t.organizer_id
    into v_tournament_id, v_organizer_id
  from public.tournament_rounds r
  join public.tournament_stages s on s.id = r.stage_id
  join public.tournaments t on t.id = s.tournament_id
  where r.id = p_round_id
  for update of r;

  if v_tournament_id is null then
    raise exception 'Round not found';
  end if;
  if v_actor <> v_organizer_id and not public.has_role('judge') and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may override pairings';
  end if;
  if exists (
    select 1
    from public.matches m
    left join public.match_results mr on mr.match_id = m.id
    left join public.match_reports rep on rep.match_id = m.id
    where m.round_id = p_round_id
      and (mr.id is not null or rep.id is not null)
  ) then
    raise exception 'Pairings cannot be changed after a result report has been submitted';
  end if;

  delete from public.matches where round_id = p_round_id;
  delete from public.round_pairings where round_id = p_round_id;
  update public.tournament_rounds
  set status = 'pending', pairings_published_at = null
  where id = p_round_id;

  return public.publish_round_pairings(p_round_id, p_pairings, trim(p_reason));
end;
$$;

-- Withdraw/disqualify an entry. A reason is mandatory and unfinished current-round
-- matches must be resolved first. The change is audited and affects future pairings.
create or replace function public.set_tournament_entry_status(
  p_entry_id uuid,
  p_new_status public.participation_status,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.tournament_entries%rowtype;
  v_tournament public.tournaments%rowtype;
  v_actor uuid := auth.uid();
  v_stage record;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;
  if p_new_status not in ('withdrawn','disqualified') then
    raise exception 'Only withdrawn or disqualified status is allowed';
  end if;
  if coalesce(trim(p_reason),'') = '' then
    raise exception 'A reason is required';
  end if;

  select * into v_entry
  from public.tournament_entries
  where id = p_entry_id
  for update;
  if v_entry.id is null then
    raise exception 'Tournament entry not found';
  end if;

  select * into v_tournament from public.tournaments where id = v_entry.tournament_id;
  if v_actor <> v_tournament.organizer_id and not public.has_role('judge') and not public.has_role('admin') then
    raise exception 'Only the organizer, judge, or admin may change entry status';
  end if;
  if v_entry.participation_status <> 'active' then
    raise exception 'This entry is no longer active';
  end if;
  if exists (
    select 1
    from public.match_participants mp
    join public.matches m on m.id = mp.match_id
    join public.tournament_rounds r on r.id = m.round_id
    join public.tournament_stages s on s.id = r.stage_id
    where mp.entry_id = p_entry_id
      and s.tournament_id = v_entry.tournament_id
      and m.status <> 'completed'
  ) then
    raise exception 'Resolve the player’s current round match before withdrawing or disqualifying';
  end if;

  update public.tournament_entries
  set participation_status = p_new_status,
      status_reason = trim(p_reason),
      withdrawn_at = case when p_new_status = 'withdrawn' then now() else withdrawn_at end,
      disqualified_at = case when p_new_status = 'disqualified' then now() else disqualified_at end
  where id = p_entry_id;

  for v_stage in
    select id from public.tournament_stages where tournament_id = v_entry.tournament_id
  loop
    perform public.recalculate_tournament_standings(v_entry.tournament_id, v_stage.id);
  end loop;

  insert into public.tournament_audit_logs
    (tournament_id, actor_id, action, target_type, target_id, reason, before_data, after_data)
  values (
    v_entry.tournament_id, v_actor,
    case when p_new_status = 'withdrawn' then 'withdraw_entry' else 'disqualify_entry' end,
    'tournament_entry', p_entry_id, trim(p_reason),
    jsonb_build_object('participation_status', v_entry.participation_status),
    jsonb_build_object('participation_status', p_new_status)
  );

  return jsonb_build_object('entry_id', p_entry_id, 'status', p_new_status);
end;
$$;

-- SECURITY DEFINER RPCs must never remain executable by PUBLIC/anon.
revoke all on function public.create_tournament_round(uuid, smallint) from public, anon;
revoke all on function public.publish_round_pairings(uuid, jsonb, text) from public, anon;
revoke all on function public.override_round_pairings(uuid, jsonb, text) from public, anon;
revoke all on function public.report_match_result(uuid, uuid, smallint, smallint, text) from public, anon;
revoke all on function public.resolve_match_report(uuid, boolean, text) from public, anon;
revoke all on function public.set_tournament_entry_status(uuid, public.participation_status, text) from public, anon;
revoke all on function public.recalculate_tournament_standings(uuid, uuid) from public, anon;

grant execute on function public.create_tournament_round(uuid, smallint) to authenticated;
grant execute on function public.publish_round_pairings(uuid, jsonb, text) to authenticated;
grant execute on function public.override_round_pairings(uuid, jsonb, text) to authenticated;
grant execute on function public.report_match_result(uuid, uuid, smallint, smallint, text) to authenticated;
grant execute on function public.resolve_match_report(uuid, boolean, text) to authenticated;
grant execute on function public.set_tournament_entry_status(uuid, public.participation_status, text) to authenticated;
grant execute on function public.recalculate_tournament_standings(uuid, uuid) to authenticated;
grant execute on function public.recalculate_tournament_standings(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
