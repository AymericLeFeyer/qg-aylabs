// La Cheffe de projet et l'appli Projets (~/Git/projets) : noter une idée dans le bon projet, la ranger dans une story,
// la dater (elle part alors dans Todo, c'est Projets qui s'en charge), changer son statut. Comme pour Todo, l'agent
// termine sa réponse par un bloc ```projets``` (JSON) ; le moteur ne garde que ce qui est valide et le fait lui-même.
// Jamais de suppression.
// Et pour le Développeur : « fais les tâches du labo » → les tâches ouvertes du projet de ce dépôt lui sont données,
// il dit lesquelles il a faites, le moteur les passe « fait » dans Projets.

export const PROJETS_URL = (process.env.PROJETS_URL || 'https://projects.lefeyer.fr').replace(/\/$/, '');

export interface ProjetComment { author: string; text: string; at: string }
export interface ProjetItem { id: string; projectId: string; parentId: string | null; kind: 'tache' | 'story'; title: string; description: string; status: 'a_faire' | 'en_cours' | 'a_verifier' | 'a_valider' | 'fait' | 'en_pause'; dueDate: string | null; comments?: ProjetComment[]; updatedAt?: string }
export interface ProjetProject { id: string; name: string; folder: string | null; archived: boolean }

/** Un projet créé par le bloc : `ref` sert de projectId à ses tâches et stories du même bloc. */
export interface NewProject { ref: string; name: string; description?: string }
/** `ref` : le nom provisoire d'une story créée dans le même bloc ; `parentRef` : la tâche va dans cette story.
 *  `newProject` : projectId est le ref d'un projet créé par ce même bloc. */
export interface NewItem { newProject?: true; projectId: string; title: string; description?: string; kind?: 'tache' | 'story'; parentId?: string; dueDate?: string; ref?: string; parentRef?: string }
export interface ItemChange { id: string; title?: string; description?: string; status?: ProjetItem['status']; dueDate?: string | null; parentId?: string | null; parentRef?: string }
/** `skipped` : ce que l'agent a demandé mais que le moteur n'a pas pu faire (dit sous sa réponse, jamais en silence). */
/** Un commentaire sur une tâche (une question pour Aymeric, en général avec le statut « à vérifier »). */
export interface ItemComment { id: string; text: string; status?: ProjetItem['status'] }
export interface ProjetActions { projects: NewProject[]; add: NewItem[]; update: ItemChange[]; comments: ItemComment[]; skipped: string[] }

export const PROJETS_RULES = `## Agir sur Projets
Tu peux créer un projet, noter des tâches et des stories dans un projet, et modifier celles qui existent : uniquement quand Aymeric le demande
(« crée le projet… », « note », « ajoute », « mets dans les tâches », « passe-la en cours », « c'est fait », « décale », « range-la dans… »). Termine alors ta réponse par :
\`\`\`projets
{"add": [{"projectId": "qg-aylabs", "title": "Enlever la bibliothèque de la salle des serveurs", "description": "…", "parentId": "<id d'une story>"},
         {"projectId": "qg-aylabs", "kind": "story", "ref": "s1", "title": "Proxmox pour le Veilleur"},
         {"projectId": "qg-aylabs", "title": "Créer un token API en lecture", "parentId": "s1"}],
 "update": [{"id": "<id d'une tâche>", "status": "fait"}],
 "comments": [{"id": "<id d'une tâche>", "text": "1. … ? 2. … ?", "status": "a_verifier"}]}
\`\`\`
- projectId : l'identifiant d'un projet de la liste ci-dessus (le labo, l'organigramme, les agents = qg-aylabs). Pas de projet évident : demande.
- Nouveau projet (seulement s'il le demande, et s'il n'existe pas déjà dans la liste) : "projects": [{"ref": "p1", "name": "Domotique", "description": "…"}]
  dans le même bloc, puis "projectId": "p1" pour ses tâches et stories. Il est créé d'abord, ses tâches y vont ensuite.
- title : court, à l'infinitif ou nominal. description : le contexte et ce qui compte pour que ce soit fini, avec ses mots ; vide si rien de plus.
- kind : "story" pour un gros morceau qui regroupera des tâches ; sinon ne le mets pas (tâche).
- parentId : la story où ranger la tâche, si une story ouverte du même projet colle clairement. Une story que tu crées dans ce même bloc : donne-lui un "ref" court ("s1") et mets ce ref en parentId de ses tâches. Une tâche qui découle d'une story est TOUJOURS rangée dedans.
- dueDate : AAAA-MM-JJ, seulement s'il donne un jour (la tâche part alors dans Todo). Une idée « pour plus tard » n'a pas de date.
- update : son id, et seulement ce qui change (title, description, status "a_faire" | "en_cours" | "a_verifier" | "a_valider" | "fait" | "en_pause", dueDate, null retire la date, parentId).
- « À vérifier » : une tâche bloquée ou pas assez claire, avec des questions pour Aymeric : pose-les dans "comments" (numérotées, précises) avec "status": "a_verifier". Il répond dans la tâche et la repasse « à faire ».
- « En pause » : quand Aymeric dit « annule », « mets en pause », « pas pour le moment », « plus tard » sur une tâche (ou un projet) qui existe, passe chaque tâche visée en "status": "en_pause", avec un commentaire court qui dit pourquoi (ses mots, la date). Jamais « à vérifier » (il n'y a pas de question) ni « à faire » pour ça. Une tâche en pause n'est jamais lancée, ni la nuit ni par « Lancer » ; Aymeric la reprend en la repassant « à faire ». Une story suit ses tâches : mets en pause les tâches, pas la story.
- Une tâche finie par un agent (un commit la fait) passe « fait » directement : Aymeric ne valide plus à la main (23/12). N'annonce jamais « à valider » ; « à vérifier » seulement avec une vraie question pour lui.
- Une story suit ses tâches toute seule (Projets calcule son statut) : ne change pas son statut à la main si elle a des tâches.
Ne supprime jamais rien. N'annonce pas toi-même le résultat : le QG confirme sous ta réponse ce que Projets a vraiment accepté.`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS = new Set(['a_faire', 'en_cours', 'a_verifier', 'a_valider', 'fait', 'en_pause']);
/** Le statut d'une tâche finie. Aymeric (23/12) : « les tâches terminées, valide-les automatiquement, j'ai pas besoin de valider à la main ».
 *  TACHES_A_VALIDER=on remet l'étape « à valider ». */
export const DONE: ProjetItem['status'] = process.env.TACHES_A_VALIDER === 'on' ? 'a_valider' : 'fait';
const DONE_TAIL = DONE === 'a_valider' ? '\n\nÀ toi de regarder, puis de la passer en fait.' : '';
/** Le mot dit à Aymeric pour une tâche finie (compte rendu, récap, étapes) : « fait », jamais « à valider » depuis le 23/12. */
export const DONE_WORD = DONE === 'a_valider' ? 'à valider' : 'fait';
/** La ligne du récap pour les tâches finies (le 23/12, il disait encore « À valider dans Projets (regarde, puis passe-les en fait) »). */
export const doneLine = (titles: string[]) => DONE === 'a_valider'
  ? `\n\nÀ valider dans Projets (regarde, puis passe-les en fait) : ${titles.join(' · ')}.`
  : `\n\nFaites dans Projets : ${titles.join(' · ')}.`;

/** Sépare la réponse de son bloc ```projets``` et ne garde que des actions valides (projets et éléments connus). */
export function parseProjetActions(raw: string, projects: Set<string>, items: Map<string, ProjetItem>): { text: string; actions: ProjetActions } {
  const actions: ProjetActions = { projects: [], add: [], update: [], comments: [], skipped: [] };
  const m = /```projets\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```projets\s*[\s\S]*?```/gi, '').trim();
  if (!m) return { text, actions };
  let o: { projects?: unknown; add?: unknown; update?: unknown; comments?: unknown };
  try { o = JSON.parse(m[1]!) as typeof o; } catch { return { text, actions }; }
  const refs = new Map<string, string>(); // ref d'une story nouvelle → son projet
  const newProjects = new Set<string>(); // ref d'un projet nouveau
  for (const p of Array.isArray(o.projects) ? o.projects.slice(0, 3) : []) {
    const x = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
    const name = typeof x.name === 'string' ? x.name.trim().slice(0, 80) : '';
    const ref = typeof x.ref === 'string' && x.ref.trim() ? x.ref.trim() : name;
    if (!name || projects.has(ref) || newProjects.has(ref)) continue;
    const n: NewProject = { ref, name };
    if (typeof x.description === 'string' && x.description.trim()) n.description = x.description.trim().slice(0, 2000);
    newProjects.add(ref);
    actions.projects.push(n);
  }
  for (const t of Array.isArray(o.add) ? o.add.slice(0, 20) : []) {
    const x = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
    const title = typeof x.title === 'string' ? x.title.trim().slice(0, 300) : '';
    if (!title) continue;
    if (typeof x.projectId !== 'string' || (!projects.has(x.projectId) && !newProjects.has(x.projectId))) { actions.skipped.push(`« ${title} » : projet inconnu (${String(x.projectId)})`); continue; }
    const n: NewItem = { projectId: x.projectId, title };
    if (newProjects.has(x.projectId)) n.newProject = true;
    if (typeof x.description === 'string' && x.description.trim()) n.description = x.description.trim().slice(0, 20_000);
    if (x.kind === 'story') n.kind = 'story';
    if (n.kind === 'story' && typeof x.ref === 'string' && x.ref.trim() && !refs.has(x.ref.trim())) { n.ref = x.ref.trim(); refs.set(n.ref, n.projectId); }
    const parent = typeof x.parentId === 'string' ? items.get(x.parentId) : undefined;
    if (n.kind !== 'story' && parent?.kind === 'story' && parent.projectId === n.projectId) n.parentId = parent.id;
    else if (n.kind !== 'story' && typeof x.parentId === 'string' && refs.get(x.parentId) === n.projectId) n.parentRef = x.parentId;
    else if (n.kind !== 'story' && typeof x.parentId === 'string') actions.skipped.push(`« ${title} » notée, mais pas rangée : story introuvable (${x.parentId})`);
    if (n.kind !== 'story' && typeof x.dueDate === 'string' && DATE.test(x.dueDate)) n.dueDate = x.dueDate;
    actions.add.push(n);
  }
  for (const u of Array.isArray(o.update) ? o.update.slice(0, 20) : []) {
    const x = (u && typeof u === 'object' ? u : {}) as Record<string, unknown>;
    const cur = typeof x.id === 'string' ? items.get(x.id) : undefined;
    if (!cur) { actions.skipped.push(`modification d’un élément introuvable (${String(x.id)})`); continue; }
    const c: ItemChange = { id: cur.id };
    if (typeof x.title === 'string' && x.title.trim()) c.title = x.title.trim().slice(0, 300);
    if (typeof x.description === 'string') c.description = x.description.trim().slice(0, 20_000);
    if (typeof x.status === 'string' && STATUS.has(x.status)) c.status = x.status as ItemChange['status'];
    if (cur.kind === 'tache' && (x.dueDate === null || (typeof x.dueDate === 'string' && DATE.test(x.dueDate)))) c.dueDate = x.dueDate as string | null;
    if (cur.kind === 'tache' && x.parentId === null) c.parentId = null;
    const parent = typeof x.parentId === 'string' ? items.get(x.parentId) : undefined;
    if (cur.kind === 'tache' && parent?.kind === 'story' && parent.projectId === cur.projectId) c.parentId = parent.id;
    // ranger une tâche existante dans une story créée par ce même bloc
    else if (cur.kind === 'tache' && typeof x.parentId === 'string' && refs.get(x.parentId) === cur.projectId) c.parentRef = x.parentId;
    else if (typeof x.parentId === 'string') actions.skipped.push(`« ${cur.title} » pas rangée : story introuvable ou d’un autre projet (${x.parentId})`);
    if (Object.keys(c).length > 1) actions.update.push(c);
  }
  for (const k of Array.isArray(o.comments) ? o.comments.slice(0, 20) : []) {
    const x = (k && typeof k === 'object' ? k : {}) as Record<string, unknown>;
    const cur = typeof x.id === 'string' ? items.get(x.id) : undefined;
    const body = typeof x.text === 'string' ? x.text.trim().slice(0, 20_000) : '';
    if (!cur || !body) { actions.skipped.push(`commentaire ${cur ? 'vide' : `sur un élément introuvable (${String(x.id)})`}`); continue; }
    actions.comments.push({ id: cur.id, text: body, ...(typeof x.status === 'string' && STATUS.has(x.status) ? { status: x.status as ItemComment['status'] } : {}) });
  }
  return { text, actions };
}

async function projets<T>(method: string, p: string, body?: unknown): Promise<T> {
  // Projets peut redémarrer (le Développeur vient de le mettre en ligne) : on réessaie pendant ~1 min avant d'abandonner
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${PROJETS_URL}${p}`, {
        method, signal: AbortSignal.timeout(20_000),
        headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      if (attempt < 5) { await new Promise((r) => setTimeout(r, 3_000 * (attempt + 1))); continue; }
      throw new Error(`Projets injoignable : ${(e as Error).message}`);
    }
    if (res.status >= 502 && res.status <= 504 && attempt < 5) { await new Promise((r) => setTimeout(r, 3_000 * (attempt + 1))); continue; }
    const text = await res.text();
    if (!res.ok || /^\s*<!doctype html/i.test(text)) throw new Error(`Projets ${res.status}${res.ok ? ' (page de connexion ?)' : ''}`);
    return JSON.parse(text) as T;
  }
}
const comment = (id: string, author: string, text: string, status?: ProjetItem['status']) =>
  projets<ProjetItem>('POST', `/api/items/${encodeURIComponent(id)}/comments`, { author, text: text.slice(0, 20_000), ...(status ? { status } : {}) });
export const listProjets = () => projets<ProjetProject[]>('GET', '/api/projects');
export const listItems = (q = 'status=open') => projets<ProjetItem[]>('GET', `/api/items?${q}`);
/** Une tâche ou une story notée par un agent (le Veilleur pour une pipeline cassée). */
export const addTask = (n: { projectId: string; title: string; description?: string; kind?: 'tache' | 'story'; parentId?: string }) => projets<ProjetItem>('POST', '/api/items', n);
export const commentItem = (id: string, author: string, text: string, status?: ProjetItem['status']) => comment(id, author, text, status);

const STATUS_WORD = { a_faire: 'à faire', en_cours: 'en cours', a_verifier: 'à vérifier', a_valider: 'à valider', fait: 'fait', en_pause: 'en pause' } as const;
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
export async function runProjets(a: ProjetActions, names: Map<string, string>, items: Map<string, ProjetItem>, author = 'Cheffe de projet'): Promise<string> {
  const lines: string[] = [];
  const made = new Map<string, string>(); // ref → id de la story créée
  const madeProjects = new Map<string, string>(); // ref → id du projet créé (ou déjà là sous ce nom)
  for (const p of a.projects) {
    const same = [...names].find(([, name]) => name.trim().toLowerCase() === p.name.toLowerCase());
    if (same) { madeProjects.set(p.ref, same[0]); lines.push(`✓ Projet déjà là : ${same[1]}`); continue; }
    try {
      const created = await projets<ProjetProject>('POST', '/api/projects', { name: p.name, ...(p.description ? { description: p.description } : {}) });
      madeProjects.set(p.ref, created.id);
      names.set(created.id, created.name);
      lines.push(`✓ Projet créé : ${created.name}`);
    } catch (e) { lines.push(`✗ Projet pas créé : ${p.name} (${(e as Error).message})`); }
  }
  // les stories d'abord : leurs tâches du même bloc s'y rangent
  const adds = [...a.add].sort((x, y) => (x.kind === 'story' ? 0 : 1) - (y.kind === 'story' ? 0 : 1));
  for (const { ref, parentRef, newProject, ...n } of adds) {
    if (newProject) { const id = madeProjects.get(n.projectId); if (!id) { lines.push(`✗ Pas noté : ${n.title} (son projet n’a pas pu être créé)`); continue; } n.projectId = id; }
    if (parentRef) { if (!made.has(parentRef)) { lines.push(`✗ Pas noté : ${n.title} (sa story n’a pas pu être créée)`); continue; } n.parentId = made.get(parentRef); }
    try {
      const item = await projets<ProjetItem & { todoId: string | null }>('POST', '/api/items', n);
      if (ref) made.set(ref, item.id);
      lines.push(`✓ ${item.kind === 'story' ? 'Story' : 'Tâche'} notée dans ${names.get(n.projectId) ?? n.projectId}${parentRef ? `, dans sa story` : ''} : ${item.title}${item.dueDate ? ` (pour le ${item.dueDate}${item.todoId ? ', aussi dans Todo' : ''})` : ''}`);
    } catch (e) { lines.push(`✗ Pas noté : ${n.title} (${(e as Error).message})`); }
  }
  for (const { parentRef, ...c } of a.update) {
    if (parentRef) { if (!made.has(parentRef)) { lines.push(`✗ ${items.get(c.id)?.title ?? c.id} : pas rangée (sa story n’a pas pu être créée)`); continue; } c.parentId = made.get(parentRef); }
    const { id, ...patch } = c;
    try { await projets('PATCH', `/api/items/${encodeURIComponent(id)}`, patch); lines.push(`✓ ${items.get(id)?.title ?? id} : ${changeLabel(c)}`); } catch (e) { lines.push(`✗ ${items.get(id)?.title ?? id} : pas fait (${(e as Error).message})`); }
  }
  for (const k of a.comments) {
    try {
      await comment(k.id, author, k.text, k.status);
      lines.push(`✓ ${items.get(k.id)?.title ?? k.id} : commentaire ajouté${k.status ? `, ${STATUS_WORD[k.status]}` : ''}`);
    } catch (e) { lines.push(`✗ ${items.get(k.id)?.title ?? k.id} : commentaire pas ajouté (${(e as Error).message})`); }
  }
  for (const s of a.skipped) lines.push(`✗ Ignoré : ${s}`);
  return lines.join('\n');
}

/** Une demande qui parle de dépiler des tâches (« fais les tâches du labo », « dépile le backlog »). */
export const WANTS_TASKS = /\b(t[âa]ches?|d[ée]pile[rz]?|backlog|chantiers?|stor(?:y|ies|ys)|id[ée]es? not[ée]es?|ce qui (est|reste) (not[ée]|à faire))\b/i;

const STOP = new Set(['les', 'des', 'une', 'pour', 'dans', 'avec', 'sur', 'aux', 'du', 'de', 'la', 'le', 'et', 'en', 'au']);
const stems = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/)
  .filter((w) => w.length >= 2 && !STOP.has(w)).map((w) => w.slice(0, 5));
/** La story que la demande nomme (« la story d'amélioration du QG » → « Améliorer le QG ») : un titre cité entre guillemets
 *  l'emporte ; sinon tous les mots de son titre y sont, et deux stories ex æquo = on ne sait pas (null, toutes les tâches). */
/** Le projet désigné par « projet « Nom » » dans la demande, s'il existe. */
export function byQuotedProject<T extends { name: string }>(text: string, projets: T[]): T | null {
  for (const m of text.matchAll(/\bprojet\s*[«“"]\s*([^«»“”"]{1,80}?)\s*[»”"]/gi)) {
    const want = stems(m[1]!).join(' ');
    const hit = want && projets.find((p) => stems(p.name).join(' ') === want);
    if (hit) return hit;
  }
  return null;
}

/** « Toutes les stories », « tout le projet », « toutes les tâches à faire de QG AyLabs » : tout le projet, même si une story
 *  est citée à côté. Le 23/12, la consigne de la Cheffe de projet citait « Suggestions d’amélioration » et la demande
 *  d'Aymeric (« toutes les tâches à faire ») ne recevait que cette story : 19 tâches sur 23, sans un mot des 4 autres.
 *  « Toutes les tâches de la story X » reste la story X. */
export const wantsAll = (text: string) =>
  /\btoute?s?\s+(?:les|ses)\s+stor(?:y|ies|ys)\b|\btout\s+le\s+(?:projet|backlog)\b/i.test(text)
  || /\btoutes\s+(?:les|ses)\s+t[âa]ches\b(?![^.;:\n]{0,40}\bstory\b)/i.test(text);

/** Les stories citées par leur titre entre guillemets, sans doublon, dans l'ordre de la demande. */
export function quotedStories<T extends { title: string }>(text: string, stories: T[]): T[] {
  const out: T[] = [];
  for (const m of text.matchAll(/[«“"]\s*([^«»“”"]{2,120}?)\s*[»”"]/g)) {
    const quoted = stems(m[1]!).join(' ');
    const hit = quoted ? stories.find((s) => stems(s.title).join(' ') === quoted) : undefined;
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

export function namedStory<T extends { title: string }>(text: string, stories: T[]): T | null {
  if (wantsAll(text)) return null;
  // deux stories citées : ce n'est pas l'une d'elles (`pickBacklog` les prend toutes les deux)
  if (quotedStories(text, stories).length > 1) return null;
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((w, i) => w === b[i]);
  for (const m of text.matchAll(/[«“"]\s*([^«»“”"]{2,120}?)\s*[»”"]/g)) {
    const quoted = stems(m[1]!);
    const hit = quoted.length ? stories.find((s) => same(stems(s.title), quoted)) : undefined;
    if (hit) return hit;
  }
  // « dépile le projet QG » : un projet nommé sans le mot story = toutes ses stories, même si un titre s'y glisse
  if (/\bprojets?\b/i.test(text) && !/\bstor(?:y|ies|ys)\b/i.test(text)) return null;
  const said = new Set(stems(text));
  let best: T | null = null, score = 0, tie = false;
  for (const s of stories) {
    const words = stems(s.title);
    if (!words.length || !words.every((w) => said.has(w))) continue;
    if (words.length > score) { best = s; score = words.length; tie = false; } else if (words.length === score) tie = true;
  }
  return tie ? null : best;
}

/** Les tâches prêtes du projet d'un dépôt (~/Git/<repo>), pour le Développeur : seulement « à faire » (« à vérifier » attend Aymeric,
 *  « en cours » et « à valider » sont déjà prises). `named` : celles qu'une demande peut nommer (« à faire » ou « à vérifier »,
 *  jamais « à valider »). */
export async function tasksForRepo(repo: string): Promise<{ project: ProjetProject; tasks: ProjetItem[]; stories: ProjetItem[]; named: ProjetItem[]; open: ProjetItem[] } | null> {
  const project = (await listProjets()).find((p) => p.folder === `~/Git/${repo}` || p.id === repo);
  if (!project) return null;
  const items = await listItems(`project=${encodeURIComponent(project.id)}&status=open`);
  return { project, tasks: items.filter((i) => i.kind === 'tache' && i.status === 'a_faire'), stories: items.filter((i) => i.kind === 'story'),
    named: items.filter((i) => i.kind === 'tache' && (i.status === 'a_faire' || i.status === 'a_verifier')), open: items };
}

/** Les tâches qu'une demande nomme (id, titre entre guillemets) dans un autre projet que celui du dépôt : le projet Money,
 *  sans dépôt à lui, travaillé dans aylabs-creator-studio. C'est elles qu'on suit et dont on rend compte (commentaire,
 *  statut), jamais une copie dans le projet du dépôt. null = rien de nommé ailleurs. */
/** `pickBacklog` avec les éléments ouverts de tous les projets lus dans Projets. */
export async function backlogFor(text: string, base: Scope | null): Promise<ReturnType<typeof pickBacklog>> {
  return pickBacklog(text, base, await listItems('status=open'), await listProjets());
}

export async function tasksNamedElsewhere(text: string, projectId: string | null): Promise<Awaited<ReturnType<typeof tasksForRepo>>> {
  return pickElsewhere(text, projectId, await listItems('status=open'), await listProjets());
}

type Scope = NonNullable<Awaited<ReturnType<typeof tasksForRepo>>>;
// « en pause » (statut de Projets, 28/12) n'est jamais prête : ni la nuit, ni « Lancer », ni nommée dans une demande
const ready = (i: ProjetItem) => i.kind === 'tache' && (i.status === 'a_faire' || i.status === 'a_verifier');
const citable = (i: ProjetItem) => ready(i) || (i.kind === 'tache' && i.status === 'en_cours');
/** Ce que le Tech lead peut recevoir d'un projet (comme `tasksForRepo`), tiré des éléments ouverts de tous les projets. */
export function scopeOf(project: ProjetProject, items: ProjetItem[]): Scope {
  const own = items.filter((i) => i.projectId === project.id);
  return { project, tasks: own.filter((i) => i.kind === 'tache' && i.status === 'a_faire'), stories: own.filter((i) => i.kind === 'story'), named: own.filter(ready), open: own };
}

export function pickElsewhere(text: string, projectId: string | null, items: ProjetItem[], projets: ProjetProject[]): Awaited<ReturnType<typeof tasksForRepo>> {
  const hit = namedTasks(text, items.filter((i) => ready(i) && i.projectId !== projectId))[0];
  if (!hit) return null;
  const project = projets.find((p) => p.id === hit.projectId);
  return project ? scopeOf(project, items) : null;
}

/**
 * Le projet, la story et les tâches qu'une demande au Tech lead vise. Plusieurs projets ont une story au même titre
 * (« Depuis News » dans QG AyLabs, Homelab, Money…) : le 23/12, « Lancer » sur une tâche de Money prenait la story vide
 * d'un autre projet (« aucune tâche prête »), et une demande qui citait 4 tâches par leur id n'en recevait que 2.
 * Dans l'ordre : le projet nommé entre guillemets l'emporte sur celui du dépôt ; des tâches citées par leur id, elles
 * seules (même si une story est nommée), ici puis ailleurs ; une tâche nommée par son titre entre guillemets, elle seule ;
 * une story citée par son id, puis par son titre, dans ce projet seulement ; enfin une tâche nommée dans un autre projet. `base` = le projet du dépôt (`tasksForRepo`).
 */
export function pickBacklog(text: string, base: Scope | null, items: ProjetItem[], projets: ProjetProject[]): { all: Scope | null; story: ProjetItem | null; named: ProjetItem[]; paused?: ProjetItem[] } {
  let all = base;
  const scope = (projectId: string) => { const p = projets.find((x) => x.id === projectId); return p ? scopeOf(p, items) : null; };
  const quoted = byQuotedProject(text, projets.filter((p) => !p.archived));
  if (quoted && quoted.id !== all?.project.id) all = scopeOf(quoted, items);
  // une tâche citée par son id est prise même « en cours » (un premier lancement raté l'y a laissée) : le 25/12, la tâche
  // demandée était « en cours », le moteur l'ignorait et donnait à la place les 3 autres tâches de sa story
  const ids = all ? idNamed(text, all.open.filter(citable)) : [];
  if (ids.length) return { all, story: null, named: ids };
  // une tâche en pause citée par son id (28/12) : rien ne part, ni elle ni le reste de sa story ou du projet à sa place
  const paused = idNamed(text, items.filter((i) => i.kind === 'tache' && i.status === 'en_pause'));
  if (paused.length && !idNamed(text, items.filter(citable)).length) return { all, story: null, named: [], paused };
  const far = idNamed(text, items.filter((i) => citable(i) && i.projectId !== all?.project.id))[0];
  const there = far && scope(far.projectId);
  if (there) return { all: there, story: null, named: idNamed(text, there.open.filter(citable)) };
  const storyId = items.find((i) => i.kind === 'story' && text.includes(i.id));
  if (storyId && storyId.projectId !== all?.project.id) all = scope(storyId.projectId) ?? all;
  const named = all ? namedTasks(text, all.named) : [];
  if (named.length) return { all, story: null, named };
  // plusieurs stories citées par leur titre (et pas « tout le projet ») : leurs tâches, story après story
  const several = all && !wantsAll(text) ? quotedStories(text, all.stories) : [];
  if (all && several.length > 1 && several.some((s) => all!.tasks.some((t) => t.parentId === s.id))) return { all, story: null, named: several.flatMap((s) => all!.tasks.filter((t) => t.parentId === s.id)) };
  const story = all ? ((wantsAll(text) ? undefined : all.stories.find((s) => text.includes(s.id))) ?? namedStory(text, all.stories)) : null;
  if (story) return { all, story, named: [] };
  const other = pickElsewhere(text, all?.project.id ?? null, items, projets);
  return other ? { all: other, story: null, named: namedTasks(text, other.named) } : { all, story: null, named: [] };
}

/** La tâche qu'une suite vise (« fais aussi le filtre pour les tâches à valider », juste après la livraison) : la tâche
 *  « à valider » du projet modifiée le plus récemment, depuis moins de `hours` heures. « En cours » n'est jamais prise :
 *  un chantier y travaille encore. */
export function followUpTask(items: ProjetItem[], now = Date.now(), hours = 24): ProjetItem | null {
  const when = (i: ProjetItem) => Date.parse(i.updatedAt ?? '') || 0;
  return items.filter((i) => i.kind === 'tache' && (i.status === 'a_valider' || i.status === 'fait') && now - when(i) < hours * 3600_000)
    .sort((a, b) => when(b) - when(a))[0] ?? null;
}

/** Un titre de tâche tiré d'une demande : la première phrase, sans l'en-tête « Dans le projet « … » : ». */
export function titleFromAsk(text: string): string {
  // « Projet Money, story « Lancement de Money » : fais la tâche « Relier … » (id …) » → « Relier … »
  const t = text.replace(/^\s*(dans\s+)?(le\s+)?projet\s*(?:[«“"][^»”"]*[»”"]|[^,:«“"]{1,60}(?=\s*[,:]))\s*(?:,\s*(?:la\s+)?story\s*[«“"][^»”"]*[»”"]\s*)?[:,]?\s*/i, '').replace(/\s+/g, ' ').trim();
  const task = /^(?:fais|faire|termine|reprends)\s+la\s+t[âa]che\s*[«“"]\s*([^«»“”"]{2,200}?)\s*[»”"]/i.exec(t)?.[1];
  if (task) return task.charAt(0).toUpperCase() + task.slice(1);
  const first = (/^(.{8,}?[.!?])(\s|$)/.exec(t)?.[1] ?? t).replace(/[.!]$/, '');
  const cut = first.length > 120 ? `${first.slice(0, 119).replace(/\s+\S*$/, '')}…` : first;
  return cut.charAt(0).toUpperCase() + cut.slice(1);
}

/** Aucune tâche prête pour une demande qui en parle : jamais d'erreur « aucune tâche prête ». Une suite sur une tâche qui
 *  vient d'être livrée la rouvre (commentaire avec la demande, « à faire ») ; sinon la demande devient une tâche du projet.
 *  Renvoie la tâche à donner au Tech lead et ce que la Cheffe de projet en a fait. */
export async function followUp(all: { project: ProjetProject; open: ProjetItem[] }, text: string, author: string): Promise<{ task: ProjetItem; how: string }> {
  const prev = followUpTask(all.open);
  const said = `Suite demandée par Aymeric : « ${text.slice(0, 2000)} »`;
  if (prev) {
    await comment(prev.id, author, said, 'a_faire');
    return { task: { ...prev, status: 'a_faire', comments: [...(prev.comments ?? []), { author, text: said, at: new Date().toISOString() }] }, how: `rouvre la tâche « ${prev.title} » (une suite)` };
  }
  // une tâche de suivi va dans la story de la tâche d'origine quand la demande en nomme une (jamais une tâche sans story à côté)
  const parentId = storyOfOrigin(text, all.open);
  const item = await addTask({ projectId: all.project.id, title: titleFromAsk(text), description: text.slice(0, 4000), ...(parentId ? { parentId } : {}) });
  return { task: { ...item, status: 'a_faire' }, how: `note la demande comme une tâche de ${all.project.name}` };
}

/** La story où ranger une tâche de suivi : celle de la tâche d'origine que la demande nomme (id, titre entre guillemets),
 *  sinon la story nommée. null = on ne sait pas. */
export function storyOfOrigin(text: string, items: ProjetItem[]): string | null {
  const origin = namedTasks(text, items.filter((i) => i.kind === 'tache'))[0];
  if (origin?.parentId) return origin.parentId;
  return namedStory(text, items.filter((i) => i.kind === 'story'))?.id ?? null;
}

/** Un commentaire qui pose vraiment une question à Aymeric (un « ? » hors des adresses et du code, « dis-moi », « à toi de
 *  choisir »…). Sans question, « à vérifier » ne dit pas « ses questions t'y attendent ». */
export function hasQuestion(text: string): boolean {
  const t = text.replace(/`[^`]*`/g, ' ').replace(/\bhttps?:\/\/\S+/g, ' ');
  return /\?/.test(t) || /\b(dis[- ]moi|à toi de (choisir|trancher|décider|me dire)|à trancher|tu préfères|tu veux que|confirme[- ]moi|ton choix|ta réponse)\b/i.test(t);
}

/** Les auteurs de commentaires qui ne sont pas Aymeric : les agents du moteur (sous leur nom), Claude, les relais. */
const AGENT_AUTHORS = ['Tech lead', 'Développeur', 'Cheffe de projet', 'Chef de projet', 'Sysadmin', 'Mécano', 'Veilleur', 'Déployeur', 'Domoticien', 'Le Domoticien', 'Stagiaire', 'Améliorateur'];
export function byAymeric(author: string, agents: string[] = []): boolean {
  const a = author.trim().toLowerCase();
  if (a === 'aymeric') return true;
  return !!a && !/claude|relay[ée]/i.test(a) && ![...AGENT_AUTHORS, ...agents].some((n) => n.toLowerCase() === a);
}

/**
 * Une tâche livrée qu'Aymeric a repassée « à faire » pour demander pourquoi elle n'est pas à valider, ou juste dire « ok go » :
 * son dernier commentaire (le dernier du fil) est d'Aymeric et ne fait que ça, et le dernier compte rendu d'un agent avant lui
 * cite un commit (« Fait dans le commit 719ffac », « Commit c7aba3f : … »). Elle ne repart pas au Tech lead : elle passe
 * « fait » (DONE) avec une réponse d'une ligne. Rend le commit, ou null. « ok go » sous un compte rendu qui posait une question
 * est une réponse à cette question : la tâche repart.
 */
export function deliveredCommit(task: Pick<ProjetItem, 'comments'>, agents: string[] = []): string | null {
  const cs = task.comments ?? [];
  const last = cs.at(-1);
  if (!last || !byAymeric(last.author, agents)) return null;
  const said = last.text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, "'").replace(/["«»“”]/g, ' ').replace(/\s+/g, ' ').trim();
  // seulement le statut : « pourquoi le tri n'est pas fait ? » est un reproche, la tâche repart
  const why = /\bpourquoi\b.*\b(pas|plus)\b.*\b(a valider|validee?s?)\b/.test(said);
  const ok = /^(ok|okay|oki|go|oui|d'accord|dac|ca marche|parfait|top|super|merci|vu|valide)( (ok|go|merci|top|oui|c'est bon|parfait))*[ !.]*$/.test(said);
  if (!why && !ok) return null;
  // le dernier compte rendu d'un agent avant lui (pas un « Je m'y mets » ni un « Pas faite cette fois »)
  const report = cs.slice(0, -1).reverse().find((c) => !byAymeric(c.author, agents) && !/^\s*(je m'y mets|pas faite cette fois)/i.test(c.text.replace(/[’]/g, "'")));
  if (!report || (ok && hasQuestion(report.text))) return null;
  const hit = /\bcommits?\b[^0-9a-f\n]{0,20}`?([0-9a-f]{7,40})\b/i.exec(report.text);
  return hit ? hit[1]!.toLowerCase() : null;
}
/**
 * Les tâches restées « en cours » sans personne dessus (25/12 : 04facd15, laissée « en cours » par un premier lancement
 * raté, n'était plus jamais donnée au Tech lead). Bloquée = « en cours » depuis plus de `hours` heures (dernier
 * changement ou commentaire ; un chantier dure 90 min au plus), et aucun chantier du moteur en cours (`active`) dans le
 * dépôt de son projet ni sur une demande qui la cite. Le moteur les reprend (`stuckCommit`) avant chaque dépilage.
 */
export function stuckTasks(items: ProjetItem[], projects: ProjetProject[], active: { repo: string; text: string }[], now = Date.now(), hours = 2): ProjetItem[] {
  const repoOf = new Map(projects.map((p) => [p.id, p.folder?.trim().replace(/\/+$/, '').split('/').at(-1) ?? null]));
  const last = (i: ProjetItem) => Math.max(Date.parse(i.updatedAt ?? '') || 0, ...(i.comments ?? []).map((c) => Date.parse(c.at) || 0));
  return items.filter((i) => i.kind === 'tache' && i.status === 'en_cours' && now - last(i) > hours * 3600_000
    && !active.some((a) => (repoOf.get(i.projectId) && a.repo === repoOf.get(i.projectId)) || idNamed(a.text, [i]).length));
}
/** Le commit qui livre une tâche bloquée « en cours » : le plus récent cité par un compte rendu d'agent (« commit e403c27 »),
 *  hors « Je m'y mets » / « Pas faite cette fois ». null = rien de livré : elle repasse « à faire ». */
export function stuckCommit(task: Pick<ProjetItem, 'comments'>, agents: string[] = []): string | null {
  for (const c of [...(task.comments ?? [])].reverse()) {
    if (byAymeric(c.author, agents) || /^\s*(je m'y mets|pas faite cette fois)/i.test(c.text.replace(/[’]/g, "'"))) continue;
    const hit = /\bcommits?\b[^0-9a-f\n]{0,20}`?([0-9a-f]{7,40})\b/i.exec(c.text);
    if (hit) return hit[1]!.toLowerCase();
  }
  return null;
}
/** Le commentaire d'une tâche bloquée remise « à faire ». */
export const stuckNote = (hours: number) => `Remise « à faire » : restée « en cours » plus de ${hours} h sans chantier qui y travaille (lancement raté ou coupé). Elle repart au prochain dépilage.`;

/** L'id court d'une tâche (8 premiers caractères d'un UUID), celui que chaque commit qui la livre cite (« (tâche 3e91a7e8) »).
 *  null pour un id qui n'est pas un UUID : trop court ou trop vague pour être cherché dans les messages de commit. */
export const shortId = (id: string): string | null => /^[0-9a-f]{8}-/i.test(id) ? id.slice(0, 8).toLowerCase() : null;
/** Les arguments de `git log` qui trouvent le dernier commit de main dont le message cite l'id court de la tâche
 *  (texte exact, casse ignorée). null = id pas cherchable. */
export const taskCommitArgs = (dir: string, id: string): string[] | null => {
  const short = shortId(id);
  return short ? ['-C', dir, 'log', '-1', '--format=%h', '-i', '-F', `--grep=${short}`, 'HEAD'] : null;
};

/** La réponse posée dans la tâche quand elle passe « fait » (DONE) sans repartir au Tech lead. */
export const deliveredReply = (commit: string) => DONE === 'a_valider' ? `Livrée par le commit ${commit} : elle aurait dû passer à valider, c'est corrigé.` : `Livrée par le commit ${commit} : elle est faite.`;

/** Les tâches que la demande nomme : par leur id, sinon par leur titre entre guillemets (« fais la tâche « … » »).
 *  Rien de nommé = []. Le 19/12, une seule tâche demandée, les 3 de sa story données (deux étaient « à valider »). */
/** Les tâches citées par leur id entier, ou ses 8 premiers caractères (« la tâche fb735fa1 », comme Projets et la Cheffe
 *  de projet l'abrègent). */
export function idNamed<T extends { id: string }>(text: string, tasks: T[]): T[] {
  const short = new Set([...text.matchAll(/\b([0-9a-f]{8})\b/g)].map((m) => m[1]!));
  return tasks.filter((t) => text.includes(t.id) || (/^[0-9a-f]{8}-/.test(t.id) && short.has(t.id.slice(0, 8))));
}

export function namedTasks<T extends { id: string; title: string }>(text: string, tasks: T[]): T[] {
  const byId = idNamed(text, tasks);
  if (byId.length) return byId;
  const out: T[] = [];
  for (const m of text.matchAll(/[«“"]\s*([^«»“”"]{2,300}?)\s*[»”"]/g)) {
    const quoted = stems(m[1]!).join(' ');
    const hit = quoted && tasks.find((t) => stems(t.title).join(' ') === quoted);
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

/** Le dépôt que la demande désigne par Projets : une story qu'elle nomme, sinon le nom d'un projet (« le projet QG AyLabs »). */
export async function repoFromProjets(text: string, repos: string[]): Promise<string | null> {
  return pickRepo(text, repos, await listProjets(), await listItems('status=open'));
}

/** Le mot « projet » de tous les jours (« Dans le projet « Money » », « Cheffe de projet », « les projets ») retiré :
 *  seul « Projets », le nom propre de l'appli, reste. Le 20/12, « Dans le projet « Money » » ouvrait ~/Git/projets. */
export const withoutProjetWord = (text: string) =>
  text.replace(/(\b(?:les|des|mes|tes|ses|nos|vos|ces|aux|leurs|tous)\s+)?\b([Pp]rojets?)\b/g, (_m, art: string | undefined, w: string) => (!art && w === 'Projets' ? w : ' '));

/**
 * Le dépôt d'un projet de Projets nommé par la demande, dans l'ordre : le projet entre guillemets (bouton « Lancer »),
 * une tâche nommée (id, titre entre guillemets), une story nommée, puis le nom d'un projet. Le dépôt d'un projet :
 * son `folder` (~/Git/<repo>), sinon le dépôt qui porte son id (Money : pas de `folder`, mais ~/Git/money).
 */
export function pickRepo(text: string, repos: string[], all: ProjetProject[], items: ProjetItem[]): string | null {
  const repoOf = (p: ProjetProject) => { const r = p.folder?.replace(/^~\/Git\//, '') ?? p.id; return r && repos.includes(r) ? r : null; };
  const projets = all.filter((p) => !p.archived && repoOf(p));
  const of = (projectId: string) => { const p = projets.find((x) => x.id === projectId); return p ? repoOf(p) : null; };
  // « le projet « Projets » » (bouton Lancer de Projets, demande relayée) : le projet nommé entre guillemets l'emporte sur tout
  const named = byQuotedProject(text, projets);
  if (named) return repoOf(named);
  // une tâche nommée (« fais la tâche « … » (id fb735fa1) ») : le dépôt de son projet
  const task = namedTasks(text, items.filter((i) => i.kind === 'tache' && of(i.projectId)))[0];
  if (task) return of(task.projectId);
  const story = namedStory(text, items.filter((s) => s.kind === 'story' && of(s.projectId)));
  if (story) return of(story.projectId);
  // le projet au nom le plus long que la demande contient ; à égalité (« une todo dans Bonap »), c'est au modèle de trancher
  const said = new Set(stems(withoutProjetWord(text)));
  const hits = projets.map((p) => ({ p, n: stems(p.name).length })).filter(({ p, n }) => n && stems(p.name).every((w) => said.has(w))).sort((a, b) => b.n - a.n);
  return hits.length && (hits.length === 1 || hits[0]!.n > hits[1]!.n) ? repoOf(hits[0]!.p) : null;
}

/** La liste donnée au Développeur (avec les questions déjà posées et les réponses d'Aymeric), et comment rendre compte. */
/** Au plus tant de tâches par chantier (la consigne du Tech lead les détaille toutes). */
export const MAX_TACHES = 40;
const rankIn = (stories: { id: string }[]) => (t: ProjetItem) => { const i = stories.findIndex((s) => s.id === t.parentId); return i < 0 ? stories.length : i; };
/** Les tâches d'un dépilage rangées story après story (ordre de Projets, sans story à la fin), coupées à `max` : `cut` =
 *  celles qui attendent le prochain dépilage, dites dans le compte rendu (jamais oubliées en silence). */
export function planBacklog(tasks: ProjetItem[], stories: { id: string }[], max = MAX_TACHES): { given: ProjetItem[]; cut: ProjetItem[] } {
  const rank = rankIn(stories);
  const sorted = [...tasks].sort((a, b) => rank(a) - rank(b));
  return { given: sorted.slice(0, max), cut: sorted.slice(max) };
}
/** « Suggestions d’amélioration 19 · Depuis News 4 · sans story 1 » : les tâches par story, dans l'ordre de Projets. */
export function byStory(tasks: ProjetItem[], stories: { id: string; title: string }[]): string {
  const count = new Map<string | null, number>();
  for (const t of tasks) { const k = stories.some((s) => s.id === t.parentId) ? t.parentId : null; count.set(k, (count.get(k) ?? 0) + 1); }
  return [...stories.filter((s) => count.has(s.id)).map((s) => `${s.title} ${count.get(s.id)}`), ...(count.has(null) ? [`sans story ${count.get(null)}`] : [])].join(' · ');
}
/** La ligne du compte rendu d'un dépilage : « 23 annoncées, 21 traitées », puis ce qui n'a pas été pris et pourquoi. */
export function backlogLine(announced: ProjetItem[], handled: number, cut: ProjetItem[], stories: { id: string; title: string }[]): string {
  const per = byStory(announced, stories);
  const head = `${announced.length} annoncée${announced.length > 1 ? 's' : ''}${per.includes(' · ') ? ` (${per})` : ''}, ${handled} traitée${handled > 1 ? 's' : ''}.`;
  return cut.length ? `${head} Pas prises cette fois (plus de ${MAX_TACHES} par chantier, elles restent « à faire » pour le prochain dépilage) : ${cut.map((t) => t.title).join(' · ')}.` : head;
}

export function tasksBrief(p: { project: ProjetProject; tasks: ProjetItem[]; stories: ProjetItem[]; story?: ProjetItem | null }): string {
  const story = (id: string | null) => p.stories.find((s) => s.id === id)?.title;
  // story après story (dans l'ordre de Projets), les tâches sans story à la fin
  const rank = rankIn(p.stories);
  const tasks = p.story ? p.tasks : [...p.tasks].sort((a, b) => rank(a) - rank(b));
  const lines = tasks.slice(0, MAX_TACHES).map((t) => {
    const thread = (t.comments ?? []).map((c) => `  > ${c.author} : ${c.text.replace(/\s+/g, ' ').slice(0, 800)}`).join('\n');
    return `- [${t.id}] ${t.title}${story(t.parentId) ? ` (story « ${story(t.parentId)} »)` : ''}${t.description ? `\n  ${t.description.replace(/\s+/g, ' ').slice(0, 800)}` : ''}${thread ? `\n  Échanges précédents (tiens compte des réponses d'Aymeric) :\n${thread}` : ''}`;
  });
  return `Les tâches prêtes du projet « ${p.project.name} » dans l'appli Projets :
${lines.join('\n') || '(aucune)'}

${p.story ? `C'est le chantier de la story « ${p.story.title} »${p.story.description ? ` (${p.story.description.replace(/\s+/g, ' ').slice(0, 600)})` : ''} : prends toutes ses tâches ci-dessus, une par une, avec un commit par tâche.` : `C'est le chantier du projet « ${p.project.name} »${byStory(tasks, p.stories).includes(' · ') ? ` (${byStory(tasks, p.stories)})` : ''} : toutes ses stories ouvertes, story après story, une tâche à la fois, avec un commit par tâche (si la demande ne vise qu’un thème, seulement les tâches de ce thème).`}
Chaque commit qui livre une tâche cite son id court (les 8 premiers caractères de l'id) dans son message, par exemple « (tâche ${shortId(tasks[0]?.id ?? '') ?? '3e91a7e8'}) » : le moteur s'en sert pour la passer « ${DONE_WORD} » même sans compte rendu.
Une tâche qui touche une autre appli que ce dépôt, un accès ou un service extérieur : fais ce qui est possible ici, puis mets-la à vérifier avec tes questions.
Un défaut repéré en chemin et non corrigé (hors périmètre), ou une vérification qui reste à faire : ne sors pas du périmètre, mais note-le en tâche par une ligne DEFAUT_NOTE (voir plus haut), en plus du compte rendu.
S'il te manque une information pour finir une tâche (un choix, un accès, une précision), ne devine pas : fais ce que tu peux, puis pose tes questions.
Ne t'arrête pas parce que certaines sont déjà faites : signale-les, puis fais les autres.
Le compte rendu, lignes TACHE_ comprises, est toujours en français, même si le code ou les outils parlent anglais.
À la toute fin de ton compte rendu, une ligne pour CHAQUE tâche ci-dessus, sans en oublier, exactement sous l'une de ces formes :
TACHE_FAITE: <id> | <ce que tu as fait pour elle et son commit, en une ou deux phrases>
TACHE_A_VERIFIER: <id> | <ce qui reste et tes questions pour Aymeric, en une ou deux phrases>
TACHE_DEJA_FAITE: <id> | <hash du commit déjà sur main qui la fait>
TACHE_PAS_FAITE: <id> | <pourquoi tu ne l'as pas faite cette fois, en une phrase>
(id = celui entre crochets ci-dessus). Une tâche déjà faite par un commit précédent : vérifie-le dans le code, puis la ligne
TACHE_DEJA_FAITE avec ce commit (elle passe à fait sans nouveau commit). TACHE_PAS_FAITE : elle repasse à faire.`;
}

export interface Report { done: string[]; notes: Record<string, string>; check: { id: string; text: string }[]; already: { id: string; commit: string }[]; skipped: { id: string; text: string }[] }
/** Ce que le Développeur dit avoir fait, parmi les tâches qu'on lui a données. */
export function readReport(report: string, given: Set<string>): Report {
  const out: Report = { done: [], notes: {}, check: [], already: [], skipped: [] };
  const clean = (s: string) => s.trim().replace(/^\[|\]$/g, '');
  for (const m of report.matchAll(/^\s*TACHE_FAITE\s*:\s*([^|\n]+)(?:\|\s*(.+))?$/gim)) {
    const id = clean(m[1]!);
    if (given.has(id) && !out.done.includes(id)) { out.done.push(id); if (m[2]?.trim()) out.notes[id] = m[2].trim().slice(0, 2000); }
  }
  for (const m of report.matchAll(/^\s*TACHE_A_VERIFIER\s*:\s*([^|\n]+)\|\s*(.+)$/gim)) {
    const id = clean(m[1]!), text = m[2]!.trim();
    if (given.has(id) && text && !out.done.includes(id) && !out.check.some((c) => c.id === id)) out.check.push({ id, text: text.slice(0, 4000) });
  }
  const taken = (id: string) => out.done.includes(id) || out.check.some((c) => c.id === id) || out.already.some((a) => a.id === id);
  for (const m of report.matchAll(/^\s*TACHE_DEJA_FAITE\s*:\s*([^|\n]+)\|\s*`?([0-9a-f]{7,40})`?/gim)) {
    const id = clean(m[1]!);
    if (given.has(id) && !taken(id)) out.already.push({ id, commit: m[2]!.toLowerCase() });
  }
  for (const m of report.matchAll(/^\s*TACHE_PAS_FAITE\s*:\s*([^|\n]+)\|\s*(.+)$/gim)) {
    const id = clean(m[1]!), text = m[2]!.trim();
    if (given.has(id) && text && !taken(id) && !out.skipped.some((x) => x.id === id)) out.skipped.push({ id, text: text.slice(0, 300) });
  }
  return out;
}
/** Ajoute au compte rendu ce que la Cheffe de projet a établi pour les tâches dont le Développeur n'a rien dit. */
export function mergeReport(r: Report, extra: Report, hasCommits: boolean): void {
  const known = (id: string) => r.done.includes(id) || r.check.some((c) => c.id === id) || r.already.some((a) => a.id === id) || r.skipped.some((x) => x.id === id);
  if (hasCommits) for (const id of extra.done) if (!known(id)) { r.done.push(id); if (extra.notes[id]) r.notes[id] = `${extra.notes[id]} (établi par la Cheffe de projet)`; }
  for (const c of extra.check) if (!known(c.id)) r.check.push({ id: c.id, text: `${c.text} (établi par la Cheffe de projet)` });
  for (const x of extra.skipped) if (!known(x.id)) r.skipped.push(x);
}

/** Le compte rendu, sans ces lignes. */
export const stripReport = (s: string) => s.replace(/^\s*TACHE_(FAITE|A_VERIFIER|DEJA_FAITE|PAS_FAITE)\s*:.*$/gim, '').replace(/\n{3,}/g, '\n\n').trim();

const patch = (id: string, body: unknown) => projets<ProjetItem>('PATCH', `/api/items/${encodeURIComponent(id)}`, body);
/** Le Développeur les prend : « en cours ». */
/** Le Développeur les prend : « en cours », avec un commentaire qui dit quelle demande il traite. Rend les échecs. */
export async function startTasks(ids: string[], author = 'Développeur', ask = ''): Promise<string[]> {
  const failed: string[] = [];
  for (const id of ids) {
    await comment(id, author, `Je m'y mets${ask ? ` (demande : « ${ask.replace(/\s+/g, ' ').slice(0, 200)} »)` : ''}.`, 'en_cours')
      .catch(() => patch(id, { status: 'en_cours' })).catch(() => failed.push(id));
  }
  return failed;
}
/** Le résultat : finies → « fait » (DONE), bloquées → « à vérifier » avec ses questions, pas touchées → « à faire ». */
/**
 * Chaque tâche reçoit un commentaire qui dit ce qui a été fait (et le commit, la mise en ligne), pour qu'Aymeric vérifie.
 * `extra` : la ligne commune ajoutée à chaque tâche finie (commits, Déployeur). Rien n'échoue en silence : `failed` liste
 * les tâches que Projets n'a pas pu mettre à jour.
 */
export async function settleTasks(r: Report, taken: string[], author: string, extra = '', before: Map<string, ProjetItem['status']> = new Map()): Promise<{ done: string[]; check: string[]; asked: string[]; left: string[]; failed: string[] }> {
  const done: string[] = [], check: string[] = [], asked: string[] = [], left: string[] = [], failed: string[] = [];
  const tail = extra ? `\n\n${extra}` : '';
  for (const id of r.done) {
    const old = r.already.find((a) => a.id === id);
    const text = r.notes[id] ? `Fait : ${r.notes[id]}` : old ? `Déjà faite par le commit ${old.commit}, vérifié sur main.` : 'Fait.';
    await comment(id, author, `${text}${old ? '' : tail}${DONE_TAIL}`, DONE).then((i) => done.push(i.title), () => failed.push(id));
  }
  for (const c of r.check) {
    // `asked` : celles dont le commentaire pose vraiment une question (les autres attendent un regard, pas une réponse)
    await comment(c.id, author, c.text, 'a_verifier').then((i) => (hasQuestion(c.text) ? asked : check).push(i.title), () => failed.push(c.id));
  }
  // pas faites : leur statut d'avant (« à faire », ou « à vérifier » si elle y était), avec la raison donnée, ou « sans compte
  // rendu » s'il n'en a rien dit ; jamais un recul d'une tâche « à valider »
  for (const id of taken) {
    if (r.done.includes(id) || r.check.some((c) => c.id === id)) continue;
    const why = r.skipped.find((x) => x.id === id)?.text ?? 'sans compte rendu du Développeur';
    const back = before.get(id) === 'a_verifier' || before.get(id) === 'a_valider' ? before.get(id)! : 'a_faire';
    await comment(id, author, `Pas faite cette fois : ${why}.`, back).then((i) => left.push(`${i.title} (${why})`), () => failed.push(id));
  }
  return { done, check, asked, left, failed };
}

// ── Défauts repérés pendant un chantier (29/12, tâche 9c9718c1) ────────────────────────────────────────────────────────
// Le 28/12, le Tech lead avait écrit « défaut antérieur, non corrigé » dans un compte rendu de nuit, sans tâche : perdu.
// Il note désormais chaque défaut hors périmètre par une ligne DEFAUT_NOTE ; le moteur la change en tâche dans le bon projet
// (story « Défauts repérés »), et signale un défaut cité dans le compte rendu sans cette ligne.
export const DEFAUTS_STORY = 'Défauts repérés';
/** La langue du compte rendu : Aymeric le lit en français sur Telegram (le 01/01 à 01:05, un compte rendu est sorti en anglais). */
export const LANGUE_RULES = `Ton compte rendu est toujours écrit en français, en entier, quelle que soit la langue du code, des commits, des outils,
des logs ou des rapports de ton équipe : Aymeric le lit en français sur son téléphone. Traduis ce que tu cites d'anglais
(garde tels quels les noms de fichiers, de commandes et les lignes TACHE_ / DEFAUT_NOTE / SUITE_DANS).`;

export const DEFAUT_RULES = `Un défaut repéré pendant le chantier que tu ne corriges pas (hors périmètre, antérieur) ou une vérification qui reste
à faire (« à voir à l'écran ») : ne le corrige pas, mais note-le en tâche, en plus de le dire dans le compte rendu, par une
ligne à la fin (3 au plus), le moteur la crée dans le bon projet de Projets :
DEFAUT_NOTE: <dossier dans ~/Git ou nom du projet dans Projets> | <titre court> | <le constat : où, ce qu'on voit, comment le revoir>`;

export interface Defaut { where: string; title: string; text: string }
/** Les défauts notés par le Tech lead (3 au plus, sans doublon de titre). */
export function readDefauts(report: string): Defaut[] {
  const out: Defaut[] = [];
  for (const m of report.matchAll(/^\s*DEFAUT_NOTE\s*:\s*([^|\n]+)\|\s*([^|\n]+)(?:\|\s*(.+))?$/gim)) {
    const where = m[1]!.trim().replace(/^~\/Git\//, '').replace(/\/$/, ''), title = m[2]!.trim().replace(/^[«“"]\s*|\s*[»”"]$/g, '').slice(0, 200);
    if (where && title && !out.some((d) => d.title.toLowerCase() === title.toLowerCase())) out.push({ where, title, text: (m[3] ?? '').trim().slice(0, 4000) });
  }
  return out.slice(0, 3);
}
export const stripDefauts = (s: string) => s.replace(/^\s*DEFAUT_NOTE\s*:.*$/gim, '').replace(/\n{3,}/g, '\n\n').trim();

/** Ce qui, dans un compte rendu, annonce un défaut laissé de côté. « par défaut » ne compte pas. */
const DEFAUT_HINT = /\bnon corrig|\bpas corrig|\breste[s]? à (voir|vérifier|essayer|regarder|corriger)\b|\bdéfauts? (antérieur|repéré|existant|vu|constaté|hors)|\bbug (antérieur|repéré|existant)/i;
/** Le filet : les phrases du compte rendu qui citent un défaut alors qu'aucune ligne DEFAUT_NOTE n'en a fait une tâche. */
export function defautsSansTache(report: string, notes: Defaut[]): string[] {
  if (notes.length) return [];
  return stripDefauts(report).split(/\n+|(?<=[.!?])\s+(?=[A-ZÀ-ÖØ-Ý«*-])/).map((s) => s.replace(/^[\s*>-]+/, '').trim())
    .filter((s) => s && !/^TACHE_/.test(s) && DEFAUT_HINT.test(s)).map((s) => s.slice(0, 240)).slice(0, 3);
}

/** Le projet d'un défaut : dossier ~/Git/<where>, nom ou id de projet ; sinon le projet du dépôt du chantier. */
export function defautProject(where: string, projects: ProjetProject[], repo: string): ProjetProject | null {
  const live = projects.filter((p) => !p.archived);
  const w = where.trim().toLowerCase();
  return live.find((p) => p.folder === `~/Git/${where}`) ?? live.find((p) => p.name.trim().toLowerCase() === w || p.id === where)
    ?? live.find((p) => p.folder === `~/Git/${repo}`) ?? null;
}

/** Crée les tâches des défauts (story « Défauts repérés » du projet, créée au besoin ; une tâche ouverte du même titre
 *  n'est pas refaite) et rend les lignes du compte rendu. */
export async function noteDefauts(defauts: Defaut[], repo: string, origin: string, author = 'Cheffe de projet'): Promise<string[]> {
  if (!defauts.length) return [];
  const [projects, open] = await Promise.all([listProjets(), listItems('status=open')]);
  const lines: string[] = [];
  for (const d of defauts) {
    const project = defautProject(d.where, projects, repo);
    if (!project) { lines.push(`« ${d.title} » pas noté : aucun projet « ${d.where} » dans Projets`); continue; }
    const mine = open.filter((i) => i.projectId === project.id);
    if (mine.some((i) => i.kind === 'tache' && i.title.trim().toLowerCase() === d.title.toLowerCase())) { lines.push(`« ${d.title} » (${project.name}, déjà notée)`); continue; }
    try {
      let story = mine.find((i) => i.kind === 'story' && i.title === DEFAUTS_STORY);
      if (!story) { story = await addTask({ projectId: project.id, kind: 'story', title: DEFAUTS_STORY, description: 'Les défauts repérés par le Tech lead pendant un chantier, laissés de côté (hors périmètre).' }); open.push(story); }
      const task = await addTask({ projectId: project.id, parentId: story.id, title: d.title, description: `${d.text || d.title}\n\nRepéré par le Tech lead pendant ${origin.slice(0, 300)}, noté par la ${author}.` });
      open.push(task);
      lines.push(`« ${d.title} » (${project.name})`);
    } catch (e) { lines.push(`« ${d.title} » pas noté (${(e as Error).message})`); }
  }
  return lines;
}
