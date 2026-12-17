// L'organigramme côté interface : les branches sous le standard, dans l'ordre d'affichage.
import { reportsTo } from '@shared/org';
import type { Agent } from '@shared/types';

export interface Branch { key: string; title: string; chef?: Agent; members: Agent[] }

/** Une branche par chef (lui et son équipe), puis une branche pour les agents rattachés directement au standard. */
export function branches(agents: Agent[]): Branch[] {
  const standard = agents.find((a) => a.kind === 'standard');
  if (!standard) return [];
  const under = reportsTo(agents, standard.id);
  const out: Branch[] = under.filter((a) => a.kind === 'chef').map((chef) => ({
    key: chef.id, title: chef.role.replace(/^Chef d’équipe /, '').replace(/^./, (c) => c.toUpperCase()), chef, members: reportsTo(agents, chef.id),
  }));
  const direct = under.filter((a) => a.kind !== 'chef');
  if (direct.length) out.push({ key: 'direct', title: 'Maison et perso', members: direct });
  return out;
}

/** Tous les agents dans l'ordre de l'organigramme (entrée, standard, puis chaque branche). */
export function inTreeOrder(agents: Agent[]): Agent[] {
  const top = agents.filter((a) => a.kind === 'entree' || a.kind === 'standard');
  return [...top, ...branches(agents).flatMap((b) => (b.chef ? [b.chef, ...b.members] : b.members))];
}
