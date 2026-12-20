// Le relais entre agents : un agent qui répond peut passer la main à un collègue (la Cheffe de projet au
// Développeur pour « dépile les tâches du QG »). Il termine sa réponse par un bloc ```relais``` ; le QG lance
// alors le collègue sur la même demande, avec la consigne écrite par l'agent. Seuls les relais permis par
// l'annuaire (`reply.relay`) sont suivis.

export interface Relay { agent: string; demande: string }

export function relayRules(targets: { id: string; name: string; role: string }[]): string {
  return `## Passer la main à un collègue
Si la demande est en fait le travail d'un collègue ci-dessous (par exemple FAIRE des tâches, modifier une appli), ne
te contente pas de le dire : passe-lui la main. Termine ta réponse par :
\`\`\`relais
{"agent": "<id du collègue>", "demande": "<ce qu'il doit faire, complet et précis : projet, story, tâches, ce qu'Aymeric veut>"}
\`\`\`
Collègues possibles : ${targets.map((t) => `${t.id} (${t.name}, ${t.role})`).join(', ')}.
Dans ta réponse, dis en une phrase à qui tu passes la main et pourquoi ; le QG le lance juste après. Pas de relais si
tu peux faire la demande toi-même, ni pour une simple question.`;
}

/** Sépare la réponse de son bloc de relais ; un collègue non permis ou une demande vide est ignoré. */
export function parseRelay(raw: string, allowed: string[]): { text: string; relay: Relay | null } {
  const m = /```relais\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```relais\s*[\s\S]*?```/gi, '').trim();
  if (!m) return { text, relay: null };
  try {
    const v = JSON.parse(m[1]!) as { agent?: unknown; demande?: unknown };
    const agent = typeof v.agent === 'string' ? v.agent.trim() : '';
    const demande = typeof v.demande === 'string' ? v.demande.trim().slice(0, 4000) : '';
    return { text, relay: allowed.includes(agent) && demande ? { agent, demande } : null };
  } catch { return { text, relay: null }; }
}
