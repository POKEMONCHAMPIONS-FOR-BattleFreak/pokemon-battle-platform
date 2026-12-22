import { supabase } from './supabase';
import { generateSwissPairings, generateEliminationPairings } from './tournamentEngine';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type PokemonSet = {
  species: string;
  form: string;
  nickname: string;
  item: string;
  ability: string;
  nature: string;
  teraType: string;
  level: number;
  moves: string[];
  evs: Record<'hp'|'atk'|'def'|'spa'|'spd'|'spe', number>;
  ivs: Record<'hp'|'atk'|'def'|'spa'|'spd'|'spe', number>;
};

export type TeamData = { pokemon: PokemonSet[]; notes?: string };
export type TeamRecord = {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  is_public: boolean;
  created_at: string;
  updated_at: string;
};
export type TeamVersion = {
  id: string;
  team_id: string;
  version: number;
  ruleset_id: string | null;
  source: string;
  team_data: TeamData;
  validation_status: string;
  validation_errors: unknown[];
  created_at: string;
};
export type TournamentRecord = {
  id: string;
  organizer_id: string;
  name: string;
  description: string | null;
  ruleset_id: string;
  format: 'single_elimination'|'swiss'|'swiss_then_single_elimination';
  status: string;
  starts_at: string | null;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  capacity: number | null;
  swiss_rounds: number | null;
  playoff_cut: number | null;
  best_of: number;
  is_public: boolean;
  [key: string]: unknown;
};
export type TournamentEntry = {
  id: string;
  tournament_id: string;
  user_id: string;
  team_version_id: string | null;
  submitted_team_snapshot: TeamData;
  participation_status: string;
  seed: number | null;
  [key: string]: unknown;
};

export const emptyPokemonSet = (): PokemonSet => ({
  species:'', form:'', nickname:'', item:'', ability:'', nature:'', teraType:'', level:50,
  moves:['','','',''],
  evs:{hp:0,atk:0,def:0,spa:0,spd:0,spe:0},
  ivs:{hp:31,atk:31,def:31,spa:31,spd:31,spe:31},
});

export function getDb() {
  if (!supabase) throw new Error('Supabase 尚未設定。');
  return supabase;
}

export function explainDbError(error: { message?: string; code?: string }) {
  const message = error.message || '資料庫操作失敗。';
  if (message.includes('permission denied') || error.code === '42501') {
    return '資料庫 API 權限尚未開通。請在 Supabase SQL Editor 執行專案中的 0002_api_permissions_and_tournament_workflows.sql。';
  }
  if (message.includes('row-level security') || error.code === '42501') {
    return '這項操作被資料列安全政策（RLS）拒絕，請確認帳號權限與資料歸屬。';
  }
  return message;
}

export async function loadTeams(ownerId: string) {
  const { data, error } = await getDb().from('teams').select('*').eq('owner_id', ownerId).order('updated_at', {ascending:false});
  if (error) throw new Error(explainDbError(error));
  const teams = (data || []) as TeamRecord[];
  if (!teams.length) return [];
  const { data: versions, error: versionError } = await getDb()
    .from('team_versions').select('*').in('team_id', teams.map(t=>t.id)).order('version',{ascending:false});
  if (versionError) throw new Error(explainDbError(versionError));
  const latest = new Map<string, TeamVersion>();
  for (const version of (versions || []) as TeamVersion[]) {
    if (!latest.has(version.team_id)) latest.set(version.team_id, version);
  }
  return teams.map(team=>({team, latest:latest.get(team.id) ?? null}));
}

export async function saveTeam(ownerId: string, input: { id?: string; name: string; description: string; isPublic: boolean; data: TeamData }) {
  const db = getDb();
  let teamId = input.id;
  if (teamId) {
    const { error } = await db.from('teams').update({
      name:input.name.trim(), description:input.description.trim() || null,
      is_public:input.isPublic, updated_at:new Date().toISOString(),
    }).eq('id',teamId).eq('owner_id',ownerId);
    if (error) throw new Error(explainDbError(error));
  } else {
    const { data, error } = await db.from('teams').insert({
      owner_id:ownerId, name:input.name.trim(), description:input.description.trim() || null, is_public:input.isPublic,
    }).select('*').single();
    if (error) throw new Error(explainDbError(error));
    teamId = (data as TeamRecord).id;
  }
  const { data: previous, error: previousError } = await db.from('team_versions')
    .select('version').eq('team_id',teamId).order('version',{ascending:false}).limit(1);
  if (previousError) throw new Error(explainDbError(previousError));
  const nextVersion = (previous?.[0]?.version ?? 0) + 1;
  const validationErrors = validateTeam(input.data);
  const { error: versionError } = await db.from('team_versions').insert({
    team_id:teamId, version:nextVersion, source:'builder', team_data:input.data,
    validation_status:validationErrors.length ? 'invalid' : 'valid', validation_errors:validationErrors,
  });
  if (versionError) throw new Error(explainDbError(versionError));
  return teamId;
}

export function validateTeam(data: TeamData) {
  const sets = data.pokemon.filter(p=>p.species.trim());
  const errors:string[] = [];
  if (sets.length > 6) errors.push('隊伍最多只能有六隻寶可夢。');
  for (const [index,p] of sets.entries()) {
    if (p.moves.filter(Boolean).length > 4) errors.push(`${p.species} 的招式超過四個。`);
    const total = Object.values(p.evs).reduce((sum,n)=>sum+n,0);
    if (total > 510) errors.push(`${p.species} 的努力值總和超過 510。`);
    if (Object.values(p.evs).some(n=>n<0 || n>252)) errors.push(`${p.species} 的單項努力值必須介於 0～252。`);
    if (Object.values(p.ivs).some(n=>n<0 || n>31)) errors.push(`${p.species} 的個體值必須介於 0～31。`);
    if (p.level<1 || p.level>100) errors.push(`${p.species} 的等級必須介於 1～100。`);
    void index;
  }
  return [...new Set(errors)];
}

export async function loadRulesets() {
  const {data,error}=await getDb().from('rulesets').select('*').order('created_at',{ascending:false});
  if(error) throw new Error(explainDbError(error));
  return data || [];
}

export async function loadTournaments() {
  const {data,error}=await getDb().from('tournaments').select('*').eq('is_public',true).order('starts_at',{ascending:true});
  if(error) throw new Error(explainDbError(error));
  return (data || []) as TournamentRecord[];
}

export async function createTournament(ownerId:string, input:{
  name:string;description:string;rulesetId:string;format:TournamentRecord['format'];
  startsAt:string;registrationClosesAt:string;capacity:number|null;swissRounds:number;playoffCut:number;bestOf:number;
}) {
  const db=getDb();
  const {data,error}=await db.from('tournaments').insert({
    organizer_id:ownerId,name:input.name.trim(),description:input.description.trim()||null,
    ruleset_id:input.rulesetId,format:input.format,status:'registration',
    starts_at:input.startsAt||null,registration_opens_at:new Date().toISOString(),
    registration_closes_at:input.registrationClosesAt||null,capacity:input.capacity,
    swiss_rounds:input.format==='single_elimination'?null:input.swissRounds,
    playoff_cut:input.format==='swiss_then_single_elimination'?input.playoffCut:null,
    best_of:input.bestOf,is_public:true,
  }).select('*').single();
  if(error) throw new Error(explainDbError(error));
  const tournament=data as TournamentRecord;
  const stages = input.format==='swiss_then_single_elimination'
    ? [{stage_order:1,stage_type:'swiss',name:'瑞士輪',config:{rounds:input.swissRounds}},{stage_order:2,stage_type:'single_elimination',name:'淘汰賽',config:{cut:input.playoffCut}}]
    : [{stage_order:1,stage_type:input.format==='swiss'?'swiss':'single_elimination',name:input.format==='swiss'?'瑞士輪':'單淘汰',config:{rounds:input.swissRounds}}];
  const {error:stageError}=await db.from('tournament_stages').insert(stages.map(s=>({...s,tournament_id:tournament.id})));
  if(stageError) throw new Error(`賽事已建立，但階段建立失敗：${explainDbError(stageError)}`);
  return tournament;
}

export async function loadTournamentBundle(tournamentId:string) {
  const db=getDb();
  const [{data:tournament,error:te},{data:stages,error:se},{data:entries,error:ee},{data:standings,error:ste}] = await Promise.all([
    db.from('tournaments').select('*').eq('id',tournamentId).single(),
    db.from('tournament_stages').select('*').eq('tournament_id',tournamentId).order('stage_order'),
    db.from('tournament_entries').select('*').eq('tournament_id',tournamentId).order('registered_at'),
    db.from('tournament_standings').select('*').eq('tournament_id',tournamentId).order('rank'),
  ]);
  for(const e of [te,se,ee,ste]) if(e) throw new Error(explainDbError(e));
  return {tournament:tournament as TournamentRecord,stages:stages||[],entries:(entries||[]) as TournamentEntry[],standings:standings||[]};
}

export async function registerForTournament(tournamentId:string,userId:string,teamVersionId:string) {
  const db=getDb();
  const {data:version,error:ve}=await db.from('team_versions').select('*').eq('id',teamVersionId).single();
  if(ve) throw new Error(explainDbError(ve));
  const {data:team,error:te}=await db.from('teams').select('id,owner_id,name').eq('id',(version as TeamVersion).team_id).single();
  if(te) throw new Error(explainDbError(te));
  if((team as {owner_id:string}).owner_id!==userId) throw new Error('只能使用自己擁有的隊伍報名。');
  const snapshot=(version as TeamVersion).team_data;
  const errors=validateTeam(snapshot);
  if(errors.length) throw new Error('隊伍尚未通過基本檢查：'+errors.join('；'));
  if(snapshot.pokemon.filter(p=>p.species.trim()).length!==6) throw new Error('報名隊伍必須填滿六個寶可夢欄位。');
  const {error}=await db.from('tournament_entries').insert({
    tournament_id:tournamentId,user_id:userId,team_version_id:teamVersionId,
    submitted_team_snapshot:snapshot,participation_status:'active',
  });
  if(error) throw new Error(explainDbError(error));
}

export async function createNextRound(tournamentId:string,stageId:string) {
  const db=getDb();
  const [{data:tournament,error:te},{data:stage,error:se},{data:entries,error:ee},{data:rounds,error:re},{data:standings,error:ste}] = await Promise.all([
    db.from('tournaments').select('*').eq('id',tournamentId).single(),
    db.from('tournament_stages').select('*').eq('id',stageId).single(),
    db.from('tournament_entries').select('*').eq('tournament_id',tournamentId).eq('participation_status','active'),
    db.from('tournament_rounds').select('*').eq('stage_id',stageId).order('round_number'),
    db.from('tournament_standings').select('*').eq('stage_id',stageId).order('rank'),
  ]);
  for(const e of [te,se,ee,re,ste]) if(e) throw new Error(explainDbError(e));
  const t=tournament as TournamentRecord;
  const s=stage as {id:string;stage_type:string;config:Record<string,unknown>};
  const activeEntries=(entries||[]) as TournamentEntry[];
  if(activeEntries.length<2) throw new Error('至少需要兩位有效報名者才能開始配對。');
  const currentRounds=rounds||[];
  const nextNumber=currentRounds.length+1;
  if(s.stage_type==='swiss' && t.swiss_rounds && nextNumber>t.swiss_rounds) throw new Error('已達瑞士輪設定的總輪數。');
  if(currentRounds.length && currentRounds[currentRounds.length-1].status!=='completed') throw new Error('上一輪尚未完成，不能建立下一輪。');
  const {data:newRound,error:roundError}=await db.from('tournament_rounds').insert({stage_id:stageId,round_number:nextNumber,status:'pending'}).select('*').single();
  if(roundError) throw new Error(explainDbError(roundError));

  let pairingInput:{entry_a:string|null;entry_b:string|null;pairing_status:'paired'|'bye'}[];
  if(s.stage_type==='swiss') {
    const scoreMap=new Map<string,number>((standings||[]).map((x:{entry_id:string;match_points:number})=>[x.entry_id,x.match_points]));
    const previousPairs=new Set<string>();
    if(currentRounds.length) {
      const roundIds=currentRounds.map((r:{id:string})=>r.id);
      const {data:previous,error:pe}=await db.from('round_pairings').select('entry_a,entry_b,pairing_status').in('round_id',roundIds);
      if(pe) throw new Error(explainDbError(pe));
      for(const p of previous||[]) if((p as {pairing_status:string}).pairing_status==='paired') {
        const x=p as {entry_a:string;entry_b:string};
        previousPairs.add([x.entry_a,x.entry_b].sort().join(':'));
      }
    }
    const pairs=generateSwissPairings(activeEntries.map(e=>({id:e.id,points:scoreMap.get(e.id)||0})),previousPairs);
    pairingInput=pairs.map(p=>({entry_a:p.entryA,entry_b:p.entryB,pairing_status:p.bye?'bye':'paired'}));
  } else {
    const byRank=new Map<string,number>((standings||[]).map((x:{entry_id:string;rank:number})=>[x.entry_id,x.rank]));
    const sorted=activeEntries.slice().sort((a,b)=>(byRank.get(a.id)??a.seed??9999)-(byRank.get(b.id)??b.seed??9999));
    if(currentRounds.length) {
      const previousRound=currentRounds[currentRounds.length-1];
      const {data:matches,error:me}=await db.from('matches').select('id,match_number').eq('round_id',previousRound.id).order('match_number');
      if(me) throw new Error(explainDbError(me));
      const winners:string[]=[];
      for(const match of matches||[]) {
        const {data:result,error:resultError}=await db.from('match_results').select('winner_entry_id').eq('match_id',(match as {id:string}).id).maybeSingle();
        if(resultError) throw new Error(explainDbError(resultError));
        if((result as {winner_entry_id:string}|null)?.winner_entry_id) winners.push((result as {winner_entry_id:string}).winner_entry_id);
      }
      pairingInput=generateEliminationPairings(winners).map(p=>({entry_a:p.entryA,entry_b:p.entryB,pairing_status:p.bye?'bye':'paired'}));
    } else {
      pairingInput=generateEliminationPairings(sorted.map(e=>e.id)).map(p=>({entry_a:p.entryA,entry_b:p.entryB,pairing_status:p.bye?'bye':'paired'}));
    }
  }

  const {error:publishError}=await db.rpc('publish_round_pairings',{
    p_round_id:(newRound as {id:string}).id,p_pairings:pairingInput,
  });
  if(publishError) throw new Error(explainDbError(publishError));
  return newRound;
}

export async function reportMatchResult(matchId:string,winnerEntryId:string|null,scoreA:number,scoreB:number,note:string) {
  const {data,error}=await getDb().rpc('report_match_result',{
    p_match_id:matchId,p_winner_entry_id:winnerEntryId,p_score_a:scoreA,p_score_b:scoreB,p_report_note:note||null,
  });
  if(error) throw new Error(explainDbError(error));
  return data as string;
}

export async function resolveMatchReport(reportId:string,accept:boolean,reason:string) {
  const {data,error}=await getDb().rpc('resolve_match_report',{
    p_report_id:reportId,p_accept:accept,p_reason:reason||null,
  });
  if(error) throw new Error(explainDbError(error));
  return data;
}
