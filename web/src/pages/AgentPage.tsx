// Fiche d'un agent : mission, accès, modèle, équipe, mémoire, tâches, coût ; nom et phrase modifiables.
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Download, ExternalLink, MessageCircle, Pencil, RotateCcw, TerminalSquare } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Panel, Notice, Empty, StatusDot, cx } from 'vibe-design';
import { STATE_HELP, VIA_LABEL, exists, type Agent, type Ask, type Team } from '@shared/types';
import { reportsTo } from '@shared/org';
import { HEALTH_LABEL, HEALTH_TONE, dollars, euros, healthOf, pourcent, tokens, useRename, useSalaires, useTeam } from '@/lib/queries';
import { Avatar } from '@/components/Avatar';
import { StateChip } from '@/components/StateChip';
import { LlmChip, llmOf } from '@/components/LlmChip';
import { Composer, type ComposerAction } from '@/components/Composer';
import { Linked } from '@/components/Linked';
import { api } from '@/lib/api';
import { downloadAvatar } from '@/lib/avatarPng';
import { useMoteur } from './Demander';

/** Lui parler directement, au clavier ou au micro : il répond ici, ou une session s'ouvre avec lui. */
function Talk({ agent }: { agent: Agent }) {
  const { data: moteur } = useMoteur();
  const qc = useQueryClient();
  const [answer, setAnswer] = useState<Ask | null>(null);
  const talk = useMutation({
    mutationFn: ({ text, mode }: { text: string; mode: string }) => api<{ ask: Ask }>(`/api/agents/${agent.id}/talk`, 'POST', { text, mode }),
    onSuccess: ({ ask }) => {
      void qc.invalidateQueries({ queryKey: ['asks'] });
      if (ask.status === 'answered') setAnswer(ask);
      else toast.success(`Session avec ${agent.name} ouverte sur le Mac, et dans l’appli Claude du téléphone`);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const actions: ComposerAction[] = [];
  if (agent.reply) actions.push({ id: 'reply', label: 'Réponds-moi ici', busyLabel: 'Il réfléchit…', icon: <MessageCircle size={14} />, primary: true, title: 'Il répond ici, sans rien modifier (sauf tes tâches pour le Stagiaire)' });
  if (agent.launch) actions.push({ id: 'launch', label: 'Ouvrir une session', busyLabel: 'J’ouvre…', icon: <TerminalSquare size={14} />, primary: !agent.reply, title: 'Session Claude Code sur le Mac, reprenable depuis l’appli Claude du téléphone' });
  if (!actions.length) {
    if (agent.open) return (
      <Panel title={`Parler à ${agent.name}`}>
        <p className="mb-3 text-sm text-muted">{agent.name} vit dans {agent.open.label} : c’est là qu’on travaille avec lui.</p>
        <a className="btn btn-primary w-fit" href={agent.open.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Ouvrir {agent.open.label}</a>
      </Panel>
    );
    return exists(agent.state) ? null : <Notice tone="info">{agent.name} n’est encore qu’un rôle proposé : on ne peut pas encore lui parler.</Notice>;
  }
  return (
    <Panel title={`Parler à ${agent.name}`}>
      {moteur && !moteur.connected && <p className="mb-2 text-xs text-bad">Le moteur du Mac n’est pas connecté : {agent.name} ne peut pas répondre pour l’instant.</p>}
      <Composer actions={actions} busy={talk.isPending ? (talk.variables?.mode ?? null) : null} voiceReady={!!moteur?.connected}
        onSubmit={(text, mode) => { setAnswer(null); talk.mutate({ text, mode }); }}
        placeholder={agent.reply ? `Ta question pour ${agent.name}…` : `Ce que tu veux faire avec ${agent.name}…`} rows={2} />
      {answer?.answer && (
        <div className="mt-4 rounded-lg border border-line bg-panel-2 p-4">
          <div className="label mb-2">{agent.name}</div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-text"><Linked text={answer.answer} /></p>
        </div>
      )}
    </Panel>
  );
}

export function AgentPage() {
  const { id } = useParams();
  const { data: team, error } = useTeam();
  if (error) return <Notice tone="warn">Impossible de charger l’équipe : {String((error as Error).message)}</Notice>;
  if (!team) return <Empty>Chargement…</Empty>;
  const agent = team.agents.find((a) => a.id === id);
  if (!agent) return <Notice tone="warn">Cet agent n’existe pas. <Link className="underline" to="/">Retour à l’équipe</Link></Notice>;
  return <Sheet key={agent.id} agent={agent} team={team} />;
}

function AgentLink({ a }: { a: Agent }) {
  return (
    <Link to={`/agents/${a.id}`} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-sm hover:border-hud/60">
      <Avatar agent={a} size={18} /> {a.name}
    </Link>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[120px_1fr] gap-3 border-b border-line-soft py-2 text-sm last:border-0">
    <div className="text-muted">{label}</div>
    <div className="min-w-0 text-text">{children}</div>
  </div>
);

function Sheet({ agent, team }: { agent: Agent; team: Team }) {
  const [editing, setEditing] = useState(false);
  const face = useRef<HTMLSpanElement>(null);
  const chef = team.agents.find((a) => a.id === agent.chef);
  const llm = llmOf(team.llms, agent.llm);
  const reports = reportsTo(team.agents, agent.id);
  const colleagues = team.agents.filter((a) => agent.with?.includes(a.id) || a.with?.includes(agent.id));

  return (
    <div className="flex flex-col gap-5">
      <Link to="/" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"><ArrowLeft size={14} /> L’équipe</Link>

      <header className="flex flex-wrap items-center gap-4">
        <div className="flex flex-col items-center gap-1">
          <span ref={face}><Avatar agent={agent} size={96} /></span>
          <button type="button" className="inline-flex items-center gap-1 text-xs text-muted hover:text-text" title="Son personnage en image carrée (photo de bot ou de groupe Telegram)"
            onClick={() => { const svg = face.current?.querySelector('svg'); if (svg) void downloadAvatar(svg, agent.name, agent.color).catch((e: Error) => toast.error(e.message)); }}>
            <Download size={12} /> Avatar
          </button>
        </div>
        <div className="min-w-0 flex-1">
          <div className="label !text-hud/80">{agent.role}</div>
          <h1 className="truncate text-2xl font-semibold text-text md:text-3xl">{agent.name}</h1>
          {agent.name !== agent.defaultName && <div className="truncate text-sm text-faint">{agent.defaultName}</div>}
          {agent.phrase && <p className="mt-1 text-sm italic text-muted">« {agent.phrase} »</p>}
        </div>
        <div className="flex items-center gap-2">
          <StateChip state={agent.state} />
          {!editing && <button type="button" className="btn" onClick={() => setEditing(true)}><Pencil size={14} /> Renommer</button>}
        </div>
      </header>

      {editing && <RenameForm agent={agent} onDone={() => setEditing(false)} />}

      <Talk agent={agent} />

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Mission">
            <p className="text-sm leading-relaxed text-text/90">{agent.mission}</p>
            {agent.today && <p className="mt-3 text-sm text-muted"><span className="label mr-2">Aujourd’hui</span>{agent.today}</p>}
          </Panel>

          <Panel title="Accès" right={<span className="text-xs text-faint">{agent.grants.length} outil{agent.grants.length > 1 ? 's' : ''}</span>}>
            {agent.grants.length === 0 ? <Empty>Aucun outil.</Empty> : (
              <ul className="flex flex-col">
                {agent.grants.map((g) => {
                  const tool = team.tools.find((t) => t.id === g.tool)!;
                  const h = healthOf(tool, team.probes);
                  return (
                    <li key={g.tool} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft py-2.5 last:border-0">
                      <span title={HEALTH_LABEL[h]}><StatusDot tone={HEALTH_TONE[h]} size={7} /></span>
                      <span className="font-medium text-text">{tool.name}</span>
                      <span className={cx('chip border-line', g.access === 'ecriture' ? 'text-warn' : 'text-muted')}>{g.access === 'ecriture' ? 'Écriture' : 'Lecture'}</span>
                      <span className={cx('chip border-line', g.via === 'a-faire' ? '!border-st-outiller/60 text-st-outiller' : 'text-muted')}>{VIA_LABEL[g.via]}</span>
                      {g.note && <span className="basis-full pl-5 text-xs text-faint">{g.note}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Fiche">
            <Row label="État">{STATE_HELP[agent.state]}</Row>
            <Row label="LLM"><div className="flex flex-col items-start gap-1"><LlmChip llm={llm} full link /><span className="text-xs text-muted">{llm.runs}</span></div></Row>
            <Row label="Tourne sur">Mac mini</Row>
            <Row label="Internet">{agent.internet ? 'Oui, pour son travail' : 'Non'}</Row>
            <Row label="Coût">{llm.where === 'local' ? '0 € (local)' : <AgentCost id={agent.id} />}</Row>
            <Row label="Identifiant"><code className="text-xs">{agent.id}</code>{agent.name !== agent.defaultName && <span className="text-muted"> · nom d’origine : {agent.defaultName}</span>}</Row>
          </Panel>

          <Panel title="Équipe">
            {chef && <Row label="Rend compte à"><AgentLink a={chef} /></Row>}
            {reports.length > 0 && <Row label="Son équipe"><div className="flex flex-wrap gap-1.5">{reports.map((a) => <AgentLink key={a.id} a={a} />)}</div></Row>}
            {colleagues.length > 0 && <Row label="Travaille avec"><div className="flex flex-wrap gap-1.5">{colleagues.map((a) => <AgentLink key={a.id} a={a} />)}</div></Row>}
            {!chef && !reports.length && !colleagues.length && <Empty>Seul pour l’instant.</Empty>}
          </Panel>

          <Panel title="Mémoire et tâches">
            <Row label="Mémoire">
              Globale (commune à toute l’équipe)
              {agent.memory && <><br /><span className="text-muted">+ projet </span><code className="text-xs break-all">{agent.memory.replace(/^-Users-aymeric-Git-/, '~/Git/')}</code></>}
            </Row>
            <Row label="Planifié">
              {agent.schedules?.length ? agent.schedules.map((s) => <div key={s.label}>{s.label} <span className="text-muted">· {s.when}</span></div>) : <span className="text-muted">Rien</span>}
            </Row>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function RenameForm({ agent, onDone }: { agent: Agent; onDone: () => void }) {
  const [name, setName] = useState(agent.name === agent.defaultName ? '' : agent.name);
  const [phrase, setPhrase] = useState(agent.phrase);
  const rename = useRename();
  const save = (body: { name: string | null; phrase: string | null }) =>
    rename.mutate({ id: agent.id, ...body }, {
      onSuccess: (a) => { toast.success(`C’est ${a.name} désormais.`); onDone(); },
      onError: (e) => toast.error((e as Error).message),
    });
  const submit = (e: FormEvent) => { e.preventDefault(); save({ name: name || null, phrase: phrase || null }); };

  return (
    <form onSubmit={submit} className="panel flex flex-col gap-3 p-4">
      <div className="grid gap-3 md:grid-cols-[1fr_2fr]">
        <label className="flex flex-col gap-1">
          <span className="label">Nom</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={agent.defaultName} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Sa phrase (facultatif)</span>
          <input value={phrase} onChange={(e) => setPhrase(e.target.value)} maxLength={200} placeholder="Ce qu’il dit de lui en une phrase" />
        </label>
      </div>
      <p className="text-xs text-faint">Ayko l’appellera par ce nom. Ses droits, sa mémoire et son historique restent attachés à l’agent, pas au nom.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={rename.isPending}>Enregistrer</button>
        <button type="button" className="btn" onClick={onDone}>Annuler</button>
        {agent.name !== agent.defaultName && (
          <button type="button" className="btn ml-auto" onClick={() => save({ name: null, phrase: phrase || null })}>
            <RotateCcw size={14} /> Revenir à « {agent.defaultName} »
          </button>
        )}
      </div>
    </form>
  );
}

/** Son salaire : sa part de l'abonnement Claude sur 30 jours (voir la page Salaires). */
function AgentCost({ id }: { id: string }) {
  const { data } = useSalaires('30j');
  const r = data?.rows.find((x) => x.who === id);
  if (!data) return <span className="text-muted">…</span>;
  return (
    <div className="flex flex-col gap-0.5">
      <span>{r ? <><span className="num font-semibold text-text">{euros(r.euros)}</span> sur 30 jours · {pourcent(r.part)} de l’abonnement · <span className="num">{tokens(r.tokens)}</span> tokens{r.sessions ? `, ${r.sessions} session${r.sessions > 1 ? 's' : ''}` : ''}</> : 'Rien sur 30 jours'}</span>
      <span className="text-xs text-muted">Sa part du forfait de {euros(data.forfait)} par mois, selon ce qu’il consomme (≈ {dollars(r?.cost ?? 0)} au prix de l’API). <Link to="/salaires" className="text-hud">Tous les salaires</Link></span>
    </div>
  );
}
