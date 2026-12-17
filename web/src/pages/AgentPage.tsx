// Fiche d'un agent : mission, accès, modèle, équipe, mémoire, tâches, coût ; nom et phrase modifiables.
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Pencil, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Panel, Notice, Empty, StatusDot, cx } from 'vibe-design';
import { MODEL_LABEL, STATE_HELP, VIA_LABEL, type Agent, type Team } from '@shared/types';
import { reportsTo } from '@shared/org';
import { HEALTH_LABEL, HEALTH_TONE, healthOf, useRename, useTeam } from '@/lib/queries';
import { Avatar } from '@/components/Avatar';
import { StateChip } from '@/components/StateChip';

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
  const chef = team.agents.find((a) => a.id === agent.chef);
  const reports = reportsTo(team.agents, agent.id);
  const colleagues = team.agents.filter((a) => agent.with?.includes(a.id) || a.with?.includes(agent.id));

  return (
    <div className="flex flex-col gap-5">
      <Link to="/" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"><ArrowLeft size={14} /> L’équipe</Link>

      <header className="flex flex-wrap items-center gap-4">
        <Avatar agent={agent} size={64} />
        <div className="min-w-0 flex-1">
          <div className="label !text-hud/80">{agent.role}</div>
          <h1 className="truncate text-2xl font-semibold text-text md:text-3xl">{agent.name}</h1>
          {agent.phrase && <p className="mt-1 text-sm italic text-muted">« {agent.phrase} »</p>}
        </div>
        <div className="flex items-center gap-2">
          <StateChip state={agent.state} />
          {!editing && <button type="button" className="btn" onClick={() => setEditing(true)}><Pencil size={14} /> Renommer</button>}
        </div>
      </header>

      {editing && <RenameForm agent={agent} onDone={() => setEditing(false)} />}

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
            <Row label="Modèle">{agent.model === 'claude' ? 'Claude (cloud), lancé depuis le Mac' : 'Ollama, en local sur le Mac'}</Row>
            <Row label="Tourne sur">Mac mini</Row>
            <Row label="Internet">{agent.internet ? 'Oui, pour son travail' : 'Non'}</Row>
            <Row label="Coût">{agent.model === 'ollama' ? '0 € (local)' : `Mesuré par travail dès l’étape 2 (${MODEL_LABEL[agent.model]} facturé à l’usage)`}</Row>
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
