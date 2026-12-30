import { useEffect, useState } from 'react';
import { Medal, Swords, Users, Trophy, RefreshCw } from 'lucide-react';
import { explainDbError, getDb } from '../lib/db';
import { useAuth } from '../components/AuthProvider';

type Source='public_online'|'official';
type ExternalSnapshot={id:string;period_start:string;period_end:string;tournament_count:number;team_count:number;battle_count:number;imported_at:string};
type UsageRow={id:string;snapshot_id:string;pokemon_slug:string;pokemon_name_zh:string;pokemon_name_en:string|null;teams_used:number;usage_rate:number;usage_rank:number|null;common_items:unknown[];common_abilities:unknown[];common_moves:unknown[];common_partners:unknown[]};
type ExternalEvent={id:string;name:string;event_date:string;player_count:number;team_count:number;source_url:string|null};
type LocalStatCard={label:string;value:string|number;hint:string;icon:typeof Users};
export function Statistics() {
 const { user } = useAuth();
 const [source,setSource]=useState<Source>('public_online');
 const [tab,setTab]=useState<'usage'|'trends'|'events'|'local'>('usage');
 const [snapshots,setSnapshots]=useState<ExternalSnapshot[]>([]);
 const [usage,setUsage]=useState<UsageRow[]>([]);
 const [events,setEvents]=useState<ExternalEvent[]>([]);
 const [cards,setCards]=useState<LocalStatCard[]>([]);
 const [top,setTop]=useState<{rank:number;name:string;points:number;wins:number}[]>([]);
 const [loading,setLoading]=useState(true); const [error,setError]=useState(''); const [importing,setImporting]=useState(false); const [importNotice,setImportNotice]=useState(''); const [expanded,setExpanded]=useState<string|null>(null);
 async function load(){
  setLoading(true);setError('');
  try{
   const db=getDb();
   const [sr,er]=await Promise.all([
    db.from('pokemon_usage_snapshots').select('*').eq('source',source).eq('regulation','M-D').order('period_end',{ascending:false}).limit(2),
    db.from('external_tournaments').select('id,name,event_date,player_count,team_count,source_url').eq('source',source).eq('regulation','M-D').order('event_date',{ascending:false}).limit(40)
   ]);
   if(sr.error)throw new Error(explainDbError(sr.error)); if(er.error)throw new Error(explainDbError(er.error));
   const ss=(sr.data||[]) as ExternalSnapshot[];setSnapshots(ss);setEvents((er.data||[]) as ExternalEvent[]);
   if(ss.length){const {data,error:e}=await db.from('pokemon_usage_rows').select('*').in('snapshot_id',ss.map(x=>x.id)).order('usage_rank',{ascending:true});if(e)throw new Error(explainDbError(e));setUsage((data||[]) as UsageRow[]);}else setUsage([]);
   const [t,tm,en,st]=await Promise.all([
    db.from('tournaments').select('id',{count:'exact',head:true}).eq('is_public',true),
    db.from('teams').select('id',{count:'exact',head:true}).eq('is_public',true),
    db.from('tournament_entries').select('id',{count:'exact',head:true}),
    db.from('tournament_standings').select('entry_id,match_points,wins,rank').order('match_points',{ascending:false}).limit(10)
   ]);
   for(const x of [t,tm,en,st])if(x.error)throw new Error(explainDbError(x.error));
   setCards([{label:'本站公開賽事',value:t.count??0,hint:'本平台建立的公開賽事',icon:Trophy},{label:'公開隊伍',value:tm.count??0,hint:'選手分享的隊伍',icon:Users},{label:'累積報名',value:en.count??0,hint:'本站賽事報名紀錄',icon:Swords},{label:'排名紀錄',value:st.data?.length??0,hint:'目前查詢前十筆',icon:Medal}]);
   const rows=(st.data||[]) as Record<string,unknown>[];const ids=[...new Set(rows.map(x=>String(x.entry_id)))];
   if(ids.length){const {data:ed,error:ee}=await db.from('tournament_entries').select('id,user_id').in('id',ids);if(ee)throw new Error(explainDbError(ee));const uids=[...new Set((ed||[]).map(x=>String(x.user_id)))];const {data:p,error:pe}=await db.from('profiles').select('id,username,display_name').in('id',uids);if(pe)throw new Error(explainDbError(pe));const names=new Map((p||[]).map(x=>[String(x.id),String(x.username||x.display_name||'選手')]));const owners=new Map((ed||[]).map(x=>[String(x.id),String(x.user_id)]));setTop(rows.map(x=>({rank:Number(x.rank||0),name:names.get(owners.get(String(x.entry_id))||'')||'選手',points:Number(x.match_points||0),wins:Number(x.wins||0)})));}else setTop([]);
  }catch(e){setError(e instanceof Error?e.message:'統計資料載入失敗。');}finally{setLoading(false);}
 }
 async function refreshExternalData(){
  if(!user){setError('請先登入平台帳號，再執行外部賽事匯入。');return;}
  setImporting(true);setImportNotice('正在向 Limitless 取得 M-D 賽事與排名資料…');setError('');
  try{
   const {data:{session},error:sessionError}=await getDb().auth.getSession();
   if(sessionError)throw sessionError;
   if(!session?.access_token)throw new Error('登入狀態已失效，請重新登入後再試。');
   const response=await fetch('/api/statistics/import',{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`,Accept:'application/json'}});
   const payload=await response.json().catch(()=>({error:'伺服器回傳非 JSON 回應。'}));
   if(!response.ok)throw new Error(String(payload.error||payload.message||`匯入失敗（HTTP ${response.status}）。`));
   setImportNotice(`匯入完成：${Number(payload.eventsFound||0)} 場賽事、${Number(payload.importedPlayers||0)} 位選手、${Number(payload.teamsWithOpenLists||0)} 份公開隊伍、${Number(payload.pokemonRanked||0)} 種寶可夢統計。${Number(payload.teamsWithOpenLists||0)===0?' Limitless 目前未提供可解析的公開隊伍清單，因此沒有產生使用率排行。':''}`);
   await load();
  }catch(e){setError(e instanceof Error?e.message:'外部賽事匯入失敗。');setImportNotice('匯入未完成；資料庫現有內容未被標示為成功。');}
  finally{setImporting(false);}
 }
 useEffect(()=>{void load();},[source]);
 const current=snapshots[0],previous=snapshots[1];
 const currentRows=usage.filter(x=>x.snapshot_id===current?.id);
 const oldRows=new Map(usage.filter(x=>x.snapshot_id===previous?.id).map(x=>[x.pokemon_slug,x]));
 const trends=currentRows.map(x=>({row:x,old:oldRows.get(x.pokemon_slug),delta:x.usage_rate-Number(oldRows.get(x.pokemon_slug)?.usage_rate??x.usage_rate)})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
 const sourceLabel=source==='public_online'?'公開線上賽事':'官方賽事';
 const pct=(n:number)=>Number(n||0).toFixed(1)+'%';
 const formatUsageValues=(input:unknown[]):Array<{name:string;count:number|null}>=>{
  let values:unknown=input;
  if(typeof values==='string'){try{values=JSON.parse(values);}catch{return [{name:String(values),count:null}];}}
  if(!Array.isArray(values))return [];
  return values.map((entry)=>{
   if(typeof entry==='string')return {name:entry,count:null};
   if(entry&&typeof entry==='object'){
    const item=entry as Record<string,unknown>;
    return {name:String(item.name??item.pokemon_name_zh??item.pokemon_name_en??'未知'),count:typeof item.count==='number'?item.count:null};
   }
   return {name:String(entry),count:null};
  }).filter(x=>x.name!=='未知'||x.count!==null);
 };
 return <div className="space-y-6">
  <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold tracking-[.2em] text-cyan-300">COMPETITIVE DATA CENTER</p><h1 className="mt-2 text-3xl font-black">賽事統計</h1><p className="mt-2 text-sm text-slate-400">公開線上賽事與官方賽事分開統計，不混合計算。</p></div><button onClick={()=>void refreshExternalData()} disabled={loading||importing} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm hover:border-cyan-300 disabled:opacity-50"><RefreshCw size={15} className={importing?"animate-spin":""}/>{importing?"正在匯入…":"更新資料"}</button></header>
  <div className="grid gap-3 sm:grid-cols-2">{(['public_online','official'] as Source[]).map(x=><button key={x} onClick={()=>setSource(x)} className={`rounded-xl border p-4 text-left ${source===x?'border-cyan-300 bg-cyan-300/10':'border-white/10 bg-slate-900'}`}><b>{x==='public_online'?'公開線上賽事':'官方賽事'}</b><p className="mt-1 text-xs text-slate-400">{x==='public_online'?'Limitless 等公開線上賽事平台':'Regional、International、World Championships'}</p></button>)}</div>
  <nav className="flex flex-wrap gap-2">{([{id:'usage',label:'使用率排行'},{id:'trends',label:'環境變化'},{id:'events',label:'賽事結果'},{id:'local',label:'本站戰績'}] as const).map(x=><button key={x.id} onClick={()=>setTab(x.id)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab===x.id?'bg-cyan-300 text-slate-950':'border border-white/10 bg-slate-900 text-slate-300'}`}>{x.label}</button>)}</nav>
  {error&&<p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}{importNotice&&<p role="status" aria-live="polite" className="rounded-xl border border-cyan-300/20 bg-cyan-300/5 p-3 text-sm text-cyan-100">{importNotice}</p>}
  {loading?<div className="rounded-xl border border-white/10 bg-slate-900 p-8 text-center text-slate-400">正在載入統計資料…</div>:tab==='local'?<><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(c=>{const I=c.icon;return <article key={c.label} className="rounded-2xl border border-white/10 bg-slate-900 p-5"><I className="text-cyan-300"/><div className="mt-4 text-3xl font-black">{c.value}</div><b>{c.label}</b><p className="mt-1 text-xs text-slate-500">{c.hint}</p></article>})}</div><section className="rounded-2xl border border-white/10 bg-slate-900 p-5"><h2 className="font-bold">本站選手排名</h2>{top.length?<div className="mt-4 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th className="p-2">名次</th><th>選手</th><th>積分</th><th>勝場</th></tr></thead><tbody>{top.map((x,i)=><tr key={i} className="border-t border-white/5"><td className="p-2">{x.rank||i+1}</td><td>{x.name}</td><td>{x.points}</td><td>{x.wins}</td></tr>)}</tbody></table></div>:<p className="mt-3 text-sm text-slate-500">尚無已確認賽果。</p>}</section></>:<>
   <section className="rounded-2xl border border-white/10 bg-slate-900 p-4"><div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-bold">{sourceLabel} · M-D</h2><p className="text-xs text-slate-400">{current?`統計期間：${current.period_start} – ${current.period_end}`:'尚未匯入統計快照'}</p></div><span className="text-xs text-slate-500">{current?`更新於 ${new Date(current.imported_at).toLocaleString('zh-TW')}`:'等待資料匯入'}</span></div>{current&&<div className="mt-3 grid grid-cols-3 gap-2">{[{n:current.tournament_count,l:'賽事'},{n:current.team_count,l:'隊伍'},{n:current.battle_count,l:'對戰'}].map(x=><div key={x.l} className="rounded-lg bg-slate-950 p-3"><b className="text-xl">{x.n.toLocaleString()}</b><p className="text-xs text-slate-500">{x.l}</p></div>)}</div>}</section>
   {tab==='usage'&&<section className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900"><div className="border-b border-white/10 p-4"><b>寶可夢使用率排行</b><p className="text-xs text-slate-400">點選寶可夢可展開常見道具、特性、招式與隊友。</p></div>{currentRows.length?currentRows.slice(0,60).map((x,i)=><div key={x.id} className="border-b border-white/5 p-3"><button onClick={()=>setExpanded(expanded===x.id?null:x.id)} className="flex w-full items-center gap-3 text-left"><span className="w-6 text-slate-500">{x.usage_rank||i+1}</span><div className="min-w-0 flex-1"><b>{x.pokemon_name_zh}</b><div className="mt-2 h-2 rounded-full bg-slate-800"><div className="h-2 rounded-full bg-cyan-400" style={{width:`${Math.min(100,x.usage_rate)}%`}}/></div></div><div className="text-right"><b>{pct(x.usage_rate)}</b><p className="text-xs text-slate-500">{x.teams_used} 隊</p></div></button>{expanded===x.id&&<div className="mt-3 grid gap-2 rounded-lg bg-slate-950 p-3 text-xs sm:grid-cols-2">{([{label:'道具',value:x.common_items},{label:'特性',value:x.common_abilities},{label:'招式',value:x.common_moves},{label:'隊友',value:x.common_partners}] as {label:string;value:unknown[]}[]).map(({label,value})=><div key={label}><b>{label}</b>{formatUsageValues(value).length?<ul className="mt-1 space-y-1 text-slate-400">{formatUsageValues(value).map((entry,index)=><li key={index} className="flex items-center justify-between gap-2"><span>{entry.name}</span>{entry.count!==null&&<span className="shrink-0 text-slate-500">{entry.count} 次</span>}</li>)}</ul>:<p className="mt-1 text-slate-500">尚無資料</p>}</div>)}</div>}</div>):<NoData text="尚未匯入使用率快照；不會以模擬數字代替真實統計。"/>}</section>}
   {tab==='trends'&&<section className="rounded-2xl border border-white/10 bg-slate-900 p-4"><b>使用率週期變化</b><p className="text-xs text-slate-400">需要兩個統計期間才能計算升降幅。</p>{previous&&trends.length?trends.slice(0,40).map(x=><div key={x.row.id} className="flex justify-between gap-3 border-b border-white/5 py-3"><div><b>{x.row.pokemon_name_zh}</b><p className="text-xs text-slate-500">{pct(x.old?.usage_rate??x.row.usage_rate)} → {pct(x.row.usage_rate)}</p></div><b className={x.delta>0?'text-emerald-300':x.delta<0?'text-rose-300':'text-slate-400'}>{x.delta>0?'+':''}{x.delta.toFixed(1)} pp</b></div>):<NoData text="目前不足兩期資料，匯入下一期快照後即可比較。" />}</section>}
   {tab==='events'&&<section className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900"><div className="border-b border-white/10 p-4"><b>賽事結果</b></div>{events.length?events.map(x=><div key={x.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 p-4"><div><b>{x.name}</b><p className="text-xs text-slate-500">{x.event_date} · {x.player_count} 人 · {x.team_count} 隊</p></div>{x.source_url&&<a className="text-sm text-cyan-300" href={x.source_url} target="_blank" rel="noreferrer">查看原始賽事 ↗</a>}</div>):<NoData text="尚未匯入賽事與排名資料。" />}</section>}
  </>}
  <p className="text-xs leading-5 text-slate-500">資料來源獨立保存：公開線上賽事（Limitless）與官方 VGC 賽事不會混合；本站舉辦的賽事另列。外部數據只在完成匯入後顯示。</p>
 </div>;
}
function NoData({text}:{text:string}){return <div className="p-8 text-center text-sm text-slate-400">{text}</div>;}
