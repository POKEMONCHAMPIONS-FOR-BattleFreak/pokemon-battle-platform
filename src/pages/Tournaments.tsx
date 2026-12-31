import { useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ClipboardCheck, Flag, Plus, RefreshCw, Swords, Trophy, Users } from 'lucide-react';
import { useAuth } from '../components/AuthProvider';
import { DuoRegistration } from '../components/DuoRegistration';
import { PublicTeamSnapshot } from '../components/PublicTeamSnapshot';
import { createNextRound, createTournament, explainDbError, getDb, loadRulesets, loadTeams, loadTournamentBundle, loadTournaments, registerForTournament, reportMatchResult, resolveMatchReport, updateTournamentEntryTeam, validateTeam, type TeamData, type TournamentRecord } from '../lib/db';

type Detail = Awaited<ReturnType<typeof loadTournamentBundle>>;
type Round = {id:string;round_number:number;status:string;stage_id:string};
type Pairing = {id:string;round_id:string;match_id:string|null;entry_a:string|null;entry_b:string|null;pairing_status:string;pairing_order:number|null;winner_entry_id?:string|null;stage_id?:string;round_number?:number};
type OverrideRow = {entry_a:string|null;entry_b:string|null;pairing_status:'paired'|'bye'};
type Report = {id:string;match_id:string;reported_by:string;reported_winner_entry_id:string|null;reported_score_a:number|null;reported_score_b:number|null;report_note:string|null;status:string};
const formatName:Record<string,string>={single_elimination:'單淘汰',swiss:'瑞士輪',swiss_then_single_elimination:'瑞士輪＋淘汰賽'};
const statusName:Record<string,string>={draft:'草稿',registration:'報名中',check_in:'報到中',ongoing:'進行中',completed:'已結束',cancelled:'已取消',archived:'已封存'};
function getTournamentStatusLabel(t:Pick<TournamentRecord,'status'|'registration_opens_at'|'registration_closes_at'>) {
  if(t.status!=='registration') return statusName[t.status]||t.status;
  const now=Date.now();
  if(t.registration_opens_at && new Date(t.registration_opens_at).getTime()>now) return '尚未開放報名';
  if(t.registration_closes_at && new Date(t.registration_closes_at).getTime()<=now) return '報名截止';
  return '報名中';
}

export function Tournaments() {
  const {user}=useAuth();
  const [list,setList]=useState<TournamentRecord[]>([]);
  const [rulesets,setRulesets]=useState<Record<string,unknown>[]>([]);
  const [teams,setTeams]=useState<Awaited<ReturnType<typeof loadTeams>>>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [bundle,setBundle]=useState<Detail|null>(null);
  const [rounds,setRounds]=useState<Round[]>([]);
  const [pairings,setPairings]=useState<Pairing[]>([]);
  const [results,setResults]=useState<Record<string,Record<string,unknown>>>({});
  const [profiles,setProfiles]=useState<Record<string,string>>({});
  const [reports,setReports]=useState<Report[]>([]);
  const [overrideRoundId,setOverrideRoundId]=useState<string|null>(null);
  const [overridePairs,setOverridePairs]=useState<OverrideRow[]>([]);
  const [overrideReason,setOverrideReason]=useState('');
  const [createOpen,setCreateOpen]=useState(false);
  const [editOpen,setEditOpen]=useState(false);
  const [name,setName]=useState('');
  const [description,setDescription]=useState('');
  const [rulesetId,setRulesetId]=useState('');
  const [format,setFormat]=useState<TournamentRecord['format']>('swiss');
  const [participationMode,setParticipationMode]=useState<'solo'|'duo'>('solo');
  const [startsAt,setStartsAt]=useState('');
  const [registrationClosesAt,setRegistrationClosesAt]=useState('');
  const [capacity,setCapacity]=useState('32');
  const [swissRounds,setSwissRounds]=useState('5');
  const [playoffCut,setPlayoffCut]=useState('8');
  const [bestOf,setBestOf]=useState('3');
  const [allowTeamChangesDuringEvent,setAllowTeamChangesDuringEvent]=useState(false);
  const [teamVisibilityOpen,setTeamVisibilityOpen]=useState(true);
  const [teamVersionId,setTeamVersionId]=useState('');
  const [reportTarget,setReportTarget]=useState<Pairing|null>(null);
  const [winnerId,setWinnerId]=useState('');
  const [scoreA,setScoreA]=useState('2');
  const [scoreB,setScoreB]=useState('0');
  const [reportNote,setReportNote]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [entryTeamSearch,setEntryTeamSearch]=useState('');

  async function refreshList() {
    const values=await Promise.all([loadTournaments(),loadRulesets()]);
    setList(values[0]);setRulesets(values[1] as Record<string,unknown>[]);
    const active=(values[1] as Record<string,unknown>[]).find(x=>x.is_active);
    if(active&&!rulesetId)setRulesetId(String(active.id));
  }
  async function refreshDetail(id:string) {
    const data=await loadTournamentBundle(id);setBundle(data);
    // Load public player labels before any stage/round early return.
    // A newly created tournament has no stages yet, but organizer/player names
    // must still be resolved on its detail page.
    const userIds=[...new Set([data.tournament.organizer_id,...data.entries.flatMap(e=>[e.user_id,...(((e.submitted_team_snapshot as any)?.members||[]) as string[])])])];
    if(userIds.length){
      const {data:people,error:profileError}=await getDb().rpc('get_tournament_player_names',{p_user_ids:userIds});
      if(profileError){
        console.error('Unable to load tournament player names:',profileError);
        setProfiles({});
      }else{
        setProfiles(Object.fromEntries((people||[]).map((x:Record<string,unknown>)=>[String(x.id),String(x.display_name||x.username||'選手')])));
      }
    }else {setProfiles({});}
    const stageIds=data.stages.map((s:{id:string})=>s.id);
    if(!stageIds.length){setRounds([]);setPairings([]);setResults({});setReports([]);return;}
    const {data:r,error:re}=await getDb().from('tournament_rounds').select('*').in('stage_id',stageIds).order('round_number');
    if(re)throw new Error(explainDbError(re));
    const roundRows=(r||[]) as Round[];setRounds(roundRows);
    if(!roundRows.length){setPairings([]);setResults({});setReports([]);return;}
    const roundIds=roundRows.map(x=>x.id);
    const {data:p,error:pe}=await getDb().from('round_pairings').select('*').in('round_id',roundIds).order('pairing_order',{ascending:true});
    if(pe)throw new Error(explainDbError(pe));
    const pairingRows=(p||[]) as Pairing[];setPairings(pairingRows);
    const matchIds=pairingRows.map(x=>x.match_id).filter(Boolean) as string[];
    if(matchIds.length){
      const values=await Promise.all([
        getDb().from('match_results').select('*').in('match_id',matchIds),
        getDb().from('match_reports').select('*').in('match_id',matchIds).eq('status','pending'),
      ]);
      if(values[0].error)throw new Error(explainDbError(values[0].error));
      if(values[1].error)throw new Error(explainDbError(values[1].error));
      const resultMap:Record<string,Record<string,unknown>>={};
      for(const result of values[0].data||[])resultMap[String(result.match_id)]=result as Record<string,unknown>;
      setResults(resultMap);setReports((values[1].data||[]) as Report[]);
    }else{setResults({});setReports([]);}
  }

  useEffect(()=>{refreshList().catch(e=>setError(e.message));},[]);
  useEffect(()=>{if(user)loadTeams(user.id).then(setTeams).catch(e=>setError(e.message));},[user?.id]);
  useEffect(()=>{if(selected)refreshDetail(selected).catch(e=>setError(e.message));},[selected]);

  const entryById=new Map(bundle?.entries.map(e=>[e.id,e])||[]);
  const myEntry=bundle?.entries.find(e=>e.user_id===user?.id||(((e.submitted_team_snapshot as any)?.members||[]) as string[]).includes(user?.id||''));
  const isOrganizer=!!(bundle&&user&&bundle.tournament.organizer_id===user.id);
  const myTeams=teams.flatMap(x=>x.latest?[{
    teamName:x.team.name,
    version:x.latest,
    validationErrors:[
      ...validateTeam(x.latest.team_data),
      ...(x.latest.team_data.pokemon.filter(p=>p.species.trim()).length!==6?['報名隊伍必須填滿六個寶可夢欄位。']:[]),
    ],
  }]:[]);
  const validMyTeams=myTeams.filter(x=>x.validationErrors.length===0);
  const invalidMyTeams=myTeams.filter(x=>x.validationErrors.length>0);
  const currentRoundCount=rounds.length;
  const registrationDeadlinePassed=!!(bundle?.tournament.registration_closes_at && new Date(bundle.tournament.registration_closes_at).getTime() <= Date.now());
  const registrationNotYetOpen=!!(bundle?.tournament.registration_opens_at && new Date(bundle.tournament.registration_opens_at).getTime() > Date.now());
  const registrationAvailable=!!bundle && bundle.tournament.status==='registration' && !registrationDeadlinePassed && !registrationNotYetOpen && (bundle.tournament.capacity===null || bundle.entries.filter(e=>e.participation_status==='active').length < bundle.tournament.capacity);
  const tournamentStatusLabel=bundle ? (bundle.tournament.status==='registration' && !registrationDeadlinePassed && !registrationNotYetOpen && !registrationAvailable && bundle.tournament.capacity!==null ? '報名額滿' : getTournamentStatusLabel(bundle.tournament)) : ''; 

  async function handleCreate() {
    if(!user)return;
    if(!name.trim()){setError('請輸入賽事名稱。');return;}
    if(!rulesetId){setError('目前沒有可用規則集。先執行專案提供的資料庫修補 SQL。');return;}
    setBusy(true);setError('');setNotice('');
    try{
      const t=await createTournament(user.id,{
        name,description,rulesetId,format,startsAt,registrationClosesAt,
        capacity:capacity?Number(capacity):null,swissRounds:Number(swissRounds),playoffCut:Number(playoffCut),bestOf:Number(bestOf),participationMode,
      });
      await refreshList();setSelected(t.id);setCreateOpen(false);setNotice('賽事已建立，報名已開放。');
    }catch(e){setError(e instanceof Error?e.message:'建立賽事失敗。');}
    finally{setBusy(false);}
  }
  function beginEditTournament() {
    if(!bundle||!isOrganizer)return;
    const t=bundle.tournament;
    setName(t.name);
    setDescription(t.description||'');
    setRulesetId(t.ruleset_id);
    setFormat(t.format);
    setParticipationMode(t.participation_mode==='duo'?'duo':'solo');
    setStartsAt(t.starts_at?new Date(t.starts_at).toISOString().slice(0,16):'');
    setRegistrationClosesAt(t.registration_closes_at?new Date(t.registration_closes_at).toISOString().slice(0,16):'');
    setCapacity(t.capacity===null?'':String(t.capacity));
    setSwissRounds(String(t.swiss_rounds??5));
    setPlayoffCut(String(t.playoff_cut??8));
    setBestOf(String(t.best_of??3));
    setAllowTeamChangesDuringEvent(t.allow_team_changes_during_event===true);
    setTeamVisibilityOpen(t.team_visibility_open!==false);
    setEditOpen(true);
  }

  async function handleUpdateTournament() {
    if(!bundle||!user||!isOrganizer)return;
    if(!name.trim()){setError('請輸入賽事名稱。');return;}
    setBusy(true);setError('');setNotice('');
    try{
      const {error:updateError}=await getDb().from('tournaments').update({
        name:name.trim(),description:description.trim()||null,ruleset_id:rulesetId,
        format,participation_mode:participationMode,starts_at:startsAt?new Date(startsAt).toISOString():null,
        registration_closes_at:registrationClosesAt?new Date(registrationClosesAt).toISOString():null,
        capacity:capacity?Number(capacity):null,
        swiss_rounds:format==='single_elimination'?null:Number(swissRounds),
        playoff_cut:format==='swiss_then_single_elimination'?Number(playoffCut):null,
        best_of:Number(bestOf),
        allow_team_changes_during_event:allowTeamChangesDuringEvent,
        team_visibility_open:teamVisibilityOpen,
        updated_at:new Date().toISOString(),
      }).eq('id',bundle.tournament.id).eq('organizer_id',user.id);
      if(updateError)throw new Error(explainDbError(updateError));
      await refreshDetail(bundle.tournament.id);await refreshList();
      setEditOpen(false);setNotice('賽事設定已更新。');
    }catch(e){setError(e instanceof Error?e.message:'更新賽事失敗。');}
    finally{setBusy(false);}
  }

  async function handleDeleteTournament() {
    if(!bundle||!user||!isOrganizer)return;
    if(!window.confirm('確定刪除此賽事？此操作無法復原，相關輪次、配對與報名資料也可能一併刪除。'))return;
    setBusy(true);setError('');setNotice('');
    try{
      const {error:deleteError}=await getDb().rpc('delete_tournament_cascade',{p_tournament_id:bundle.tournament.id});
      if(deleteError)throw new Error(explainDbError(deleteError));
      setSelected(null);setBundle(null);setEditOpen(false);
      await refreshList();setNotice('賽事已刪除。');
    }catch(e){setError(e instanceof Error?e.message:'刪除賽事失敗。');}
    finally{setBusy(false);}
  }

  async function handleRegister() {
    const targetTeamVersionId=teamVersionId||myEntry?.team_version_id||'';
    if(!user||!selected||!targetTeamVersionId)return;
    setBusy(true);setError('');setNotice('');
    try{if(myEntry&&tournamentStatusLabel!=='報名中') await updateTournamentEntryTeam(selected,user.id,targetTeamVersionId); else await registerForTournament(selected,user.id,targetTeamVersionId);await refreshDetail(selected);setNotice(myEntry?'報名隊伍已更新，新的隊伍快照已保存。':'報名成功，隊伍快照已提交。');}
    catch(e){setError(e instanceof Error?e.message:'報名失敗。');}
    finally{setBusy(false);}
  }
  async function handleStartRound(stageId:string) {
    if(!selected)return;
    setBusy(true);setError('');setNotice('');
    try{await createNextRound(selected,stageId);await refreshDetail(selected);setNotice('新一輪配對已發布。');}
    catch(e){setError(e instanceof Error?e.message:'配對建立失敗。');}
    finally{setBusy(false);}
  }
  async function handleReport() {
    if(!reportTarget?.match_id||!selected)return;
    setBusy(true);setError('');
    try{
      await reportMatchResult(reportTarget.match_id,winnerId||null,Number(scoreA),Number(scoreB),reportNote);
      setReportTarget(null);await refreshDetail(selected);setNotice('賽果已提交，等待主辦方／裁判確認。');
    }catch(e){setError(e instanceof Error?e.message:'賽果提交失敗。');}
    finally{setBusy(false);}
  }
  async function handleResolve(report:Report,accept:boolean) {
    if(!selected)return;
    const reason=accept?'主辦方確認賽果':'主辦方駁回賽果';
    setBusy(true);setError('');
    try{await resolveMatchReport(report.id,accept,reason);await refreshDetail(selected);setNotice(accept?'賽果已確認並更新排名。':'賽果已駁回。');}
    catch(e){setError(e instanceof Error?e.message:'處理賽果失敗。');}
    finally{setBusy(false);}
  }
  async function handleOrganizerAdvance(pair:Pairing,winnerEntryId:string) {
    if(!selected||!isOrganizer||!bundle)return;
    if(!pair.entry_a||!pair.entry_b||!pair.pairing_order)return;
    const sourceRound=rounds.find(r=>r.id===pair.round_id);
    const stageId=pair.stage_id||sourceRound?.stage_id||String(bundle.stages.find((s:any)=>s.id===sourceRound?.stage_id)?.id||'');
    const roundNumber=pair.round_number||sourceRound?.round_number;
    if(!stageId||!roundNumber){setError('無法辨識淘汰樹的位置。');return;}
    setBusy(true);setError('');setNotice('');
    try{
      const {error}=await getDb().rpc('set_elimination_bracket_winner',{
        p_stage_id:stageId,
        p_round_number:roundNumber,
        p_pairing_order:pair.pairing_order,
        p_entry_a:pair.entry_a,
        p_entry_b:pair.entry_b,
        p_winner_entry_id:winnerEntryId,
      });
      if(error)throw new Error(explainDbError(error));
      await refreshDetail(selected);
      setNotice('已標記晉級者：'+entryLabel(winnerEntryId));
    }catch(e){
      setError(e instanceof Error?e.message:'指定晉級選手失敗。');
    }finally{setBusy(false);}
  }

  async function openPairingOverride(roundId:string) {
    const rows=pairings.filter(pair=>pair.round_id===roundId);
    setOverrideRoundId(roundId);
    setOverridePairs(rows.map(pair=>({
      entry_a:pair.entry_a,
      entry_b:pair.entry_b,
      pairing_status:pair.pairing_status==='bye'?'bye':'paired',
    })));
    setOverrideReason('');
    setError('');
  }

  async function savePairingOverride() {
    if(!overrideRoundId)return;
    setBusy(true);setError('');setNotice('');
    try{
      const {error}=await getDb().rpc('override_round_pairings',{
        p_round_id:overrideRoundId,
        p_pairings:overridePairs,
        p_reason:overrideReason,
      });
      if(error)throw new Error(explainDbError(error));
      await refreshDetail(selected!);
      setOverrideRoundId(null);setOverridePairs([]);setOverrideReason('');
      setNotice('配對已由主辦方覆寫，原因已記錄。');
    }catch(e){setError(e instanceof Error?e.message:'配對覆寫失敗。');}
    finally{setBusy(false);}
  }

  function updateOverride(index:number,key:'entry_a'|'entry_b',value:string) {
    setOverridePairs(rows=>rows.map((row,i)=>i===index?{
      ...row,[key]:value||null,
      pairing_status:(key==='entry_b'?value:row.entry_b)?'paired':'bye',
    }:row));
  }

  function addOverridePair() {
    setOverridePairs(rows=>[...rows,{entry_a:null,entry_b:null,pairing_status:'bye'}]);
  }

  function removeOverridePair(index:number) {
    setOverridePairs(rows=>rows.filter((_,i)=>i!==index));
  }

  async function changeEntryStatus(entryId:string,status:'withdrawn'|'disqualified') {
    const reason=window.prompt(status==='disqualified'?'請輸入取消資格原因：':'請輸入退賽原因：');
    if(reason===null)return;
    if(!reason.trim()){setError('必須提供原因，才可以修改參賽者狀態。');return;}
    setBusy(true);setError('');setNotice('');
    try{
      const {error}=await getDb().rpc('set_tournament_entry_status',{
        p_entry_id:entryId,p_new_status:status,p_reason:reason.trim(),
      });
      if(error)throw new Error(explainDbError(error));
      await refreshDetail(selected!);
      setNotice(status==='disqualified'?'選手已取消資格，並留下稽核紀錄。':'選手已退賽，並留下稽核紀錄。');
    }catch(e){setError(e instanceof Error?e.message:'參賽者狀態更新失敗。');}
    finally{setBusy(false);}
  }

  function entryLabel(id:string|null) {
    if(!id)return 'BYE';
    const e=entryById.get(id);
    if(!e)return '選手資料未載入';
    const snapshot=e.submitted_team_snapshot as any;
    if(snapshot?.duo_team_name){const members=(snapshot.members||[]) as string[];return snapshot.duo_team_name+'（'+members.map(member=>profiles[member]||'選手資料未載入').join(' / ')+'）';}
    return profiles[e.user_id]||'選手資料未載入';
  }

  if(selected&&bundle) {
    const tournament=bundle.tournament;
    return <div className="space-y-6">
      <button onClick={()=>{setSelected(null);setBundle(null);setNotice('');}} className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white"><ChevronLeft size={17}/> 返回賽事列表</button>
      <section className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-900 to-cyan-950/50 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold tracking-[0.2em] text-cyan-300">{formatName[tournament.format]}</p><h1 className="mt-2 text-3xl font-black">{tournament.name}</h1><p className="mt-2 max-w-2xl text-sm leading-7 text-slate-400">{tournament.description||'尚未新增賽事說明。'}</p></div><span className="rounded-lg border border-cyan-300/20 bg-cyan-300/10 px-3 py-2 text-sm text-cyan-200">{tournamentStatusLabel}</span></div>
        <div className="mt-4 rounded-xl border border-white/10 bg-slate-950/40 px-3 py-2 text-sm text-slate-400">主辦方：<span className="font-semibold text-cyan-200">{profiles[tournament.organizer_id]||"主辦方名稱尚未設定"}</span></div>
        {isOrganizer&&<div className="mt-3 flex flex-wrap gap-2"><button onClick={beginEditTournament} className="rounded-lg border border-cyan-300/30 px-3 py-2 text-sm text-cyan-200 hover:bg-cyan-300/10">修改賽事設定</button><button onClick={handleDeleteTournament} disabled={busy} className="rounded-lg border border-rose-300/30 px-3 py-2 text-sm text-rose-200 hover:bg-rose-300/10 disabled:opacity-50">刪除賽事</button></div>}
        <div className="mt-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-slate-950/50 p-3"><Users size={17} className="text-cyan-300"/><div className="mt-2 text-2xl font-bold">{bundle.entries.length}</div><div className="text-xs text-slate-500">報名選手</div></div><div className="rounded-xl bg-slate-950/50 p-3"><Swords size={17} className="text-cyan-300"/><div className="mt-2 text-2xl font-bold">{currentRoundCount}</div><div className="text-xs text-slate-500">已建立輪次</div></div><div className="rounded-xl bg-slate-950/50 p-3"><Trophy size={17} className="text-cyan-300"/><div className="mt-2 text-2xl font-bold">{bundle.standings[0]?.rank??'—'}</div><div className="text-xs text-slate-500">目前第一名排名</div></div></div>
      </section>
      {editOpen&&isOrganizer&&<section className="rounded-2xl border border-cyan-300/20 bg-slate-900 p-5"><h2 className="font-bold">修改賽事設定</h2><div className="mt-3 grid gap-3 md:grid-cols-2"><label className="text-sm text-slate-400">賽事名稱<input value={name} onChange={e=>setName(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label><label className="text-sm text-slate-400">規則集<select value={rulesetId} onChange={e=>setRulesetId(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="">選擇規則集</option>{rulesets.map(r=><option key={String(r.id)} value={String(r.id)}>{String(r.name)}</option>)}</select></label><label className="text-sm text-slate-400">參賽模式<select value={participationMode} onChange={e=>setParticipationMode(e.target.value as "solo"|"duo")} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="solo">單人賽</option><option value="duo">雙人組隊賽</option></select></label><label className="text-sm text-slate-400">賽制<select value={format} onChange={e=>setFormat(e.target.value as TournamentRecord['format'])} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="swiss">瑞士輪</option><option value="single_elimination">單淘汰</option><option value="swiss_then_single_elimination">瑞士輪＋淘汰賽</option></select></label><label className="text-sm text-slate-400">參賽模式<select value={participationMode} onChange={e=>setParticipationMode(e.target.value as "solo"|"duo")} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="solo">單人賽</option><option value="duo">雙人組隊賽</option></select></label><label className="text-sm text-slate-400">賽事開始<input type="datetime-local" value={startsAt} onChange={e=>setStartsAt(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label><label className="text-sm text-slate-400">報名截止<input type="datetime-local" value={registrationClosesAt} onChange={e=>setRegistrationClosesAt(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label><label className="text-sm text-slate-400">報名人數上限<input type="number" min={2} value={capacity} onChange={e=>setCapacity(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>{format!=='single_elimination'&&<label className="text-sm text-slate-400">瑞士輪輪數<input type="number" min={1} max={20} value={swissRounds} onChange={e=>setSwissRounds(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>}{format==='swiss_then_single_elimination'&&<label className="text-sm text-slate-400">晉級淘汰賽人數<select value={playoffCut} onChange={e=>setPlayoffCut(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="4">4</option><option value="8">8</option><option value="16">16</option><option value="32">32</option><option value="64">64</option></select></label>}<label className="text-sm text-slate-400">對戰制<select value={bestOf} onChange={e=>setBestOf(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="1">BO1</option><option value="3">BO3</option><option value="5">BO5</option></select></label><label className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-950 p-3 text-sm text-slate-300 md:col-span-2"><input type="checkbox" checked={allowTeamChangesDuringEvent} onChange={e=>setAllowTeamChangesDuringEvent(e.target.checked)} className="h-4 w-4 accent-cyan-300"/>允許比賽期間更新報名隊伍</label><label className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-950 p-3 text-sm text-slate-300 md:col-span-2"><input type="checkbox" checked={teamVisibilityOpen} onChange={e=>setTeamVisibilityOpen(e.target.checked)} className="h-4 w-4 accent-cyan-300"/>開放參賽者查詢其他人的報名隊伍</label><label className="text-sm text-slate-400 md:col-span-2">賽事說明<textarea rows={3} value={description} onChange={e=>setDescription(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label></div><div className="mt-4 flex justify-end gap-2"><button onClick={()=>setEditOpen(false)} className="rounded-lg border border-white/15 px-4 py-2 text-sm">取消</button><button onClick={handleUpdateTournament} disabled={busy} className="rounded-lg bg-cyan-300 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">{busy?'儲存中…':'儲存變更'}</button></div></section>}
      {error&&<p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
      {notice&&<p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">{notice}</p>}

      {tournament.participation_mode==='duo'&&user&&registrationAvailable&&<DuoRegistration tournamentId={tournament.id} userId={user.id} teams={teams}/>}
      {user&&!registrationAvailable&&tournament.status==='registration'&&<p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{registrationDeadlinePassed?'報名已截止，無法提交新報名。':registrationNotYetOpen?'報名尚未開始。':tournament.capacity!==null&&bundle.entries.filter(e=>e.participation_status==='active').length>=tournament.capacity?'報名人數已達上限。':'目前無法報名。'}</p>}
      {tournament.participation_mode!=='duo'&&user&&(registrationAvailable||(!!myEntry&&myEntry.participation_status==='active'&&tournament.status==='ongoing'&&tournament.allow_team_changes_during_event===true))&&<section className="rounded-2xl border border-cyan-300/20 bg-slate-900 p-5"><h2 className="font-bold">{myEntry?'更換報名隊伍':'參加這場賽事'}</h2><p className="mt-1 text-sm text-slate-400">選擇一支已保存且填滿六隻寶可夢的隊伍，{myEntry?'更新後只會變更本場賽事的隊伍快照。':'報名時會保存隊伍快照。'}</p><div className="mt-3 flex flex-wrap gap-2"><select value={teamVersionId||myEntry?.team_version_id||''} onChange={e=>setTeamVersionId(e.target.value)} className="min-w-64 rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-sm text-white"><option value="">選擇通過 M-D 檢查的隊伍</option>{validMyTeams.map(x=><option key={x.version.id} value={x.version.id}>{x.teamName} · v{x.version.version}</option>)}</select><button onClick={handleRegister} disabled={busy||!teamVersionId||!validMyTeams.some(x=>x.version.id===teamVersionId)} className="rounded-lg bg-cyan-300 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50">{myEntry?'更新報名隊伍':'確認報名'}</button></div>{validMyTeams.find(x=>x.version.id===teamVersionId)&&<PublicTeamSnapshot teamData={validMyTeams.find(x=>x.version.id===teamVersionId)!.version.team_data as any}/>} 
        {validMyTeams.length===0&&<p className="mt-3 text-sm text-amber-200">目前沒有通過本機 M-D 隊伍檢查的最新版本。請先修正下方隊伍問題，另存新版本後再報名。</p>}
        {invalidMyTeams.length>0&&<div className="mt-3 space-y-2"><p className="text-xs font-semibold text-slate-400">未列入可報名選單的隊伍（含原因）</p>{invalidMyTeams.map(x=><div key={x.version.id} className="rounded-lg border border-amber-300/15 bg-amber-300/5 p-3 text-xs"><p className="font-semibold text-amber-100">{x.teamName} · v{x.version.version}</p><ul className="mt-1 list-disc space-y-1 pl-4 text-slate-400">{x.validationErrors.map((message,index)=><li key={index}>{message}</li>)}</ul></div>)}</div>}</section>}

      {bundle.stages.map((stage:Record<string,unknown>)=>{
        const stageRounds=rounds.filter(r=>r.stage_id===stage.id);
        const latest=stageRounds[stageRounds.length-1];
        return <section key={String(stage.id)} className="rounded-2xl border border-white/10 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs text-cyan-300">STAGE {String(stage.stage_order)}</p><h2 className="mt-1 text-xl font-bold">{String(stage.name)}</h2></div>{isOrganizer&&tournament.status!=='completed'&&<button onClick={()=>handleStartRound(String(stage.id))} disabled={busy||!!(latest&&latest.status!=='completed')} className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-3 py-2 text-sm font-bold text-slate-950 disabled:opacity-50"><Plus size={15}/>{latest?'建立下一輪':'建立第一輪'}</button>}</div>
          {!stageRounds.length?<p className="mt-4 text-sm text-slate-500">尚未建立輪次。</p>:tournament.format==='single_elimination'?(()=>{const activeCount=bundle.entries.filter(entry=>entry.participation_status==='active').length;const totalRounds=Math.max(1,Math.ceil(Math.log2(Math.max(2,activeCount))));return <div className="mt-5 overflow-x-auto pb-5"><div className="flex min-w-max items-center rounded-xl border border-white/10 bg-slate-950/60 p-4">{Array.from({length:totalRounds},(_,idx)=>{const number=idx+1;const round=stageRounds.find(r=>r.round_number===number);const realPairs=round?pairings.filter(p=>p.round_id===round.id):[];const placeholderCount=Math.max(1,Math.ceil(Math.max(1,activeCount)/Math.pow(2,number)));const previousRound=stageRounds.find(r=>r.round_number===number-1);
const previousPairs=previousRound?pairings.filter(p=>p.round_id===previousRound.id).sort((a,b)=>(a.pairing_order??0)-(b.pairing_order??0)):[];
const winnerForPair=(pair:any)=>{
  const result:Record<string,unknown>|undefined=pair.winner_entry_id?{winner_entry_id:pair.winner_entry_id}:pair.match_id?results[pair.match_id]:undefined;
  if(pair.pairing_status==='bye')return pair.entry_a||pair.entry_b;
  return (result?.winner_entry_id as string|null|undefined)||null;
};
// Keep the bracket tree's original slot positions. Never compact winners into
// a new array: source pairings 1+2 feed next pairing 1, 3+4 feed next pairing 2.
const maxPreviousOrder=previousPairs.reduce((max,pair)=>Math.max(max,pair.pairing_order||0),0);
const projectedPairs=Array.from({length:Math.ceil(maxPreviousOrder/2)},(_,i)=>{
  // Fixed bracket mapping: source pairing orders 2n-1 and 2n feed
  // destination pairing n. Missing source rows remain empty slots; they
  // must never cause later pairings to shift toward the front.
  const left=previousPairs.find(pair=>pair.pairing_order===i*2+1);
  const right=previousPairs.find(pair=>pair.pairing_order===i*2+2);
  return {
    id:'future-'+number+'-'+i,
    round_id:round?.id||'',
    stage_id:String(stage.id),
    round_number:number,
    pairing_order:i+1,
    match_id:null,
    entry_a:left?winnerForPair(left):null,
    entry_b:right?winnerForPair(right):null,
    pairing_status:'pending',
  };
});
// Render every stored pairing into its explicit bracket slot. Database rows
// may be sparse (e.g. only pairing_order=3 exists); array position must never
// be used as a substitute for pairing_order.
const maxStoredOrder=realPairs.reduce((max,pair)=>Math.max(max,pair.pairing_order||0),0);
const items=Array.from({length:Math.max(placeholderCount,projectedPairs.length,maxStoredOrder)},(_,i)=>{
  const slotOrder=i+1;
  const stored=realPairs.find(pair=>pair.pairing_order===slotOrder);
  const projected=projectedPairs[i];
  if(stored) return number===1?stored:{
    ...stored,
    entry_a:stored.entry_a||projected?.entry_a||null,
    entry_b:stored.entry_b||projected?.entry_b||null,
  };
  return projected||({id:'future-'+number+'-'+i,round_id:round?.id||'',stage_id:String(stage.id),round_number:number,pairing_order:slotOrder,match_id:null,entry_a:null,entry_b:null,pairing_status:'pending'} as any);
});return <div key={number} className="relative flex w-64 shrink-0 flex-col justify-around gap-4 border-r border-cyan-300/10 px-3" style={{minHeight:Math.max(240,placeholderCount*150)}}><div className="absolute left-3 right-3 top-0 flex items-center justify-between"><h3 className="font-semibold text-sm">{number===totalRounds?'冠軍戰':number===totalRounds-1?'準決賽':'第 '+number+' 輪'}</h3>{round&&<div className="flex items-center gap-2"><span className="text-[10px] text-slate-500">{round.status}</span>{isOrganizer&&round.status==='pairings_published'&&<button onClick={()=>openPairingOverride(round.id)} className="text-xs text-amber-200">調整</button>}</div>}</div><div className="mt-8 flex flex-1 flex-col justify-around gap-4">{items.map((pair:any)=>{const result:Record<string,unknown>|undefined=pair.winner_entry_id?{winner_entry_id:pair.winner_entry_id}:pair.match_id?results[pair.match_id]:undefined;const pending=!round;return <article key={pair.id} className={'relative rounded-xl border p-3 shadow-lg '+(pending?'border-dashed border-white/15 bg-slate-900/50':'border-white/10 bg-slate-900')}>{isOrganizer&&pair.pairing_status!=='bye'&&!result&&pair.entry_a&&pair.entry_b?<button disabled={busy} onClick={()=>handleOrganizerAdvance(pair,pair.entry_a!)} className="w-full rounded-lg border border-cyan-300/30 bg-slate-950 px-3 py-2 text-left text-sm hover:border-cyan-300 hover:bg-cyan-300/10 disabled:opacity-50">指定晉級：{entryLabel(pair.entry_a)}</button>:<div className={'rounded-lg px-3 py-2 text-sm '+((result?.winner_entry_id===pair.entry_a||(pair.pairing_status==='bye'&&!!pair.entry_a))?'border border-emerald-400/50 bg-emerald-400/10':'bg-slate-950')}>{pair.entry_a?entryLabel(pair.entry_a):'勝者待定'}</div>}<div className="my-1 px-3 text-[10px] text-slate-500">{pair.pairing_status==='bye'?'BYE · 自動晉級':'VS'}</div>{isOrganizer&&pair.pairing_status!=='bye'&&!result&&pair.entry_a&&pair.entry_b?<button disabled={busy} onClick={()=>handleOrganizerAdvance(pair,pair.entry_b!)} className="w-full rounded-lg border border-cyan-300/30 bg-slate-950 px-3 py-2 text-left text-sm hover:border-cyan-300 hover:bg-cyan-300/10 disabled:opacity-50">指定晉級：{entryLabel(pair.entry_b)}</button>:<div className={'rounded-lg px-3 py-2 text-sm '+((result?.winner_entry_id===pair.entry_b||(pair.pairing_status==='bye'&&!!pair.entry_b))?'border border-emerald-400/50 bg-emerald-400/10':'bg-slate-950')}>{pair.entry_b?entryLabel(pair.entry_b):'勝者待定'}</div>}{!pending&&<div className="mt-2 flex items-center justify-between text-xs text-slate-500">{pair.pairing_status==='bye'?<span className="font-semibold text-emerald-300">BYE · 自動晉級</span>:result?<span className="text-emerald-300">已確認 · {String(result.score_entry_a??'')}-{String(result.score_entry_b??'')}</span>:<span>{pair.match_id?'待主辦方判定':'待處理'}</span>}{pair.match_id&&!result&&myEntry&&(pair.entry_a===myEntry.id||pair.entry_b===myEntry.id)&&<button onClick={()=>{setReportTarget(pair);setWinnerId(pair.entry_a||'');}} className="text-cyan-300">回報賽果</button>}</div>}</article>;})}</div></div>;})}</div></div>;})():stageRounds.map(round=><div key={round.id} className="mt-4 rounded-xl border border-white/10 bg-slate-950/60 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">第 {round.round_number} 輪</h3><div className="flex items-center gap-2"><span className="text-xs text-slate-500">{round.status}</span>{isOrganizer&&round.status==='pairings_published'&&<button onClick={()=>openPairingOverride(round.id)} className="rounded border border-amber-300/30 px-2.5 py-1.5 text-xs text-amber-200 hover:border-amber-200">調整配對</button>}</div></div><div className="mt-3 space-y-2">{pairings.filter(p=>p.round_id===round.id).map(pair=><div key={pair.id} className="rounded-lg border border-white/5 bg-slate-900 px-3 py-3 text-sm"><div className="flex items-center gap-2"><span className="font-semibold">{entryLabel(pair.entry_a)}</span><span className="text-xs text-slate-600">VS</span><span className="font-semibold">{entryLabel(pair.entry_b)}</span>{pair.pairing_status==='bye'&&<span className="text-xs text-amber-200">BYE</span>}</div></div>)}</div></div>)}
        </section>;
      })}

      {isOrganizer&&overrideRoundId&&<section className="rounded-2xl border border-amber-300/25 bg-slate-900 p-5">
        <div className="flex items-center justify-between gap-3"><h2 className="font-bold">主辦方調整配對</h2><button onClick={()=>setOverrideRoundId(null)} className="text-sm text-slate-400">取消</button></div>
        <p className="mt-2 text-xs leading-6 text-slate-500">只有在該輪尚未收到任何賽果回報前才能調整。每位有效報名者必須且只能出現一次；覆寫原因會留下稽核紀錄。</p>
        <div className="mt-4 space-y-2">{overridePairs.map((row,index)=><div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <select value={row.entry_a||''} onChange={e=>updateOverride(index,'entry_a',e.target.value)} className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-sm text-white"><option value="">選擇 A 方</option>{bundle.entries.filter(entry=>entry.participation_status==='active').map(entry=><option key={entry.id} value={entry.id}>{profiles[entry.user_id]||entry.user_id.slice(0,8)}</option>)}</select>
          <select value={row.entry_b||''} onChange={e=>updateOverride(index,'entry_b',e.target.value)} className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-sm text-white"><option value="">BYE（輪空）</option>{bundle.entries.filter(entry=>entry.participation_status==='active'&&entry.id!==row.entry_a).map(entry=><option key={entry.id} value={entry.id}>{profiles[entry.user_id]||entry.user_id.slice(0,8)}</option>)}</select>
          <button onClick={()=>removeOverridePair(index)} className="rounded-lg border border-rose-300/25 px-3 py-2 text-xs text-rose-200">移除</button>
        </div>)}</div>
        <button onClick={addOverridePair} className="mt-3 rounded-lg border border-white/15 px-3 py-2 text-xs hover:border-cyan-300">新增一組配對</button>
        <label className="mt-4 block text-sm text-slate-400">調整原因<input value={overrideReason} onChange={e=>setOverrideReason(e.target.value)} placeholder="例如：選手退賽、裁判判定重新配對" className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
        <div className="mt-4 flex justify-end"><button onClick={savePairingOverride} disabled={busy||!overrideReason.trim()||!overridePairs.length} className="rounded-lg bg-amber-300 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50">保存並發布調整</button></div>
      </section>}

      {reportTarget&&<section className="rounded-2xl border border-cyan-300/20 bg-slate-900 p-5"><h2 className="font-bold">回報對戰結果</h2><div className="mt-3 grid gap-3 sm:grid-cols-4"><label className="text-sm text-slate-400 sm:col-span-2">勝方<select value={winnerId} onChange={e=>setWinnerId(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="">平手／無勝方</option><option value={reportTarget.entry_a||''}>{entryLabel(reportTarget.entry_a)}</option><option value={reportTarget.entry_b||''}>{entryLabel(reportTarget.entry_b)}</option></select></label><label className="text-sm text-slate-400">A 方比分<input type="number" min={0} value={scoreA} onChange={e=>setScoreA(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label><label className="text-sm text-slate-400">B 方比分<input type="number" min={0} value={scoreB} onChange={e=>setScoreB(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label></div><input value={reportNote} onChange={e=>setReportNote(e.target.value)} placeholder="備註（選填）" className="mt-3 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-sm text-white"/><div className="mt-3 flex gap-2"><button onClick={handleReport} disabled={busy} className="rounded-lg bg-cyan-300 px-4 py-2 text-sm font-bold text-slate-950">提交結果</button><button onClick={()=>setReportTarget(null)} className="rounded-lg border border-white/15 px-4 py-2 text-sm">取消</button></div></section>}

      {isOrganizer&&reports.length>0&&<section className="rounded-2xl border border-amber-300/20 bg-slate-900 p-5"><div className="flex items-center gap-2"><ClipboardCheck size={18} className="text-amber-200"/><h2 className="font-bold">待確認賽果</h2><span className="rounded-full bg-amber-300/10 px-2 py-0.5 text-xs text-amber-200">{reports.length}</span></div><div className="mt-3 space-y-2">{reports.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-3"><div className="text-sm"><div className="font-semibold">回報比分 {r.reported_score_a??'—'} : {r.reported_score_b??'—'}</div><div className="mt-1 text-xs text-slate-500">{r.report_note||'無備註'} · Match {r.match_id.slice(0,8)}</div></div><div className="flex gap-2"><button onClick={()=>handleResolve(r,false)} disabled={busy} className="rounded-lg border border-rose-300/30 px-3 py-2 text-xs text-rose-200">駁回</button><button onClick={()=>handleResolve(r,true)} disabled={busy} className="rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-slate-950">確認</button></div></div>)}</div></section>}

      {(isOrganizer||tournament.team_visibility_open!==false)&&<section className="rounded-2xl border border-cyan-300/20 bg-slate-900 p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">本場賽事隊伍查詢</h2><p className="mt-1 text-xs text-slate-400">搜尋本場已報名選手，查看他報名時提交的隊伍快照。</p></div><span className="text-xs text-slate-500">{bundle.entries.length} 位參賽者</span></div><input value={entryTeamSearch} onChange={e=>setEntryTeamSearch(e.target.value)} placeholder="輸入參賽者暱稱搜尋…" className="mt-3 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-300"/><div className="mt-3 space-y-2">{bundle.entries.filter(entry=>{const q=entryTeamSearch.trim().toLocaleLowerCase();return !q||entryLabel(entry.id).toLocaleLowerCase().includes(q);}).map(entry=><div key={entry.id} className="rounded-lg border border-white/5 bg-slate-950/60 px-3 py-3"><div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><div className="text-sm font-semibold">{entryLabel(entry.id)}</div><div className="mt-1 text-xs text-slate-500">{entry.participation_status==='active'?'有效參賽':entry.participation_status==='disqualified'?'取消資格':'已退賽'}{entry.status_reason?' · '+entry.status_reason:''}</div></div>{isOrganizer&&entry.participation_status==='active'&&<div className="flex gap-2"><button onClick={()=>changeEntryStatus(entry.id,'withdrawn')} disabled={busy} className="rounded-lg border border-white/15 px-2.5 py-1.5 text-xs text-slate-300">登記退賽</button><button onClick={()=>changeEntryStatus(entry.id,'disqualified')} disabled={busy} className="rounded-lg border border-rose-300/25 px-2.5 py-1.5 text-xs text-rose-200">取消資格</button></div>}</div>{entry.submitted_team_snapshot?<PublicTeamSnapshot teamData={entry.submitted_team_snapshot as TeamData} title="查看本場報名隊伍"/>:<p className="mt-2 text-xs text-slate-500">此參賽者尚無可查看的隊伍快照。</p>}</div>)}</div>{bundle.entries.filter(entry=>{const q=entryTeamSearch.trim().toLocaleLowerCase();return q&&entryLabel(entry.id).toLocaleLowerCase().includes(q);}).length===0&&<p className="mt-3 text-sm text-slate-500">{entryTeamSearch.trim()?'找不到符合的參賽者。':'目前沒有參賽者。'}</p>}</section>}

      <section className="rounded-2xl border border-white/10 bg-slate-900 p-5"><h2 className="font-bold">參賽選手與排名</h2>{bundle.standings.length?<div className="mt-3 overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm"><thead className="text-xs text-slate-500"><tr><th className="p-2">名次</th><th className="p-2">選手</th><th className="p-2">積分</th><th className="p-2">勝／敗／平</th><th className="p-2">OMW</th></tr></thead><tbody>{bundle.standings.map((s:Record<string,unknown>)=>{const e=entryById.get(String(s.entry_id));return <tr key={String(s.id)} className="border-t border-white/5"><td className="p-2 font-bold text-cyan-200">{String(s.rank??'—')}</td><td className="p-2">{e?entryLabel(e.id):'—'}</td><td className="p-2 font-semibold">{String(s.match_points??0)}</td><td className="p-2 text-slate-400">{String(s.wins??0)} / {String(s.losses??0)} / {String(s.draws??0)}</td><td className="p-2 text-slate-400">{s.omw_percent===null?'—':String(s.omw_percent)}</td></tr>})}</tbody></table></div>:<p className="mt-3 text-sm text-slate-500">排名將於賽果確認後自動更新。</p>}</section>
    </div>;
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold tracking-[0.2em] text-cyan-300">TOURNAMENTS</p><h1 className="mt-2 text-3xl font-black">賽事中心</h1><p className="mt-2 text-sm text-slate-400">建立賽事、報名、產生配對並管理賽果。</p></div>{user&&<button onClick={()=>setCreateOpen(v=>!v)} className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-4 py-2.5 text-sm font-bold text-slate-950"><Plus size={16}/> 建立賽事</button>}</div>
    {error&&<p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
    {notice&&<p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">{notice}</p>}
    {createOpen&&<section className="rounded-2xl border border-cyan-300/20 bg-slate-900 p-5"><h2 className="text-xl font-bold">建立新賽事</h2><div className="mt-4 grid gap-3 md:grid-cols-2"><label className="text-sm text-slate-400">賽事名稱<input value={name} onChange={e=>setName(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label><label className="text-sm text-slate-400">規則集<select value={rulesetId} onChange={e=>setRulesetId(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="">選擇規則集</option>{rulesets.map(r=><option key={String(r.id)} value={String(r.id)}>{String(r.name)}{r.is_active?'（啟用）':''}</option>)}</select></label><label className="text-sm text-slate-400">賽制<select value={format} onChange={e=>setFormat(e.target.value as TournamentRecord['format'])} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="swiss">瑞士輪</option><option value="single_elimination">單淘汰</option><option value="swiss_then_single_elimination">瑞士輪＋淘汰賽</option></select></label><label className="text-sm text-slate-400">參賽模式<select value={participationMode} onChange={e=>setParticipationMode(e.target.value as "solo"|"duo")} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="solo">單人賽</option><option value="duo">雙人組隊賽</option></select></label><label className="text-sm text-slate-400">賽事開始<input type="datetime-local" value={startsAt} onChange={e=>setStartsAt(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label><label className="text-sm text-slate-400">報名截止<input type="datetime-local" value={registrationClosesAt} onChange={e=>setRegistrationClosesAt(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label><label className="text-sm text-slate-400">報名人數上限<input type="number" min={2} value={capacity} onChange={e=>setCapacity(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>{format!=='single_elimination'&&<label className="text-sm text-slate-400">瑞士輪輪數<input type="number" min={1} max={20} value={swissRounds} onChange={e=>setSwissRounds(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>}{format==='swiss_then_single_elimination'&&<label className="text-sm text-slate-400">晉級淘汰賽人數<select value={playoffCut} onChange={e=>setPlayoffCut(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="4">4</option><option value="8">8</option><option value="16">16</option><option value="32">32</option><option value="64">64</option></select></label>}<label className="text-sm text-slate-400">對戰制<select value={bestOf} onChange={e=>setBestOf(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"><option value="1">BO1</option><option value="3">BO3</option><option value="5">BO5</option></select></label><label className="text-sm text-slate-400 md:col-span-2">賽事說明<textarea rows={3} value={description} onChange={e=>setDescription(e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label></div><div className="mt-4 flex justify-end gap-2"><button onClick={()=>setCreateOpen(false)} className="rounded-lg border border-white/15 px-4 py-2 text-sm">取消</button><button onClick={handleCreate} disabled={busy} className="rounded-lg bg-cyan-300 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50">{busy?'建立中…':'建立並開放報名'}</button></div></section>}
    <div className="grid gap-4 md:grid-cols-2">{list.map(t=><button key={t.id} onClick={()=>{setSelected(t.id);setError('');setNotice('');}} className="rounded-2xl border border-white/10 bg-slate-900 p-5 text-left transition hover:border-cyan-300/50"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold text-cyan-300">{formatName[t.format]||t.format}</p><h2 className="mt-2 text-xl font-bold">{t.name}</h2></div><span className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs text-slate-400">{getTournamentStatusLabel(t)}</span></div><p className="mt-3 text-sm leading-6 text-slate-400">{t.description||'尚未新增賽事說明。'}</p><div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-500"><span className="inline-flex items-center gap-1"><CalendarDays size={14}/>{t.starts_at?new Date(t.starts_at).toLocaleString('zh-TW'):'時間未設定'}</span><span className="inline-flex items-center gap-1"><Users size={14}/>{t.capacity?'上限 '+t.capacity+' 人':'不限人數'}</span></div></button>)}</div>
    {!list.length&&<div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/70 p-10 text-center"><Flag className="mx-auto text-slate-600" size={30}/><h2 className="mt-3 font-bold">目前沒有公開賽事</h2><p className="mt-2 text-sm text-slate-400">建立第一場賽事，或稍後再回來查看社群活動。</p></div>}
    <div className="flex justify-end"><button onClick={()=>refreshList().catch(e=>setError(e.message))} className="inline-flex items-center gap-2 text-xs text-slate-500 hover:text-white"><RefreshCw size={13}/> 重新整理賽事</button></div>
  </div>;
}
