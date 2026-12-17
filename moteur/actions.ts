// Les actions d'un agent sur Todo. L'agent n'a aucun outil : il termine sa réponse par un bloc ```actions```
// (JSON) ; le moteur le lit, garde seulement ce qui est permis et valide (ajouter, modifier, cocher), le fait
// lui-même, puis confirme ce qui a vraiment été fait. Jamais de suppression.

export interface NewTask { title: string; dueDate?: string; duration?: 15 | 30 | 60; tags?: string[]; recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly' }
/** Une modification : seuls les champs présents changent ; null efface (date, durée, répétition, notes). */
export interface TaskChange {
  id: string; title?: string; notes?: string | null; dueDate?: string | null;
  duration?: 15 | 30 | 60 | null; recurrence?: NewTask['recurrence'] | null; tags?: string[];
}
export interface TodoActions { add: NewTask[]; update: TaskChange[]; complete: string[] }

/** La consigne qui apprend à l'agent à demander une action. */
export const TODO_RULES = `## Agir sur Todo
Tu peux ajouter des tâches, les modifier et les cocher (terminées) : uniquement quand Aymeric le demande clairement
(« ajoute », « rappelle-moi », « décale », « renomme », « change », « j'ai fini », « c'est fait »). Pour ça, termine ta réponse par :
\`\`\`actions
{"add": [{"title": "Appeler le garagiste", "dueDate": "2026-12-19", "duration": 15, "tags": ["perso"]}],
 "update": [{"id": "<id de la tâche>", "dueDate": "2026-12-22"}],
 "complete": ["<id de la tâche>"]}
\`\`\`
- title : court, à l'infinitif, sans la date. dueDate : AAAA-MM-JJ, calculée d'après la date du jour ; absente si aucune date.
- duration : 15, 30 ou 60 (minutes), seulement si c'est dit ou évident. recurrence : daily, weekly, monthly ou yearly, si c'est répété.
- tags : seulement s'il en parle ou si un tag existant colle clairement (ex. aylabs).
- update : pour changer une tâche ouverte ci-dessus (« décale-la à lundi », « mets-la à 30 min », « renomme-la ») : son id, et seulement
  les champs qui changent (title, notes, dueDate, duration, recurrence, tags). null efface : "dueDate": null retire la date.
  « Elle », « celle-là », « la tâche » = celle dont on vient de parler dans la conversation. Modifie-la, ne la recrée pas.
- complete : les id des tâches ouvertes ci-dessus qu'il dit avoir terminées.
En cas de doute entre deux tâches, demande au lieu d'agir. Ne supprime jamais rien. N'annonce jamais toi-même le résultat (« c'est ajouté », « c'est coché », « décalée », « est coché ») : le QG confirme sous ta réponse
ce que Todo a vraiment accepté. Dis seulement ce que tu demandes (« Je la coche. », « Je la décale à lundi. »).`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RECUR = new Set(['daily', 'weekly', 'monthly', 'yearly']);

/** Sépare la réponse de son bloc d'actions, et ne garde que des actions bien formées. */
export function parseActions(raw: string, openIds: Set<string>): { text: string; actions: TodoActions } {
  const actions: TodoActions = { add: [], update: [], complete: [] };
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
  // on ne modifie que des tâches qui existent et sont ouvertes, et seulement des champs valides
  for (const u of Array.isArray((o as { update?: unknown }).update) ? ((o as { update: unknown[] }).update).slice(0, 10) : []) {
    const x = (u && typeof u === 'object' ? u : {}) as Record<string, unknown>;
    if (typeof x.id !== 'string' || !openIds.has(x.id)) continue;
    const c: TaskChange = { id: x.id };
    if (typeof x.title === 'string' && x.title.trim()) c.title = x.title.trim().slice(0, 500);
    if (x.notes === null || typeof x.notes === 'string') c.notes = x.notes === null ? null : (x.notes as string).slice(0, 10_000);
    if (x.dueDate === null || (typeof x.dueDate === 'string' && DATE.test(x.dueDate))) c.dueDate = x.dueDate as string | null;
    if (x.duration === null || x.duration === 15 || x.duration === 30 || x.duration === 60) c.duration = x.duration;
    if (x.recurrence === null || (typeof x.recurrence === 'string' && RECUR.has(x.recurrence))) c.recurrence = x.recurrence as TaskChange['recurrence'];
    if (Array.isArray(x.tags)) c.tags = x.tags.filter((g): g is string => typeof g === 'string' && g.trim().length > 0 && g.length <= 48).slice(0, 20);
    if (Object.keys(c).length > 1) actions.update.push(c);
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
/** « décalé à demain », « 30 min »… : ce qui a changé, en clair. */
export function changeLabel(c: TaskChange, today: string): string {
  const parts: string[] = [];
  if (c.title) parts.push(`renommée « ${c.title} »`);
  if (c.dueDate !== undefined) parts.push(c.dueDate ? `pour ${frDate(c.dueDate, today)}` : 'sans date');
  if (c.duration !== undefined) parts.push(c.duration ? `${c.duration} min` : 'sans durée');
  if (c.recurrence !== undefined) parts.push(c.recurrence ? { daily: 'chaque jour', weekly: 'chaque semaine', monthly: 'chaque mois', yearly: 'chaque année' }[c.recurrence] : 'plus répétée');
  if (c.tags) parts.push(c.tags.length ? `tags ${c.tags.join(', ')}` : 'sans tag');
  if (c.notes !== undefined) parts.push(c.notes ? 'notes mises à jour' : 'notes effacées');
  return parts.join(', ');
}

export function confirmation(added: NewTask[], completed: string[], failed: string[], today: string, updated: { title: string; change: TaskChange }[] = []): string {
  const lines = [
    ...added.map((t) => `Ajouté : ${t.title}${t.dueDate ? `, ${frDate(t.dueDate, today)}` : ''}`),
    ...updated.map((u) => `Modifié : ${u.title} → ${changeLabel(u.change, today)}`),
    ...completed.map((t) => `Coché : ${t}`),
    ...failed.map((f) => `Pas fait : ${f}`),
  ];
  return lines.join('\n');
}
