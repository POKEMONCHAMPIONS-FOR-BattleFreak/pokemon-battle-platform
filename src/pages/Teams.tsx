import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, Plus, Save, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../components/AuthProvider';
import { emptyPokemonSet, explainDbError, getDb, loadTeams, saveTeam, type PokemonSet, type TeamData } from '../lib/db';
import { parseShowdownTeam } from '../lib/showdown';

const stats = [
  ['hp','HP'],['atk','攻擊'],['def','防禦'],['spa','特攻'],['spd','特防'],['spe','速度'],
] as const;

type TeamItem = Awaited<ReturnType<typeof loadTeams>>[number];

export function Teams() {
  const {user}=useAuth();
  const [items,setItems]=useState<TeamItem[]>([]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [name,setName]=useState('我的隊伍');
  const [description,setDescription]=useState('');
  const [isPublic,setIsPublic]=useState(false);
  const [sets,setSets]=useState<PokemonSet[]>(Array.from({length:6},emptyPokemonSet));
  const [activeSlot,setActiveSlot]=useState(0);
  const [showImport,setShowImport]=useState(false);
  const [importText,setImportText]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  const current=useMemo(()=>items.find(x=>x.team.id===selectedId),[items,selectedId]);
  const filled=sets.filter(x=>x.species.trim()).length;
  const evTotal=Object.values(sets[activeSlot].evs).reduce((a,b)=>a+b,0);

  async function refresh(selectId?:string) {
    if(!user)return;
    const data=await loadTeams(user.id);
    setItems(data);
    if(selectId)setSelectedId(selectId);
    else if(selectedId && !data.some(x=>x.team.id===selectedId))setSelectedId(null);
  }

  useEffect(()=>{if(user)refresh().catch(e=>setError(e.message));},[user?.id]);

  function newTeam() {
    setSelectedId(null);setName('新隊伍');setDescription('');setIsPublic(false);
    setSets(Array.from({length:6},emptyPokemonSet));setActiveSlot(0);
    setError('');setNotice('');
  }

  function selectTeam(item:TeamItem) {
    setSelectedId(item.team.id);setName(item.team.name);setDescription(item.team.description||'');
    setIsPublic(item.team.is_public);
    const data=item.latest?.team_data as TeamData|undefined;
    const next=(data?.pokemon||[]).slice(0,6);
    while(next.length<6)next.push(emptyPokemonSet());
    setSets(next);setActiveSlot(0);setError('');setNotice('');
  }

  function updateSlot<K extends keyof PokemonSet>(key:K,value:PokemonSet[K]) {
    setSets(prev=>prev.map((p,i)=>i===activeSlot?{...p,[key]:value}:p));
  }
  function updateStat(group:'evs'|'ivs',key:keyof PokemonSet['evs'],value:number) {
    setSets(prev=>prev.map((p,i)=>i===activeSlot?{...p,[group]:{...p[group],[key]:value}}:p));
  }
  function updateMove(index:number,value:string) {
    setSets(prev=>prev.map((p,i)=>i===activeSlot?{...p,moves:p.moves.map((m,j)=>j===index?value:m)}:p));
  }

  async function handleSave() {
    if(!user)return;
    if(!name.trim()){setError('請輸入隊伍名稱。');return;}
    if(!filled){setError('至少輸入一隻寶可夢才能保存。');return;}
    setBusy(true);setError('');setNotice('');
    try{
      const id=await saveTeam(user.id,{id:selectedId||undefined,name,description,isPublic,data:{pokemon:sets}});
      await refresh(id);
      setNotice('隊伍已保存，並建立新的隊伍版本。');
    }catch(e){setError(e instanceof Error?e.message:'保存失敗。');}
    finally{setBusy(false);}
  }

  async function handleDelete() {
    if(!user||!selectedId||!window.confirm('確定刪除這支隊伍及其所有版本？'))return;
    setBusy(true);setError('');
    try{
      const {error}=await getDb().from('teams').delete().eq('id',selectedId).eq('owner_id',user.id);
      if(error)throw new Error(explainDbError(error));
      newTeam();await refresh();setNotice('隊伍已刪除。');
    }catch(e){setError(e instanceof Error?e.message:'刪除失敗。');}
    finally{setBusy(false);}
  }

  function handleImport() {
    try{
      const parsed=parseShowdownTeam(importText);
      if(!parsed.pokemon.length)throw new Error('沒有解析到隊伍資料。');
      const next=parsed.pokemon.slice(0,6);
      while(next.length<6)next.push(emptyPokemonSet());
      setSets(next);setShowImport(false);setImportText('');
      setNotice(`已匯入 ${parsed.pokemon.length} 隻寶可夢，請檢查欄位後保存。`);
      setError('');
    }catch(e){setError(e instanceof Error?e.message:'匯入失敗。');}
  }

  if(!user)return <section className="rounded-2xl border border-white/10 bg-slate-900 p-8"><h1 className="text-3xl font-black">我的隊伍</h1><p className="mt-3 text-slate-400">登入後即可建立與保存隊伍。</p></section>;

  const active=sets[activeSlot];
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-xs font-semibold tracking-[0.2em] text-cyan-300">TEAM BUILDER</p><h1 className="mt-2 text-3xl font-black">隊伍管理</h1><p className="mt-2 text-sm text-slate-400">每支隊伍最多六隻寶可夢；每次保存都會建立版本紀錄。</p></div>
      <div className="flex flex-wrap gap-2">
        <button onClick={()=>setShowImport(v=>!v)} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm hover:border-cyan-300"><Upload size={16}/> Showdown 匯入</button>
        <button onClick={newTeam} className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-3 py-2 text-sm font-bold text-slate-950"><Plus size={16}/> 新建隊伍</button>
      </div>
    </div>

    {error&&<p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
    {notice&&<p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">{notice}</p>}

    {showImport&&<section className="rounded-2xl border border-cyan-300/20 bg-slate-900 p-5">
      <div className="flex items-center justify-between"><h2 className="font-bold">匯入 Pokémon Showdown 隊伍</h2><button onClick={()=>setShowImport(false)} className="text-sm text-slate-400">關閉</button></div>
      <textarea value={importText} onChange={e=>setImportText(e.target.value)} rows={8} placeholder="貼上 Showdown 匯出文字（每隻寶可夢以空行分隔）" className="mt-3 w-full rounded-xl border border-white/15 bg-slate-950 p-3 font-mono text-sm outline-none focus:border-cyan-300"/>
      <button onClick={handleImport} className="mt-3 rounded-lg bg-cyan-300 px-4 py-2 text-sm font-bold text-slate-950">解析並載入</button>
    </section>}

    <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
      <aside className="rounded-2xl border border-white/10 bg-slate-900 p-4">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-bold">已保存隊伍</h2><span className="text-xs text-slate-500">{items.length} 支</span></div>
        <div className="space-y-2">
          {items.map(item=><button key={item.team.id} onClick={()=>selectTeam(item)} className={`w-full rounded-xl border p-3 text-left ${selectedId===item.team.id?'border-cyan-300/60 bg-cyan-300/10':'border-white/10 hover:border-white/25'}`}>
            <div className="truncate font-semibold">{item.team.name}</div>
            <div className="mt-1 flex items-center justify-between text-xs text-slate-500"><span>v{item.latest?.version??0} · {((item.latest?.team_data?.pokemon)||[]).filter(p=>p.species).length}/6</span><span>{item.team.is_public?'公開':'私人'}</span></div>
          </button>)}
          {!items.length&&<p className="rounded-xl border border-dashed border-white/15 p-4 text-sm text-slate-500">還沒有保存的隊伍。</p>}
        </div>
      </aside>

      <section className="min-w-0 rounded-2xl border border-white/10 bg-slate-900 p-5">
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <label className="text-sm text-slate-400">隊伍名稱<input value={name} onChange={e=>setName(e.target.value)} maxLength={60} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-300"/></label>
          <label className="text-sm text-slate-400">隊伍描述<input value={description} onChange={e=>setDescription(e.target.value)} maxLength={160} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-300"/></label>
          <label className="flex items-end gap-2 pb-2 text-sm text-slate-300"><input type="checkbox" checked={isPublic} onChange={e=>setIsPublic(e.target.checked)}/> 公開隊伍</label>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {sets.map((p,i)=><button key={i} onClick={()=>setActiveSlot(i)} className={`rounded-xl border px-2 py-3 text-center ${activeSlot===i?'border-cyan-300 bg-cyan-300/10':'border-white/10 bg-slate-950 hover:border-white/25'}`}>
            <span className="block text-xs text-slate-500">位置 {i+1}</span><span className="mt-1 block truncate text-sm font-semibold">{p.species||'空欄'}</span>
          </button>)}
        </div>

        <div className="mt-5 grid gap-4 xl:grid-cols-2">
          <div className="space-y-3">
            <h3 className="font-bold text-cyan-200">寶可夢資料</h3>
            <label className="block text-sm text-slate-400">寶可夢名稱<input value={active.species} onChange={e=>updateSlot('species',e.target.value)} placeholder="輸入寶可夢名稱（可使用中文或英文）" className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-300"/></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm text-slate-400">形態<input value={active.form} onChange={e=>updateSlot('form',e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
              <label className="text-sm text-slate-400">暱稱<input value={active.nickname} onChange={e=>updateSlot('nickname',e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
              <label className="text-sm text-slate-400">持有道具<input value={active.item} onChange={e=>updateSlot('item',e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
              <label className="text-sm text-slate-400">特性<input value={active.ability} onChange={e=>updateSlot('ability',e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
              <label className="text-sm text-slate-400">性格<input value={active.nature} onChange={e=>updateSlot('nature',e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
              <label className="text-sm text-slate-400">太晶屬性<input value={active.teraType} onChange={e=>updateSlot('teraType',e.target.value)} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
            </div>
            <label className="block max-w-40 text-sm text-slate-400">等級<input type="number" min={1} max={100} value={active.level} onChange={e=>updateSlot('level',Number(e.target.value))} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-white"/></label>
            <h3 className="pt-2 font-bold text-cyan-200">招式（最多四招）</h3>
            <div className="grid grid-cols-2 gap-2">{[0,1,2,3].map(i=><input key={i} value={active.moves[i]||''} onChange={e=>updateMove(i,e.target.value)} placeholder={`招式 ${i+1}`} className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2.5 text-sm text-white"/>)}</div>
          </div>
          <div className="space-y-4">
            <h3 className="font-bold text-cyan-200">努力值（EV）</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{stats.map(([key,label])=><label key={key} className="text-xs text-slate-400">{label}<input type="number" min={0} max={252} value={active.evs[key]} onChange={e=>updateStat('evs',key,Number(e.target.value))} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-2 text-sm text-white"/></label>)}</div>
            <div className="flex items-center justify-between text-sm"><span className="text-slate-400">EV 總和</span><strong className={evTotal>510?'text-rose-300':'text-cyan-200'}>{evTotal} / 510</strong></div>
            <h3 className="pt-2 font-bold text-cyan-200">個體值（IV）</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{stats.map(([key,label])=><label key={key} className="text-xs text-slate-400">{label}<input type="number" min={0} max={31} value={active.ivs[key]} onChange={e=>updateStat('ivs',key,Number(e.target.value))} className="mt-1.5 w-full rounded-lg border border-white/15 bg-slate-950 px-2.5 py-2 text-sm text-white"/></label>)}</div>
            <div className="rounded-xl border border-white/10 bg-slate-950/70 p-3 text-sm text-slate-400">隊伍概況：<strong className="text-white">{filled} / 6</strong> 隻已填寫。保存後會建立新的版本，先前版本不會被覆蓋。</div>
            {current?.latest&&<p className="text-xs text-slate-500">目前選擇：版本 {current.latest.version} · {new Date(current.latest.created_at).toLocaleString('zh-TW')}</p>}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap justify-between gap-3 border-t border-white/10 pt-5">
          {selectedId?<button onClick={handleDelete} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-rose-400/25 px-4 py-2.5 text-sm text-rose-300 hover:bg-rose-400/10"><Trash2 size={16}/> 刪除隊伍</button>:<span className="text-xs text-slate-500">新增隊伍後可保存多個版本</span>}
          <button onClick={handleSave} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-5 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50"><Save size={16}/>{busy?'保存中…':'保存隊伍'}</button>
        </div>
      </section>
    </div>
  </div>;
}
