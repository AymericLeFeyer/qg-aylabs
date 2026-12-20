// Qui a accès à quoi : une ligne par agent, une colonne par outil.
import { Link } from 'react-router';
import { PageHeader, Notice, Empty, StatusDot, cx } from 'vibe-design';
import { VIA_LABEL, type Grant } from '@shared/types';
import { usersOf } from '@shared/org';
import { HEALTH_LABEL, HEALTH_TONE, healthOf, useTeam } from '@/lib/queries';
import { inTreeOrder } from '@/lib/org';
import { Avatar } from '@/components/Avatar';
import { LlmChip, llmOf } from '@/components/LlmChip';

function Cell({ g }: { g?: Grant }) {
  if (!g) return <span className="text-line">·</span>;
  const todo = g.via === 'a-faire';
  return (
    <span title={`${g.access === 'ecriture' ? 'Écriture' : 'Lecture'} · ${VIA_LABEL[g.via]}${g.note ? ` · ${g.note}` : ''}`}
      className={cx('inline-grid h-6 w-6 place-items-center rounded font-mono text-[11px] font-semibold',
        todo ? 'border border-dashed border-st-outiller text-st-outiller'
          : g.access === 'ecriture' ? 'bg-warn/15 text-warn' : 'bg-hud/10 text-hud')}>
      {g.access === 'ecriture' ? 'É' : 'L'}
    </span>
  );
}

export function Acces() {
  const { data: team, error } = useTeam();
  if (error) return <Notice tone="warn">Impossible de charger l’équipe : {String((error as Error).message)}</Notice>;
  if (!team) return <Empty>Chargement…</Empty>;
  const agents = inTreeOrder(team.agents);
  const tools = team.tools.filter((t) => usersOf(team.agents, t.id).length > 0);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="QG AyLabs" title="Accès" />
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><Cell g={{ tool: '', access: 'lecture', via: 'api' }} /> Lecture</span>
        <span className="inline-flex items-center gap-1.5"><Cell g={{ tool: '', access: 'ecriture', via: 'api' }} /> Écriture</span>
        <span className="inline-flex items-center gap-1.5"><Cell g={{ tool: '', access: 'ecriture', via: 'a-faire' }} /> Branchement à faire</span>
        <span>Survole une case pour voir comment l’agent passe (MCP, API, fichiers…).</span>
      </div>

      <div className="panel overflow-x-auto p-0">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-panel px-3 py-2 text-left align-bottom"><span className="label">Agent</span></th>
              <th className="px-3 py-2 text-left align-bottom"><span className="label">LLM</span></th>
              {tools.map((t) => {
                const h = healthOf(t, team.probes);
                return (
                  <th key={t.id} className="h-36 px-1 align-bottom">
                    <div className="mx-auto flex w-6 flex-col items-center gap-1.5">
                      <span className="whitespace-nowrap text-[11px] font-medium text-muted [writing-mode:vertical-rl] rotate-180">{t.name}</span>
                      <span title={HEALTH_LABEL[h]}><StatusDot tone={HEALTH_TONE[h]} size={6} /></span>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.id} className="border-t border-line-soft hover:bg-hud/5">
                <td className="sticky left-0 z-10 bg-panel px-3 py-1.5">
                  <Link to={`/agents/${a.id}`} className="flex items-center gap-2 whitespace-nowrap">
                    <Avatar agent={a} size={24} />
                    <span className="flex flex-col leading-tight"><span className="font-medium text-text">{a.name}</span>{a.name !== a.defaultName && <span className="text-[11px] text-faint">{a.defaultName}</span>}</span>
                    <span className="text-xs text-faint">{a.role}</span>
                  </Link>
                </td>
                <td className="px-3 py-1.5"><LlmChip llm={llmOf(team.llms, a.llm)} link /></td>
                {tools.map((t) => <td key={t.id} className="px-1 py-1.5 text-center"><Cell g={a.grants.find((g) => g.tool === t.id)} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
