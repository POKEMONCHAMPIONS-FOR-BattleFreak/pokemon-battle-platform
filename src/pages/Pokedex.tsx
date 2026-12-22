import { useEffect, useMemo, useState } from 'react';
import { Search, Database, RefreshCw } from 'lucide-react';
import { getDb, explainDbError } from '../lib/db';

type Tab='pokemon'|'moves'|'abilities'|'items'|'natures';
type Row=Record<string,unknown>;
const tabs:{id:Tab;label:string}[]=[
  {id:'pokemon',label:'寶可夢'},{id:'moves',label:'招式'},{id:'abilities',label:'特性'},{id:'items',label:'道具'},{id:'natures',label:'性格'},
];

export function Pokedex() {
  const [tab,setTab]=useState<Tab>('pokemon');
  const [rows,setRows]=useState<Row[]>([]);
  const [forms,setForms]=useState<Row[]>([]);
  const [query,setQuery]=useState('');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');

  async function load(nextTab:Tab=tab) {
    setLoading(true);setError('');
    try{
      const table=nextTab==='pokemon'?'pokemon':nextTab;
      const {data,error}=await getDb().from(table).select('*').limit(2000);
      if(error)throw new Error(explainDbError(error));
      setRows(data||[]);
      if(nextTab==='pokemon'){
        const {data:formData,error:formError}=await getDb().from('pokemon_forms').select('*').limit(3000);
        if(formError)throw new Error(explainDbError(formError));
        setForms(formData||[]);
      }else setForms([]);
    }catch(e){setError(e instanceof Error?e.message:'資料載入失敗。');setRows([]);setForms([]);}
    finally{setLoading(false);}
  }
  useEffect(()=>{load(tab);},[tab]);

  const filtered=useMemo(()=>{
    const q=query.trim().toLowerCase();
    if(!q)return rows;
    return rows.filter(row=>Object.values(row).some(value=>String(value??'').toLowerCase().includes(q)));
  },[rows,query]);

  const formsByPokemon=useMemo(()=>{
    const map=new Map<string,Row[]>();
    for(const form of forms){const key=String(form.pokemon_id);map.set(key,[...(map.get(key)||[]),form]);}
    return map;
  },[forms]);

  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-semibold tracking-[0.2em] text-cyan-300">REFERENCE DATA</p><h1 className="mt-2 text-3xl font-black">寶可夢資料庫</h1><p className="mt-2 text-sm text-slate-400">集中查詢寶可夢、形態、招式、特性、道具與性格資料。</p></div>
      <button onClick={()=>load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm hover:border-cyan-300 disabled:opacity-50"><RefreshCw size={15}/> 更新資料</button>
    </div>
    <div className="flex flex-wrap gap-2">{tabs.map(t=><button key={t.id} onClick={()=>{setTab(t.id);setQuery('');}} className={`rounded-lg px-4 py-2 text-sm ${tab===t.id?'bg-cyan-300 font-bold text-slate-950':'border border-white/10 bg-slate-900 text-slate-300 hover:border-white/25'}`}>{t.label}</button>)}</div>
    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-slate-900 px-4 py-3"><Search size={18} className="text-slate-500"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜尋中文名稱、英文名稱、屬性或資料欄位…" className="w-full bg-transparent text-sm outline-none placeholder:text-slate-600"/></div>
    {error&&<div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</div>}
    {loading?<div className="rounded-xl border border-white/10 bg-slate-900 p-8 text-center text-slate-400">正在載入資料…</div>:
      !filtered.length?<div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/70 p-10 text-center"><Database className="mx-auto text-slate-600" size={30}/><h2 className="mt-3 font-bold">{rows.length===0?'資料表目前沒有資料':'找不到符合的資料'}</h2><p className="mx-auto mt-2 max-w-xl text-sm leading-7 text-slate-400">{rows.length===0?'資料庫結構已建立，但寶可夢參考資料尚未匯入。完成資料集匯入後，這裡會自動顯示名稱、形態、屬性與招式等內容。':'請修改搜尋條件。'}</p></div>:
      tab==='pokemon'?<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{filtered.map(row=>{
        const id=String(row.id);const rowForms=formsByPokemon.get(id)||[];
        return <article key={id} className="rounded-xl border border-white/10 bg-slate-900 p-4">
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs text-slate-500">No. {String(row.national_dex??'—').padStart(4,'0')}</p><h2 className="mt-1 text-lg font-bold">{String(row.name_zh_tw||row.name_en||'未知寶可夢')}</h2><p className="text-xs text-slate-500">{String(row.name_en||'')}</p></div><span className="rounded-lg bg-slate-800 px-2 py-1 text-xs text-slate-400">{rowForms.length||1} 形態</span></div>
          {rowForms.length>0&&<div className="mt-3 flex flex-wrap gap-1.5">{rowForms.slice(0,8).map(form=><span key={String(form.id)} className="rounded-md border border-white/10 px-2 py-1 text-xs text-slate-400">{String(form.form_name_zh_tw||form.form_key)} · {String(form.type_1||'')}{form.type_2?'/'+String(form.type_2):''}</span>)}</div>}
          {row.base_stats !== null && row.base_stats !== undefined && <div className="mt-3 flex flex-wrap gap-1.5">{Object.entries(row.base_stats as Record<string,number>).map(([key,value])=><span key={key} className="rounded-md bg-slate-950 px-2 py-1 text-xs text-slate-400">{key.toUpperCase()} {value}</span>)}</div>}
        </article>;
      })}</div>:
      <div className="overflow-hidden rounded-xl border border-white/10 bg-slate-900"><div className="grid grid-cols-[1fr_1fr_auto] gap-3 border-b border-white/10 px-4 py-3 text-xs font-semibold text-slate-500"><span>中文名稱</span><span>英文名稱</span><span>資訊</span></div>{filtered.map(row=><div key={String(row.id||row.name_en)} className="grid grid-cols-[1fr_1fr_auto] gap-3 border-b border-white/5 px-4 py-3 text-sm last:border-0"><span className="font-medium">{String(row.name_zh_tw||'—')}</span><span className="text-slate-400">{String(row.name_en||'—')}</span><span className="text-xs text-slate-500">{String(row.type||row.category||row.stat_up||'')}</span></div>)}</div>}
    <p className="text-right text-xs text-slate-500">顯示 {filtered.length} 筆資料</p>
  </div>;
}
