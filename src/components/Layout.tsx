import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Menu, X, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { AuthDialog } from './AuthDialog';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthProvider';

const navItems = [
  ['賽事', '/tournaments'],
  ['我的隊伍', '/teams'],
  ['資料庫', '/pokedex'],
  ['錄用模擬', '/recruit'],
  ['速度線', '/speed-line'],
  ['傷害計算器', '/damage-calculator'],
  ['統計', '/statistics'],
  ['個人中心', '/profile'],
];

export function Layout({ children }: { children: ReactNode }) {
  const { user, loading, signOut } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const wallpapers = [
    'https://www.adnkronos.com/resources/02a6-20c7e70c9bdf-a8039b84a9a6-1000/pokemon_champions_key_art.jpeg',
    'https://images.gram.pl/article/ptrj20260424130313959ywas.jpg',
    'https://www.pokedigest.com/uploads/press-pokemon-champions.jpg',
  ];
  const [wallpaperIndex, setWallpaperIndex] = useState(0);
  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [profileAvatarUrl, setProfileAvatarUrl] = useState('');
  useEffect(() => {
    let active = true;
    if (!user || !supabase) { setProfileDisplayName(''); setProfileAvatarUrl(''); return; }
    void supabase.from('profiles').select('display_name,avatar_url').eq('id', user.id).maybeSingle().then(({ data }) => {
      if (active) { setProfileDisplayName(String(data?.display_name || '')); setProfileAvatarUrl(String(data?.avatar_url || '')); }
    });
    const refresh = (event:Event) => {
      const detail=(event as CustomEvent<{avatarUrl?:string;displayName?:string}>).detail;
      if(detail?.avatarUrl!==undefined)setProfileAvatarUrl(detail.avatarUrl);
      if(detail?.displayName!==undefined)setProfileDisplayName(detail.displayName);
    };
    window.addEventListener('profile-updated',refresh);
    return () => { active = false; window.removeEventListener('profile-updated',refresh); };
  }, [user?.id]);
  useEffect(() => {
    const timer = window.setInterval(() => setWallpaperIndex(index => (index + 1) % wallpapers.length), 18000);
    return () => window.clearInterval(timer);
  }, []);
  const displayName = profileDisplayName || user?.user_metadata?.username || user?.user_metadata?.display_name || '選手';
  const authControl = loading ? <span className="px-3 py-2 text-slate-500">載入中</span> : user ? (
    <div className="flex items-center gap-3">
      <Link to="/profile" onClick={() => setMobileMenuOpen(false)} className="flex max-w-40 items-center gap-2 truncate text-cyan-200 hover:text-white" title="個人中心">
        {profileAvatarUrl?<img src={profileAvatarUrl} alt="" className="h-8 w-8 shrink-0 rounded-full border border-cyan-300/40 object-cover"/>:<span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-cyan-200"><UserRound size={17}/></span>}
        <span className="truncate">{displayName}</span>
      </Link>
      <button onClick={() => void signOut()} className="rounded-lg border border-white/15 px-4 py-2 hover:border-cyan-300 hover:text-cyan-200">登出</button>
    </div>
  ) : <button onClick={() => { setAuthOpen(true); setMobileMenuOpen(false); }} className="rounded-lg border border-white/15 px-4 py-2 hover:border-cyan-300 hover:text-cyan-200">登入 / 註冊</button>;

  return (
    <div className="site-shell relative min-h-screen overflow-hidden bg-[#070d1c] text-slate-100">
      <div className="site-wallpaper" style={{ backgroundImage: `url("${wallpapers[wallpaperIndex]}")` }} aria-hidden="true" />
      <div className="site-wallpaper-tint" aria-hidden="true" />
      <header className="site-header relative z-20 border-b border-white/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <Link to="/" onClick={() => setMobileMenuOpen(false)} className="flex min-w-0 shrink items-center gap-2 font-bold tracking-wide">
            <img src="https://archives.bulbagarden.net/media/upload/f/ff/Pok%C3%A9mon_Champions_logo.png" alt="Pokémon Champions" className="h-10 w-auto max-w-[190px] object-contain sm:h-12 sm:max-w-[230px]" />
            <span className="hidden border-l border-white/20 pl-3 text-xs font-bold tracking-[.18em] text-cyan-100 lg:block">BATTLE PLATFORM</span>
          </Link>
          <nav className="hidden items-center justify-end gap-3 text-sm text-slate-300 md:flex lg:gap-5">
            {navItems.map(([label, path]) => <NavLink key={path} to={path} className={({ isActive }) => isActive ? 'text-cyan-300' : 'hover:text-white'}>{label}</NavLink>)}
            {authControl}
          </nav>
          <button type="button" aria-label={mobileMenuOpen ? '關閉選單' : '開啟選單'} aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(v => !v)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 text-cyan-100 md:hidden">
            {mobileMenuOpen ? <X size={22}/> : <Menu size={22}/>}
          </button>
        </div>
        {mobileMenuOpen && <nav className="border-t border-white/10 bg-[#07101f]/95 px-4 py-3 backdrop-blur-xl md:hidden">
          <div className="grid grid-cols-2 gap-2">
            {navItems.map(([label, path]) => <NavLink key={path} to={path} onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => 'rounded-xl border px-3 py-3 text-sm ' + (isActive ? 'border-cyan-300/50 bg-cyan-300/10 text-cyan-200' : 'border-white/10 text-slate-300')}>{label}</NavLink>)}
          </div>
          <div className="mt-3 border-t border-white/10 pt-3">{authControl}</div>
        </nav>}
      </header>
      <main className="site-main relative z-10 mx-auto max-w-6xl px-5 py-10">{children}</main>
      <footer className="relative z-10 border-t border-white/10 bg-[#07101f]/75 px-5 py-6 text-center text-xs text-slate-400 backdrop-blur-md">Pokémon Champions™ · Battle Platform · Pokémon artwork and trademarks belong to their respective owners.</footer>
      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} />}
    </div>
  );
}
