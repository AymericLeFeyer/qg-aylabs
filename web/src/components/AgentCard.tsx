// Carte d'un agent dans l'organigramme : nom, rôle, état, modèle, outils.
import { Link } from 'react-router';
import { Cpu, Globe, Cloud } from 'lucide-react';
import { cx, StatusDot } from 'vibe-design';
import { MODEL_LABEL, type Agent, type Team } from '@shared/types';
import { healthOf } from '@/lib/queries';
import { Avatar } from './Avatar';
import { StateChip } from './StateChip';

/** État d'ensemble des outils d'un agent : tous en ligne, au moins un injoignable, ou rien de surveillé. */
function toolsTone(agent: Agent, team: Team) {
  const states = agent.grants.map((g) => team.tools.find((t) => t.id === g.tool)).filter(Boolean).map((t) => healthOf(t!, team.probes));
  if (states.includes('down')) return { tone: 'bad' as const, word: 'un outil ne répond pas' };
  if (states.includes('up')) return { tone: 'good' as const, word: 'outils en ligne' };
  return { tone: 'none' as const, word: 'outils non surveillés' };
}

export function AgentCard({ agent, team, big }: { agent: Agent; team: Team; big?: boolean }) {
  const t = toolsTone(agent, team);
  const ModelIcon = agent.model === 'claude' ? Cloud : Cpu;
  return (
    <Link to={`/agents/${agent.id}`}
      className={cx('panel group relative flex items-center gap-3 p-3 transition hover:border-hud/60', big && 'p-4')}
      style={{ borderLeft: `2px solid ${agent.color}` }}>
      <Avatar agent={agent} size={big ? 48 : 38} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cx('truncate font-semibold text-text', big ? 'text-lg' : 'text-[15px]')}>{agent.name}</span>
          {agent.name !== agent.defaultName && <span className="truncate text-[11px] text-faint">{agent.defaultName}</span>}
        </div>
        <div className="truncate text-xs text-muted">{agent.role}</div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <StateChip state={agent.state} />
          <span className="inline-flex items-center gap-1 text-[11px] text-muted" title={agent.model === 'claude' ? 'Claude (cloud), lancé depuis le Mac' : 'Ollama, en local sur le Mac'}>
            <ModelIcon size={12} /> {MODEL_LABEL[agent.model]}
          </span>
          {agent.internet && <span className="inline-flex items-center text-[11px] text-muted" title="Sort sur internet pour son travail"><Globe size={12} /></span>}
          <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-faint" title={t.word}>
            {agent.grants.length} outil{agent.grants.length > 1 ? 's' : ''} <StatusDot tone={t.tone} size={6} />
          </span>
        </div>
      </div>
    </Link>
  );
}
