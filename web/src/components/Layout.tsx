// Mise en page : le cadre commun de Vibe Design (AppShell).
import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Network, KeyRound, Wrench, BrainCircuit, Building2, MessageSquareText } from 'lucide-react';
import { AppShell, SidebarSection, StatusRow, type NavItem } from 'vibe-design';
import { healthOf, useTeam } from '@/lib/queries';

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const team = useTeam().data;
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  const nav: NavItem[] = [
    { to: '/', label: 'Le labo', short: 'Labo', icon: Building2, end: true },
    { to: '/demander', label: 'Demander', icon: MessageSquareText },
    { to: '/organigramme', label: 'Organigramme', short: 'Équipe', icon: Network },
    { to: '/llm', label: 'LLM', icon: BrainCircuit },
    { to: '/acces', label: 'Qui a accès à quoi', short: 'Accès', icon: KeyRound },
    { to: '/outils', label: 'Outils', icon: Wrench },
  ];

  const watched = team ? team.tools.filter((t) => t.probe) : [];
  const up = team ? watched.filter((t) => healthOf(t, team.probes) === 'up').length : 0;
  const down = team ? watched.filter((t) => healthOf(t, team.probes) === 'down').length : 0;
  const status = (
    <SidebarSection title="État">
      <StatusRow label="Outils en ligne" value={team ? `${up}/${watched.length}` : '…'} tone={!team ? 'off' : down ? 'warn' : 'good'} />
      <StatusRow label="Agents" value={team ? String(team.agents.length) : '…'} tone="info" />
      <StatusRow label="Moteur (Mac)" value="étape 2" tone="off" title="Le moteur qui lance les agents sur le Mac arrive à l’étape 2." />
    </SidebarSection>
  );

  return (
    <AppShell brand={{ name: 'QG AyLabs', tagline: 'l’IA de la maison', icon: '/icon.svg' }} nav={nav} sidebar={status}>
      {children}
    </AppShell>
  );
}
