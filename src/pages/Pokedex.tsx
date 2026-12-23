import { useEffect, useMemo, useState } from 'react';
import { Search, Database, RefreshCw } from 'lucide-react';
import rawCatalog from '../data/champions-md-catalog.json';
import { getDb, explainDbError } from '../lib/db';

type Tab='pokemon'|'moves'|'abilities'|'items'|'natures'|'combo';
type CatalogForm={source_slug:string;species_name_zh_tw:string;species_name_en:string;form_name_zh_tw:string;national_dex:number;type_1:string;type_2:string|null;ability_slugs:string[];sprite_url:string;team_selectable:boolean;regulation_status:string};
type CatalogEntry={slug:string;name_zh_tw:string;name_en:string;type?:string};
const champions=rawCatalog as unknown as {forms:CatalogForm[];moves:CatalogEntry[];abilities:CatalogEntry[];learnsets:Record<string,string[]>};
const TYPE_ORDER=['一般','火','水','電','草','冰','格鬥','毒','地面','飛行','超能力','蟲','岩石','幽靈','龍','惡','鋼','妖精'];
const TYPE_ALIASES:Record<string,string>={normal:'一般',fire:'火',water:'水',electric:'電',grass:'草',ice:'冰',fighting:'格鬥',poison:'毒',ground:'地面',flying:'飛行',psychic:'超能力',bug:'蟲',rock:'岩石',ghost:'幽靈',dragon:'龍',dark:'惡',steel:'鋼',fairy:'妖精',normal_type:'一般'};
const toTypeZh=(value:unknown)=>{const raw=String(value??'').trim();return TYPE_ALIASES[raw.toLowerCase()]||raw.replace(/系$/,'');};
const getMoveType=(move:CatalogEntry)=>{const m=move as CatalogEntry&Record<string,unknown>;return toTypeZh(m.type_zh_tw??m.type_name_zh_tw??m.type??m.type_slug??m.move_type??m.type_en??m.type_name??m.category);};

type Row=Record<string,unknown>;
const tabs:{id:Tab;label:string}[]=[
  {id:'pokemon',label:'寶可夢'},{id:'moves',label:'招式'},{id:'abilities',label:'特性'},{id:'items',label:'道具'},{id:'natures',label:'性格'},{id:'combo',label:'特性／招式組合搜尋'},
];

export function Pokedex() {
  const [tab,setTab]=useState<Tab>('pokemon');
  const [rows,setRows]=useState<Row[]>([]);
  const [forms,setForms]=useState<Row[]>([]);
  const [query,setQuery]=useState('');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [selectedAbilities,setSelectedAbilities]=useState<string[]>([]);
  const [selectedMoves,setSelectedMoves]=useState<string[]>([]);
  const [formQuery,setFormQuery]=useState('');
  const [selectedTypes,setSelectedTypes]=useState<string[]>([]);
  const [activeCriteria,setActiveCriteria]=useState<('type'|'ability'|'move')[]>(['ability','move']);
  const [abilitySearch,setAbilitySearch]=useState('');
  const [moveSearch,setMoveSearch]=useState('');
  const [selectedMoveTypes,setSelectedMoveTypes]=useState<string[]>([]);

  async function load(nextTab:Tab=tab) {
    if(nextTab==='combo'){setLoading(false);setError('');setRows([]);setForms([]);return;}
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

  const comboResults=useMemo(()=>{
    const q=formQuery.trim().toLowerCase();
    return champions.forms.filter(form=>{
      if(!form.team_selectable)return false;
      const learnset=champions.learnsets[form.source_slug]||[];
      if(activeCriteria.includes('type')&&selectedTypes.length&&!selectedTypes.some(type=>[form.type_1,form.type_2].filter(Boolean).map(toTypeZh).includes(type)))return false;
      if(activeCriteria.includes('ability')&&selectedAbilities.length&&!selectedAbilities.some(slug=>form.ability_slugs.includes(slug)))return false;
      if(activeCriteria.includes('move')&&selectedMoves.length&&!selectedMoves.every(slug=>learnset.includes(slug)))return false;
      if(q&&!([form.form_name_zh_tw,form.species_name_zh_tw,form.species_name_en,form.source_slug,String(form.national_dex)].join(' ').toLowerCase().includes(q)))return false;
      return true;
    }).sort((a,b)=>a.national_dex-b.national_dex);
  },[selectedTypes,selectedAbilities,selectedMoves,activeCriteria,formQuery]);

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
    {tab!=='combo'&&<div className="flex items-center gap-3 rounded-xl border border-white/10 bg-slate-900 px-4 py-3"><Search size={18} className="text-slate-500"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜尋中文名稱、英文名稱、屬性或資料欄位…" className="w-full bg-transparent text-sm outline-none placeholder:text-slate-600"/></div>}
    {tab==='combo'&&<section className="space-y-3 rounded-2xl border border-cyan-300/20 bg-slate-950/80 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">{([{id:'type',label:'屬性'},{id:'ability',label:'特性'},{id:'move',label:'招式'}] as const).map(item=><button key={item.id} type="button" onClick={()=>setActiveCriteria(old=>old.includes(item.id)?(old.length>1?old.filter(x=>x!==item.id):old):old.length<3?[...old,item.id]:old)} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${activeCriteria.includes(item.id)?'border-cyan-300 bg-cyan-300 text-slate-950':'border-white/10 bg-slate-900 text-slate-300'}`}>{item.label}</button>)}</div>
        <span className="text-xs text-cyan-200">符合 {comboResults.length} 隻</span>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        {activeCriteria.includes('type')&&<div><div className="mb-1.5 text-xs font-semibold text-slate-300">寶可夢屬性</div><div className="max-h-48 overflow-y-auto rounded-lg border border-white/10 bg-slate-900 p-2"><div className="flex flex-wrap gap-1.5">{TYPE_ORDER.filter(t=>champions.forms.some(f=>[f.type_1,f.type_2].filter(Boolean).map(toTypeZh).includes(t))).map(t=><button key={t} type="button" onClick={()=>setSelectedTypes(old=>old.includes(t)?old.filter(x=>x!==t):[...old,t])} className={`rounded-lg border px-2 py-1 text-xs ${selectedTypes.includes(t)?'border-cyan-300 bg-cyan-300 text-slate-950':'border-white/10 bg-slate-950 text-slate-300'}`}>{({一般:'⚪',火:'🔥',水:'💧',電:'⚡',草:'🍃',冰:'❄️',格鬥:'🥊',毒:'☠️',地面:'🏜️',飛行:'🪽',超能力:'🔮',蟲:'🐛',岩石:'🪨',幽靈:'👻',龍:'🐉',惡:'🌑',鋼:'⚙️',妖精:'✨'} as Record<string,string>)[t]} {t}</button>)}</div></div></div>}
        {activeCriteria.includes('ability')&&<div><div className="mb-1.5 text-xs font-semibold text-slate-300">特性</div><input value={abilitySearch} onChange={e=>setAbilitySearch(e.target.value)} placeholder="搜尋特性…" className="mb-1.5 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs outline-none focus:border-cyan-300"/><div className="max-h-48 overflow-y-auto rounded-lg border border-white/10 bg-slate-900 p-2"><div className="flex flex-wrap gap-1.5">{champions.abilities.filter(a=>!abilitySearch.trim()||(a.name_zh_tw+' '+a.name_en+' '+a.slug).toLowerCase().includes(abilitySearch.trim().toLowerCase())).map(a=><button key={a.slug} type="button" onClick={()=>setSelectedAbilities(old=>old.includes(a.slug)?old.filter(x=>x!==a.slug):[...old,a.slug])} className={`rounded-lg border px-2 py-1 text-xs ${selectedAbilities.includes(a.slug)?'border-cyan-300 bg-cyan-300 text-slate-950':'border-white/10 bg-slate-950 text-slate-300'}`}>{a.name_zh_tw}</button>)}</div></div></div>}
        {activeCriteria.includes('move')&&<div><div className="mb-1.5 text-xs font-semibold text-slate-300">招式屬性</div><div className="mb-1.5 flex flex-wrap gap-1">{(['一般','火','水','電','草','冰','格鬥','毒','地面','飛行','超能力','蟲','岩石','幽靈','龍','惡','鋼','妖精']).map(t=><button key={t} type="button" onClick={()=>setSelectedMoveTypes(old=>old.includes(t)?old.filter(x=>x!==t):[...old,t])} className={`rounded-md border px-1.5 py-1 text-[10px] ${selectedMoveTypes.includes(t)?'border-emerald-300 bg-emerald-300 text-slate-950':'border-white/10 bg-slate-900 text-slate-400'}`}>{t}</button>)}</div><input value={moveSearch} onChange={e=>setMoveSearch(e.target.value)} placeholder="搜尋招式…" className="mb-1.5 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs outline-none focus:border-emerald-300"/><div className="max-h-56 overflow-y-auto rounded-lg border border-white/10 bg-slate-900 p-2">{(['一般','火','水','電','草','冰','格鬥','毒','地面','飛行','超能力','蟲','岩石','幽靈','龍','惡','鋼','妖精'] as const).map(type=>{const moves=champions.moves.filter(m=>getMoveType(m)===type&&(!selectedMoveTypes.length||selectedMoveTypes.includes(type))&&(!moveSearch.trim()||(m.name_zh_tw+' '+m.name_en+' '+m.slug).toLowerCase().includes(moveSearch.trim().toLowerCase())));return moves.length?<div key={type} className="mb-2 last:mb-0"><div className="sticky top-0 mb-1 bg-slate-900 py-1 text-[10px] font-bold text-emerald-200">{type}</div><div className="flex flex-wrap gap-1">{moves.map(m=><button key={m.slug} type="button" onClick={()=>setSelectedMoves(old=>old.includes(m.slug)?old.filter(x=>x!==m.slug):[...old,m.slug])} className={`rounded-md border px-2 py-1 text-xs ${selectedMoves.includes(m.slug)?'border-emerald-300 bg-emerald-300 text-slate-950':'border-white/10 bg-slate-950 text-slate-300'}`}>{m.name_zh_tw}</button>)}</div></div>:null})}</div></div>}
      </div>
      <div className="flex flex-wrap items-center gap-2"><input value={formQuery} onChange={e=>setFormQuery(e.target.value)} placeholder="搜尋寶可夢…" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs"/><button type="button" onClick={()=>{setSelectedAbilities([]);setSelectedMoves([]);setSelectedTypes([]);setSelectedMoveTypes([]);setFormQuery('');setAbilitySearch('');setMoveSearch('');setActiveCriteria(['type','ability','move']);}} className="rounded-lg border border-white/15 px-3 py-2 text-xs">清除</button></div>
    </section>}
    {error&&<div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</div>}
    {tab==='combo'?<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{comboResults.map(form=><article key={form.source_slug} className="flex gap-3 rounded-xl border border-white/10 bg-slate-900 p-3"><img src={form.sprite_url} alt="" loading="lazy" className="h-20 w-20 shrink-0 object-contain"/><div className="min-w-0"><p className="text-[10px] text-slate-500">No. {String(form.national_dex).padStart(4,'0')}</p><h3 className="font-bold">{form.form_name_zh_tw}</h3><p className="text-[10px] text-slate-400">{form.species_name_en}</p><div className="mt-1 flex flex-wrap gap-1">{[form.type_1,form.type_2].filter(Boolean).map(t=><span key={t} className="rounded bg-slate-800 px-2 py-0.5 text-[10px]">{t}</span>)}</div><p className="mt-2 text-[11px] leading-5 text-cyan-200">特性：{form.ability_slugs.map(s=>champions.abilities.find(a=>a.slug===s)?.name_zh_tw||s).join('、')}</p><p className="text-[11px] leading-5 text-emerald-200">符合招式：{selectedMoves.map(s=>champions.moves.find(m=>m.slug===s)?.name_zh_tw||s).join('、')||'未指定'}</p></div></article>)}</div>:null}
    {tab!=='combo'&&(loading?<div className="rounded-xl border border-white/10 bg-slate-900 p-8 text-center text-slate-400">正在載入資料…</div>:
      !filtered.length?<div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/70 p-10 text-center"><Database className="mx-auto text-slate-600" size={30}/><h2 className="mt-3 font-bold">{rows.length===0?'資料表目前沒有資料':'找不到符合的資料'}</h2><p className="mx-auto mt-2 max-w-xl text-sm leading-7 text-slate-400">{rows.length===0?'資料庫結構已建立，但寶可夢參考資料尚未匯入。完成資料集匯入後，這裡會自動顯示名稱、形態、屬性與招式等內容。':'請修改搜尋條件。'}</p></div>:
      tab==='pokemon'?<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{filtered.map(row=>{
        const id=String(row.id);const rowForms=formsByPokemon.get(id)||[];
        return <article key={id} className="rounded-xl border border-white/10 bg-slate-900 p-4">
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs text-slate-500">No. {String(row.national_dex??'—').padStart(4,'0')}</p><h2 className="mt-1 text-lg font-bold">{String(row.name_zh_tw||row.name_en||'未知寶可夢')}</h2><p className="text-xs text-slate-500">{String(row.name_en||'')}</p></div><span className="rounded-lg bg-slate-800 px-2 py-1 text-xs text-slate-400">{rowForms.length||1} 形態</span></div>
          {rowForms.length>0&&<div className="mt-3 flex flex-wrap gap-1.5">{rowForms.slice(0,8).map(form=><span key={String(form.id)} className="rounded-md border border-white/10 px-2 py-1 text-xs text-slate-400">{String(form.form_name_zh_tw||form.form_key)} · {String(form.type_1||'')}{form.type_2?'/'+String(form.type_2):''}</span>)}</div>}
          {row.base_stats !== null && row.base_stats !== undefined && <div className="mt-3 flex flex-wrap gap-1.5">{Object.entries(row.base_stats as Record<string,number>).map(([key,value])=><span key={key} className="rounded-md bg-slate-950 px-2 py-1 text-xs text-slate-400">{key.toUpperCase()} {value}</span>)}</div>}
        </article>;
      })}</div>:
      <div className="overflow-hidden rounded-xl border border-white/10 bg-slate-900"><div className="grid grid-cols-[1fr_1fr_auto] gap-3 border-b border-white/10 px-4 py-3 text-xs font-semibold text-slate-500"><span>中文名稱</span><span>英文名稱</span><span>資訊</span></div>{filtered.map(row=><div key={String(row.id||row.name_en)} className="grid grid-cols-[1fr_1fr_auto] gap-3 border-b border-white/5 px-4 py-3 text-sm last:border-0"><span className="font-medium">{String(row.name_zh_tw||'—')}</span><span className="text-slate-400">{String(row.name_en||'—')}</span><span className="text-xs text-slate-500">{String(row.type||row.category||row.stat_up||'')}</span></div>)}</div>)}
    {tab==='combo'?<p className="text-right text-xs text-slate-500">顯示 {comboResults.length} 隻符合條件的寶可夢</p>:<p className="text-right text-xs text-slate-500">顯示 {filtered.length} 筆資料</p>}
  </div>;
}
