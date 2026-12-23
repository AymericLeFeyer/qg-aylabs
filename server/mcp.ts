// Le serveur MCP du QG, pour Ayko (l'assistant vocal) : il passe à l'équipe ce qui n'est pas la maison.
// MCP « Streamable HTTP » réduit au plus simple : un POST JSON-RPC → une réponse JSON (pas de flux SSE, pas de session).
// Derrière la clé des applis de la maison (AGENT_TOKEN), sur POST /api/agent/mcp.
import { z } from 'zod';
import { saveAsk } from './db.ts';
import { createAsk, goAsk, notify, working } from './asks.ts';
import { team } from './routes.ts';
import { LLMS } from '../shared/team.ts';
import { TEAMS, TEAM_LABEL, exists, type Agent, type Ask, type Working } from '../shared/types.ts';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
/** Le temps qu'Ayko attend une réponse avant de dire « il te répond sur Telegram ». */
const WAIT_MS = Number(process.env.MCP_WAIT_MS) || 25_000;

const TOOLS = [
  {
    name: 'demander_a_l_equipe',
    title: 'Demander à l’équipe du QG',
    description: 'Passe une demande à l’équipe d’agents du QG AyLabs (le Standardiste choisit le bon agent). À utiliser pour tout ce qui n’est pas la maison : vidéos et scripts, planning et agenda, tâches et projets, mails, compta, homelab et serveurs, films, voyages, cuisine… Réponse de l’agent en quelques secondes, sinon il répond sur Telegram.',
    inputSchema: {
      type: 'object',
      properties: { demande: { type: 'string', description: 'La demande d’Aymeric, telle qu’il l’a dite.' } },
      required: ['demande'],
      additionalProperties: false,
    },
    annotations: { title: 'Demander à l’équipe du QG', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'qui_fait_quoi',
    title: 'Qui fait quoi au QG',
    description: 'L’organigramme du QG AyLabs (chaque agent, son rôle, IA locale ou Claude) et qui travaille en ce moment. À utiliser quand on demande qui s’occupe de quoi ou ce que fait l’équipe.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'Qui fait quoi au QG', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

const llmLabel = (id: string) => {
  const l = LLMS.find((x) => x.id === id);
  return !l ? '' : l.where === 'local' ? 'en local' : l.vendor === 'Anthropic' ? 'Claude' : l.vendor;
};
const who = (a: Pick<Agent, 'name' | 'role'>) => `${a.name} (${a.role.charAt(0).toLowerCase()}${a.role.slice(1)})`;

/** L'organigramme et le travail en cours, en texte court qu'Ayko peut lire à voix haute. */
export function orgText(agents: Agent[], busy: Working[]): string {
  const real = agents.filter((a) => exists(a.state));
  const line = (a: Agent) => `${a.name}, ${a.role.charAt(0).toLowerCase()}${a.role.slice(1)}${llmLabel(a.llm) ? ` (${llmLabel(a.llm)})` : ''}`;
  const out = ['L’équipe du QG AyLabs, par domaine :'];
  const std = real.filter((a) => a.kind === 'standard');
  if (std.length) out.push(`Accueil : ${std.map(line).join(' ; ')}.`);
  for (const t of TEAMS) {
    const crew = real.filter((a) => a.team === t && a.kind !== 'standard').sort((x, y) => Number(y.kind === 'chef') - Number(x.kind === 'chef'));
    if (crew.length) out.push(`${TEAM_LABEL[t]} : ${crew.map(line).join(' ; ')}.`);
  }
  const name = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const seen = new Set<string>();
  const now = busy.filter((w) => !seen.has(w.agent) && seen.add(w.agent)).slice(0, 6)
    .map((w) => `${name(w.agent)}${w.step ? ` ${w.step}` : ''} (« ${w.text.slice(0, 80)} »)`);
  out.push(now.length ? `En ce moment : ${now.join(' ; ')}.` : 'En ce moment, personne ne travaille.');
  return out.join('\n');
}

/** La réponse d'un agent telle qu'Ayko la dit : « Nom : réponse ». */
export const answerText = (agent: Pick<Agent, 'name'>, ask: Pick<Ask, 'answer'>) => `${agent.name} : ${(ask.answer ?? '').trim() || 'c’est fait.'}`;

const clip = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Une demande d'Ayko : le Standardiste aiguille ; un agent qui répond a ~25 s, sinon sa réponse part sur Telegram.
 * Session, page d'appli ou chantier de code : rien n'est lancé depuis la maison, c'est proposé dans le QG et signalé sur Telegram.
 */
export async function demander(text: string): Promise<{ text: string; isError?: boolean }> {
  const ask = await createAsk(text, 'ayko');
  if (ask.status === 'error') return { text: `Je n’ai pas pu transmettre au QG : ${ask.error ?? 'erreur inconnue'}`, isError: true };
  const agent = team().agents.find((a) => a.id === ask.agent);
  if (!agent) return { text: ask.why || 'Je ne vois personne dans l’équipe pour ça.' };
  const tell = (msg: string) => { notify(msg).catch((e) => console.error('ayko → telegram :', (e as Error).message)); };

  if (agent.work || !agent.reply) {
    // un chantier de code, une session sur le Mac ou une page d'appli : proposé, pas lancé
    ask.status = 'proposed';
    saveAsk(ask);
    const how = agent.work ? 'un chantier de code' : agent.launch ? 'une session sur le Mac' : agent.open ? `sa page (${agent.open.label})` : 'son travail';
    tell(`Ayko propose pour ${agent.name} : « ${clip(text, 300)} ». Ça demande ${how}, à lancer depuis « Demander » du QG.`);
    return { text: `C’est pour ${who(agent)}, mais ça demande ${how} : je ne le lance pas d’ici. Je te l’ai mis sur Telegram, tu le lances depuis le QG.` };
  }

  const run = goAsk(ask.id, agent.id, 'reply', [], { noCode: true });
  const late = Symbol('late');
  let timer: NodeJS.Timeout | undefined;
  const first = await Promise.race([run, new Promise<typeof late>((r) => { timer = setTimeout(() => r(late), WAIT_MS); })])
    .catch((e: Error) => e).finally(() => clearTimeout(timer));
  if (first instanceof Error) return { text: `${agent.name} n’a pas pu répondre : ${first.message}`, isError: true };
  if (first !== late) return { text: answerText(agent, first.ask) };
  // trop long pour la voix : la réponse finale part sur Telegram
  run.then(({ ask: done }) => tell(`${answerText(agent, done)}\n\n(demande d’Ayko : « ${clip(text)} »)`))
    .catch((e: Error) => tell(`${agent.name} n’a pas pu répondre à la demande d’Ayko « ${clip(text)} » : ${e.message}`));
  return { text: `C’est transmis à ${who(agent)}, il te répond sur Telegram.` };
}

type Rpc = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
const ok = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result });
const fail = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const content = (r: { text: string; isError?: boolean }) => ({ content: [{ type: 'text', text: r.text }], isError: !!r.isError });

/** Un message JSON-RPC → sa réponse (null pour une notification, qui n'en attend pas). */
export async function mcpMessage(msg: Rpc): Promise<object | null> {
  const { id, method } = msg;
  const params = (msg.params && typeof msg.params === 'object' ? msg.params : {}) as Record<string, unknown>;
  if (msg.jsonrpc !== '2.0' || typeof method !== 'string') return fail(id, -32600, 'Requête JSON-RPC invalide');
  if (id === undefined || id === null) return null; // notification (notifications/initialized…)
  switch (method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      return ok(id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'qg-aylabs', title: 'QG AyLabs', version: '1.0.0' },
        instructions: 'L’équipe d’agents d’Aymeric. Pour tout ce qui n’est pas la maison (vidéos, planning, tâches, mails, compta, homelab…), passe la demande avec demander_a_l_equipe.',
      });
    }
    case 'ping': return ok(id, {});
    case 'tools/list': return ok(id, { tools: TOOLS });
    case 'tools/call': {
      const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>;
      if (params.name === 'qui_fait_quoi') return ok(id, content({ text: orgText(team().agents, working()) }));
      if (params.name === 'demander_a_l_equipe') {
        const r = z.string().trim().min(2).max(4000).safeParse(args.demande);
        if (!r.success) return ok(id, content({ text: 'Il me faut la demande (2 à 4 000 caractères).', isError: true }));
        try { return ok(id, content(await demander(r.data))); } catch (e) { return ok(id, content({ text: `Le QG n’a pas pu prendre la demande : ${(e as Error).message}`, isError: true })); }
      }
      return fail(id, -32602, `Outil inconnu : ${String(params.name)}`);
    }
    default: return fail(id, -32601, `Méthode inconnue : ${method}`);
  }
}
