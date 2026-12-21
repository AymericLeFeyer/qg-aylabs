// Calculs de l'organigramme, partagés par le serveur et l'interface.
import type { Agent, AgentDef, Llm, State, Tool } from './types.ts';

export interface Override { name?: string | null; phrase?: string | null }

/** État d'un agent : ce qui tourne déjà l'emporte, sinon ses branchements décident. */
export function stateOf(a: AgentDef): State {
  if (a.running) return a.running;
  return a.grants.some((g) => g.via === 'a-faire') ? 'a-outiller' : 'a-brancher';
}

/** Applique le nom et la phrase choisis ; un nom vide revient au nom par défaut. */
export function withOverrides(defs: AgentDef[], overrides: Record<string, Override>): Agent[] {
  return defs.map((d) => {
    const o = overrides[d.id] ?? {};
    // un nom choisi qui redit le défaut (« domoticien ») n'en est pas un : le défaut, bien écrit
    const chosen = o.name?.trim();
    const name = chosen && chosen.toLowerCase() !== d.name.toLowerCase() ? chosen : d.name;
    return { ...d, name, defaultName: d.name, phrase: o.phrase?.trim() || '', state: stateOf(d) };
  });
}

/** Agents placés directement sous `id`, chefs d'abord. */
export function reportsTo<T extends AgentDef>(agents: T[], id: string): T[] {
  const rank = { standard: 0, chef: 1, agent: 2 } as const;
  return agents.filter((a) => a.chef === id).sort((x, y) => rank[x.kind] - rank[y.kind]);
}

/** Vérifie la cohérence de l'équipe : identifiants uniques, chefs et outils connus, pas de boucle. */
export function checkTeam(agents: AgentDef[], tools: Tool[], llms: Llm[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const a of agents) {
    if (ids.has(a.id)) errors.push(`agent en double : ${a.id}`);
    ids.add(a.id);
  }
  const toolIds = new Set(tools.map((t) => t.id));
  if (toolIds.size !== tools.length) errors.push('outil en double');
  for (const a of agents) {
    if (!llms.some((l) => l.id === a.llm)) errors.push(`${a.id} : LLM inconnu ${a.llm}`);
    if (a.chef && !ids.has(a.chef)) errors.push(`${a.id} : chef inconnu ${a.chef}`);
    for (const g of a.grants) if (!toolIds.has(g.tool)) errors.push(`${a.id} : outil inconnu ${g.tool}`);
    for (const w of a.with ?? []) if (!ids.has(w)) errors.push(`${a.id} : collègue inconnu ${w}`);
    // remonter la chaîne des chefs : elle doit finir sur l'entrée sans repasser par un agent
    const seen = new Set<string>();
    let cur: AgentDef | undefined = a;
    while (cur?.chef) {
      if (seen.has(cur.id)) { errors.push(`${a.id} : boucle dans les chefs`); break; }
      seen.add(cur.id);
      cur = agents.find((x) => x.id === cur!.chef);
    }
  }
  for (const a of agents) if (a.kind !== 'standard' && !a.team) errors.push(`${a.id} : sans équipe`);
  return errors;
}

/** Agents qui se servent d'un outil. */
export const usersOf = <T extends AgentDef>(agents: T[], tool: string): T[] => agents.filter((a) => a.grants.some((g) => g.tool === tool));

/** Initiales pour l'avatar (« Chef vidéo » → CV, « Philippe » → PH). */
export function initials(name: string): string {
  const words = name.trim().split(/[\s'’-]+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] ?? '?').slice(0, 2).toUpperCase();
}
