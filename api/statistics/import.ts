import { createClient } from '@supabase/supabase-js';

type Req = { method?: string; headers: Record<string, string | string[] | undefined> };
type Res = { status(code: number): Res; json(body: unknown): void; setHeader(name: string, value: string): void };

const START = '2026-12-02';
const API = 'https://play.limitlesstcg.com/api';

function collectPokemon(team: unknown): Array<{ name: string; item?: string; ability?: string; moves: string[] }> {
  const found: Array<{ name: string; item?: string; ability?: string; moves: string[] }> = [];
  const seen = new Set<string>();
  const walk = (value: unknown, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 8) return;
    if (Array.isArray(value)) { value.forEach(v => walk(v, depth + 1)); return; }
    const o = value as Record<string, unknown>;
    const candidate = [o.species, o.pokemon, o.name, o.pokemonName].find(v => typeof v === 'string' && v.trim());
    const looksLikePokemon = Boolean(candidate) && (
      'moves' in o || 'item' in o || 'ability' in o || 'species' in o || 'pokemon' in o
    );
    if (looksLikePokemon) {
      const name = String(candidate).trim();
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        const movesRaw = o.moves;
        const moves = Array.isArray(movesRaw) ? movesRaw.map(m => typeof m === 'string' ? m : String((m as Record<string, unknown>)?.name || '')).filter(Boolean) : [];
        found.push({ name, item: typeof o.item === 'string' ? o.item : undefined, ability: typeof o.ability === 'string' ? o.ability : undefined, moves });
      }
    }
    Object.values(o).forEach(v => walk(v, depth + 1));
  };
  walk(team);
  return found;
}

function getTeamList(row: Record<string, unknown>): unknown {
  return row.decklist ?? row.teamlist ?? row.team ?? null;
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'Method not allowed' });
  }
  const auth = req.headers.authorization;
  const token = Array.isArray(auth) ? auth[0] : auth;
  const queryToken = (req as any).query?.token;
  const cronAuthorized = Boolean(process.env.CRON_SECRET && token === `Bearer ${process.env.CRON_SECRET}`);
  const manualAuthorized = Boolean(process.env.MANUAL_STATISTICS_IMPORT_TOKEN && queryToken === process.env.MANUAL_STATISTICS_IMPORT_TOKEN);
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const publicKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  let signedInUserAuthorized = false;
  if (token?.startsWith('Bearer ') && supabaseUrl && publicKey) {
    try {
      const authClient = createClient(supabaseUrl, publicKey, {
        global: { headers: { Authorization: token } },
        auth: { persistSession: false, autoRefreshToken: false }
      });
      const { data, error } = await authClient.auth.getUser();
      signedInUserAuthorized = !error && Boolean(data.user);
    } catch {
      signedInUserAuthorized = false;
    }
  }
  if (!cronAuthorized && !manualAuthorized && !signedInUserAuthorized) {
    return res.status(401).json({ error: '請先登入平台帳號再執行匯入。' });
  }
  if (!supabaseUrl || !serviceKey) {
    return res.status(503).json({ error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable.' });
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const now = new Date();
  const endDate = now.toISOString().slice(0, 10);
  const allEvents: Record<string, unknown>[] = [];
  for (let page = 1; page <= 2; page++) {
    const url = new URL(`${API}/tournaments`);
    url.searchParams.set('game', 'VGC'); url.searchParams.set('limit', '50'); url.searchParams.set('page', String(page));
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Limitless tournaments API returned ${response.status}`);
    const payload = await response.json() as unknown;
    if (Array.isArray(payload)) allEvents.push(...payload as Record<string, unknown>[]);
    if (!Array.isArray(payload) || payload.length < 50) break;
  }

  // Limitless has historically labelled some early M-D events with the previous
  // format code. The M-D regulation start date is therefore the primary filter.
  const events = allEvents.filter(e => {
    const date = String(e.date || '').slice(0, 10);
    const format = String(e.format || '').toUpperCase();
    return date >= START && date <= endDate && (format === 'M-D' || format === 'MD');
  }).slice(0, 20);

  let importedTeams = 0;
  let importedPlayers = 0;
  let importedPokemon = 0;
  const usage = new Map<string, { teams: Set<string>; items: Map<string, number>; abilities: Map<string, number>; moves: Map<string, number>; partners: Map<string, number> }>();
  const errors: string[] = [];

  for (const event of events) {
    const id = String(event.id || '');
    if (!id) continue;
    const eventDate = String(event.date || '').slice(0, 10);
    const eventName = String(event.name || 'Limitless VGC event');
    const standingsResponse = await fetch(`${API}/tournaments/${encodeURIComponent(id)}/standings`, { headers: { Accept: 'application/json' } });
    if (!standingsResponse.ok) { errors.push(`${id}: standings HTTP ${standingsResponse.status}`); continue; }
    const standings = await standingsResponse.json() as unknown;
    if (!Array.isArray(standings)) continue;
    const tournamentId = `limitless-${id}`;
    const teamRows = standings as Record<string, unknown>[];
    const teamCount = teamRows.filter(row => getTeamList(row) !== null).length;
    const { error: eventError } = await db.from('external_tournaments').upsert({
      id: tournamentId, source: 'public_online', source_event_id: id, name: eventName,
      regulation: 'M-D', event_date: eventDate, player_count: Number(event.players || standings.length),
      team_count: teamCount, source_url: `https://play.limitlesstcg.com/tournament/${id}`
    }, { onConflict: 'source,source_event_id' });
    if (eventError) throw new Error(`Save tournament ${id}: ${eventError.message}`);

    const dbStandings = teamRows.map(row => ({
      tournament_id: tournamentId,
      placement: Number.isFinite(Number(row.placing)) ? Number(row.placing) : null,
      player_name: String(row.name || row.player || 'Unknown'),
      country_code: typeof row.country === 'string' ? row.country : null,
      wins: Number((row.record as Record<string, unknown> | undefined)?.wins || 0),
      losses: Number((row.record as Record<string, unknown> | undefined)?.losses || 0),
      ties: Number((row.record as Record<string, unknown> | undefined)?.ties || 0),
      team_data: getTeamList(row) ?? [],
      source_player_id: String(row.player || row.name || '')
    }));
    if (dbStandings.length) {
      const { error } = await db.from('external_tournament_standings').upsert(dbStandings, { onConflict: 'tournament_id,source_player_id' });
      if (error) throw new Error(`Save standings ${id}: ${error.message}`);
    }
    importedPlayers += dbStandings.length;

    for (const row of teamRows) {
      const player = String(row.player || row.name || `${id}-player-${teamRows.indexOf(row)}`);
      const team = collectPokemon(getTeamList(row));
      if (!team.length) continue;
      importedTeams++;
      const names = team.map(p => p.name);
      for (const p of team) {
        const key = p.name.toLowerCase();
        const stat = usage.get(key) || { teams: new Set<string>(), items: new Map<string, number>(), abilities: new Map<string, number>(), moves: new Map<string, number>(), partners: new Map<string, number>() };
        stat.teams.add(`${id}:${player}`);
        if (p.item) stat.items.set(p.item, (stat.items.get(p.item) || 0) + 1);
        if (p.ability) stat.abilities.set(p.ability, (stat.abilities.get(p.ability) || 0) + 1);
        p.moves.forEach(m => stat.moves.set(m, (stat.moves.get(m) || 0) + 1));
        names.filter(n => n.toLowerCase() !== key).forEach(n => stat.partners.set(n, (stat.partners.get(n) || 0) + 1));
        usage.set(key, stat);
      }
    }
  }

  const totalTeams = importedTeams;
  if (totalTeams > 0) {
    const { data: snapshot, error: snapError } = await db.from('pokemon_usage_snapshots').upsert({
      source: 'public_online', regulation: 'M-D', battle_format: 'double', rank_scope: 'tournament', season: 'M-D', period_start: START, period_end: endDate,
      tournament_count: events.length, team_count: totalTeams, battle_count: 0, imported_at: now.toISOString()
    }, { onConflict: 'source,regulation,battle_format,rank_scope,season,period_start,period_end' }).select('id').single();
    if (snapError) throw new Error(`Save usage snapshot: ${snapError.message}`);
    const rows = [...usage.entries()].map(([slug, s]) => ({
      snapshot_id: snapshot.id, pokemon_slug: slug, pokemon_name_zh: slug, pokemon_name_en: slug,
      teams_used: s.teams.size, usage_rate: Number((s.teams.size / totalTeams * 100).toFixed(4)),
      usage_rank: 0,
      common_items: [...s.items].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([name,count])=>({name,count})),
      common_abilities: [...s.abilities].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([name,count])=>({name,count})),
      common_moves: [...s.moves].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([name,count])=>({name,count})),
      common_partners: [...s.partners].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([name,count])=>({name,count}))
    })).sort((a,b)=>b.teams_used-a.teams_used).map((row,index)=>({...row,usage_rank:index+1}));
    const { error: deleteError } = await db.from('pokemon_usage_rows').delete().eq('snapshot_id', snapshot.id);
    if (deleteError) throw new Error(`Clear previous snapshot rows: ${deleteError.message}`);
    for (let i=0;i<rows.length;i+=500) {
      const { error } = await db.from('pokemon_usage_rows').insert(rows.slice(i,i+500));
      if (error) throw new Error(`Save usage rows: ${error.message}`);
    }
    importedPokemon = rows.length;
  }

  return res.status(200).json({
    ok: true, source: 'Limitless Play API', regulation: 'M-D', eventsFound: events.length,
    importedPlayers, teamsWithOpenLists: importedTeams, pokemonRanked: importedPokemon,
    note: 'Pokemon names are stored as returned by Limitless; localized display-name mapping is a follow-up task.',
    warnings: errors
  });
}
