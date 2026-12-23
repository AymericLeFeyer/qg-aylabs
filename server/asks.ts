// Le Standardiste : une demande (page « Demander » ou Telegram) part au moteur du Mac, qui la fait lire
// à Claude Haiku avec l'annuaire ; puis Aymeric choisit : réponse directe, session, ou page de l'appli.
// Choisir un autre agent que le sien corrige le Standardiste (exemples des demandes suivantes).
import { noteWatched } from './watched.ts';
import crypto from 'node:crypto';
import { z } from 'zod';
import { route, fields, notFound, bad } from './http.ts';
import { recevoir } from './salaires.ts';
import { addUsage, choices, getAsk, recentAsks, saveAsk, usageSince } from './db.ts';
import { call, status } from './moteur.ts';
import { team } from './routes.ts';
import { ROUTER_MODEL, fresh, goTarget, parseRouting, relaysOf, renvoiVers, routingPrompt, type Relay } from '../shared/routing.ts';
import { TEAMS, type Agent, type Ask, type AskCard, type Chantier, type TeamId, type Turn, type Working } from '../shared/types.ts';

const TEXT = z.string().trim().min(2, 'Écris ta demande').max(4000, 'Demande trop longue (4 000 caractères au plus)');
const HISTORY = z.array(z.object({
  text: z.string().max(4000), answer: z.string().max(8000), agent: z.string().max(60).nullable(), at: z.string().max(40),
})).max(5).optional();
const GO = { agent: z.string().max(60), mode: z.enum(['reply', 'launch']).optional(), history: HISTORY };

/** La conversation du labo et de « Demander » (Telegram garde la sienne), ou celle d'Ayko (`via: 'ayko'`) : les 3 derniers échanges répondus, 12 h au plus. */
export function webHistory(except?: string, via: 'qg' | 'ayko' = 'qg'): Turn[] {
  const turns = recentAsks(12).filter((a) => a.via === via && a.id !== except && a.status === 'answered' && (a.answer || a.answers?.length))
    .slice(0, 5).reverse()
    .map((a) => ({
      text: a.text.slice(0, 4000), agent: a.chosen ?? a.agent, at: a.at,
      answer: (a.answers?.length ? a.answers.map((x) => `${x.agent} : ${x.text}`).join('\n\n') : a.answer ?? '').slice(0, 8000),
    }));
  return fresh(turns);
}

/** Ce que le moteur du Mac voit tourner (processus vivants), avec l'heure de son dernier envoi. */
let reported: { at: number; list: Working[] } = { at: 0, list: [] };
/** Les sessions Claude Code actives dans ~/Git, envoyées par le moteur toutes les 20 s (oubliées après 90 s). */
let chantiersRecus: { at: number; list: Chantier[] } = { at: 0, list: [] };
export function chantiersEnCours(now = Date.now()): { moteur: boolean; list: Chantier[] } {
  const frais = now - chantiersRecus.at < 90_000;
  return { moteur: frais, list: frais ? chantiersRecus.list : [] };
}
export function reportWorking(list: Working[], now = Date.now()): void { reported = { at: now, list }; }

/** Les réponses en train de s'écrire (en mémoire : un redémarrage du serveur les oublie, elles aussi). */
const inflight = new Map<string, Working>();
/**
 * Qui travaille en ce moment, quelle que soit l'origine. Quand le moteur est là (envoi de moins de 45 s), on croit ses
 * processus vivants : un chantier dont la demande a changé d'état garde sa bulle, un travail tué la perd. Sinon, on se
 * fie à l'état des demandes. Les réponses que le QG attend lui-même s'ajoutent, sans doublon.
 */
export function working(now = Date.now()): Working[] {
  const fromAsks = workingFromAsks(now);
  if (now - reported.at > 45_000) return dedupe([...inflight.values(), ...fromAsks]);
  const stepOf = new Map(fromAsks.map((w) => [`${w.agent}:${w.ask}`, w.step]));
  // l'étape de la demande remplace celle du moteur, sauf pour un équipier du Tech lead : la sienne est sa tâche
  const live = reported.list.map((w) => (w.crew ? w : { ...w, step: (w.ask && stepOf.get(`${w.agent}:${w.ask}`)) || w.step }));
  return dedupe([...inflight.values(), ...live]);
}
// un même agent vu deux fois pour le même travail ne compte qu'une ; mais des copies en parallèle dans une appli du Mac
// (2 Animateurs sur le même montage : même texte, étapes « Animateur 1/2 » et « 2/2 ») restent toutes, pour le « ×2 » du labo ;
// l'équipe du Tech lead (`crew`, même demande que lui) aussi : chaque équipier est un travail à part
const same = (o: Working, w: Working) => (o.crew || w.crew
  ? o.agent === w.agent && o.crew === w.crew && o.ask === w.ask && o.text === w.text && o.since === w.since
  : o.agent === w.agent && (o.ask === w.ask || !o.ask || !w.ask) && !(!o.ask && !w.ask && o.text === w.text && o.step !== w.step));
const dedupe = (list: Working[]) => list.filter((w, i) => w.agent && list.findIndex((o) => same(o, w)) === i);

function workingFromAsks(now: number): Working[] {
  const long = recentAsks(30).filter((a) => a.status === 'working' && now - Date.parse(a.at) < 3 * 3600_000).map((a) => {
    const last = a.steps?.at(-1);
    return { agent: a.chosen ?? a.agent ?? '', ask: a.id, text: a.text.slice(0, 160), step: last?.text ?? null, since: a.steps?.[0]?.at ?? a.at, by: last?.agent };
  });
  // l'étape en cours peut être celle d'un autre agent (Déployeur, Cheffe de projet) : il travaille aussi
  const extra = long.filter((w) => w.by && w.by !== w.agent).map((w) => ({ ...w, agent: w.by! }));
  return [...long.map(({ by: _, ...w }) => w), ...extra.map(({ by: _, ...w }) => w)].filter((w) => w.agent);
}

/**
 * Une demande. `domain` : elle vient du sujet Telegram d'un domaine (« Tech », « Vidéo »…) : seule son équipe peut la
 * prendre, et son chef quand personne d'autre ne s'impose.
 */
export async function createAsk(text: string, via: Ask['via'], history: Turn[] = [], domain?: TeamId): Promise<Ask> {
  if ((via === 'qg' || via === 'ayko') && !history.length) history = webHistory(undefined, via);
  const everyone = team().agents;
  const crew = domain ? everyone.filter((a) => a.team === domain && a.kind !== 'standard') : [];
  const agents = crew.length ? [...everyone.filter((a) => a.kind === 'standard'), ...crew] : everyone;
  const lead = crew.find((a) => a.kind === 'chef') ?? crew[0];
  const ask: Ask = { id: crypto.randomUUID(), text, at: new Date().toISOString(), agent: null, why: '', others: [], also: [], chosen: null, status: 'routed', via };
  // « GO… » juste après un agent qui attendait le GO d'Aymeric : c'est pour lui, sans Haiku (la suite du message
  // ne détourne pas l'aiguillage : « GO, je mettrai ha-MCP en écriture » reste au Sysadmin)
  const waiting = goTarget(text, history, everyone);
  if (waiting) {
    const a = everyone.find((x) => x.id === waiting)!;
    Object.assign(ask, { agent: a.id, why: `${a.name} attendait ton GO.` });
    saveAsk(ask);
    return ask;
  }
  try {
    const { system, prompt } = routingPrompt(agents, choices(), ask.text, history.slice(-3));
    inflight.set(`${ask.id}:standard`, { agent: 'standard', ask: ask.id, text: ask.text.slice(0, 160), step: 'aiguille la demande', since: ask.at });
    const out = await call<{ text: string; cost?: number | null }>('think', { model: ROUTER_MODEL, system, prompt })
      .finally(() => inflight.delete(`${ask.id}:standard`));
    addUsage('standard', out.cost, ask.id);
    Object.assign(ask, parseRouting(out.text, agents.filter((a) => a.kind !== 'standard').map((a) => a.id)));
    if (lead && !ask.agent) Object.assign(ask, { agent: lead.id, why: `${lead.name} s’en occupe.` });
  } catch (e) {
    ask.status = 'error';
    ask.error = (e as Error).message;
  }
  saveAsk(ask);
  return ask;
}

/** Les agents proposés pour une demande, avec ce qu'on peut faire de chacun (pour les boutons de Telegram). */
export function cards(ask: Ask): AskCard[] {
  const agents = team().agents;
  return [ask.agent, ...ask.others].flatMap((id) => {
    const a = agents.find((x) => x.id === id);
    // le Développeur « répond » en se mettant au travail tout seul : même bouton, même automatisme
    return a ? [{ id: a.id, name: a.name, role: a.role, reply: !!a.reply || !!a.work, launch: !!a.launch, open: a.open ?? null }] : [];
  });
}

/** `noCode` : jamais de chantier de code (demande venue d'Ayko) ; un relais vers le Tech lead reste une proposition. */
export interface GoOptions { noCode?: boolean }

/**
 * Lance l'agent choisi. `reply` : il répond directement (lecture seule) ; `launch` : session Claude Code sur le Mac,
 * reprenable depuis le téléphone (Remote Control) ; sinon, pour un agent d'appli, la page de son appli.
 */
export async function goAsk(id: string, agentId: string, mode?: 'reply' | 'launch', history: Turn[] = [], opts: GoOptions = {}): Promise<{ ask: Ask; url: string | null }> {
  try { return await runGo(id, agentId, mode, history, opts); } catch (e) {
    // l'échec reste dans la demande (« je n'ai pas compris de quelle appli… ») : l'Améliorateur et le journal le voient
    const ask = getAsk(id);
    if (ask && ask.status !== 'answered' && ask.status !== 'working') { Object.assign(ask, { status: 'error', error: (e as Error).message.slice(0, 500), chosen: ask.chosen ?? agentId }); saveAsk(ask); }
    throw e;
  }
}
async function runGo(id: string, agentId: string, mode?: 'reply' | 'launch', history: Turn[] = [], opts: GoOptions = {}): Promise<{ ask: Ask; url: string | null }> {
  const ask = getAsk(id);
  if (!ask) throw notFound();
  const agent = team().agents.find((a) => a.id === agentId && a.kind !== 'standard');
  if (!agent) throw bad('Agent inconnu');
  if ((ask.via === 'qg' || ask.via === 'ayko') && !history.length) history = webHistory(ask.id, ask.via);
  const m = mode ?? (agent.work ? 'reply' : agent.launch ? 'launch' : agent.reply ? 'reply' : undefined);
  if (m === 'reply' && agent.work && opts.noCode) throw bad(`${agent.name} ne lance pas de chantier de code depuis cette demande`);
  if (m === 'reply' && agent.work) {
    // travail autonome : le moteur choisit le dépôt, lance Claude Code seul, puis le Déployeur met en ligne.
    // Il répond dès que le travail démarre ; les étapes et le compte rendu arrivent ensuite (POST …/step).
    const out = await call<{ repo: string; why: string }>('develop', { ask: ask.id, agent: agent.id, name: agent.name, role: agent.role, text: ask.text, history }, 120_000);
    const steps = [{ at: new Date().toISOString(), agent: agent.id, text: `s’y met dans ${out.repo}` }];
    Object.assign(ask, {
      chosen: agent.id, status: 'working', error: null, steps,
      answer: `Je m’y mets dans ${out.repo}${out.why ? ` (${out.why.replace(/\.$/, '')})` : ''}. Le Déployeur mettra en ligne juste après ; je te fais signe ici et sur Telegram.`,
    });
  } else if (m === 'reply') {
    if (!agent.reply) throw bad(`${agent.name} ne sait pas encore répondre directement`);
    // une demande qui concerne plusieurs agents : chacun répond à sa partie, en même temps
    const crew = [agent, ...(agentId === ask.agent ? (ask.also ?? []) : []).flatMap((x) => team().agents.filter((a) => a.id === x && a.reply))];
    const answers = await Promise.all(crew.map(async (a) => {
      const note = crew.length > 1 ? `\n\n(Cette demande va aussi à ${crew.filter((o) => o !== a).map((o) => o.name).join(' et ')} : réponds seulement à ta partie, sans parler du reste ni dire qui s’en occupe.)` : '';
      const key = `${ask.id}:${a.id}`;
      inflight.set(key, { agent: a.id, ask: ask.id, text: ask.text.slice(0, 160), step: 'répond', since: new Date().toISOString() });
      try {
        const out = await call<{ text: string; cost?: number | null; relay?: Relay | null }>('reply', { agent: a.id, name: a.name, role: a.role, text: ask.text + note, history }, replyWait(a));
        addUsage(a.id, out.cost, ask.id);
        return { agent: a.id, text: out.text, relay: a === agent ? out.relay : undefined };
      } catch (e) {
        if (a === agent) throw e;
        return { agent: a.id, text: `(${a.name} n’a pas pu répondre : ${(e as Error).message})` };
      } finally { inflight.delete(key); }
    }));
    const answer = answers.length > 1 ? answers.map((x) => `${crew.find((a) => a.id === x.agent)!.name} :\n${x.text}`).join('\n\n') : answers[0]!.text;
    Object.assign(ask, { chosen: agent.id, status: 'answered', error: null, answer, answers: answers.length > 1 ? answers.map(({ agent: x, text }) => ({ agent: x, text })) : null });
    // l'agent passe la main à un ou deux collègues (la Cheffe de projet au Tech lead ; ou l'infra au Sysadmin et Home
    // Assistant au Domoticien) : le QG les lance sur la même demande
    const relays = relayTargets(agent, answers.find((x) => x.agent === agent.id)?.relay);
    if (relays.length) await followRelays(ask, agent, answers.map(({ agent: x, text }) => ({ agent: x, text })), relays, history, opts);
  } else if (m === 'launch') {
    if (!agent.launch) throw bad(`${agent.name} n’a pas de session`);
    await call('launch', { agent: agent.id, name: agent.name, role: agent.role, text: ask.text, history }, 30_000);
    // une session ouverte pendant un chantier ne fait pas oublier le chantier
    Object.assign(ask, { chosen: agent.id, status: ask.status === 'working' ? 'working' : 'launched', error: null });
  } else if (agent.open) {
    Object.assign(ask, { chosen: agent.id, status: 'opened', error: null });
  } else {
    throw bad(`${agent.name} ne se lance pas à la demande : ${agent.today ?? 'il tourne tout seul'}`);
  }
  saveAsk(ask);
  return { ask, url: agent.open?.url ?? null };
}

/** Le temps laissé à un agent pour répondre : plus long avec des outils, et bien plus pour l'IA locale. */
const replyWait = (a: Agent) => (a.reply!.actions === 'homelab' || a.reply!.actions === 'script' || a.id === 'ameliorateur' || a.llm === 'local' || !!a.reply!.mcp ? (a.llm === 'local' ? 900_000 : 480_000) : 170_000);

/** Les relais à suivre : collègues permis par l'annuaire, différents, 2 au plus, dont un seul qui code (`work`). */
function relayTargets(agent: Agent, relay: Relay | null | undefined): { to: Agent; demande: string }[] {
  const out: { to: Agent; demande: string }[] = [];
  for (const r of relaysOf(relay)) {
    const to = team().agents.find((a) => a.id === r.agent && (a.work || a.reply) && agent.reply?.relay?.includes(a.id));
    if (!to || out.length >= 2 || out.some((o) => o.to.id === to.id || (o.to.work && to.work))) continue;
    out.push({ to, demande: r.demande });
  }
  return out;
}

/** Un collègue relayé répond sur la même demande (bulle dans le labo pendant qu'il écrit). */
async function relayReply(ask: Ask, to: Agent, text: string, history: Turn[]): Promise<{ text: string; ok: boolean }> {
  const key = `${ask.id}:${to.id}`;
  inflight.set(key, { agent: to.id, ask: ask.id, text: ask.text.slice(0, 160), step: 'répond', since: new Date().toISOString() });
  try {
    const out = await call<{ text: string; cost?: number | null }>('reply', { agent: to.id, name: to.name, role: to.role, text, history }, replyWait(to));
    addUsage(to.id, out.cost, ask.id);
    return { text: out.text, ok: true };
  } catch (e) {
    return { text: `(${to.name} n’a pas pu répondre : ${(e as Error).message})`, ok: false };
  } finally { inflight.delete(key); }
}

/**
 * Suit les relais d'un agent. Les collègues qui répondent sans coder (le Sysadmin, le Domoticien) répondent en parallèle,
 * chacun sous la réponse de l'agent ; si l'un d'eux renvoie la balle à un autre agent qui sait répondre et n'a pas encore
 * répondu (« hors de ma portée, c'est pour le Domoticien »), le QG le relaie une fois vers celui-là. Puis le collègue qui
 * code (le Tech lead), s'il y en a un, se met au travail.
 */
async function followRelays(ask: Ask, agent: Agent, answers: { agent: string; text: string }[], relays: { to: Agent; demande: string }[], history: Turn[], opts: GoOptions = {}): Promise<void> {
  const origin = `\n\nLa demande d’origine d’Aymeric : « ${ask.text.slice(0, 1500)} »`;
  const steps = [...(ask.steps ?? [])];
  const all = [...answers];
  let answer = ask.answer ?? '';
  const add = (to: Agent, text: string) => { all.push({ agent: to.id, text }); answer = `${answer}\n\n${to.name} :\n${text}`; };
  const passe = (from: Agent, to: Agent) => steps.push({ at: new Date().toISOString(), agent: from.id, text: `passe la main au ${to.name}` });

  const answering = relays.filter((r) => !r.to.work);
  answering.forEach((r) => passe(agent, r.to));
  const said = await Promise.all(answering.map(async (r) => ({ ...r, ...(await relayReply(ask, r.to, r.demande + origin, history)) })));
  for (const r of said) { add(r.to, r.text); if (r.ok) steps.push({ at: new Date().toISOString(), agent: r.to.id, text: 'a répondu' }); }

  // un renvoi (une fois, vers un agent qui n'a pas encore répondu à cette demande)
  const done = new Set([agent.id, ...all.map((x) => x.agent)]);
  const bounces = said.flatMap((r) => {
    if (!r.ok) return [];
    const id = renvoiVers(r.text, team().agents.filter((a) => a.kind !== 'standard' && a.reply && !a.work && !done.has(a.id)));
    const next = id ? team().agents.find((a) => a.id === id) : undefined;
    if (!next) return [];
    done.add(next.id);
    passe(r.to, next);
    return [{ from: r, to: next }];
  });
  const bounced = await Promise.all(bounces.map(async (b) => ({ ...b, ...(await relayReply(ask, b.to,
    `${b.from.to.name} te passe cette partie, qui n’est pas de son ressort. Ce qu’on lui avait demandé : « ${b.from.demande.slice(0, 1500)} ». Sa réponse : « ${b.from.text.slice(0, 1500)} »${origin}`, history)) })));
  for (const b of bounced) { add(b.to, b.text); if (b.ok) steps.push({ at: new Date().toISOString(), agent: b.to.id, text: 'a répondu' }); }

  const firstReply = said[0]?.to;
  Object.assign(ask, { steps, answer, ...(said.length ? { answers: all, chosen: firstReply!.id } : {}) });

  const coder = relays.find((r) => r.to.work);
  if (!coder) return;
  const { to, demande } = coder;
  if (opts.noCode) {
    Object.assign(ask, { answer: `${answer}\n\n(${to.name} pourrait s’en charger, mais je ne lance pas de chantier de code depuis Ayko : relance-le depuis le QG si tu veux.)` });
    return;
  }
  passe(agent, to);
  try {
    const out = await call<{ repo: string; why: string }>('develop', { ask: ask.id, agent: to.id, name: to.name, role: to.role, text: demande + origin, history }, 120_000);
    steps.push({ at: new Date().toISOString(), agent: to.id, text: `s’y met dans ${out.repo}` });
    Object.assign(ask, { chosen: to.id, status: 'working', steps, answer: `${answer}\n\n${to.name} : je m’y mets dans ${out.repo}. Le Déployeur mettra en ligne juste après ; je te fais signe ici et sur Telegram.` });
  } catch (e) {
    steps.pop();
    Object.assign(ask, { steps, answer: `${answer}\n\n(${to.name} n’a pas pu démarrer : ${(e as Error).message})` });
  }
}

/**
 * Les agents de « also » qui savent répondre répondent à leur partie, même quand l'agent principal n'a qu'une session
 * ou une appli (le Monteur, une remarque pour l'Améliorateur) : sinon leur partie est perdue. La demande garde son statut
 * (session ou page proposée) ; leurs réponses vont dans `answers` / `answer`.
 */
export async function answerAlso(id: string, history: Turn[] = []): Promise<Ask> {
  const ask = getAsk(id);
  if (!ask) throw notFound();
  const main = team().agents.find((a) => a.id === ask.agent);
  const crew = (ask.also ?? []).flatMap((x) => team().agents.filter((a) => a.id === x && a.reply && !a.work));
  if (!crew.length || ask.answers?.length) return ask;
  if ((ask.via === 'qg' || ask.via === 'ayko') && !history.length) history = webHistory(ask.id, ask.via);
  const answers = await Promise.all(crew.map(async (a) => {
    const others = [main, ...crew.filter((o) => o !== a)].filter((o): o is NonNullable<typeof o> => !!o).map((o) => o.name);
    const note = `\n\n(Cette demande va aussi à ${others.join(' et ')} : réponds seulement à ta partie, sans parler du reste ni dire qui s’en occupe.)`;
    const key = `${ask.id}:${a.id}`;
    inflight.set(key, { agent: a.id, ask: ask.id, text: ask.text.slice(0, 160), step: 'répond', since: new Date().toISOString() });
    try {
      const out = await call<{ text: string; cost?: number | null }>('reply', { agent: a.id, name: a.name, role: a.role, text: ask.text + note, history }, a.id === 'ameliorateur' || a.reply!.actions === 'homelab' || a.reply!.actions === 'script' || a.llm === 'local' || !!a.reply!.mcp ? (a.llm === 'local' ? 900_000 : 480_000) : 170_000);
      addUsage(a.id, out.cost, ask.id);
      return { agent: a.id, text: out.text };
    } catch (e) {
      return { agent: a.id, text: `(${a.name} n’a pas pu répondre : ${(e as Error).message})` };
    } finally { inflight.delete(key); }
  }));
  const fresh = getAsk(id) ?? ask;
  Object.assign(fresh, {
    answers,
    answer: answers.map((x) => `${crew.find((a) => a.id === x.agent)!.name} :\n${x.text}`).join('\n\n'),
  });
  saveAsk(fresh);
  return fresh;
}

/** Une étape d'un travail autonome, envoyée par le moteur ; `done` = le compte rendu final. */
export function stepAsk(id: string, step: { agent: string; text: string; done?: boolean; cut?: boolean; answer?: string; cost?: number }): Ask {
  const ask = getAsk(id);
  if (!ask) throw notFound();
  if (step.done) addUsage(ask.chosen ?? 'developpeur', step.cost, ask.id);
  ask.steps = [...(ask.steps ?? []), { at: new Date().toISOString(), agent: step.agent, text: step.text }].slice(-30);
  // coupé : le moteur a redémarré pendant le travail (il le dit à son retour)
  if (step.done) Object.assign(ask, { status: step.cut ? 'cut' : 'answered', answer: step.answer ?? ask.answer });
  else if (ask.status !== 'answered') ask.status = 'working';
  saveAsk(ask);
  return ask;
}

/** Parler directement à un agent (depuis sa fiche) : pas d'aiguillage, la demande est pour lui. */
export async function talk(agentId: string, text: string, mode: 'reply' | 'launch'): Promise<{ ask: Ask; url: string | null }> {
  const agent = team().agents.find((a) => a.id === agentId && a.kind !== 'standard');
  if (!agent) throw notFound();
  const ask: Ask = { id: crypto.randomUUID(), text, at: new Date().toISOString(), agent: agent.id, why: 'Demandé directement depuis sa fiche.', others: [], also: [], chosen: null, status: 'routed', via: 'qg' };
  saveAsk(ask);
  return goAsk(ask.id, agent.id, mode);
}

/** Un message pour Aymeric (Telegram, par le moteur du Mac). */
export const notify = (text: string) => call<{ sent: boolean }>('notify', { text: text.slice(0, 3500) }, 20_000);

route('GET', '/api/moteur', () => status());
route('GET', '/api/asks', () => recentAsks());
route('GET', '/api/working', () => working());
route('GET', '/api/chantiers', () => chantiersEnCours());

/** Ce qu'a consommé chaque agent : ce mois-ci et le mois dernier (estimation en dollars, équivalent API). */
route('GET', '/api/usage', () => {
  const now = new Date();
  const month = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const cur = month(now), prev = month(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  return { month: cur, current: usageSince(`${cur}-01`), previous: usageSince(`${prev}-01`, `${cur}-01`) };
});
route('GET', '/api/asks/:id', ({ params }) => getAsk(params.id) ?? (() => { throw notFound(); })());

/** La dictée → texte, par Whisper sur le Mac (via le moteur). L'audio ne quitte pas la maison. */
route('POST', '/api/transcribe', async ({ body }) => {
  const { audio, mime } = fields({
    audio: z.string().min(1, 'Enregistrement vide').max(14e6, 'Enregistrement trop long'),
    mime: z.string().max(80).regex(/^audio\/[\w.+-]+(;\s*codecs=[\w.,-]+)?$/, 'Format audio inconnu'),
  }, body);
  return call<{ text: string }>('transcribe', { audio, mime }, 120_000);
});

// le labo et « Demander » envoient leurs derniers échanges, comme Telegram : « crée une tâche pour ça » a un sens
route('POST', '/api/asks', async ({ body }) => {
  const { text, history } = fields({ text: TEXT, history: HISTORY }, body);
  return createAsk(text!, 'qg', history ?? []);
});

route('POST', '/api/agents/:id/talk', async ({ params, body }) => {
  const { text, mode } = fields({ text: TEXT, mode: z.enum(['reply', 'launch']) }, body);
  return talk(params.id, text!, mode!);
});

route('POST', '/api/asks/:id/also', async ({ params, body }) => answerAlso(params.id, fields({ history: HISTORY }, body).history ?? []));

route('POST', '/api/asks/:id/go', async ({ params, body }) => {
  const { agent, mode, history } = fields(GO, body);
  return goAsk(params.id, agent!, mode, history ?? []);
});

/** Envoie un message sur ton Telegram (pour les routines et les alertes à venir). */
route('POST', '/api/notify', async ({ body }) => notify(fields({ text: z.string().trim().min(1).max(3500) }, body).text!));

// ── les mêmes, pour le moteur (Telegram) : derrière sa clé, sous /api/moteur/ ──
export async function moteurRoute(method: string, pathname: string, body: Record<string, unknown>): Promise<unknown | undefined> {
  if (method === 'POST' && pathname === '/api/moteur/asks') {
    const { text, history, domain } = fields({ text: TEXT, history: HISTORY, domain: z.enum(TEAMS as [TeamId, ...TeamId[]]).optional() }, body);
    const ask = await createAsk(text!, 'telegram', history ?? [], domain);
    const list = cards(ask);
    // l'agent ne répond pas directement : Telegram propose sa session ou sa page ; tant qu'elle n'est pas lancée,
    // la demande est « proposée, pas lancée » (et non « routed » pour toujours), comptée sans réponse
    if (ask.status === 'routed' && list[0] && !list[0].reply && (list[0].launch || list[0].open)) { ask.status = 'proposed'; saveAsk(ask); }
    return { ask, cards: list };
  }
  if (method === 'POST' && pathname === '/api/moteur/working') {
    const W = z.object({ agent: z.string().max(60), ask: z.string().max(64), text: z.string().max(300), step: z.string().max(300).nullable(), since: z.string().max(40), crew: z.string().max(40).optional() });
    const { list } = fields({ list: z.array(W).max(50) }, body);
    reportWorking(list ?? []);
    return { ok: true };
  }
  if (method === 'POST' && pathname === '/api/moteur/salaires') return recevoir(body);
  if (method === 'POST' && pathname === '/api/moteur/watched/note') return noteWatched(body);
  if (method === 'POST' && pathname === '/api/moteur/chantiers') {
    const C = z.object({ dossier: z.string().max(300), depot: z.string().max(120), session: z.string().max(64), depuis: z.number().min(0).max(86400), quoi: z.string().max(200) });
    const { list } = fields({ list: z.array(C).max(30) }, body);
    chantiersRecus = { at: Date.now(), list: list ?? [] };
    return { ok: true };
  }
  const st = /^\/api\/moteur\/asks\/([\w-]{1,64})\/step$/.exec(pathname);
  if (method === 'POST' && st) {
    const s = fields({ agent: z.string().max(60), text: z.string().trim().min(1).max(300), done: z.boolean().optional(), cut: z.boolean().optional(), answer: z.string().max(8000).optional(), cost: z.number().min(0).max(1000).optional() }, body);
    return stepAsk(st[1]!, { agent: s.agent!, text: s.text!, done: s.done, cut: s.cut, answer: s.answer, cost: s.cost });
  }
  const al = /^\/api\/moteur\/asks\/([\w-]{1,64})\/also$/.exec(pathname);
  if (method === 'POST' && al) return { ask: await answerAlso(al[1]!, fields({ history: HISTORY }, body).history ?? []) };
  const m = /^\/api\/moteur\/asks\/([\w-]{1,64})\/go$/.exec(pathname);
  if (method === 'POST' && m) {
    const { agent, mode, history } = fields(GO, body);
    return goAsk(m[1]!, agent!, mode, history ?? []);
  }
  return undefined;
}
