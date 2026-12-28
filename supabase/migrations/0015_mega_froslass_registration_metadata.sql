-- 0015: complete Mega Froslass metadata used by M-D tournament validation.
begin;

-- Ensure the Mega Stone is associated with Froslass in the relational catalogue.
insert into public.pokemon_mega_stones (pokemon_id, item_id)
select p.id, i.id
from public.pokemon p
join public.items i on i.slug = 'froslassite'
where p.name_en = 'froslass'
  and not exists (
    select 1 from public.pokemon_mega_stones pms
    where pms.pokemon_id = p.id and pms.item_id = i.id
  );

-- Keep the Mega form linked to its dedicated stone.
update public.pokemon_forms pf
set mega_stone_slug = 'froslassite'
from public.pokemon p
where pf.pokemon_id = p.id
  and p.name_en = 'froslass'
  and pf.source_slug = 'mega-froslass';

-- Register Mega Froslass's Mega ability for rulesets in which base Froslass is allowed.
insert into public.ruleset_pokemon_abilities (ruleset_id, pokemon_form_id, ability_id)
select rp.ruleset_id, mega_pf.id, a.id
from public.pokemon p
join public.pokemon_forms base_pf on base_pf.pokemon_id = p.id and base_pf.source_slug = 'froslass'
join public.pokemon_forms mega_pf on mega_pf.pokemon_id = p.id and mega_pf.source_slug = 'mega-froslass'
join public.ruleset_pokemon rp on rp.pokemon_form_id = base_pf.id and rp.restriction = 'allowed'
join public.abilities a on a.slug = 'refrigerate'
where p.name_en = 'froslass'
  and not exists (
    select 1 from public.ruleset_pokemon_abilities existing
    where existing.ruleset_id = rp.ruleset_id
      and existing.pokemon_form_id = mega_pf.id
      and existing.ability_id = a.id
  );

notify pgrst, 'reload schema';
commit;
