// Les actions d'un agent sur Todo. L'agent n'a aucun outil : il termine sa réponse par un bloc ```actions```
// (JSON) ; le moteur le lit, garde seulement ce qui est permis et valide (ajouter, cocher), le fait lui-même,
// puis confirme ce qui a vraiment été fait. Jamais de suppression ni de modification.

export interface NewTask { title: string; dueDate?: string; duration?: 15 | 30 | 60; tags?: string[]; recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly' }
export interface TodoActions { add: NewTask[]; complete: string[] }

/** La consigne qui apprend à l'agent à demander une action. */
export const TODO_RULES = `## Agir sur Todo
Tu peux ajouter des tâches et en cocher (terminées) : uniquement quand Aymeric le demande clairement
(« ajoute », « rappelle-moi », « note », « j'ai fini », « c'est fait »). Pour ça, termine ta réponse par :
\`\`\`actions
{"add": [{"title": "Appeler le garagiste", "dueDate": "2026-12-19", "duration": 15, "tags": ["perso"]}], "complete": ["<id de la tâche>"]}
\`\`\`
- title : court, à l'infinitif, sans la date. dueDate : AAAA-MM-JJ, calculée d'après la date du jour ; absente si aucune date.
- duration : 15, 30 ou 60 (minutes), seulement si c'est dit ou évident. recurrence : daily, weekly, monthly ou yearly, si c'est répété.
- tags : seulement s'il en parle ou si un tag existant colle clairement (ex. aylabs).
- complete : les id des tâches ouvertes ci-dessus qu'il dit avoir terminées. En cas de doute entre deux tâches, demande au lieu de cocher.
Ne supprime ni ne modifie jamais rien. N'écris pas toi-même « c'est ajouté » : le QG le confirme sous ta réponse.`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RECUR = new Set(['daily', 'weekly', 'monthly', 'yearly']);

/** Sépare la réponse de son bloc d'actions, et ne garde que des actions bien formées. */
export function parseActions(raw: string, openIds: Set<string>): { text: string; actions: TodoActions } {
  const actions: TodoActions = { add: [], complete: [] };
  const m = /```actions\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```actions\s*[\s\S]*?```/gi, '').trim();
  if (!m) return { text, actions };
  let data: unknown;
  try { data = JSON.parse(m[1]!); } catch { return { text, actions }; }
  const o = (data && typeof data === 'object' ? data : {}) as { add?: unknown; complete?: unknown };
  for (const t of Array.isArray(o.add) ? o.add.slice(0, 10) : []) {
    const x = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
    const title = typeof x.title === 'string' ? x.title.trim().slice(0, 500) : '';
    if (!title) continue;
    const task: NewTask = { title };
    if (typeof x.dueDate === 'string' && DATE.test(x.dueDate)) task.dueDate = x.dueDate;
    if (x.duration === 15 || x.duration === 30 || x.duration === 60) task.duration = x.duration;
    if (Array.isArray(x.tags)) task.tags = x.tags.filter((g): g is string => typeof g === 'string' && g.trim().length > 0 && g.length <= 48).slice(0, 5);
    if (typeof x.recurrence === 'string' && RECUR.has(x.recurrence) && task.dueDate) task.recurrence = x.recurrence as NewTask['recurrence'];
    actions.add.push(task);
  }
  // on ne coche que des tâches qui existent et sont ouvertes
  for (const id of Array.isArray(o.complete) ? o.complete.slice(0, 20) : []) if (typeof id === 'string' && openIds.has(id)) actions.complete.push(id);
  return { text, actions };
}

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
/** « jeudi 19/12 », « aujourd'hui », « demain ». */
export function frDate(d: string, today: string): string {
  const day = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const diff = Math.round((day(d) - day(today)) / 86_400_000);
  if (diff === 0) return 'aujourd’hui';
  if (diff === 1) return 'demain';
  return `${DAYS[new Date(day(d)).getUTCDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
}

/** La confirmation, d'après ce que Todo a vraiment accepté. */
export function confirmation(added: NewTask[], completed: string[], failed: string[], today: string): string {
  const lines = [
    ...added.map((t) => `Ajouté : ${t.title}${t.dueDate ? `, ${frDate(t.dueDate, today)}` : ''}`),
    ...completed.map((t) => `Coché : ${t}`),
    ...failed.map((f) => `Pas fait : ${f}`),
  ];
  return lines.join('\n');
}
