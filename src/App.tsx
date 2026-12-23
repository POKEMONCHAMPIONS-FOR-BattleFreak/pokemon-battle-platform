import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Home } from './pages/Home';
import { Teams } from './pages/Teams';
import { Pokedex } from './pages/Pokedex';
import { Tournaments } from './pages/Tournaments';
import { Statistics } from './pages/Statistics';
import { Profile } from './pages/Profile';
import { BattleTools } from './pages/BattleTools';

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/tournaments" element={<Tournaments />} />
        <Route path="/teams" element={<Teams />} />
        <Route path="/pokedex" element={<Pokedex mode="database" />} />
        <Route path="/recruit" element={<Pokedex mode="recruit" />} />
        <Route path="/battle-tools" element={<BattleTools />} />
        <Route path="/statistics" element={<Statistics />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
