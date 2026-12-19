import { Salaires } from './pages/Salaires';
import { Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { Organigramme } from './pages/Organigramme';
import { Labo } from './pages/Labo';
import { AgentPage } from './pages/AgentPage';
import { Acces } from './pages/Acces';
import { Outils } from './pages/Outils';
import { Llms } from './pages/Llms';
import { Demander } from './pages/Demander';

export function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Labo />} />
        <Route path="/demander" element={<Demander />} />
        <Route path="/organigramme" element={<Organigramme />} />
        <Route path="/agents/:id" element={<AgentPage />} />
        <Route path="/llm" element={<Llms />} />
        <Route path="/salaires" element={<Salaires />} />
        <Route path="/acces" element={<Acces />} />
        <Route path="/outils" element={<Outils />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
