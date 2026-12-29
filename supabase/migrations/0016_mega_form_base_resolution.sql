-- 0016: resolve selected Mega form to its base form for roster and learnset checks.
begin;
create or replace function public.register_tournament_entry(
  p_tournament_id uuid,
  p_team_version_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_tournament public.tournaments%rowtype;
  v_team_version public.team_versions%rowtype;
  v_entry_id uuid;
  v_existing_entry_id uuid;
  v_pokemon jsonb;
  v_form_id uuid;
  v_pokemon_id uuid;
  v_item_slug text;
  v_is_mega_stone boolean;
  v_stat_total integer;
  v_move_count integer;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;

  select * into v_tournament
  from public.tournaments
  where id = p_tournament_id
  for update;

  if v_tournament.id is null then raise exception 'Tournament not found'; end if;
  if v_tournament.status <> 'registration' then raise exception 'Registration is closed'; end if;
  if v_tournament.registration_opens_at is not null
     and v_tournament.registration_opens_at > now() then
    raise exception 'Registration has not opened yet';
  end if;
  if v_tournament.registration_closes_at is not null
     and v_tournament.registration_closes_at < now() then
    raise exception 'Registration has closed';
  end if;
  select id into v_existing_entry_id
  from public.tournament_entries
  where tournament_id = p_tournament_id and user_id = v_actor
  for update;

  -- A registered player may replace their submitted team while registration is open.
  -- Once a round exists, tournament status should be ongoing and edits are rejected above.
  if v_existing_entry_id is not null and exists (
    select 1 from public.tournament_stages s
    join public.tournament_rounds r on r.stage_id = s.id
    where s.tournament_id = p_tournament_id
  ) then raise exception 'Team changes are locked after tournament rounds begin'; end if;
  if v_tournament.capacity is not null and (
    select count(*) from public.tournament_entries
    where tournament_id = p_tournament_id and participation_status = 'active'
      and user_id <> v_actor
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
    raise exception 'M-D registration requires exactly six Pokemon';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_team_version.team_data->'pokemon') p
    where coalesce(trim(p->>'species'),'') = ''
       or coalesce(trim(p->>'form'),'') = ''
  ) then
    raise exception 'All six Pokemon must be selected from the Regulation M-D catalogue';
  end if;

  -- Duplicate held items are not legal in Champions.
  if exists (
    select (p->>'item') as item_slug
    from jsonb_array_elements(v_team_version.team_data->'pokemon') p
    where coalesce(trim(p->>'item'),'') <> ''
    group by p->>'item'
    having count(*) > 1
  ) then raise exception 'Held items cannot be duplicated on a team'; end if;

  for v_pokemon in
    select value from jsonb_array_elements(v_team_version.team_data->'pokemon')
  loop
    v_form_id := null;
    v_pokemon_id := null;

    -- Resolve the selected non-Mega form. This remains the source of truth
    -- for roster eligibility and learnset validation.
    select pf.id, pf.pokemon_id into v_form_id, v_pokemon_id
    from public.pokemon_forms pf
    join public.pokemon pk on pk.id = pf.pokemon_id
    where pf.source_slug = case
        when v_pokemon->>'form' like 'mega-%'
          then substring(v_pokemon->>'form' from 6)
        else v_pokemon->>'form'
      end
      and pk.name_en = v_pokemon->>'species'
      and pf.source_slug not like 'mega-%'
      and pf.source_slug not in ('aegislash-blade','palafin-hero')
    limit 1;

    if v_form_id is null then
      raise exception 'Pokemon form is not in the Regulation M-D catalogue: %', v_pokemon->>'form';
    end if;

    if not exists (
      select 1 from public.ruleset_pokemon rp
      where rp.ruleset_id = v_tournament.ruleset_id
        and rp.pokemon_form_id = v_form_id
        and rp.restriction = 'allowed'
    ) then raise exception 'Pokemon form is not allowed by this tournament ruleset'; end if;

    -- Resolve whether the held item is a Mega Stone, and validate compatibility.
    v_item_slug := coalesce(trim(v_pokemon->>'item'),'');
    v_is_mega_stone := false;

    if v_item_slug <> '' then
      select exists (
        select 1
        from public.pokemon_mega_stones pms
        join public.items i on i.id = pms.item_id
        where i.slug = v_item_slug
      ) into v_is_mega_stone;
    end if;

    if v_is_mega_stone then
      if not exists (
        select 1
        from public.pokemon_mega_stones pms
        join public.items i on i.id = pms.item_id
        where pms.pokemon_id = v_pokemon_id
          and i.slug = v_item_slug
      ) then
        raise exception 'Mega Stone % is not compatible with %', v_item_slug, v_pokemon->>'species';
      end if;

      -- Require a corresponding Mega form in the catalogue. Multiple form
      -- rows are supported (e.g. form variants sharing a stone).
      if not exists (
        select 1
        from public.pokemon_forms mega_pf
        where mega_pf.pokemon_id = v_pokemon_id
          and mega_pf.mega_stone_slug = v_item_slug
          and mega_pf.source_slug like 'mega-%'
      ) then
        raise exception 'Mega form is missing for Mega Stone % and %', v_item_slug, v_pokemon->>'species';
      end if;
    end if;

    -- A Mega Stone switches ability validation to the matching Mega form(s).
    -- Without a Mega Stone, validate against the selected base form as before.
    if coalesce(trim(v_pokemon->>'ability'),'') = ''
       or not exists (
         select 1
         from public.ruleset_pokemon_abilities rpa
         join public.abilities a on a.id = rpa.ability_id
         where rpa.ruleset_id = v_tournament.ruleset_id
           and a.slug = v_pokemon->>'ability'
           and (
             (
               v_is_mega_stone
               and exists (
                 select 1
                 from public.pokemon_forms mega_pf
                 where mega_pf.id = rpa.pokemon_form_id
                   and mega_pf.pokemon_id = v_pokemon_id
                   and mega_pf.mega_stone_slug = v_item_slug
                   and mega_pf.source_slug like 'mega-%'
               )
             )
             or (
               not v_is_mega_stone
               and rpa.pokemon_form_id = v_form_id
             )
           )
       ) then
      raise exception 'Ability is not legal for % in this ruleset', v_pokemon->>'form';
    end if;

    if v_item_slug <> '' and not exists (
      select 1 from public.items i
      join public.ruleset_items ri on ri.item_id = i.id
      where ri.ruleset_id = v_tournament.ruleset_id
        and ri.is_allowed = true and i.slug = v_item_slug
    ) then raise exception 'Held item is not allowed by this tournament ruleset: %', v_item_slug; end if;

    if jsonb_typeof(v_pokemon->'moves') <> 'array' then
      raise exception 'Moves must be an array';
    end if;
    select count(*) into v_move_count
    from jsonb_array_elements_text(v_pokemon->'moves') m
    where coalesce(trim(m),'') <> '';
    if v_move_count > 4 then raise exception 'Each Pokemon may have at most four moves'; end if;
    if exists (
      select move_slug
      from jsonb_array_elements_text(v_pokemon->'moves') m(move_slug)
      where coalesce(trim(move_slug),'') <> ''
      group by move_slug having count(*) > 1
    ) then raise exception 'A Pokemon cannot have duplicate moves'; end if;
    if exists (
      select 1
      from jsonb_array_elements_text(v_pokemon->'moves') m(move_slug)
      where coalesce(trim(move_slug),'') <> ''
        and not exists (
          select 1 from public.pokemon_learnsets pl
          join public.moves mv on mv.id = pl.move_id
          where pl.pokemon_form_id = v_form_id and mv.slug = move_slug
        )
    ) then raise exception 'A move is not in this Pokemon form''s Champions learnset'; end if;

    if not exists (
      select 1 from public.natures n where n.slug = v_pokemon->>'nature'
    ) then raise exception 'Choose a valid Champions nature'; end if;

    if jsonb_typeof(v_pokemon->'statPoints') <> 'object' then
      raise exception 'Stat training must use the Champions stat-point system';
    end if;
    if exists (
      select 1 from jsonb_each_text(v_pokemon->'statPoints') s
      where s.key not in ('hp','atk','def','spa','spd','spe')
         or case when s.value ~ '^[0-9]+$' then s.value::integer > 32 else true end
    ) then raise exception 'Each stat-point value must be an integer from 0 to 32'; end if;
    select coalesce(sum(s.value::integer),0) into v_stat_total
    from jsonb_each_text(v_pokemon->'statPoints') s;
    if v_stat_total > 66 then raise exception 'A Pokemon cannot use more than 66 stat points'; end if;
  end loop;

  if v_existing_entry_id is not null then
    update public.tournament_entries
    set team_version_id = p_team_version_id,
        submitted_team_snapshot = v_team_version.team_data,
        participation_status = 'active'
    where id = v_existing_entry_id
    returning id into v_entry_id;
  else
    insert into public.tournament_entries (
      tournament_id, user_id, team_version_id, submitted_team_snapshot, participation_status
    ) values (
      p_tournament_id, v_actor, p_team_version_id, v_team_version.team_data, 'active'
    ) returning id into v_entry_id;
  end if;

  return v_entry_id;
end;
$function$;



-- Return only public-facing player name fields for tournament participant labels.
create or replace function public.get_tournament_player_names(p_user_ids uuid[])
returns table(id uuid, username text, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name
  from public.profiles p
  where p.id = any(coalesce(p_user_ids, array[]::uuid[]));
$$;
revoke all on function public.get_tournament_player_names(uuid[]) from public, anon;
grant execute on function public.get_tournament_player_names(uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
