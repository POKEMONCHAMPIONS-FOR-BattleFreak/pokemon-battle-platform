import { useEffect, useState } from 'react';
import { getDb, explainDbError, validateTeam, type TeamVersion } from '../lib/db';

type DuoRow = {
  id:string;tournament_id:string;captain_id:string;partner_id:string|null;team_name:string;
  captain_team_version_id:string|null;partner_team_version_id:string|null;
  captain_confirmed:boolean;partner_confirmed:boolean;status:string;
};
type TeamOption = {team:{name:string};latest:TeamVersion|null};
type SubmittedTeam = {id:string;version:number;team_data:{pokemon:Array<{species:string;form:string;item:string;ability:string;moves:string[]}>}};
function errorText(value:unknown):string {
  if(value instanceof Error)return value.message;
  if(value&&typeof value==='object'){
    const e=value as {message?:unknown;details?:unknown;hint?:unknown;code?:unknown};
    const parts=[e.message,e.details,e.hint].filter(x=>typeof x==='string'&&x.trim()).map(String);
    if(parts.length)return parts.join('；');
    if(e.code)return '資料庫錯誤（'+String(e.code)+'）';
  }
  return typeof value==='string'?value:'發生未知錯誤，請稍後再試。';
}

export function DuoRegistration({tournamentId,userId,teams}:{tournamentId:string;userId:string;teams:TeamOption[]}) {
  const [rows,setRows]=useState<DuoRow[]>([]);
  const [partnerId,setPartnerId]=useState('');
  const [teamName,setTeamName]=useState('');
  const [editedTeamName,setEditedTeamName]=useState('');
  const [versionId,setVersionId]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [captainTeam,setCaptainTeam]=useState<SubmittedTeam|null>(null);
  const [partnerTeam,setPartnerTeam]=useState<SubmittedTeam|null>(null);
  async function refresh(){
    const {data,error}=await getDb().from('duo_teams').select('*').eq('tournament_id',tournamentId);
    if(error)throw new Error(explainDbError(error));
    setRows((data||[]) as DuoRow[]);
  }
  useEffect(()=>{refresh().catch(e=>setError(e.message));},[tournamentId,userId]);
  const myRows=rows.filter(x=>x.captain_id===userId||x.partner_id===userId);
  const incoming=myRows.filter(x=>x.partner_id===userId&&x.status==='invited');
  const available=teams.filter(x=>x.latest && validateTeam(x.latest.team_data).length===0 && x.latest.team_data.pokemon.filter(p=>p.species.trim()).length===6);
  const selected=myRows.find(x=>x.status!=='cancelled');
  useEffect(()=>{if(selected)setEditedTeamName(selected.team_name);},[selected?.id,selected?.team_name]);
  useEffect(()=>{
    let cancelled=false;
    async function loadSubmittedTeams(){
      setCaptainTeam(null);setPartnerTeam(null);
      if(!selected)return;
      const ids=[selected.captain_team_version_id,selected.partner_team_version_id].filter((x):x is string=>Boolean(x));
      if(!ids.length)return;
      const {data,error}=await getDb().from('team_versions').select('id,version,team_data').in('id',ids);
      if(error)throw new Error(explainDbError(error));
      if(cancelled)return;
      const found=(data||[]) as SubmittedTeam[];
      setCaptainTeam(found.find(x=>x.id===selected.captain_team_version_id)||null);
      setPartnerTeam(found.find(x=>x.id===selected.partner_team_version_id)||null);
    }
    loadSubmittedTeams().catch(e=>{if(!cancelled)setError(errorText(e));});
    return ()=>{cancelled=true;};
  },[selected?.id,selected?.captain_team_version_id,selected?.partner_team_version_id]);
  async function run(fn:()=>Promise<void>,message:string){
    setBusy(true);setError('');setNotice('');
    try{await fn();await refresh();setNotice(message);}
    catch(e){setError(errorText(e));}
    finally{setBusy(false);}
  }
  return <section className="rounded-2xl border border-violet-300/20 bg-slate-900 p-5">
    <h2 className="font-bold">雙人組隊報名</h2>
    <p className="mt-1 text-sm text-slate-400">邀請隊友後，雙方各自提交六隻寶可夢。系統會檢查十二隻寶可夢種類及攜帶物是否重複；雙方都確認後才能報名。</p>
    {error&&<p role="alert" className="mt-3 rounded-lg bg-rose-400/10 p-2 text-sm text-rose-200">{error}</p>}
    {notice&&<p role="status" className="mt-3 rounded-lg bg-emerald-400/10 p-2 text-sm text-emerald-200">{notice}</p>}
    {incoming.map(row=><div key={row.id} className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-3">
      <span className="text-sm">收到組隊邀請：{row.team_name}</span>
      <button disabled={busy} onClick={()=>run(async()=>{const {error}=await getDb().rpc('accept_duo_invite',{p_duo_team_id:row.id});if(error)throw error;},'已接受組隊邀請。')} className="rounded-lg bg-violet-300 px-3 py-2 text-xs font-bold text-slate-950">接受邀請</button>
    </div>)}
    {!selected&&<div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <input value={teamName} onChange={e=>setTeamName(e.target.value)} placeholder="雙人隊伍名稱" className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"/>
      <input value={partnerId} onChange={e=>setPartnerId(e.target.value)} placeholder="隊友 Player ID" className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white"/>
      <button disabled={busy||!teamName.trim()||!partnerId.trim()} onClick={()=>run(async()=>{const {error}=await getDb().rpc('invite_duo_partner',{p_tournament_id:tournamentId,p_partner_username:partnerId,p_team_name:teamName});if(error)throw error;},'組隊邀請已送出。')} className="rounded-lg bg-violet-300 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50">邀請隊友</button>
    </div>}
    {selected&&selected.status!=='invited'&&<div className="mt-3 grid gap-3 lg:grid-cols-2">
      {[
        {label:selected.captain_id===userId?'你的隊伍（隊長）':'隊長隊伍（隊友）',team:captainTeam,versionId:selected.captain_team_version_id,confirmed:selected.captain_confirmed},
        {label:selected.partner_id===userId?'你的隊伍（隊友）':'隊友隊伍',team:partnerTeam,versionId:selected.partner_team_version_id,confirmed:selected.partner_confirmed}
      ].map(side=><div key={side.label} className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
        <div className="flex items-center justify-between gap-2"><strong className="text-sm text-white">{side.label}</strong><span className="text-xs text-slate-400">{side.team?'v'+side.team.version:side.versionId?'已提交，讀取失敗':side.confirmed?'已確認（缺少隊伍版本）':'尚未提交'}</span></div>
        {side.team?<div className="mt-2 space-y-2">{side.team.team_data.pokemon.map((p,i)=>p.species?.trim()?<div key={i} className="rounded-lg border border-white/10 bg-slate-900 p-2 text-xs">
          <div className="font-semibold text-white">{i+1}. {p.species} <span className="font-normal text-slate-400">{p.form}</span></div>
          <div className="mt-1 text-slate-300">道具：{p.item||'不攜帶'}　特性：{p.ability||'未設定'}</div>
          <div className="mt-1 text-slate-400">招式：{(p.moves||[]).filter(Boolean).join('、')||'未設定'}</div>
        </div>:null)}</div>:<p className="mt-2 text-xs text-amber-200">{side.versionId?'已記錄隊伍版本，但目前帳號無法讀取內容；請確認 0008 Migration 已執行成功及 team_versions 的 RLS 讀取政策。':side.confirmed?'確認狀態已勾選，但資料庫沒有對應隊伍版本 ID，這是提交流程資料不一致。':'尚未提交隊伍。'}</p>}
      </div>)}
    </div>}
    {selected&&<div className="mt-3 rounded-xl border border-violet-300/20 bg-slate-950/60 p-3">
      <label className="block text-sm text-slate-400">雙人隊伍名稱<input value={editedTeamName} onChange={e=>setEditedTeamName(e.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-white"/></label>
      <div className="mt-1 text-xs text-slate-400">組隊狀態：{selected.status==='invited'?'等待隊友接受':selected.status==='submitted'?'雙方已確認，可送出報名':'組隊已成立'}</div>
      {selected.status!=='invited'&&<>
        <div className="mt-2 text-xs text-slate-400">你方確認：{(selected.captain_id===userId?selected.captain_confirmed:selected.partner_confirmed)?'已確認':'尚未確認'}；隊友確認：{(selected.captain_id===userId?selected.partner_confirmed:selected.captain_confirmed)?'已確認':'尚未確認'}</div>
        <div className="mt-3 flex flex-wrap gap-2">
          <select value={versionId} onChange={e=>setVersionId(e.target.value)} className="min-w-56 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white">
            <option value="">選擇自己的六隻隊伍</option>
            {available.map(x=><option key={x.latest!.id} value={x.latest!.id}>{x.team.name} · v{x.latest!.version}</option>)}
          </select>
          <button disabled={busy||!versionId||!available.some(x=>x.latest?.id===versionId)} onClick={()=>run(async()=>{const {error}=await getDb().rpc('save_duo_team_submission',{p_duo_team_id:selected.id,p_team_name:editedTeamName,p_team_version_id:versionId,p_confirm:true});if(error)throw error;},'已提交並確認你的六隻隊伍。')} className="rounded-lg bg-violet-300 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50">提交並確認</button>
          {selected.status==='submitted'&&<button disabled={busy} onClick={()=>run(async()=>{const {error}=await getDb().rpc('register_duo_tournament_entry',{p_duo_team_id:selected.id});if(error)throw error;},'雙人組隊報名成功。')} className="rounded-lg bg-emerald-300 px-3 py-2 text-xs font-bold text-slate-950">送出報名</button>}
        </div>
        {!available.length&&<p className="mt-2 text-xs text-amber-200">目前沒有通過六隻寶可夢檢查的隊伍，請先在隊伍管理中完成隊伍。</p>}
      </>}
    </div>}
  </section>;
}
