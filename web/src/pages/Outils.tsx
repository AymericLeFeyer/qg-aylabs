// Les outils de l'équipe, par machine : état en direct, branchement MCP, agents qui s'en servent.
import { Link } from 'react-router';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader, Panel, Notice, Empty, StatusDot, cx } from 'vibe-design';
import { WHERE_LABEL, type Where } from '@shared/types';
import { usersOf } from '@shared/org';
import { HEALTH_LABEL, HEALTH_TONE, healthOf, useProbeNow, useTeam } from '@/lib/queries';
import { Avatar } from '@/components/Avatar';

const ORDER: Where[] = ['homelab', 'mac', 'nas', 'ailleurs', 'cloud'];
const MCP_LABEL = { oui: 'MCP', prevu: 'MCP prévu', non: 'Pas de MCP' } as const;

export function Outils() {
  const { data: team, error } = useTeam();
  const probe = useProbeNow();
  if (error) return <Notice tone="warn">Impossible de charger l’équipe : {String((error as Error).message)}</Notice>;
  if (!team) return <Empty>Chargement…</Empty>;

  const refresh = (
    <button type="button" className="btn" disabled={probe.isPending}
      onClick={() => probe.mutate(undefined, { onError: (e) => toast.error((e as Error).message) })}>
      <RefreshCw size={14} className={cx(probe.isPending && 'animate-spin')} /> Sonder maintenant
    </button>
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="QG AyLabs" title="Outils" right={refresh} />
      <p className="text-sm text-muted">
        Ce que l’équipe peut utiliser, machine par machine. L’état est sondé chaque minute (le port répond ou non). « MCP » : un agent peut déjà s’y brancher directement.
      </p>
      {ORDER.map((w) => {
        const tools = team.tools.filter((t) => t.where === w);
        if (!tools.length) return null;
        return (
          <Panel key={w} title={WHERE_LABEL[w]} right={<span className="text-xs text-faint">{tools.length}</span>}>
            <ul className="flex flex-col">
              {tools.map((t) => {
                const h = healthOf(t, team.probes);
                const p = team.probes[t.id];
                const users = usersOf(team.agents, t.id);
                return (
                  <li key={t.id} className="grid gap-x-4 gap-y-1.5 border-b border-line-soft py-3 last:border-0 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-1.5" title={HEALTH_LABEL[h]}><StatusDot tone={HEALTH_TONE[h]} size={7} /></span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-text">{t.name}</span>
                          <span className={cx('chip', t.mcp === 'oui' ? 'border-good/50 text-good' : t.mcp === 'prevu' ? 'border-warn/50 text-warn' : 'border-line text-faint')}>{MCP_LABEL[t.mcp]}</span>
                          {t.url && <a href={t.url} target="_blank" rel="noreferrer" className="text-faint hover:text-hud" title={t.url}><ExternalLink size={13} /></a>}
                        </div>
                        <div className="text-xs text-muted">{t.what}</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pl-5 md:pl-0">
                      {users.length ? users.map((a) => (
                        <Link key={a.id} to={`/agents/${a.id}`} title={`${a.name} · ${a.role}`}><Avatar agent={a} size={24} /></Link>
                      )) : <span className="text-xs text-faint">Aucun agent</span>}
                    </div>
                    <div className="pl-5 text-xs text-faint md:pl-0 md:text-right">
                      {HEALTH_LABEL[h]}{p?.up && p.ms !== null ? ` · ${p.ms} ms` : ''}
                      {t.probe && <div className="font-mono">:{t.probe.port}</div>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>
        );
      })}
    </div>
  );
}
