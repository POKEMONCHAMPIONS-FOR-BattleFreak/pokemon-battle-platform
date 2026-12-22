import { ArrowRight, Brackets, ChartNoAxesCombined, ShieldCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { isSupabaseConfigured } from '../lib/supabase';

const features = [
  { icon: Brackets, title: '多種賽制', text: '支援單淘汰、瑞士輪，以及瑞士輪接淘汰賽。' },
  { icon: Users, title: '隊伍管理', text: '建立六隻寶可夢隊伍，保存版本並用於賽事報名。' },
  { icon: ChartNoAxesCombined, title: '賽事與戰績', text: '配對、回報對戰結果，累積選手與隊伍統計。' },
  { icon: ShieldCheck, title: '權限與紀錄', text: '裁判及主辦方操作具備權限控管與稽核紀錄。' },
];

export function Home() {
  return (
    <div>
      <section className="relative overflow-hidden rounded-3xl border border-cyan-300/15 bg-gradient-to-br from-slate-900 via-slate-900 to-cyan-950 p-8 md:p-14">
        <div className="max-w-2xl">
          <p className="mb-4 text-sm font-semibold tracking-[0.25em] text-cyan-300">POKÉMON VGC COMMUNITY</p>
          <h1 className="text-4xl font-black leading-tight md:text-6xl">讓每一場對戰，<span className="text-cyan-300">都有紀錄。</span></h1>
          <p className="mt-6 max-w-xl leading-8 text-slate-300">整合賽事報名、隊伍管理、賽程配對與戰績統計的寶可夢雙打競技平台。</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/tournaments" className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 font-bold text-slate-950 hover:bg-cyan-200">瀏覽賽事 <ArrowRight size={18} /></Link>
            <Link to="/teams" className="rounded-xl border border-white/20 px-5 py-3 font-semibold hover:border-cyan-300">管理隊伍</Link>
          </div>
        </div>
        <div className="absolute -right-16 -top-20 h-72 w-72 rounded-full bg-cyan-400/10 blur-3xl" />
      </section>

      <div className="mt-5 rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-sm">
        <span className={isSupabaseConfigured ? 'text-emerald-300' : 'text-amber-300'}>{isSupabaseConfigured ? 'Supabase 設定已讀取' : '示範模式：尚未設定 Supabase 環境變數'}</span>
      </div>

      <section className="mt-12 grid gap-4 md:grid-cols-2">
        {features.map(({ icon: Icon, title, text }) => (
          <article key={title} className="rounded-2xl border border-white/10 bg-slate-900/70 p-6">
            <Icon className="mb-4 text-cyan-300" size={25} />
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="mt-2 text-sm leading-7 text-slate-400">{text}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
