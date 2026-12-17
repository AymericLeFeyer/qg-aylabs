import { Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { Organigramme } from './pages/Organigramme';
import { AgentPage } from './pages/AgentPage';
import { Acces } from './pages/Acces';
import { Outils } from './pages/Outils';

export function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Organigramme />} />
        <Route path="/agents/:id" element={<AgentPage />} />
        <Route path="/acces" element={<Acces />} />
        <Route path="/outils" element={<Outils />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
