-- External competitive statistics: keep community online events and official VGC events separate.
create table if not exists public.external_tournaments (
  id text primary key,
  source text not null check (source in ('public_online','official')),
  source_event_id text not null,
  name text not null,
  regulation text not null default 'M-D',
  event_date date not null,
  player_count integer not null default 0 check (player_count >= 0),
  team_count integer not null default 0 check (team_count >= 0),
  source_url text,
  imported_at timestamptz not null default now(),
  unique(source, source_event_id)
);

create table if not exists public.external_tournament_standings (
  id uuid primary key default gen_random_uuid(),
  tournament_id text not null references public.external_tournaments(id) on delete cascade,
  placement integer,
  player_name text not null,
  country_code text,
  wins integer not null default 0,
  losses integer not null default 0,
  ties integer not null default 0,
  team_data jsonb not null default '[]'::jsonb,
  source_player_id text,
  unique(tournament_id, source_player_id)
);

create table if not exists public.pokemon_usage_snapshots (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('public_online','official')),
  regulation text not null,
  period_start date not null,
  period_end date not null,
  tournament_count integer not null default 0,
  team_count integer not null default 0,
  battle_count integer not null default 0,
  imported_at timestamptz not null default now(),
  unique(source, regulation, period_start, period_end)
);

create table if not exists public.pokemon_usage_rows (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.pokemon_usage_snapshots(id) on delete cascade,
  pokemon_slug text not null,
  pokemon_name_zh text not null,
  pokemon_name_en text,
  teams_used integer not null default 0,
  usage_rate numeric(7,4) not null default 0,
  top_cut_teams integer,
  top_cut_rate numeric(7,4),
  usage_rank integer,
  previous_usage_rate numeric(7,4),
  common_items jsonb not null default '[]'::jsonb,
  common_abilities jsonb not null default '[]'::jsonb,
  common_moves jsonb not null default '[]'::jsonb,
  common_partners jsonb not null default '[]'::jsonb,
  unique(snapshot_id, pokemon_slug)
);

create index if not exists external_tournaments_source_date_idx
  on public.external_tournaments(source, regulation, event_date desc);
create index if not exists external_standings_event_rank_idx
  on public.external_tournament_standings(tournament_id, placement);
create index if not exists usage_snapshots_lookup_idx
  on public.pokemon_usage_snapshots(source, regulation, period_end desc);
create index if not exists usage_rows_rank_idx
  on public.pokemon_usage_rows(snapshot_id, usage_rank);

alter table public.external_tournaments enable row level security;
alter table public.external_tournament_standings enable row level security;
alter table public.pokemon_usage_snapshots enable row level security;
alter table public.pokemon_usage_rows enable row level security;

drop policy if exists "External tournament data is publicly readable" on public.external_tournaments;
create policy "External tournament data is publicly readable" on public.external_tournaments for select to anon, authenticated using (true);
drop policy if exists "External standings are publicly readable" on public.external_tournament_standings;
create policy "External standings are publicly readable" on public.external_tournament_standings for select to anon, authenticated using (true);
drop policy if exists "Usage snapshots are publicly readable" on public.pokemon_usage_snapshots;
create policy "Usage snapshots are publicly readable" on public.pokemon_usage_snapshots for select to anon, authenticated using (true);
drop policy if exists "Usage rows are publicly readable" on public.pokemon_usage_rows;
create policy "Usage rows are publicly readable" on public.pokemon_usage_rows for select to anon, authenticated using (true);

-- Writes are intentionally service-role only; imports must run through a trusted server-side job.
