// Les LLM de la maison : chacun avec ce qu'il apporte, où il tourne et les agents qui l'utilisent.
import { Link } from 'react-router';
import { Cloud, Cpu } from 'lucide-react';
import { PageHeader, Notice, Empty } from 'vibe-design';
import { useTeam } from '@/lib/queries';
import { inTreeOrder } from '@/lib/org';
import { Avatar } from '@/components/Avatar';

export function Llms() {
  const { data: team, error } = useTeam();
  if (error) return <Notice tone="warn">Impossible de charger l’équipe : {String((error as Error).message)}</Notice>;
  if (!team) return <Empty>Chargement…</Empty>;
  const agents = inTreeOrder(team.agents);
  const total = agents.length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="QG AyLabs" title="Qui utilise quel LLM" />

      {/* barre de répartition */}
      <div className="panel p-4">
        <div className="flex h-3 overflow-hidden rounded-full bg-panel-2">
          {team.llms.map((l) => {
            const n = agents.filter((a) => a.llm === l.id).length;
            return n ? <div key={l.id} title={`${l.name} : ${n} agent${n > 1 ? 's' : ''}`} style={{ width: `${(n / total) * 100}%`, background: l.color, boxShadow: `0 0 10px ${l.color}` }} /> : null;
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">
          {team.llms.map((l) => {
            const n = agents.filter((a) => a.llm === l.id).length;
            return (
              <span key={l.id} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: l.color }} /> {l.name} <span className="num text-text">{n}</span>
              </span>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {team.llms.map((l) => {
          const users = agents.filter((a) => a.llm === l.id);
          const Icon = l.where === 'cloud' ? Cloud : Cpu;
          return (
            <section key={l.id} className="panel relative flex flex-col gap-3 overflow-hidden p-4" style={{ borderTop: `2px solid ${l.color}` }}>
              <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full opacity-20 blur-2xl" style={{ background: l.color }} />
              <header className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border" style={{ color: l.color, borderColor: `color-mix(in srgb, ${l.color} 50%, transparent)`, background: `color-mix(in srgb, ${l.color} 10%, transparent)` }}>
                  <Icon size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-lg font-semibold text-text">{l.name}</div>
                  <div className="text-xs text-muted">{l.vendor} · {l.runs}</div>
                </div>
                <span className="num text-2xl" style={{ color: l.color }}>{users.length}</span>
              </header>
              <p className="text-sm text-text/85">{l.strength}</p>
              <div className="text-xs text-faint">
                Modèle : <code>{l.model}</code> · Coût : {l.where === 'local' ? '0 € (électricité du Mac)' : 'facturé à l’usage, mesuré dès l’étape 2'}
              </div>
              {l.note && <Notice tone="warn">{l.note}</Notice>}
              {users.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {users.map((a) => (
                    <Link key={a.id} to={`/agents/${a.id}`} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-sm hover:border-hud/60">
                      <Avatar agent={a} size={20} /> {a.name}
                    </Link>
                  ))}
                </div>
              ) : <Empty>Aucun agent pour l’instant.</Empty>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
