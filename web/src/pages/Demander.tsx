// Demander : tu écris ce que tu veux, le Standardiste choisit l'agent et te dit pourquoi ;
// tu lances (session sur le Mac ou page de l'appli) ou tu choisis un autre agent, ce qui le corrige.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ExternalLink, Hammer, Loader2, MessageCircle, Send, TerminalSquare } from 'lucide-react';
import { toast } from 'sonner';
import { Empty, Notice, PageHeader, Panel, StatusDot, cx } from 'vibe-design';
import type { Agent, Ask, MoteurStatus } from '@shared/types';
import { api } from '@/lib/api';
import { useTeam } from '@/lib/queries';
import { Avatar } from '@/components/Avatar';
import { Composer } from '@/components/Composer';
import { Linked } from '@/components/Linked';
import { Steps, useWorking } from '@/components/Steps';

export const useMoteur = () => useQuery({ queryKey: ['moteur'], queryFn: () => api<MoteurStatus>('/api/moteur'), refetchInterval: 10_000 });
const useAsks = () => useQuery({ queryKey: ['asks'], queryFn: () => api<Ask[]>('/api/asks') });

export function Demander() {
  const { data: team } = useTeam();
  const { data: moteur } = useMoteur();
  const { data: asks = [] } = useAsks();
  const qc = useQueryClient();
  const [current, setCurrent] = useState<Ask | null>(null);
  // lien « Détails » de Telegram : /demander?ask=<id> ouvre cette demande
  const [params] = useSearchParams();
  const linked = params.get('ask');
  useEffect(() => {
    if (linked && !current) { const a = asks.find((x) => x.id === linked); if (a) setCurrent(a); }
  }, [linked, asks, current]);

  const ask = useMutation({
    mutationFn: (t: string) => api<Ask>('/api/asks', 'POST', { text: t }),
    onSuccess: (a) => { setCurrent(a); void qc.invalidateQueries({ queryKey: ['asks'] }); },
    onError: (e) => toast.error((e as Error).message),
  });
  const go = useMutation({
    mutationFn: ({ id, agent, mode }: { id: string; agent: string; mode?: 'reply' | 'launch' }) => api<{ ask: Ask; url: string | null }>(`/api/asks/${id}/go`, 'POST', { agent, mode }),
    onSuccess: ({ ask: a, url }) => {
      setCurrent(a);
      void qc.invalidateQueries({ queryKey: ['asks'] });
      const who = team?.agents.find((x) => x.id === a.chosen)?.name ?? 'L’agent';
      if (a.status === 'answered' || a.status === 'working') return;
      if (url) { window.open(url, '_blank', 'noopener'); toast.success(`${who} : la page s’ouvre dans un nouvel onglet`); }
      else toast.success(`${who} : la session s’ouvre sur le Mac, et dans l’appli Claude du téléphone`);
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const moteurUp = !!moteur?.connected;
  // le Développeur travaille tout seul : on suit ses étapes jusqu'au compte rendu
  useWorking(current, (a) => { setCurrent(a); if (a.status !== 'working') void qc.invalidateQueries({ queryKey: ['asks'] }); });

  if (!team) return <Empty>Chargement…</Empty>;
  const byId = (id: string | null) => team.agents.find((a) => a.id === id);
  const standard = team.agents.find((a) => a.kind === 'standard');

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <PageHeader kicker="QG AyLabs" title="Demander" right={<MoteurChip m={moteur} />} />

      {moteur && !moteur.connected && (
        <Notice tone="warn">
          Le moteur du Mac n’est pas connecté : le Standardiste ne peut ni réfléchir ni lancer d’agent. Il tourne sur le Mac (service « Moteur du QG » dans Mac admin).
        </Notice>
      )}

      <Panel>
        <div className="flex items-start gap-3">
          {standard && <Avatar agent={standard} size={52} />}
          <div className="min-w-0 flex-1">
            <div className="label mb-1">{standard?.name ?? 'Standardiste'}</div>
            <p className="mb-3 text-sm text-muted">Dis-moi ce que tu veux, je trouve qui s’en occupe.</p>
            <Composer
              actions={[{ id: 'ask', label: 'Demander', busyLabel: 'Il réfléchit…', icon: <Send size={14} />, primary: true }]}
              onSubmit={(t) => ask.mutate(t)} busy={ask.isPending ? 'ask' : null} voiceReady={moteurUp}
              placeholder="Ex. : prépare l’intro de la vidéo sur la serrure connectée" />
          </div>
        </div>
      </Panel>

      {current && <Answer ask={current} agents={team.agents} byId={byId} busy={go.isPending} onGo={(agent, mode) => go.mutate({ id: current.id, agent, mode })} />}

      {asks.length > 0 && (
        <Panel title="Dernières demandes">
          <ul className="flex flex-col divide-y divide-line-soft">
            {asks.map((a) => {
              const who = byId(a.chosen ?? a.agent);
              const corrected = a.chosen && a.agent && a.chosen !== a.agent;
              return (
                <li key={a.id}>
                  <button type="button" onClick={() => setCurrent(a)} className="flex w-full items-center gap-3 py-2 text-left hover:bg-panel-2/60">
                    {who ? <Avatar agent={who} size={30} /> : <span className="w-[30px]" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-text">{a.text}</span>
                      <span className="text-xs text-muted">
                        {a.via === 'telegram' && 'Telegram · '}{a.via === 'ayko' && 'Ayko · '}
                        {a.status === 'error' ? `Erreur : ${a.error}` : who ? `${who.name}${a.status === 'launched' ? ' · lancé' : a.status === 'opened' ? ' · ouvert' : a.status === 'answered' ? ' · a répondu' : a.status === 'working' ? ' · au travail' : a.status === 'cut' ? ' · coupé' : a.status === 'proposed' ? ' · proposé, pas lancé' : ' · proposé'}` : 'Personne'}
                        {corrected && ` · corrigé (il proposait ${byId(a.agent)?.name ?? a.agent})`}
                      </span>
                    </span>
                    <span className="num shrink-0 text-xs text-faint">{new Date(a.at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function MoteurChip({ m }: { m?: MoteurStatus }) {
  const on = !!m?.connected;
  return (
    <span className="chip" title={on && m?.since ? `Connecté depuis ${new Date(m.since).toLocaleString('fr-FR')}` : undefined}>
      <StatusDot tone={m ? (on ? 'good' : 'bad') : 'none'} size={7} />
      {m ? (on ? `Moteur connecté${m.host ? ` · ${m.host}` : ''}` : 'Moteur absent') : 'Moteur…'}
    </span>
  );
}

/** La réponse du Standardiste : l'agent choisi, pourquoi, et de quoi lancer lui ou un autre. */
export function Answer({ ask, agents, byId, busy, onGo }: {
  ask: Ask; agents: Agent[]; byId: (id: string | null) => Agent | undefined; busy: boolean; onGo: (agent: string, mode?: 'reply' | 'launch') => void;
}) {
  const [other, setOther] = useState('');
  if (ask.status === 'error') return <Notice tone="warn">Le Standardiste n’a pas pu répondre : {ask.error}</Notice>;
  const agent = byId(ask.agent);
  const done = ask.status === 'launched' || ask.status === 'opened' || ask.status === 'answered' || ask.status === 'working' || ask.status === 'cut';
  const candidates = agents.filter((a) => a.kind !== 'standard' && (a.launch || a.open));
  return (
    <Panel>
      <div className="flex flex-col gap-4">
        {/* ce que tu as demandé (la zone de saisie s'est vidée) */}
        <p className="line-clamp-3 border-l-2 border-line pl-3 text-sm text-muted">{ask.text}</p>
        {agent ? (
          <div className="flex items-center gap-4">
            <Avatar agent={agent} size={64} />
            <div className="min-w-0">
              <div className="label">C’est pour</div>
              <Link to={`/agents/${agent.id}`} className="text-xl font-semibold text-text hover:text-hud">{agent.name}</Link>
              <span className="ml-2 text-sm text-muted">{agent.role}</span>
              {ask.why && <p className="mt-1 text-sm text-text/90">« {ask.why} »</p>}
            </div>
          </div>
        ) : (
          <p className="text-sm text-text">« {ask.why || 'Je ne vois personne dans l’équipe pour ça.'} »</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {agent?.work && (
            <button type="button" className="btn btn-primary" disabled={busy || ask.status === 'working'} onClick={() => onGo(agent.id, 'reply')} title="Il modifie l’appli tout seul, vérifie, commite, puis le Déployeur met en ligne">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Hammer size={14} />} Fais-le
            </button>
          )}
          {agent?.reply && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onGo(agent.id, 'reply')} title="Il lit ses données et répond ici, sans rien modifier">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <MessageCircle size={14} />} Réponds-moi ici
            </button>
          )}
           {agent && <GoButton agent={agent} primary={!agent.reply && !agent.work} busy={busy} done={done && ask.chosen === agent.id} onGo={onGo} />}
          {ask.others.map((id) => byId(id)).filter((a): a is Agent => !!a).map((a) => (
            <GoButton key={a.id} agent={a} busy={busy} done={done && ask.chosen === a.id} onGo={onGo} label={`Plutôt ${a.name}`} />
          ))}
          <span className="ml-auto flex items-center gap-1.5">
            <select value={other} onChange={(e) => setOther(e.target.value)} className="rounded-lg border border-line bg-panel-2 px-2 py-1.5 text-sm text-text" aria-label="Un autre agent">
              <option value="">Un autre agent…</option>
              {candidates.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.role}</option>)}
            </select>
            <button type="button" className="btn !px-2" disabled={!other || busy} onClick={() => onGo(other)} title="Lancer cet agent"><ArrowRight size={15} /></button>
          </span>
        </div>
        {ask.answer && (
          <div className="rounded-lg border border-line bg-panel-2 p-4">
            <div className="label mb-2">{byId(ask.chosen)?.name ?? 'Réponse'}</div>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-text"><Linked text={ask.answer} /></p>
            {ask.steps?.length ? <div className="mt-3 border-t border-line pt-3"><Steps ask={ask} byId={byId} /></div> : null}
          </div>
        )}
        <p className="text-xs text-faint">Si tu choisis un autre agent que le sien, le Standardiste s’en souvient pour les prochaines demandes.</p>
      </div>
    </Panel>
  );
}

function GoButton({ agent, primary, busy, done, onGo, label }: { agent: Agent; primary?: boolean; busy: boolean; done: boolean; onGo: (id: string, mode?: 'reply' | 'launch') => void; label?: string }) {
  if (!agent.launch && !agent.open) {
    return <span className="chip text-muted" title={agent.today}>{agent.name} ne se lance pas à la demande</span>;
  }
  const Icon = agent.launch ? TerminalSquare : ExternalLink;
  const text = label ?? (agent.launch ? `Session avec ${agent.name}` : `Ouvrir ${agent.open!.label}`);
  return (
    <button type="button" className={cx('btn', primary && 'btn-primary')} disabled={busy} onClick={() => onGo(agent.id, agent.launch ? 'launch' : undefined)}
      title={agent.launch ? 'Session Claude Code sur le Mac, reprenable depuis l’appli Claude du téléphone' : undefined}>
      <Icon size={14} /> {done ? `${text} · fait` : text}
    </button>
  );
}
