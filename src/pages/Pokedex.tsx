import { useEffect, useMemo, useState } from 'react';
import { Clock3, History, RefreshCw, Users, X } from 'lucide-react';
import rawCatalog from '../data/champions-md-catalog.json';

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
type RecruitRecord = {
  id: string;
  createdAt: string;
  lineup: string[];
  recruited: string | null;
};
const catalog = rawCatalog as unknown as { forms: CatalogForm[] };
const STORAGE_KEY = 'champions-recruit-history-v1';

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
const typeIcons: Record<string, string> = {
  一般: '⚪', 火: '🔥', 水: '💧', 電: '⚡', 草: '🍃', 冰: '❄️',
  格鬥: '🥊', 毒: '☠️', 地面: '🏜️', 飛行: '🪽', 超能力: '🔮', 蟲: '🐛',
  岩石: '🪨', 幽靈: '👻', 龍: '🐉', 惡: '🌑', 鋼: '⚙️', 妖精: '✨',
};

export function Pokedex() {
  const roster = useMemo(
    () => catalog.forms.filter((form) => form.team_selectable),
    [],
  );
  const [history, setHistory] = useState<RecruitRecord[]>(readHistory);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, 20)));
  }, [history]);

  const currentRecord = history.find((record) => record.id === currentId) ?? null;
  const currentLineup = currentRecord
    ? currentRecord.lineup.map((slug) => roster.find((form) => form.source_slug === slug)).filter((form): form is CatalogForm => Boolean(form))
    : [];

  function drawLineup() {
    if (roster.length < 10) return;
    const lineup = shuffle(roster).slice(0, 10).map((form) => form.source_slug);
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
  }

  function clearHistory() {
    if (!window.confirm('確定清除全部錄用紀錄？')) return;
    setHistory([]);
    setCurrentId(null);
  }

  function formatDate(value: string) {
    return new Intl.DateTimeFormat('zh-TW', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).format(new Date(value));
  }

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-cyan-300/20 bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950 p-6 md:p-9">
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-[0.22em] text-cyan-300">ROSTER RANCH</p>
            <h1 className="mt-2 text-3xl font-black md:text-4xl">寶可夢錄用模擬器</h1>
            <p className="mt-3 text-sm text-slate-400">從可錄用名單中隨機介紹 10 隻，選擇 1 隻錄用。</p>
          </div>
          <button type="button" onClick={() => setHistoryOpen(true)} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/50 px-4 py-2.5 text-sm font-semibold hover:border-cyan-300">
            <History size={17} /> 錄用紀錄 <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs">{history.length}/20</span>
          </button>
        </div>
        <div className="relative mt-7 flex flex-wrap items-center gap-3">
          <button type="button" onClick={drawLineup} disabled={roster.length < 10} className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 font-bold text-slate-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-50">
            <RefreshCw size={18} /> 介紹 10 隻寶可夢
          </button>
          <div className="flex items-center gap-2 text-xs text-slate-400"><Users size={15}/>{roster.length} 隻可錄用形態</div>
          <div className="flex items-center gap-2 text-xs text-slate-400"><Clock3 size={15}/>每輪限錄用 1 隻</div>
        </div>
        {roster.length !== 306 && <p className="relative mt-3 text-xs text-amber-300">目前資料集辨識到 {roster.length} 個可錄用形態，與目標 306 隻不符；請先核對名單，避免使用不完整的抽取池。</p>}
      </section>

      {currentRecord ? (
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
                  <img src={form.sprite_url} alt={form.form_name_zh_tw} loading="lazy" className="h-28 w-28 object-contain"/>
                  <span className="mt-1 text-[10px] text-slate-500">No. {String(form.national_dex).padStart(4, '0')}</span>
                  <span className="mt-1 line-clamp-2 min-h-10 text-sm font-bold">{form.form_name_zh_tw || form.species_name_zh_tw}</span>
                  <span className="mt-2 flex flex-wrap justify-center gap-1">
                    {[form.type_1, form.type_2].filter(Boolean).map((type) => <span key={type} className="rounded-md bg-slate-800 px-2 py-1 text-[10px] text-slate-300">{typeIcons[String(type)] || ''} {type}</span>)}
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
      )}

      {historyOpen && (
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
                          <img src={form.sprite_url} alt="" loading="lazy" className="h-12 w-12 object-contain"/>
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
