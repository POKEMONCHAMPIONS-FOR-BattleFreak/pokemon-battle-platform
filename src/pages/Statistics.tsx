import { useEffect, useState } from 'react';
import { ChartNoAxesCombined, Medal, Swords, Users, Trophy, RefreshCw } from 'lucide-react';
import { explainDbError, getDb } from '../lib/db';

type StatCard={label:string;value:string|number;hint:string;icon:typeof Users};
export function Statistics() {
  const [cards,setCards]=useState<StatCard[]>([]);
  const [top,setTop]=useState<{rank:number;name:string;points:number;wins:number}[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  async function load(){
    setLoading(true);setError('');
    try{
      const db=getDb();
      const [tournaments,teams,entries,standings]=await Promise.all([
        db.from('tournaments').select('id',{count:'exact',head:true}).eq('is_public',true),
        db.from('teams').select('id',{count:'exact',head:true}).eq('is_public',true),
        db.from('tournament_entries').select('id',{count:'exact',head:true}),
        db.from('tournament_standings').select('entry_id,match_points,wins,rank,tournament_id').order('match_points',{ascending:false}).limit(10),
      ]);
      for(const item of [tournaments,teams,entries,standings])if(item.error)throw new Error(explainDbError(item.error));
      setCards([
        {label:'公開賽事',value:tournaments.count??0,hint:'目前可瀏覽的賽事',icon:Trophy},
        {label:'公開隊伍',value:teams.count??0,hint:'選手分享的隊伍',icon:Users},
        {label:'累積報名',value:entries.count??0,hint:'所有賽事報名紀錄',icon:Swords},
        {label:'排名資料',value:standings.data?.length??0,hint:'最新查詢的前十名紀錄',icon:Medal},
      ]);
      const rows=(standings.data||[]) as Record<string,unknown>[];
      const ids=[...new Set(rows.map(x=>String(x.entry_id)))];
      if(ids.length){
        const {data:entriesData,error:entryError}=await db.from('tournament_entries').select('id,user_id').in('id',ids);
        if(entryError)throw new Error(explainDbError(entryError));
        const userIds=[...new Set((entriesData||[]).map(x=>String(x.user_id)))];
        const {data:profiles,error:profileError}=await db.from('profiles').select('id,username,display_name').in('id',userIds);
        if(profileError)throw new Error(explainDbError(profileError));
        const nameByUser=new Map((profiles||[]).map(x=>[String(x.id),String(x.username||x.display_name||'選手')]));
        const userByEntry=new Map((entriesData||[]).map(x=>[String(x.id),String(x.user_id)]));
        setTop(rows.map(x=>({
          rank:Number(x.rank||0),
          name:nameByUser.get(userByEntry.get(String(x.entry_id))||'')||'選手',
          points:Number(x.match_points||0),
          wins:Number(x.wins||0),
        })));
      }else setTop([]);
    }catch(e){setError(e instanceof Error?e.message:'統計資料載入失敗。');}
    finally{setLoading(false);}
  }
  useEffect(()=>{load();},[]);
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold tracking-[0.2em] text-cyan-300">LEADERBOARD</p><h1 className="mt-2 text-3xl font-black">戰績統計</h1><p className="mt-2 text-sm text-slate-400">彙整公開賽事、隊伍與選手排名資料。</p></div><button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm hover:border-cyan-300"><RefreshCw size={15}/> 更新</button></div>
    {error&&<p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
    {loading?<div className="rounded-xl border border-white/10 bg-slate-900 p-8 text-center text-slate-400">正在計算統計…</div>:<>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(card=>{const Icon=card.icon;return <article key={card.label} className="rounded-2xl border border-white/10 bg-slate-900 p-5"><Icon size={20} className="text-cyan-300"/><div className="mt-4 text-3xl font-black tabular-nums">{card.value}</div><div className="mt-1 font-semibold">{card.label}</div><div className="mt-1 text-xs text-slate-500">{card.hint}</div></article>})}</div>
      <section className="rounded-2xl border border-white/10 bg-slate-900 p-5"><div className="flex items-center gap-2"><ChartNoAxesCombined size={19} className="text-cyan-300"/><h2 className="font-bold">選手排名快照</h2></div>{top.length?<div className="mt-4 overflow-x-auto"><table className="w-full min-w-[440px] text-sm"><thead className="text-left text-xs text-slate-500"><tr><th className="p-2">名次</th><th className="p-2">選手</th><th className="p-2">積分</th><th className="p-2">勝場</th></tr></thead><tbody>{top.map((row,i)=><tr key={i} className="border-t border-white/5"><td className="p-2 font-bold text-cyan-200">{row.rank||i+1}</td><td className="p-2">{row.name}</td><td className="p-2">{row.points}</td><td className="p-2 text-slate-400">{row.wins}</td></tr>)}</tbody></table></div>:<p className="mt-3 text-sm text-slate-500">尚無已確認的賽果，因此暫時沒有選手排名。</p>}</section>
    </>}
  </div>;
}
