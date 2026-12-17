// Le Chef de projet et l'appli Projets (~/Git/projets) : noter une idée dans le bon projet, la ranger dans une story,
// la dater (elle part alors dans Todo, c'est Projets qui s'en charge), changer son statut. Comme pour Todo, l'agent
// termine sa réponse par un bloc ```projets``` (JSON) ; le moteur ne garde que ce qui est valide et le fait lui-même.
// Jamais de suppression.
// Et pour le Développeur : « fais les tâches du labo » → les tâches ouvertes du projet de ce dépôt lui sont données,
// il dit lesquelles il a faites, le moteur les passe « fait » dans Projets.

export const PROJETS_URL = (process.env.PROJETS_URL || 'https://projects.lefeyer.fr').replace(/\/$/, '');

export interface ProjetItem { id: string; projectId: string; parentId: string | null; kind: 'tache' | 'story'; title: string; description: string; status: 'a_faire' | 'en_cours' | 'fait'; dueDate: string | null }
export interface ProjetProject { id: string; name: string; folder: string | null; archived: boolean }

export interface NewItem { projectId: string; title: string; description?: string; kind?: 'tache' | 'story'; parentId?: string; dueDate?: string }
export interface ItemChange { id: string; title?: string; description?: string; status?: ProjetItem['status']; dueDate?: string | null; parentId?: string | null }
export interface ProjetActions { add: NewItem[]; update: ItemChange[] }

export const PROJETS_RULES = `## Agir sur Projets
Tu peux noter des tâches et des stories dans un projet, et modifier celles qui existent : uniquement quand Aymeric le demande
(« note », « ajoute », « mets dans les tâches », « passe-la en cours », « c'est fait », « décale », « range-la dans… »). Termine alors ta réponse par :
\`\`\`projets
{"add": [{"projectId": "qg-aylabs", "title": "Enlever la bibliothèque de la salle des serveurs", "description": "…", "parentId": "<id d'une story>"}],
 "update": [{"id": "<id d'une tâche>", "status": "fait"}]}
\`\`\`
- projectId : l'identifiant d'un projet de la liste ci-dessus (le labo, l'organigramme, les agents = qg-aylabs). Pas de projet évident : demande.
- title : court, à l'infinitif ou nominal. description : le contexte et ce qui compte pour que ce soit fini, avec ses mots ; vide si rien de plus.
- kind : "story" pour un gros morceau qui regroupera des tâches ; sinon ne le mets pas (tâche).
- parentId : la story où ranger la tâche, si une story ouverte du même projet colle clairement.
- dueDate : AAAA-MM-JJ, seulement s'il donne un jour (la tâche part alors dans Todo). Une idée « pour plus tard » n'a pas de date.
- update : son id, et seulement ce qui change (title, description, status "a_faire" | "en_cours" | "fait", dueDate, null retire la date, parentId).
Ne supprime jamais rien. N'annonce pas toi-même le résultat : le QG confirme sous ta réponse ce que Projets a vraiment accepté.`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS = new Set(['a_faire', 'en_cours', 'fait']);

/** Sépare la réponse de son bloc ```projets``` et ne garde que des actions valides (projets et éléments connus). */
export function parseProjetActions(raw: string, projects: Set<string>, items: Map<string, ProjetItem>): { text: string; actions: ProjetActions } {
  const actions: ProjetActions = { add: [], update: [] };
  const m = /```projets\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```projets\s*[\s\S]*?```/gi, '').trim();
  if (!m) return { text, actions };
  let o: { add?: unknown; update?: unknown };
  try { o = JSON.parse(m[1]!) as typeof o; } catch { return { text, actions }; }
  for (const t of Array.isArray(o.add) ? o.add.slice(0, 10) : []) {
    const x = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
    const title = typeof x.title === 'string' ? x.title.trim().slice(0, 300) : '';
    if (!title || typeof x.projectId !== 'string' || !projects.has(x.projectId)) continue;
    const n: NewItem = { projectId: x.projectId, title };
    if (typeof x.description === 'string' && x.description.trim()) n.description = x.description.trim().slice(0, 20_000);
    if (x.kind === 'story') n.kind = 'story';
    const parent = typeof x.parentId === 'string' ? items.get(x.parentId) : undefined;
    if (n.kind !== 'story' && parent?.kind === 'story' && parent.projectId === n.projectId) n.parentId = parent.id;
    if (n.kind !== 'story' && typeof x.dueDate === 'string' && DATE.test(x.dueDate)) n.dueDate = x.dueDate;
    actions.add.push(n);
  }
  for (const u of Array.isArray(o.update) ? o.update.slice(0, 20) : []) {
    const x = (u && typeof u === 'object' ? u : {}) as Record<string, unknown>;
    const cur = typeof x.id === 'string' ? items.get(x.id) : undefined;
    if (!cur) continue;
    const c: ItemChange = { id: cur.id };
    if (typeof x.title === 'string' && x.title.trim()) c.title = x.title.trim().slice(0, 300);
    if (typeof x.description === 'string') c.description = x.description.trim().slice(0, 20_000);
    if (typeof x.status === 'string' && STATUS.has(x.status)) c.status = x.status as ItemChange['status'];
    if (cur.kind === 'tache' && (x.dueDate === null || (typeof x.dueDate === 'string' && DATE.test(x.dueDate)))) c.dueDate = x.dueDate as string | null;
    if (cur.kind === 'tache' && x.parentId === null) c.parentId = null;
    const parent = typeof x.parentId === 'string' ? items.get(x.parentId) : undefined;
    if (cur.kind === 'tache' && parent?.kind === 'story' && parent.projectId === cur.projectId) c.parentId = parent.id;
    if (Object.keys(c).length > 1) actions.update.push(c);
  }
  return { text, actions };
}

async function projets<T>(method: string, p: string, body?: unknown): Promise<T> {
  const res = await fetch(`${PROJETS_URL}${p}`, {
    method, signal: AbortSignal.timeout(20_000),
    headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok || /^\s*<!doctype html/i.test(text)) throw new Error(`Projets ${res.status}${res.ok ? ' (page de connexion ?)' : ''}`);
  return JSON.parse(text) as T;
}
export const listProjets = () => projets<ProjetProject[]>('GET', '/api/projects');
export const listItems = (q = 'status=open') => projets<ProjetItem[]>('GET', `/api/items?${q}`);

const STATUS_WORD = { a_faire: 'à faire', en_cours: 'en cours', fait: 'fait' } as const;
function changeLabel(c: ItemChange): string {
  const parts: string[] = [];
  if (c.status) parts.push(STATUS_WORD[c.status]);
  if (c.dueDate !== undefined) parts.push(c.dueDate ? `pour le ${c.dueDate}` : 'sans date');
  if (c.title) parts.push(`renommée « ${c.title} »`);
  if (c.description !== undefined) parts.push('description mise à jour');
  if (c.parentId !== undefined) parts.push(c.parentId ? 'rangée dans une story' : 'sortie de sa story');
  return parts.join(', ');
}

/** Fait les actions et dit ce qui a vraiment été fait. */
export async function runProjets(a: ProjetActions, names: Map<string, string>, items: Map<string, ProjetItem>): Promise<string> {
  const lines: string[] = [];
  for (const n of a.add) {
    try {
      const item = await projets<ProjetItem & { todoId: string | null }>('POST', '/api/items', n);
      lines.push(`✓ ${item.kind === 'story' ? 'Story' : 'Tâche'} notée dans ${names.get(n.projectId) ?? n.projectId} : ${item.title}${item.dueDate ? ` (pour le ${item.dueDate}${item.todoId ? ', aussi dans Todo' : ''})` : ''}`);
    } catch (e) { lines.push(`✗ Pas noté : ${n.title} (${(e as Error).message})`); }
  }
  for (const c of a.update) {
    const { id, ...patch } = c;
    try { await projets('PATCH', `/api/items/${encodeURIComponent(id)}`, patch); lines.push(`✓ ${items.get(id)?.title ?? id} : ${changeLabel(c)}`); } catch (e) { lines.push(`✗ ${items.get(id)?.title ?? id} : pas fait (${(e as Error).message})`); }
  }
  return lines.join('\n');
}

/** Une demande qui parle de dépiler des tâches (« fais les tâches du labo », « dépile le backlog »). */
export const WANTS_TASKS = /\b(t[âa]ches?|d[ée]pile|backlog|id[ée]es? not[ée]es?|ce qui (est|reste) (not[ée]|à faire))\b/i;

/** Les tâches ouvertes du projet d'un dépôt (~/Git/<repo>), pour le Développeur. */
export async function tasksForRepo(repo: string): Promise<{ project: ProjetProject; tasks: ProjetItem[]; stories: ProjetItem[] } | null> {
  const project = (await listProjets()).find((p) => p.folder === `~/Git/${repo}` || p.id === repo);
  if (!project) return null;
  const items = await listItems(`project=${encodeURIComponent(project.id)}&status=open`);
  return { project, tasks: items.filter((i) => i.kind === 'tache'), stories: items.filter((i) => i.kind === 'story') };
}

/** La liste donnée au Développeur, et comment dire ce qu'il a fait. */
export function tasksBrief(p: { project: ProjetProject; tasks: ProjetItem[]; stories: ProjetItem[] }): string {
  const story = (id: string | null) => p.stories.find((s) => s.id === id)?.title;
  const lines = p.tasks.slice(0, 40).map((t) => `- [${t.id}] ${t.title}${story(t.parentId) ? ` (story « ${story(t.parentId)} »)` : ''}${t.status === 'en_cours' ? ' — en cours' : ''}${t.description ? `\n  ${t.description.replace(/\s+/g, ' ').slice(0, 600)}` : ''}`);
  return `Les tâches ouvertes du projet « ${p.project.name} » dans l'appli Projets :
${lines.join('\n') || '(aucune)'}

Fais celles que la demande vise (toutes si elle dit « toutes », sinon celles d'une story ou d'un thème qu'elle nomme), une par une, avec un commit par tâche si c'est naturel.
À la toute fin de ton compte rendu, ajoute une ligne exactement de la forme :
TACHES_FAITES: <id>, <id>
avec les id (entre crochets ci-dessus) des tâches réellement terminées et vérifiées ; rien si aucune.`;
}

/** Les id annoncés faits par le Développeur, parmi ceux qu'on lui a donnés. */
export function doneIds(report: string, given: Set<string>): string[] {
  const m = /TACHES_FAITES\s*:\s*(.*)$/im.exec(report);
  if (!m) return [];
  return [...new Set(m[1]!.split(/[\s,;]+/).map((s) => s.replace(/[[\]]/g, '')).filter((s) => given.has(s)))];
}

/** Passe ces tâches « fait » dans Projets (et donc dans Todo si elles y sont). */
export async function markDone(ids: string[]): Promise<string[]> {
  const ok: string[] = [];
  for (const id of ids) {
    try { const i = await projets<ProjetItem>('PATCH', `/api/items/${encodeURIComponent(id)}`, { status: 'fait' }); ok.push(i.title); } catch { /* reste ouverte : Aymeric la cochera */ }
  }
  return ok;
}
