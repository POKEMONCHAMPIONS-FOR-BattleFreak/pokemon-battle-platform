import { useEffect, useState } from 'react';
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
  const wallpapers = [
    'https://www.adnkronos.com/resources/02a6-20c7e70c9bdf-a8039b84a9a6-1000/pokemon_champions_key_art.jpeg',
    'https://images.gram.pl/article/ptrj20260424130313959ywas.jpg',
    'https://www.pokedigest.com/uploads/press-pokemon-champions.jpg',
  ];
  const [wallpaperIndex, setWallpaperIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setWallpaperIndex(index => (index + 1) % wallpapers.length), 18000);
    return () => window.clearInterval(timer);
  }, []);
  const displayName = user?.user_metadata?.username || user?.user_metadata?.display_name || '選手';

  return (
    <div className="site-shell relative min-h-screen overflow-hidden bg-[#070d1c] text-slate-100">
      <div className="site-wallpaper" style={{ backgroundImage: `url("${wallpapers[wallpaperIndex]}")` }} aria-hidden="true" />
      <div className="site-wallpaper-tint" aria-hidden="true" />
      <header className="site-header relative z-10 border-b border-white/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
          <Link to="/" className="flex shrink-0 items-center gap-3 font-bold tracking-wide">
            <img src="https://archives.bulbagarden.net/media/upload/f/ff/Pok%C3%A9mon_Champions_logo.png" alt="Pokémon Champions" className="h-14 w-auto max-w-[190px] object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,.65)]" />
            <span className="hidden border-l border-white/20 pl-3 text-xs font-bold tracking-[.18em] text-cyan-100 sm:block">BATTLE PLATFORM</span>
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
      <main className="relative z-10 mx-auto max-w-6xl px-5 py-10">{children}</main>
      <footer className="relative z-10 border-t border-white/10 bg-[#07101f]/75 px-5 py-6 text-center text-xs text-slate-400 backdrop-blur-md">Pokémon Champions™ · Battle Platform · Pokémon artwork and trademarks belong to their respective owners.</footer>
      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} />}
    </div>
  );
}
