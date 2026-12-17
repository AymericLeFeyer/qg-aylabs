// Un travail autonome (le Développeur, puis le Déployeur) : ses étapes, et le suivi tant qu'il tourne.
import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import type { Agent, Ask, Step } from '@shared/types';
import { api } from '@/lib/api';

/** Relit la demande toutes les 4 s tant qu'elle est « au travail » ; `onStep` reçoit chaque nouvelle étape. */
export function useWorking(ask: Ask | null, onChange: (a: Ask) => void, onStep?: (s: Step, prev: Step | undefined) => void) {
  const seen = useRef(0);
  const cb = useRef({ onChange, onStep });
  cb.current = { onChange, onStep };
  const id = ask?.id, working = ask?.status === 'working';
  useEffect(() => {
    if (!id || !working) return;
    seen.current = ask?.steps?.length ?? 0;
    const t = setInterval(() => {
      api<Ask>(`/api/asks/${id}`).then((a) => {
        const steps = a.steps ?? [];
        for (let i = seen.current; i < steps.length; i++) cb.current.onStep?.(steps[i]!, steps[i - 1]);
        seen.current = steps.length;
        cb.current.onChange(a);
      }).catch(() => { /* le QG redémarre peut-être (redéployé par le Déployeur) : on réessaie */ });
    }, 4000);
    return () => clearInterval(t);
  }, [id, working]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Les étapes, une par ligne : l'heure, qui, quoi. */
export function Steps({ ask, byId }: { ask: Ask; byId: (id: string | null) => Agent | undefined }) {
  if (!ask.steps?.length) return null;
  return (
    <ul className="flex flex-col gap-1 text-xs">
      {ask.steps.map((s, i) => {
        const a = byId(s.agent), last = i === ask.steps!.length - 1;
        return (
          <li key={`${s.at}-${i}`} className="flex items-baseline gap-2">
            <span className="num shrink-0 text-faint">{new Date(s.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
            <span className="text-text/90"><span className="font-semibold" style={{ color: a?.color }}>{a?.name ?? s.agent}</span> {s.text}</span>
            {last && ask.status === 'working' && <Loader2 size={11} className="shrink-0 animate-spin text-muted" />}
          </li>
        );
      })}
    </ul>
  );
}
