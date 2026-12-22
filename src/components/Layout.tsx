import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Swords } from 'lucide-react';
import type { ReactNode } from 'react';
import { AuthDialog } from './AuthDialog';
import { useAuth } from './AuthProvider';

const navItems = [
  ['賽事', '/tournaments'],
  ['我的隊伍', '/teams'],
  ['資料庫', '/pokedex'],
  ['統計', '/statistics'],
];

export function Layout({ children }: { children: ReactNode }) {
  const { user, loading, signOut } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  const displayName = user?.user_metadata?.username || user?.user_metadata?.display_name || '選手';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-white/10 bg-slate-950/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
          <Link to="/" className="flex shrink-0 items-center gap-3 font-bold tracking-wide">
            <span className="rounded-xl bg-cyan-400/10 p-2 text-cyan-300"><Swords size={22} /></span>
            <span>VGC ARENA</span>
          </Link>
          <nav className="flex flex-wrap items-center justify-end gap-3 text-sm text-slate-300 md:gap-5">
            {navItems.map(([label, path]) => (
              <NavLink key={path} to={path} className={({ isActive }) => isActive ? 'text-cyan-300' : 'hover:text-white'}>{label}</NavLink>
            ))}
            {loading ? (
              <span className="px-3 py-2 text-slate-500">載入中</span>
            ) : user ? (
              <div className="flex items-center gap-3">
                <span className="max-w-32 truncate text-cyan-200" title={displayName}>{displayName}</span>
                <button onClick={() => void signOut()} className="rounded-lg border border-white/15 px-4 py-2 hover:border-cyan-300 hover:text-cyan-200">登出</button>
              </div>
            ) : (
              <button onClick={() => setAuthOpen(true)} className="rounded-lg border border-white/15 px-4 py-2 hover:border-cyan-300 hover:text-cyan-200">登入 / 註冊</button>
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-12">{children}</main>
      <footer className="border-t border-white/10 px-5 py-6 text-center text-xs text-slate-500">VGC ARENA · Pokémon Battle Platform</footer>
      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} />}
    </div>
  );
}
