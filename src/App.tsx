import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Home } from './pages/Home';
import { Placeholder } from './pages/Placeholder';

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/tournaments" element={<Placeholder title="賽事列表" description="瀏覽公開賽事、報名狀態與賽程。" />} />
        <Route path="/teams" element={<Placeholder title="隊伍管理" description="建立、編輯與管理你的 VGC 隊伍。" />} />
        <Route path="/pokedex" element={<Placeholder title="寶可夢資料庫" description="依規則集查詢寶可夢、招式、特性與道具。" />} />
        <Route path="/statistics" element={<Placeholder title="戰績統計" description="查看選手成績、隊伍使用率與賽事統計。" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
