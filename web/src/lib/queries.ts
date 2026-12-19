// Données de l'équipe (react-query) et actions.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { Agent, Probe, Team, Tool } from '@shared/types';

export interface UsageRow { agent: string; cost: number; jobs: number }
export interface Usage { month: string; current: UsageRow[]; previous: UsageRow[] }
/** Coût estimé par agent (dollars, équivalent API ; inclus dans l'abonnement Claude). */
export const useUsage = () => useQuery({ queryKey: ['usage'], queryFn: () => api<Usage>('/api/usage'), refetchInterval: 60_000 });
export const dollars = (n: number) => `${n < 0.01 ? '< 0,01' : n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;

export const useTeam = () => useQuery({ queryKey: ['team'], queryFn: () => api<Team>('/api/team'), refetchInterval: 60_000 });

export function useRename() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string | null; phrase?: string | null }) => api<Agent>(`/api/agents/${id}`, 'PUT', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
  });
}

export function useProbeNow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<Team>('/api/probes', 'POST', {}),
    onSuccess: (t) => qc.setQueryData(['team'], t),
  });
}

/** État d'un outil : en ligne, injoignable, pas encore sondé, ou non surveillé (pas de port connu). */
export type ToolHealth = 'up' | 'down' | 'blind' | 'pending' | 'none';
export function healthOf(tool: Tool, probes: Record<string, Probe>): ToolHealth {
  if (!tool.probe) return 'none';
  const p = probes[tool.id];
  if (!p) return 'pending';
  if (p.blind) return 'blind';
  return p.up ? 'up' : 'down';
}
export const HEALTH_LABEL: Record<ToolHealth, string> = { up: 'En ligne', down: 'Injoignable', blind: 'Pas vérifiable d’ici', pending: 'Sondage…', none: 'Non surveillé' };
export const HEALTH_TONE = { up: 'good', down: 'bad', blind: 'none', pending: 'none', none: 'none' } as const;

// ─── les salaires : la part de chacun dans l'abonnement Claude (voir server/salaires.ts) ───
export type Periode = '7j' | '30j' | 'mois';
export interface Salaire { who: string; cost: number; tokens: number | null; output: number | null; sessions: number; part: number; euros: number }
export interface Salaires { periode: Periode; depuis: string; forfait: number; budget: number; total: number; at: string | null; rows: Salaire[]; equipe: { euros: number; part: number } }
export const useSalaires = (periode: Periode) => useQuery({ queryKey: ['salaires', periode], queryFn: () => api<Salaires>(`/api/salaires?periode=${periode}`), refetchInterval: 5 * 60_000 });
export const euros = (n: number) => `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
export const pourcent = (p: number) => `${(p * 100).toLocaleString('fr-FR', { maximumFractionDigits: p < 0.01 ? 2 : 1 })} %`;
export const tokens = (n: number | null) => n === null ? '—' : n >= 1e9 ? `${(n / 1e9).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Md` : n >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n);
