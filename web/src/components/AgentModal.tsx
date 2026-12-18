// Fiche rapide d'un agent (clic sur un personnage du labo) : l'essentiel de sa fiche, et le bouton pour l'ouvrir en détail.
// Elle s'ouvre à côté de l'agent, sans voile ni flou : le labo reste visible et vivant derrière. Échap ou un clic
// ailleurs la ferme. Sur téléphone, elle monte du bas de l'écran.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowRight, ExternalLink, Globe } from 'lucide-react';
import { HudPop } from 'vibe-design';
import type { Agent, Team, Working } from '@shared/types';
import { iconOf } from '@/lib/icons';
import { Avatar } from './Avatar';
import { StateChip } from './StateChip';
import { LlmChip, llmOf } from './LlmChip';

/** Où poser le panneau : à droite de l'agent s'il y a la place, sinon à gauche ; centré sur lui en hauteur, dans l'écran. */
export function besideOf(anchor: { left: number; right: number; top: number; bottom: number }, size: { w: number; h: number }, view: { w: number; h: number }, gap = 14, margin = 12) {
  const right = anchor.right + gap;
  const left = right + size.w <= view.w - margin ? right : Math.max(margin, anchor.left - gap - size.w);
  const mid = (anchor.top + anchor.bottom) / 2;
  const top = Math.min(Math.max(margin, mid - size.h / 2), Math.max(margin, view.h - size.h - margin));
  return { left, top, side: left === right ? 'right' as const : 'left' as const };
}

const WIDTH = 384;

export function AgentModal({ agent, team, doing, anchor, onClose }: { agent: Agent; team?: Team; doing?: Working; anchor?: DOMRect | null; onClose: () => void }) {
  const navigate = useNavigate();
  const close = useRef(onClose);
  close.current = onClose;
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    // un clic ailleurs (la scène, un autre agent) la ferme ; le labo reste cliquable
    const away = (e: PointerEvent) => { if (panel.current && !panel.current.contains(e.target as Node)) close.current(); };
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', away);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', away); };
  }, []);
  const docked = !!anchor && window.innerWidth >= 640;
  useLayoutEffect(() => {
    if (!docked || !anchor || !panel.current) return setPos(null);
    const h = panel.current.offsetHeight;
    setPos(besideOf(anchor, { w: Math.min(WIDTH, window.innerWidth - 24), h }, { w: window.innerWidth, h: window.innerHeight }));
  }, [docked, anchor, agent.id, !!doing]);
  const tools = agent.grants.map((g) => team?.tools.find((t) => t.id === g.tool)?.name ?? g.tool);
  const colleagues = (agent.with ?? []).map((id) => team?.agents.find((a) => a.id === id)?.name).filter(Boolean);
  return (
    <div ref={panel} role="dialog" aria-label={agent.name}
      className={docked ? 'agent-pop fixed z-50' : 'agent-pop fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md'}
      style={docked ? { width: Math.min(WIDTH, window.innerWidth - 24), left: pos?.left ?? -9999, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' } : undefined}>
        <HudPop title={agent.role} color={agent.color} icon={iconOf(agent.id)} onClose={onClose} className="w-full max-h-[80vh] overflow-y-auto shadow-2xl">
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
  );
}
