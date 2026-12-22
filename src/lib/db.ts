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
  registered_at: string;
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
  const [tournamentResult,stageResult,entriesResult,roundsResult,standingsResult,stagesResult]=await Promise.all([
    db.from('tournaments').select('*').eq('id',tournamentId).single(),
    db.from('tournament_stages').select('*').eq('id',stageId).single(),
    db.from('tournament_entries').select('*').eq('tournament_id',tournamentId).eq('participation_status','active').order('registered_at'),
    db.from('tournament_rounds').select('*').eq('stage_id',stageId).order('round_number'),
    db.from('tournament_standings').select('*').eq('stage_id',stageId).order('rank'),
    db.from('tournament_stages').select('*').eq('tournament_id',tournamentId).order('stage_order'),
  ]);
  for(const result of [tournamentResult,stageResult,entriesResult,roundsResult,standingsResult,stagesResult]) {
    if(result.error) throw new Error(explainDbError(result.error));
  }

  const tournament=tournamentResult.data as TournamentRecord;
  const stage=stageResult.data as {id:string;stage_order:number;stage_type:'swiss'|'single_elimination';config:Record<string,unknown>};
  const activeEntries=(entriesResult.data||[]) as TournamentEntry[];
  const rounds=roundsResult.data||[];
  const standings=(standingsResult.data||[]) as {entry_id:string;match_points:number;rank:number}[];
  const stages=(stagesResult.data||[]) as {id:string;stage_order:number;stage_type:string;status:string}[];

  if(activeEntries.length<2) throw new Error('至少需要兩位有效報名者才能開始配對。');
  if(stage.stage_type==='swiss' && tournament.swiss_rounds && rounds.length>=tournament.swiss_rounds) {
    throw new Error('已達瑞士輪設定的總輪數。');
  }

  let roundId:string;
  const lastRound=rounds[rounds.length-1] as {id:string;status:string;round_number:number}|undefined;
  if(lastRound && lastRound.status!=='completed') {
    if(lastRound.status!=='pending') throw new Error('上一輪尚未完成，不能建立下一輪。');
    const {data:existingPairings,error:existingError}=await db
      .from('round_pairings').select('id').eq('round_id',lastRound.id).limit(1);
    if(existingError) throw new Error(explainDbError(existingError));
    if(existingPairings?.length) throw new Error('上一輪已經有配對資料，請先重新整理賽事頁。');
    roundId=lastRound.id;
  } else {
    const nextNumber=(lastRound?.round_number??0)+1;
    const {data:newRound,error:roundError}=await db.rpc('create_tournament_round',{
      p_stage_id:stageId,
      p_round_number:nextNumber,
    });
    if(roundError) throw new Error(explainDbError(roundError));
    roundId=String(newRound);
  }

  let pairingInput:{entry_a:string|null;entry_b:string|null;pairing_status:'paired'|'bye'}[];

  if(stage.stage_type==='swiss') {
    const scoreMap=new Map<string,number>(standings.map(x=>[x.entry_id,x.match_points]));
    const previousPairs=new Set<string>();
    const previousByes=new Set<string>();
    if(rounds.length) {
      const roundIds=rounds.map((r:{id:string})=>r.id);
      const {data:previous,error:previousError}=await db
        .from('round_pairings')
        .select('entry_a,entry_b,pairing_status')
        .in('round_id',roundIds);
      if(previousError) throw new Error(explainDbError(previousError));
      for(const pairing of previous||[]) {
        const row=pairing as {entry_a:string|null;entry_b:string|null;pairing_status:string};
        if(row.pairing_status==='paired' && row.entry_a && row.entry_b) {
          previousPairs.add([row.entry_a,row.entry_b].sort().join(':'));
        }
        if(row.pairing_status==='bye') {
          const byePlayer=row.entry_a||row.entry_b;
          if(byePlayer) previousByes.add(byePlayer);
        }
      }
    }
    const pairs=generateSwissPairings(
      activeEntries.map(entry=>({id:entry.id,points:scoreMap.get(entry.id)||0})),
      previousPairs,
      previousByes,
    );
    pairingInput=pairs.map(pair=>({
      entry_a:pair.entryA,
      entry_b:pair.entryB,
      pairing_status:pair.bye?'bye':'paired',
    }));
  } else {
    let entrants=activeEntries.slice();
    let seedRanks=new Map<string,number>(standings.map(x=>[x.entry_id,x.rank||9999]));
    let progressionWinners:string[]|null=null;

    if(rounds.length) {
      const previousRound=lastRound!;
      const {data:previousPairings,error:pairingError}=await db
        .from('round_pairings')
        .select('match_id,entry_a,entry_b,pairing_status,pairing_order')
        .eq('round_id',previousRound.id)
        .order('pairing_order',{ascending:true});
      if(pairingError) throw new Error(explainDbError(pairingError));
      const pairRows=(previousPairings||[]) as {
        match_id:string|null;entry_a:string|null;entry_b:string|null;
        pairing_status:string;pairing_order:number|null;
      }[];
      const matchIds=pairRows.map(x=>x.match_id).filter(Boolean) as string[];
      const resultMap=new Map<string,string|null>();
      if(matchIds.length) {
        const {data:matchResults,error:resultError}=await db
          .from('match_results').select('match_id,winner_entry_id').in('match_id',matchIds);
        if(resultError) throw new Error(explainDbError(resultError));
        for(const result of matchResults||[]) resultMap.set(result.match_id,result.winner_entry_id);
      }
      const winners:string[]=[];
      for(const pairing of pairRows) {
        if(pairing.pairing_status==='bye') {
          const byeWinner=pairing.entry_a||pairing.entry_b;
          if(byeWinner) winners.push(byeWinner);
          continue;
        }
        if(!pairing.match_id) throw new Error('上一輪有配對資料缺少比賽編號，請聯絡管理員。');
        if(!resultMap.has(pairing.match_id)) throw new Error('上一輪仍有未確認的賽果，不能晉級下一輪。');
        const winner=resultMap.get(pairing.match_id);
        if(!winner) throw new Error('淘汰賽每場比賽都必須有勝方，不能以平手晉級。');
        winners.push(winner);
      }
      if(winners.length<2) throw new Error('淘汰賽已經產生冠軍，無須再建立下一輪。');
      progressionWinners=winners;
      entrants=winners.map(id=>activeEntries.find(entry=>entry.id===id)).filter((entry):entry is TournamentEntry=>Boolean(entry));
      seedRanks=new Map(winners.map((id,index)=>[id,index+1]));
    } else {
      const priorStage=stages.filter(x=>x.stage_order<stage.stage_order).sort((a,b)=>b.stage_order-a.stage_order)[0];
      if(tournament.format==='swiss_then_single_elimination') {
        if(!priorStage || priorStage.stage_type!=='swiss' || priorStage.status!=='completed') {
          throw new Error('瑞士輪必須先全部完成，才能建立淘汰賽。');
        }
        const cut=tournament.playoff_cut||8;
        const {data:qualifiers,error:qualifierError}=await db
          .from('tournament_standings')
          .select('entry_id,rank')
          .eq('stage_id',priorStage.id)
          .order('rank',{ascending:true})
          .limit(cut);
        if(qualifierError) throw new Error(explainDbError(qualifierError));
        const qualified=(qualifiers||[]) as {entry_id:string;rank:number}[];
        const qualifiedIds=new Set(qualified.map(x=>x.entry_id));
        entrants=activeEntries.filter(entry=>qualifiedIds.has(entry.id));
        seedRanks=new Map(qualified.map(x=>[x.entry_id,x.rank]));
        if(entrants.length<2) throw new Error('符合晉級條件的選手不足兩位。');
      } else {
        entrants=activeEntries.slice().sort((a,b)=>
          (a.seed??999999)-(b.seed??999999) || a.registered_at.localeCompare(b.registered_at)
        );
      }
    }

    const sorted=entrants.slice().sort((a,b)=>
      (seedRanks.get(a.id)??a.seed??999999)-(seedRanks.get(b.id)??b.seed??999999)
      || a.registered_at.localeCompare(b.registered_at)
    );
    const pairs=progressionWinners
      ? entrants.reduce<{entryA:string;entryB:string|null;bye:boolean}[]>((acc,entry,index)=>{
          if(index%2===0) {
            const opponent=entrants[index+1];
            acc.push({entryA:entry.id,entryB:opponent?.id??null,bye:!opponent});
          }
          return acc;
        },[])
      : generateEliminationPairings(sorted.map(entry=>entry.id));
    pairingInput=pairs.map(pair=>({
      entry_a:pair.entryA,
      entry_b:pair.entryB,
      pairing_status:pair.bye?'bye':'paired',
    }));
  }

  const {error:publishError}=await db.rpc('publish_round_pairings',{
    p_round_id:roundId,
    p_pairings:pairingInput,
  });
  if(publishError) throw new Error(explainDbError(publishError));
  return {id:roundId,round_number:(lastRound?.round_number??0)+1};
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
