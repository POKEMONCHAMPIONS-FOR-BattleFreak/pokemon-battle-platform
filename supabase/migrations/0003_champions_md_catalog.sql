
-- PokÃ©mon Champions Regulation M-D data catalogue, snapshot 2026-12-23.
-- Additive migration. Do not rerun 0001 or 0002; existing player/tournament data is preserved.
begin;

alter table public.pokemon_forms
  add column if not exists source_slug text,
  add column if not exists base_stats jsonb not null default '{}'::jsonb,
  add column if not exists sprite_url text,
  add column if not exists sprite_id integer;

alter table public.moves add column if not exists slug text;
alter table public.abilities add column if not exists slug text;
alter table public.items add column if not exists slug text;
alter table public.natures add column if not exists slug text;

create unique index if not exists pokemon_forms_source_slug_uidx
  on public.pokemon_forms(source_slug) where source_slug is not null;
create unique index if not exists moves_slug_uidx
  on public.moves(slug) where slug is not null;
create unique index if not exists abilities_slug_uidx
  on public.abilities(slug) where slug is not null;
create unique index if not exists items_slug_uidx
  on public.items(slug) where slug is not null;
create unique index if not exists natures_slug_uidx
  on public.natures(slug) where slug is not null;

create table if not exists public.pokemon_form_abilities (
  pokemon_form_id uuid not null references public.pokemon_forms(id) on delete cascade,
  ability_id uuid not null references public.abilities(id) on delete cascade,
  slot smallint not null default 1,
  primary key (pokemon_form¶»§q«^