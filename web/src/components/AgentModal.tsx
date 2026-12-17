// Modale d'un agent (clic sur un personnage du labo) : l'essentiel de sa fiche, et le bouton pour l'ouvrir en détail.
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight, ExternalLink, Globe } from 'lucide-react';
import { HudPop } from 'vibe-design';
import type { Agent, Team, Working } from '@shared/types';
import { iconOf } from '@/lib/icons';
import { Avatar } from './Avatar';
import { StateChip } from './StateChip';
import { LlmChip, llmOf } from './LlmChip';

export function AgentModal({ agent, team, doing, onClose }: { agent: Agent; team?: Team; doing?: Working; onClose: () => void }) {
  const navigate = useNavigate();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  const tools = agent.grants.map((g) => team?.tools.find((t) => t.id === g.tool)?.name ?? g.tool);
  const colleagues = (agent.with ?? []).map((id) => team?.agents.find((a) => a.id === id)?.name).filter(Boolean);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} aria-modal="true" className="w-full max-w-md">
        <HudPop title={agent.role} color={agent.color} icon={iconOf(agent.id)} onClose={onClose} className="w-full max-h-[85vh] overflow-y-auto">
          <div className="flex items-start gap-3">
            <Avatar agent={agent} size={64} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="truncate text-xl font-semibold text-text">{agent.name}</span>
                {agent.name !== agent.defaultName && <span className="truncate text-xs text-faint">{agent.defaultName}</span>}
              </div>
              {agent.phrase && <p className="mt-0.5 text-sm italic text-muted">« {agent.phrase} »</p>}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <StateChip state={agent.state} />
                {team && <LlmChip llm={llmOf(team.llms, agent.llm)} />}
                {agent.internet && <span className="inline-flex items-center gap-1 text-[11px] text-muted" title="Sort sur internet pour son travail"><Globe size={12} /> internet</span>}
              </div>
            </div>
          </div>
          {doing && (
            <p className="mt-3 rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-text">
              <span className="font-semibold" style={{ color: agent.color }}>Au travail</span>{doing.step ? ` : ${doing.step}` : ''}
              <span className="mt-0.5 block line-clamp-2 text-xs text-muted">« {doing.text} »</span>
            </p>
          )}
          <p className="mt-3 text-sm leading-relaxed text-text">{agent.mission}</p>
          {tools.length > 0 && <p className="mt-2 text-xs text-muted"><span className="text-faint">Outils :</span> {tools.join(', ')}</p>}
          {colleagues.length > 0 && <p className="mt-1 text-xs text-muted"><span className="text-faint">Travaille avec :</span> {colleagues.join(', ')}</p>}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            {agent.open && <a className="btn" href={agent.open.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> {agent.open.label}</a>}
            <button type="button" className="btn btn-primary" onClick={() => navigate(`/agents/${agent.id}`)} autoFocus>Voir la fiche complète <ArrowRight size={14} /></button>
          </div>
        </HudPop>
      </div>
    </div>
  );
}
