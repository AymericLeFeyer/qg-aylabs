// Mise en page : le cadre commun de Vibe Design (AppShell).
import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Network, KeyRound, Wrench, BrainCircuit, Building2, MessageSquareText, Wallet } from 'lucide-react';
import { AppShell, SidebarSection, StatusRow, type NavItem } from 'vibe-design';
import { healthOf, useTeam } from '@/lib/queries';
import { useMoteur } from '@/pages/Demander';

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const team = useTeam().data;
  const moteur = useMoteur().data;
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  const nav: NavItem[] = [
    { to: '/', label: 'Le labo', short: 'Labo', icon: Building2, end: true },
    { to: '/demander', label: 'Demander', icon: MessageSquareText },
    { to: '/organigramme', label: 'Organigramme', short: 'Équipe', icon: Network },
    { to: '/llm', label: 'LLM', icon: BrainCircuit },
    { to: '/salaires', label: 'Salaires', icon: Wallet },
    { to: '/acces', label: 'Accès', icon: KeyRound },
    { to: '/outils', label: 'Outils', icon: Wrench },
  ];

  const watched = team ? team.tools.filter((t) => t.probe) : [];
  const up = team ? watched.filter((t) => healthOf(t, team.probes) === 'up').length : 0;
  const down = team ? watched.filter((t) => healthOf(t, team.probes) === 'down').length : 0;
  const status = (
    <SidebarSection title="État">
      <StatusRow label="Outils en ligne" value={team ? `${up}/${watched.length}` : '…'} tone={!team ? 'off' : down ? 'warn' : 'good'} />
      <StatusRow label="Agents" value={team ? String(team.agents.length) : '…'} tone="info" />
      <StatusRow label="Moteur (Mac)" value={!moteur ? '…' : moteur.connected ? 'branché' : 'absent'} tone={!moteur ? 'off' : moteur.connected ? 'good' : 'warn'}
        title="Le moteur du Mac : le Standardiste, Telegram, les réponses des agents et leurs sessions." />
    </SidebarSection>
  );

  return (
    <AppShell brand={{ name: 'QG AyLabs', tagline: 'l’IA de la maison', icon: '/icon.svg' }} nav={nav} sidebar={status} bleed={pathname === '/'}>
      {children}
    </AppShell>
  );
}
