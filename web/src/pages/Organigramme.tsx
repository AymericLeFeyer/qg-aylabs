// Organigramme : Ayko en haut, le standard, puis une colonne par équipe.
import { PageHeader, Stat, Notice, Empty } from 'vibe-design';
import { STATE_HELP, STATE_LABEL, type State } from '@shared/types';
import { useTeam } from '@/lib/queries';
import { branches } from '@/lib/org';
import { AgentCard } from '@/components/AgentCard';
import { STATE_COLOR } from '@/components/StateChip';

const STATES: State[] = ['autonome', 'session', 'a-brancher', 'a-outiller'];

const VLine = ({ h = 20 }: { h?: number }) => <div className="org-line mx-auto w-px" style={{ height: h }} />;

export function Organigramme() {
  const { data: team, error } = useTeam();
  if (error) return <Notice tone="warn">Impossible de charger l’équipe : {String((error as Error).message)}</Notice>;
  if (!team) return <Empty>Chargement de l’équipe…</Empty>;

  const entree = team.agents.find((a) => a.kind === 'entree');
  const standard = team.agents.find((a) => a.kind === 'standard');
  const cols = branches(team.agents);
  const count = (s: State) => team.agents.filter((a) => a.state === s).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader kicker="AI Labs" title="L’équipe" />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Agents" value={team.agents.length} color="var(--hud)" />
        {STATES.map((s) => <Stat key={s} label={STATE_LABEL[s]} value={count(s)} color={STATE_COLOR[s]} sub={STATE_HELP[s]} />)}
      </div>

      <section aria-label="Organigramme" className="flex flex-col">
        {entree && <div className="mx-auto w-full max-w-sm"><AgentCard agent={entree} team={team} big /></div>}
        <VLine />
        {standard && <div className="mx-auto w-full max-w-sm"><AgentCard agent={standard} team={team} /></div>}
        <VLine />
        {/* barre horizontale qui relie les équipes (écrans larges) */}
        <div className="relative hidden xl:block" style={{ height: 1 }}>
          <div className="org-line absolute h-px" style={{ left: `${50 / cols.length}%`, right: `${50 / cols.length}%` }} />
        </div>
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4 xl:gap-4">
          {cols.map((b) => (
            <div key={b.key} className="flex min-w-0 flex-col">
              <div className="hidden xl:block"><VLine h={16} /></div>
              <div className="label mb-2 text-center">{b.title}</div>
              {b.chef && <AgentCard agent={b.chef} team={team} />}
              <div className={b.chef ? 'ml-4 flex flex-col gap-2 border-l border-hud/30 pl-3 pt-2' : 'flex flex-col gap-2'}>
                {b.members.map((a) => <AgentCard key={a.id} agent={a} team={team} />)}
              </div>
            </div>
          ))}
        </div>
      </section>

      <p className="text-xs text-faint">
        Clique sur un agent pour voir sa fiche et lui donner le nom que tu veux. Le nom ne change rien à ses droits, sa mémoire ni son historique.
      </p>
    </div>
  );
}
