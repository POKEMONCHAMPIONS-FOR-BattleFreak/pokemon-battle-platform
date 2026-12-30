import { useEffect, useMemo, useState } from 'react';
import { Clock3, History, RefreshCw, Users, X, SlidersHorizontal } from 'lucide-react';
import rawCatalog from '../data/champions-md-catalog.json';
import { TeraTypeIcon, teraTypeColor } from '../components/TeraTypeIcon';

type CatalogForm = {
  source_slug: string;
  species_name_zh_tw: string;
  species_name_en: string;
  form_name_zh_tw: string;
  national_dex: number;
  type_1: string;
  type_2: string | null;
  ability_slugs: string[];
  sprite_url: string;
  team_selectable: boolean;
  regulation_status: string;
};
type CatalogEntry = { slug: string; name_zh_tw: string; name_en: string; type?: string; type_slug?: string; type_en?: string };
const TYPE_ORDER = ['一般','火','水','電','草','冰','格鬥','毒','地面','飛行','超能力','蟲','岩石','幽靈','龍','惡','鋼','妖精'];
const TYPE_ALIASES: Record<string,string> = { normal:'一般',fire:'火',water:'水',electric:'電',grass:'草',ice:'冰',fighting:'格鬥',poison:'毒',ground:'地面',flying:'飛行',psychic:'超能力',bug:'蟲',rock:'岩石',ghost:'幽靈',dragon:'龍',dark:'惡',steel:'鋼',fairy:'妖精' };
const toTypeZh = (value: unknown) => { const raw=String(value??'').trim(); return TYPE_ALIASES[raw.toLowerCase()] || raw.replace(/系$/,''); };
const getMoveType = (move: CatalogEntry) => { const item=move as CatalogEntry & Record<string,unknown>; return toTypeZh(item.type_zh_tw ?? item.type_name_zh_tw ?? item.type ?? item.type_slug ?? item.move_type ?? item.type_en ?? item.type_name ?? item.category); };
type RecruitRecord = {
  id: string;
  createdAt: string;
  lineup: string[];
  recruited: string | null;
};
const catalog = rawCatalog as unknown as { forms: CatalogForm[]; moves: CatalogEntry[]; abilities: CatalogEntry[]; learnsets: Record<string,string[]> };
const STORAGE_KEY = 'champions-recruit-history-v2';
const RECRUITED_KEY = 'champions-permanently-recruited-v1';
const TOTAL_RECRUIT_COUNT_KEY = 'champions-recruit-total-count-v1';
const TOTAL_DELETE_COUNT_KEY = 'champions-recruit-delete-count-v1';
function readCounter(key: string): number {
  try { const value = Number(localStorage.getItem(key) || 0); return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0; }
  catch { return 0; }
}
const FORM_SPECIFIC_SPRITE_DEX = new Set([128, 711, 876, 902]); // Tauros, Gourgeist, Indeedee, Basculegion
function getRecruitSprite(form: CatalogForm & { base_slug?: string }): string {
  if (FORM_SPECIFIC_SPRITE_DEX.has(form.national_dex)) return form.sprite_url;
  const baseSlug = form.base_slug || form.species_name_en.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const baseForm = catalog.forms.find((candidate) => candidate.source_slug === baseSlug)
    || catalog.forms.find((candidate) => candidate.national_dex === form.national_dex
      && candidate.species_name_en === form.species_name_en
      && candidate.source_slug === candidate.species_name_en.toLowerCase());
  return baseForm?.sprite_url || form.sprite_url;
}

function readRecruited(): string[] { try { const value=JSON.parse(localStorage.getItem(RECRUITED_KEY)||'[]'); return Array.isArray(value)?value.filter((x):x is string=>typeof x==='string'):[]; } catch { return []; } }

function makeId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
function shuffle<T,>(items: T[]) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function readHistory(): RecruitRecord[] {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (!value) return [];
    const parsed = JSON.parse(value) as RecruitRecord[];
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}


export function Pokedex({ mode = 'database' }: { mode?: 'database' | 'recruit' }) {
  const roster = useMemo(
    () => catalog.forms.filter((form) => form.team_selectable),
    [],
  );
  // Database search includes Mega forms as independent searchable records;
  // the recruitment simulator intentionally remains limited to team_selectable forms.
  const databaseRoster = useMemo(
    () => catalog.forms.filter((form) => form.team_selectable || form.source_slug.startsWith('mega-') || (form.national_dex === 670 && /eternal|永恆之花|永恒之花/i.test([form.source_slug,form.form_name_zh_tw,form.species_name_zh_tw,form.species_name_en].join(' ')))),
    [],
  );
  const [history, setHistory] = useState<RecruitRecord[]>(readHistory);
  const [totalRecruitCount, setTotalRecruitCount] = useState(() => readCounter(TOTAL_RECRUIT_COUNT_KEY));
  const [totalDeleteCount, setTotalDeleteCount] = useState(() => readCounter(TOTAL_DELETE_COUNT_KEY));
  const [permanentlyRecruited, setPermanentlyRecruited] = useState<string[]>(readRecruited);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [activeCriteria, setActiveCriteria] = useState<('type'|'ability'|'move')[]>(['type','ability','move']);
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [selectedAbilities, setSelectedAbilities] = useState<string[]>([]);
  const [selectedMoves, setSelectedMoves] = useState<string[]>([]);
  const [selectedMoveTypes, setSelectedMoveTypes] = useState<string[]>([]);
  const [abilitySearch, setAbilitySearch] = useState('');
  const [moveSearch, setMoveSearch] = useState('');
  const [formSearch, setFormSearch] = useState('');

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, 20)));
  }, [history]);
  useEffect(() => { localStorage.setItem(RECRUITED_KEY, JSON.stringify(permanentlyRecruited)); }, [permanentlyRecruited]);
  useEffect(() => { localStorage.setItem(TOTAL_RECRUIT_COUNT_KEY, String(totalRecruitCount)); }, [totalRecruitCount]);
  useEffect(() => { localStorage.setItem(TOTAL_DELETE_COUNT_KEY, String(totalDeleteCount)); }, [totalDeleteCount]);

  const currentRecord = history.find((record) => record.id === currentId) ?? null;
  const filteredRoster = useMemo(() => {
    const q=formSearch.trim().toLowerCase();
    return databaseRoster.filter(form => {
      const learnset=catalog.learnsets?.[(form as CatalogForm & { base_slug?: string }).base_slug || form.source_slug] || [];
      if(activeCriteria.includes('type') && selectedTypes.length && !selectedTypes.some(type => [form.type_1,form.type_2].filter(Boolean).map(toTypeZh).includes(type))) return false;
      if(activeCriteria.includes('ability') && selectedAbilities.length && !selectedAbilities.some(slug => form.ability_slugs.includes(slug))) return false;
      if(activeCriteria.includes('move') && selectedMoves.length && !selectedMoves.every(slug => learnset.includes(slug))) return false;
      if(q && ![form.form_name_zh_tw,form.species_name_zh_tw,form.species_name_en,form.source_slug,String(form.national_dex)].join(' ').toLowerCase().includes(q)) return false;
      return true;
    }).sort((a,b)=>a.national_dex-b.national_dex);
  },[databaseRoster,activeCriteria,selectedTypes,selectedAbilities,selectedMoves,formSearch]);
  const visibleAbilities = catalog.abilities.filter(a => !abilitySearch.trim() || (a.name_zh_tw+' '+a.name_en+' '+a.slug).toLowerCase().includes(abilitySearch.trim().toLowerCase()));
  const visibleMoves = catalog.moves.filter(m => (!selectedMoveTypes.length || selectedMoveTypes.includes(getMoveType(m))) && (!moveSearch.trim() || (m.name_zh_tw+' '+m.name_en+' '+m.slug).toLowerCase().includes(moveSearch.trim().toLowerCase())));
  const currentLineup = currentRecord
    ? currentRecord.lineup.map((slug) => roster.find((form) => form.source_slug === slug)).filter((form): form is CatalogForm => Boolean(form))
    : [];

  const ONE_TIME_DEX = new Set([377,378,379,380,381,474,485,486,615,638,639,640,894,895]);
  const isOneTimeRecruit = (form: CatalogForm) =>
    ONE_TIME_DEX.has(form.national_dex) ||
    (form.national_dex === 658 && /牽絆變身|battle-bond|ash-greninja/i.test(form.source_slug + ' ' + form.form_name_zh_tw));
  const availableRoster = roster.filter(form => !isOneTimeRecruit(form) || !permanentlyRecruited.includes(form.source_slug));

  function drawLineup() {
    // A round must be completed before another set of ten can be drawn.
    if (currentRecord && !currentRecord.recruited) return;
    if (availableRoster.length === 0) return;
    // Group all forms of the same species by National Pokédex number.
    // Pick at most one form from each group in a single recruitment round.
    const speciesGroups = Array.from(
      availableRoster.reduce((groups, form) => {
        const group = groups.get(form.national_dex) ?? [];
        group.push(form);
        groups.set(form.national_dex, group);
        return groups;
      }, new Map<number, CatalogForm[]>()),
      ([, forms]) => forms,
    );
    const lineup = shuffle(speciesGroups)
      .slice(0, Math.min(10, speciesGroups.length))
      .map((forms) => shuffle(forms)[0].source_slug);
    const record: RecruitRecord = {
      id: makeId(),
      createdAt: new Date().toISOString(),
      lineup,
      recruited: null,
    };
    setHistory((old) => [record, ...old].slice(0, 20));
    setCurrentId(record.id);
  }

  function recruit(slug: string) {
    if (!currentRecord || currentRecord.recruited) return;
    setHistory((old) => old.map((record) =>
      record.id === currentRecord.id ? { ...record, recruited: slug } : record,
    ));
    const selected = roster.find(form => form.source_slug === slug);
    if (selected && isOneTimeRecruit(selected)) setPermanentlyRecruited(old => old.includes(slug) ? old : [...old, slug]);
    setTotalRecruitCount((count) => count + 1);
  }

  function clearHistory() {
    if (!window.confirm('確定清除全部錄用紀錄？')) return;
    setTotalDeleteCount((count) => count + 1);
    setHistory([]);
    setCurrentId(null);
    // Clearing recruitment history also resets once-only recruits to the pool.
    setPermanentlyRecruited([]);
    localStorage.removeItem(RECRUITED_KEY);
  }

  function formatDate(value: string) {
    return new Intl.DateTimeFormat('zh-TW', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).format(new Date(value));
  }

  return (
    <div className="space-y-6">
      {mode === 'recruit' && <section className="relative overflow-hidden rounded-3xl border border-cyan-300/20 bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950 p-6 md:p-9">
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-[0.22em] text-cyan-300">ROSTER RANCH</p>
            <h1 className="mt-2 text-3xl font-black md:text-4xl">寶可夢錄用模擬器</h1>
            <p className="mt-3 text-sm text-slate-400">依官方 M-D 錄用名單隨機介紹 10 個獨立項目，選擇 1 個錄用。</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl border border-emerald-300/20 bg-emerald-300/5 px-3 py-2 text-xs"><span className="text-slate-400">歷史總錄用次數</span><strong className="ml-2 tabular-nums text-emerald-300">{totalRecruitCount}</strong></div>
            <div className="rounded-xl border border-rose-300/20 bg-rose-300/5 px-3 py-2 text-xs"><span className="text-slate-400">刪除次數</span><strong className="ml-2 tabular-nums text-rose-300">{totalDeleteCount}</strong></div>
                      <button type="button" onClick={() => setHistoryOpen(true)} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/50 px-4 py-2.5 text-sm font-semibold hover:border-cyan-300">
            <History size={17} /> 錄用紀錄 <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs">{history.length}/20</span>
          </button>
          </div>
        </div>
        <div className="relative mt-7 flex flex-wrap items-center gap-3">
          <button type="button" onClick={drawLineup} disabled={availableRoster.length === 0 || Boolean(currentRecord && !currentRecord.recruited)} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 font-bold text-slate-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-50">
            <RefreshCw size={18} /> {currentRecord && !currentRecord.recruited ? '請先完成本輪錄用' : availableRoster.length > 0 ? `介紹 ${Math.min(10, availableRoster.length)} 隻寶可夢` : '所有寶可夢均已錄用'}
          </button>
          <div className="flex items-center gap-2 text-xs text-slate-400"><Users size={15}/>{availableRoster.length} 隻尚未錄用 · 已錄用 {permanentlyRecruited.length} 隻</div>
          <div className="flex items-center gap-2 text-xs text-slate-400"><Clock3 size={15}/>每輪限錄用 1 隻</div>
        </div>
      </section>}


      {mode === 'database' && <section className="overflow-hidden rounded-2xl border border-white/10 bg-slate-950/70">
        <button type="button" onClick={() => setFiltersOpen(v=>!v)} className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 px-4 py-3 text-left">
          <span className="flex items-center gap-2 font-bold"><SlidersHorizontal size={17} className="text-cyan-300"/> 寶可夢條件篩選</span>
          <span className="text-xs text-slate-400">{filteredRoster.length} / {databaseRoster.length} 隻符合 · {filtersOpen?'收合':'展開'}</span>
        </button>
        {filtersOpen && <div className="space-y-3 border-t border-white/10 p-3">
          <div className="flex flex-wrap gap-1.5">{([{id:'type',label:'屬性'},{id:'ability',label:'特性'},{id:'move',label:'招式'}] as const).map(item=><button key={item.id} type="button" onClick={()=>setActiveCriteria(old=>old.includes(item.id)?(old.length>1?old.filter(x=>x!==item.id):old):old.length<3?[...old,item.id]:old)} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${activeCriteria.includes(item.id)?'border-cyan-300 bg-cyan-300 text-slate-950':'border-white/10 bg-slate-900 text-slate-300'}`}>{item.label}</button>)}</div>
          <div className="grid gap-3 lg:grid-cols-3">
            {activeCriteria.includes('type') && <div><p className="mb-1.5 text-xs font-semibold text-slate-300">寶可夢屬性</p><div className="flex flex-wrap gap-1.5">{TYPE_ORDER.map(type=><button key={type} type="button" onClick={()=>setSelectedTypes(old=>old.includes(type)?old.filter(x=>x!==type):[...old,type])} style={{backgroundColor:teraTypeColor(type)}} className={`inline-flex items-center gap-1.5 rounded-lg border-2 border-slate-950 px-2.5 py-1.5 text-xs font-extrabold text-white shadow-md ${selectedTypes.includes(type)?'ring-2 ring-white ring-offset-1 ring-offset-slate-950':''}`}><TeraTypeIcon type={type} size={20}/> {type}</button>)}</div></div>}
            {activeCriteria.includes('ability') && <div><p className="mb-1.5 text-xs font-semibold text-slate-300">特性</p><input value={abilitySearch} onChange={e=>setAbilitySearch(e.target.value)} placeholder="搜尋特性…" className="mb-1.5 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs"/><div className="max-h-40 overflow-y-auto rounded-lg border border-white/10 bg-slate-900 p-2"><div className="flex flex-wrap gap-1">{visibleAbilities.map(a=><button key={a.slug} type="button" onClick={()=>setSelectedAbilities(old=>old.includes(a.slug)?old.filter(x=>x!==a.slug):[...old,a.slug])} className={`rounded-md border px-2 py-1 text-xs ${selectedAbilities.includes(a.slug)?'border-cyan-300 bg-cyan-300 text-slate-950':'border-white/10 bg-slate-950 text-slate-300'}`}>{a.name_zh_tw}</button>)}</div></div></div>}
            {activeCriteria.includes('move') && <div><p className="mb-1.5 text-xs font-semibold text-slate-300">招式</p><div className="mb-1.5 flex flex-wrap gap-1">{TYPE_ORDER.map(type=><button key={type} type="button" onClick={()=>setSelectedMoveTypes(old=>old.includes(type)?old.filter(x=>x!==type):[...old,type])} style={{backgroundColor:teraTypeColor(type)}} className={`inline-flex items-center gap-1 rounded-md border-2 border-slate-950 px-2 py-1 text-[10px] font-extrabold text-white shadow ${selectedMoveTypes.includes(type)?'ring-2 ring-white ring-offset-1 ring-offset-slate-950':''}`}><TeraTypeIcon type={type} size={15}/>{type}</button>)}</div><input value={moveSearch} onChange={e=>setMoveSearch(e.target.value)} placeholder="搜尋招式…" className="mb-1.5 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs"/><div className="max-h-40 overflow-y-auto rounded-lg border border-white/10 bg-slate-900 p-2">{TYPE_ORDER.map(type=>{const moves=visibleMoves.filter(m=>getMoveType(m)===type);return moves.length?<div key={type} className="mb-2"><p className="mb-1 inline-flex items-center gap-1.5 text-[10px] font-black" style={{color:teraTypeColor(type)}}><TeraTypeIcon type={type} size={15}/>{type}</p><div className="flex flex-wrap gap-1">{moves.map(m=><button key={m.slug} type="button" onClick={()=>setSelectedMoves(old=>old.includes(m.slug)?old.filter(x=>x!==m.slug):[...old,m.slug])} style={{backgroundColor:teraTypeColor(type)}} className={`rounded-md border-2 border-slate-950 px-2.5 py-1 text-xs font-extrabold text-white shadow ${selectedMoves.includes(m.slug)?'ring-2 ring-white ring-offset-1 ring-offset-slate-950':''}`}>{m.name_zh_tw}</button>)}</div></div>:null})}</div></div>}
          </div>
          <div className="flex flex-wrap gap-2"><input value={formSearch} onChange={e=>setFormSearch(e.target.value)} placeholder="搜尋寶可夢…" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs"/><button type="button" onClick={()=>{setSelectedTypes([]);setSelectedAbilities([]);setSelectedMoves([]);setSelectedMoveTypes([]);setAbilitySearch('');setMoveSearch('');setFormSearch('');setActiveCriteria(['type','ability','move']);}} className="rounded-lg border border-white/15 px-3 py-2 text-xs">清除條件</button></div>
          <div className="text-xs text-slate-500">特性：符合任一項；招式：必須全部學會；不同條件類別同時成立。</div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{filteredRoster.map(form=><div key={form.source_slug} className="flex items-center gap-2 rounded-lg border border-white/10 bg-slate-900/80 p-2"><img src={form.sprite_url} alt="" className="h-12 w-12 object-contain"/><div className="min-w-0"><p className="truncate text-xs font-semibold">{form.form_name_zh_tw}</p><p className="text-[10px] text-slate-500">{[form.type_1,form.type_2].filter(Boolean).map(t=>String(t)).join(' / ')}{form.source_slug.startsWith('mega-')?' · 超級進化':''}</p></div></div>)}</div>
          <p className="text-right text-[10px] text-slate-500">已顯示全部 {filteredRoster.length} 隻符合條件的寶可夢</p>
        </div>}
      </section>}

      {mode === 'recruit' && (currentRecord ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div><h2 className="text-xl font-bold">本次介紹名單</h2><p className="mt-1 text-xs text-slate-500">{formatDate(currentRecord.createdAt)} · 10 選 1</p></div>
            {currentRecord.recruited && <span className="rounded-full border border-emerald-300/30 bg-emerald-300/10 px-3 py-1 text-xs font-bold text-emerald-300">已完成錄用</span>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {currentLineup.map((form) => {
              const isRecruited = currentRecord.recruited === form.source_slug;
              const locked = Boolean(currentRecord.recruited);
              return (
                <button key={form.source_slug} type="button" onClick={() => recruit(form.source_slug)} disabled={locked} className={`relative flex min-w-0 flex-col items-center rounded-2xl border p-3 text-center transition ${isRecruited ? 'border-emerald-300 bg-emerald-300/10 ring-1 ring-emerald-300/40' : 'border-white/10 bg-slate-900/90 hover:border-cyan-300 hover:bg-slate-800'} ${locked && !isRecruited ? 'opacity-55' : ''}`}>
                  {isRecruited && <span className="absolute right-2 top-2 rounded-full bg-emerald-300 px-2 py-1 text-[10px] font-black text-slate-950">已錄用</span>}
                  <img src={getRecruitSprite(form)} alt={form.form_name_zh_tw} loading="lazy" className="h-28 w-28 object-contain"/>
                  <span className="mt-1 text-[10px] text-slate-500">No. {String(form.national_dex).padStart(4, '0')}</span>
                  <span className="mt-1 line-clamp-2 min-h-10 text-sm font-bold">{form.form_name_zh_tw || form.species_name_zh_tw}</span>
                  <span className="mt-2 flex flex-wrap justify-center gap-1">
                    {[form.type_1, form.type_2].filter(Boolean).map((type) => <span key={type} className="rounded-md bg-slate-800 px-2 py-1 text-[10px] text-slate-300"><TeraTypeIcon type={String(type)} size={18}/> {type}</span>)}
                  </span>
                  <span className="mt-3 text-[11px] text-cyan-200">{isRecruited ? '本輪錄用' : locked ? '本輪未錄用' : '選擇錄用'}</span>
                </button>
              );
            })}
          </div>
          {!currentRecord.recruited && <p className="text-center text-xs text-slate-500">選擇一隻寶可夢即可完成本輪錄用。</p>}
        </section>
      ) : (
        <section className="rounded-2xl border border-dashed border-white/15 bg-slate-900/50 px-6 py-16 text-center">
          <div className="text-5xl">🌿</div>
          <h2 className="mt-4 text-lg font-bold">牧場目前沒有新名單</h2>
          <p className="mt-2 text-sm text-slate-400">點選「介紹 10 隻寶可夢」開始本輪錄用。</p>
        </section>
      ))}

      {mode === 'recruit' && historyOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm" onClick={() => setHistoryOpen(false)}>
          <section role="dialog" aria-modal="true" aria-label="錄用紀錄" className="max-h-[88vh] w-full max-w-4xl overflow-hidden rounded-2xl border border-white/15 bg-slate-950 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div><h2 className="text-lg font-bold">錄用紀錄</h2><p className="mt-1 text-xs text-slate-500">最近 {history.length} / 20 次抽取</p></div>
              <button type="button" onClick={() => setHistoryOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="關閉"><X size={20}/></button>
            </header>
            <div className="max-h-[68vh] space-y-3 overflow-y-auto p-4">
              {history.length === 0 ? <p className="py-12 text-center text-sm text-slate-500">目前沒有抽取紀錄。</p> : history.map((record, index) => {
                const picked = roster.find((form) => form.source_slug === record.recruited);
                const isCurrent = currentId === record.id;
                return (
                  <article key={record.id} className={`rounded-xl border p-3 ${isCurrent ? 'border-cyan-300/50 bg-cyan-300/5' : 'border-white/10 bg-slate-900/70'}`}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2"><span className="text-xs font-bold text-cyan-200">第 {history.length - index} 輪</span><span className="text-xs text-slate-500">{formatDate(record.createdAt)}</span></div>
                      <div className="flex items-center gap-2">
                        {picked ? <span className="text-xs font-bold text-emerald-300">錄用：{picked.form_name_zh_tw}</span> : <span className="text-xs text-slate-500">尚未錄用</span>}
                        <button type="button" onClick={() => { setCurrentId(record.id); setHistoryOpen(false); }} className="rounded-md border border-white/10 px-2 py-1 text-[11px] text-slate-300 hover:border-cyan-300">查看</button>
                      </div>
                    </div>
                    <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
                      {record.lineup.map((slug) => {
                        const form = roster.find((item) => item.source_slug === slug);
                        if (!form) return null;
                        const chosen = record.recruited === slug;
                        return <div key={slug} className={`relative flex flex-col items-center rounded-lg p-1 ${chosen ? 'bg-emerald-300/10 ring-1 ring-emerald-300/60' : 'bg-slate-950/70'}`}>
                          <img src={getRecruitSprite(form)} alt="" loading="lazy" className="h-12 w-12 object-contain"/>
                          <span className="w-full truncate text-center text-[9px] text-slate-400">{form.form_name_zh_tw}</span>
                          {chosen && <span className="mt-0.5 text-[9px] font-bold text-emerald-300">錄用</span>}
                        </div>;
                      })}
                    </div>
                  </article>
                );
              })}
            </div>
            <footer className="flex justify-between border-t border-white/10 px-5 py-3">
              <button type="button" onClick={clearHistory} disabled={!history.length} className="rounded-lg border border-rose-400/30 px-3 py-2 text-xs text-rose-300 disabled:opacity-40">清除紀錄</button>
              <button type="button" onClick={() => setHistoryOpen(false)} className="rounded-lg bg-cyan-300 px-4 py-2 text-xs font-bold text-slate-950">關閉</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
