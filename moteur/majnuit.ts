// Les mises à jour Proxmox de la nuit (demande d'Aymeric, 24/12/2026) : « une routine la nuit qui check les mises à jour
// proxmox, regarde si rien n'est breaking, et les applique directement. Optiplex en dernier, pas de GO attendu. […] Programme
// ça toujours juste après les backups proxmox. »
// - À partir de PROXMOX_MAJ (3 h par défaut, « off » pour couper) et jusqu'à PROXMOX_MAJ_FIN (6 h), toutes les 10 min :
//   (30/12 : plus à 23 h, le redémarrage de l'optiplex avait coupé le film d'Aymeric sur Plex ; sauvegardes à 1 h)
//   on part seulement quand les sauvegardes de la nuit sont finies (un vzdump de la nuit terminé, aucun en cours, aucun job
//   qui démarre dans les 3 h : ). Sans aucune sauvegarde cette nuit : départ dès PROXMOX_MAJ.
// - Chaque nœud : apt-get update puis simulation (apt-get -s full-upgrade) par SSH. Rien n'est « breaking » si la simulation
//   passe, ne retire aucun paquet et ne change pas de version majeure de Proxmox VE.
// - Pas breaking : une intervention du Sysadmin (moteur/intervention.ts) avec le GO déjà donné par cette demande, plan
//   beelink → minix → optiplex en dernier ; le circuit habituel fait le reste (attente des sauvegardes, l'optiplex attend que
//   plus personne ne travaille, compte rendu dans Projets et sur Telegram).
// - Breaking : la même intervention, mais qui attend le GO d'Aymeric, et un mot sur Telegram qui dit pourquoi.
import type { Intervention } from './intervention.ts';
import type { PveBackupJob, PveNodeTask } from './proxmox.ts';

/** L'ordre des nœuds : l'optiplex (LXC 125, toute l'IA) toujours en dernier. */
export const ORDRE = ['beelink', 'minix', 'optiplex'] as const;
/** La demande d'Aymeric, citée comme GO dans l'intervention. */
export const DEMANDE = 'Routine de nuit des mises à jour Proxmox, demandée par Aymeric le 24/12 : « regarde si rien n’est breaking, et les applique directement. Optiplex en dernier, pas de GO attendu. »';
const BEFORE_NEXT_MS = 3 * 3_600_000;

export interface Simulation { node: string; paquets: { name: string; from: string; to: string }[]; retires: string[]; noyau: boolean; breaking: string[] }

const major = (v: string) => Number(/^(\d+)/.exec(v)?.[1] ?? NaN);

/** Lit la sortie d'apt-get -s full-upgrade d'un nœud. `ok` = la commande a réussi. */
export function simulation(node: string, out: string, ok = true): Simulation {
  const paquets = [...out.matchAll(/^Inst (\S+) (?:\[([^\]]+)\] )?\((\S+)/gm)].map((m) => ({ name: m[1]!, from: m[2] ?? '', to: m[3]! }));
  const retires = [...out.matchAll(/^Remv (\S+)/gm)].map((m) => m[1]!);
  const breaking: string[] = [];
  if (!ok || /^E: /m.test(out) || /unmet dependencies|held broken packages/i.test(out)) {
    breaking.push(`la simulation échoue (${(/^E: .*$/m.exec(out)?.[0] ?? 'dépendances cassées').slice(0, 160)})`);
  }
  if (retires.length) breaking.push(`elle retire ${retires.length} paquet${retires.length > 1 ? 's' : ''} (${retires.slice(0, 6).join(', ')})`);
  for (const p of paquets.filter((x) => /^(pve-manager|proxmox-ve)$/.test(x.name) && x.from)) {
    if (major(p.to) > major(p.from)) breaking.push(`${p.name} change de version majeure (${p.from} → ${p.to})`);
  }
  const noyau = paquets.some((p) => /^proxmox-kernel-|^pve-kernel-|^linux-image-/.test(p.name));
  return { node, paquets, retires, noyau, breaking };
}

/** La nuit dont il s'agit (date du soir) : avant midi, c'est encore la nuit d'hier. `day`/`time` à l'heure de Paris. */
export function nuitDe(day: string, time: string): string {
  if (time.slice(0, 5) >= '12:00') return day;
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Les sauvegardes de la nuit sont-elles finies ? `since` = début de la nuit (ms), `now` en ms.
 *  Renvoie null si on peut partir, sinon pourquoi on attend. */
export function apresSauvegardes(jobs: PveBackupJob[], tasks: PveNodeTask[], since: number, now: number, sansSauvegardeApres: number): string | null {
  const vz = tasks.filter((t) => t.type === 'vzdump');
  const enCours = vz.find((t) => !t.endtime && (!t.status || /^running$/i.test(t.status)));
  if (enCours) return `sauvegarde en cours sur ${enCours.node}`;
  const bientot = jobs.find((j) => (j.enabled === undefined || !!Number(j.enabled)) && j['next-run'] && j['next-run'] * 1000 - now < BEFORE_NEXT_MS && j['next-run'] * 1000 > now);
  if (bientot) return `prochaine sauvegarde (${bientot.comment || bientot.id}) à ${new Date(bientot['next-run']! * 1000).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })}`;
  const faite = vz.some((t) => t.starttime * 1000 >= since && t.endtime);
  if (!faite && now < sansSauvegardeApres) return 'aucune sauvegarde de la nuit vue pour l’instant';
  return null;
}

/** L'intervention : un plan par nœud qui a des mises à jour, l'optiplex en dernier. Null s'il n'y a rien à faire. */
export function interventionNuit(sims: Simulation[], ips: Record<string, string>): Intervention | null {
  const todo = ORDRE.map((n) => sims.find((s) => s.node === n)).filter((s): s is Simulation => !!s && s.paquets.length > 0);
  if (!todo.length) return null;
  const ssh = (n: string, cmd: string) => `ssh -o BatchMode=yes root@${ips[n]} '${cmd}'`;
  const plan = todo.flatMap((s) => [
    ssh(s.node, 'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold full-upgrade'),
    ssh(s.node, 'test -f /var/run/reboot-required && echo REBOOT || echo OK'),
    `${ssh(s.node, 'test -f /var/run/reboot-required && systemctl reboot || echo pas de redémarrage')} (seulement si l'étape d'avant dit REBOOT ; attendre qu'il réponde en SSH, qu'il soit dans le cluster et que ses invités aient redémarré avant le nœud suivant)`,
  ]);
  const breaking = todo.flatMap((s) => s.breaking.map((b) => `${s.node} : ${b}`));
  const detail = todo.map((s) => `${s.node} : ${s.paquets.length} paquet${s.paquets.length > 1 ? 's' : ''}${s.noyau ? ' dont le noyau (redémarrage)' : ''} (${s.paquets.slice(0, 8).map((p) => p.name).join(', ')}${s.paquets.length > 8 ? '…' : ''})`).join(' ; ');
  return {
    titre: `Mises à jour Proxmox de la nuit : ${todo.map((s) => s.node).join(', ')}`,
    machines: todo.map((s) => s.node),
    probleme: `Mises à jour disponibles après les sauvegardes de la nuit. ${detail}.${breaking.length ? ` À regarder avant : ${breaking.join(' ; ')}.` : ' Rien de cassant dans la simulation (aucun paquet retiré, pas de changement de version majeure).'}`,
    plan,
    risques: `Un nœud qui redémarre coupe ses invités quelques minutes (le beelink porte Home Assistant, l'optiplex le LXC 125 : toute l'IA, il passe en dernier et attend que plus personne ne travaille). Redémarrage seulement si /var/run/reboot-required existe.`,
    retour: `Les paquets ne se désinstallent pas : en cas de souci après un noyau, redémarrer sur le noyau précédent (menu GRUB / proxmox-boot-tool kernel pin).`,
  };
}

/** Le mot Telegram quand la routine garde les mises à jour pour Aymeric. */
export function messageBreaking(sims: Simulation[], where: string): string {
  const b = sims.flatMap((s) => s.breaking.map((x) => `• ${s.node} : ${x}`));
  return `🌙 Mises à jour Proxmox de la nuit : pas lancées, il y a quelque chose de cassant.\n${b.join('\n')}\n\n${where}`;
}
