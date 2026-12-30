-- 0025: classify usage snapshots by battle format, rank population and season.
begin;

alter table public.pokemon_usage_snapshots
  add column if not exists battle_format text not null default 'double'
    check (battle_format in ('single','double')),
  add column if not exists rank_scope text not null default 'tournament'
    check (rank_scope in ('all','high','tournament')),
  add column if not exists season text not null default 'M-D';

alter table public.pokemon_usage_snapshots
  drop constraint if exists pokemon_usage_snapshots_source_regulation_period_start_period_end_key;

alter table public.pokemon_usage_snapshots
  add constraint pokemon_usage_snapshots_dimension_period_key
  unique (source, regulation, battle_format, rank_scope, season, period_start, period_end);

create index if not exists usage_snapshots_dimensions_idx
  on public.pokemon_usage_snapshots(source, regulation, battle_format, rank_scope, season, period_end desc);

comment on column public.pokemon_usage_snapshots.battle_format is 'Battle format: single or double.';
comment on column public.pokemon_usage_snapshots.rank_scope is 'Population: all ranked players, high rank, or tournament sample.';
comment on column public.pokemon_usage_snapshots.season is 'Season/regulation label attached to this snapshot.';

commit;
