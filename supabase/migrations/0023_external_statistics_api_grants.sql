-- 0023: expose read-only external competitive statistics through the Supabase Data API.
-- External data writes remain service-role only.
begin;

grant select on public.external_tournaments,
  public.external_tournament_standings,
  public.pokemon_usage_snapshots,
  public.pokemon_usage_rows
to anon, authenticated;

commit;
