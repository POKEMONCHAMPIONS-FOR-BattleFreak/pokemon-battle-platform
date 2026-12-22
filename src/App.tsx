import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';

const Home = lazy(()=>import('./pages/Home').then(m=>({default:m.Home})));
const Teams = lazy(()=>import('./pages/Teams').then(m=>({default:m.Teams})));
const Pokedex = lazy(()=>import('./pages/Pokedex').then(m=>({default:m.Pokedex})));
const Tournaments = lazy(()=>import('./pages/Tournaments').then(m=>({default:m.Tournaments})));
const Statistics = lazy(()=>import('./pages/Statistics').then(m=>({default:m.Statistics})));
const Profile = lazy(()=>import('./pages/Profile').then(m=>({default:m.Profile})));

export default function App() {
  return (
    <Layout>
      <Suspense fallback={<div className="rounded-2xl border border-white/10 bg-slate-900 p-8 text-center text-sm text-slate-400">載入頁面資料…</div>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tournaments" element={<Tournaments />} />
          <Route path="/teams" element={<Teams />} />
          <Route path="/pokedex" element={<Pokedex />} />
          <Route path="/statistics" element={<Statistics />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Layout>
  );
}
