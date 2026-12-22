import { Link, NavLink } from 'react-router-dom';
import { Swords } from 'lucide-react';
import type { ReactNode } from 'react';

const navItems = [
  ['賽事', '/tournaments'],
  ['我的隊伍', '/teams'],
  ['資料庫', '/pokedex'],
  ['統計', '/statistics'],
];

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-white/10 bg-slate-950/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <Link to="/" className="flex items-center gap-3 font-bold tracking-wide">
            <span className="rounded-xl bg-cyan-400/10 p-2 text-cyan-300"><Swords size={22} /></span>
            <span>VGC ARENA</span>
          </Link>
          <nav className="flex flex-wrap items-center gap-5 text-sm text-slate-300">
            {navItems.map(([label, path]) => (
              <NavLink key={path} to={path} className={({ isActive }) => isActive ? 'text-cyan-300' : 'hover:text-white'}>{label}</NavLink>
            ))}
            <button className="rounded-lg border border-white/15 px-4 py-2 hover:border-cyan-300 hover:text-cyan-200">登入 / 註冊</button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-12">{children}</main>
      <footer className="border-t border-white/10 px-5 py-6 text-center text-xs text-slate-500">VGC ARENA · Pokémon Battle Platform</footer>
    </div>
  );
}
