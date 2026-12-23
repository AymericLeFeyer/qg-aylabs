// Le relais entre agents : un agent qui répond peut passer la main à un collègue (la Cheffe de projet au
// Développeur pour « dépile les tâches du QG »), ou à deux collègues pour deux parties différentes (l'infra au
// Sysadmin, Home Assistant au Domoticien). Il termine sa réponse par un bloc ```relais``` ; le QG lance alors
// chaque collègue sur la même demande, avec la consigne écrite par l'agent. Seuls les relais permis par
// l'annuaire (`reply.relay`) sont suivis.

import type { Relay } from '../shared/routing.ts';
export type { Relay } from '../shared/routing.ts';
export { relaysOf } from '../shared/routing.ts';

export const MAX_RELAYS = 2;

export function relayRules(targets: { id: string; name: string; role: string }[]): string {
  return `## Passer la main à un collègue
Si la demande est en fait le travail d'un collègue ci-dessous (par exemple FAIRE des tâches, modifier une appli), ne
te contente pas de le dire : passe-lui la main. Termine ta réponse par :
\`\`\`relais
{"agent": "<id du collègue>", "demande": "<ce qu'il doit faire, complet et précis : projet, story, tâches, ce qu'Aymeric veut>"}
\`\`\`
Si la demande a deux parties pour deux collègues différents (l'infra pour l'un, Home Assistant pour l'autre), passe la
main aux deux, chacun pour SA partie, avec une liste dans le même bloc (${MAX_RELAYS} collègues au plus, jamais deux fois le même) :
\`\`\`relais
[{"agent": "<id du premier>", "demande": "<sa partie seulement>"}, {"agent": "<id du second>", "demande": "<sa partie seulement>"}]
\`\`\`
Collègues possibles : ${targets.map((t) => `${t.id} (${t.name}, ${t.role})`).join(', ')}.
Dans ta réponse, dis en une phrase à qui tu passes la main et pourquoi ; le QG le lance juste après. Pas de relais si
tu peux faire la demande toi-même, ni pour une simple question.`;
}

/**
 * Sépare la réponse de ses blocs de relais. Un bloc porte un objet ou une liste ; plusieurs blocs s'ajoutent. Un collègue
 * non permis, déjà nommé, ou une demande vide est ignoré ; 2 relais au plus (MAX_RELAYS). `relay` = le premier, qui porte les
 * suivants dans `also` (le moteur n'envoie que lui au QG) ; `relays` = la liste à plat.
 */
export function parseRelay(raw: string, allowed: string[]): { text: string; relay: Relay | null; relays: Relay[] } {
  const text = raw.replace(/```relais\s*[\s\S]*?```/gi, '').trim();
  const relays: Relay[] = [];
  for (const m of raw.matchAll(/```relais\s*([\s\S]*?)```/gi)) {
    let v: unknown;
    try { v = JSON.parse(m[1]!); } catch { continue; }
    for (const x of Array.isArray(v) ? v : [v]) {
      const o = (x && typeof x === 'object' ? x : {}) as { agent?: unknown; demande?: unknown };
      const agent = typeof o.agent === 'string' ? o.agent.trim() : '';
      const demande = typeof o.demande === 'string' ? o.demande.trim().slice(0, 4000) : '';
      if (relays.length < MAX_RELAYS && allowed.includes(agent) && demande && !relays.some((r) => r.agent === agent)) relays.push({ agent, demande });
    }
  }
  const relay = relays[0] ? { ...relays[0], ...(relays.length > 1 ? { also: relays.slice(1) } : {}) } : null;
  return { text, relay, relays };
}
