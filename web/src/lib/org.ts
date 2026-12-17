// L'organigramme côté interface : les équipes sous Aymeric, dans l'ordre d'affichage.
import { TEAM_LABEL, type Agent, type TeamId } from '@shared/types';

export interface Branch { key: string; title: string; chef?: Agent; members: Agent[] }

const ORDER: TeamId[] = ['video', 'business', 'infra', 'maison', 'perso'];

/** Une colonne par équipe qui a au moins un agent : son chef s'il y en a un, puis ses membres. */
export function branches(agents: Agent[]): Branch[] {
  return ORDER.map((team) => {
    const all = agents.filter((a) => a.team === team && a.kind !== 'standard');
    const chef = all.find((a) => a.kind === 'chef');
    return { key: team, title: TEAM_LABEL[team], chef, members: all.filter((a) => a !== chef) };
  }).filter((b) => b.chef || b.members.length);
}

/** Tous les agents dans l'ordre de l'organigramme (standard s'il existe, puis chaque équipe). */
export function inTreeOrder(agents: Agent[]): Agent[] {
  const top = agents.filter((a) => a.kind === 'standard');
  const placed = branches(agents).flatMap((b) => (b.chef ? [b.chef, ...b.members] : b.members));
  const rest = agents.filter((a) => !top.includes(a) && !placed.includes(a));
  return [...top, ...placed, ...rest];
}
