// Les actions du Cuisinier sur le planning de Bonap (Mealie). Comme l'Intendant : l'agent n'a aucun outil, il termine
// sa réponse par un bloc ```repas``` (JSON) ; le moteur ne garde que ce qui est permis et valide (déplacer un repas
// planifié, en changer la recette, en ajouter un), le fait lui-même et confirme ce que Mealie a accepté.
// Jamais de suppression.

/** Un repas du planning, tel que Mealie le renvoie (les champs utiles pour le réécrire). */
export interface Meal {
  id: number; date: string; entryType: string; title?: string | null; text?: string | null;
  recipeId?: string | null; recipe?: { name?: string } | null; groupId?: string; userId?: string;
}
/** Une modification d'un repas planifié : seuls les champs présents changent. */
export interface MealChange { id: number; date?: string; entryType?: string; recipeId?: string; recipe?: string }
export interface NewMeal { date: string; entryType: string; recipeId?: string; recipe?: string; title?: string }
export interface RepasActions { update: MealChange[]; add: NewMeal[] }

export const ENTRY_TYPES = ['breakfast', 'lunch', 'dinner', 'side', 'snack', 'drink', 'dessert'] as const;
const TYPE_FR: Record<string, string> = { breakfast: 'petit-déjeuner', lunch: 'midi', dinner: 'soir', side: 'accompagnement', snack: 'goûter', drink: 'boisson', dessert: 'dessert' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const REPAS_RULES = `## Modifier le planning de Bonap
Tu peux déplacer un repas planifié, en changer la recette, ou en ajouter un : uniquement quand Aymeric le demande
clairement (« inverse », « décale », « mets … jeudi soir », « ajoute … »). Pour ça, termine ta réponse par :
\`\`\`repas
{"update": [{"id": 123, "date": "2026-12-19", "entryType": "lunch"}, {"id": 124, "recipe": "Lasagnes"}],
 "add": [{"date": "2026-12-20", "entryType": "dinner", "recipe": "Gratin dauphinois"}]}
\`\`\`
- id : celui d'un repas des « Repas prévus » ci-dessus. Seuls les champs qui changent : date (AAAA-MM-JJ), entryType, recipe.
- entryType : lunch (midi), dinner (soir), breakfast, side, snack, drink ou dessert.
- Inverser deux repas = deux update : chacun prend la date et l'entryType de l'autre.
- recipe : le nom exact d'une de ses recettes ci-dessus ; pour un repas sans recette (« restau », « restes »), "title" dans add.
En cas de doute sur le repas visé, demande au lieu d'agir. Ne supprime jamais rien. N'annonce jamais toi-même le résultat
(« c'est fait », « inversé ») : le QG confirme sous ta réponse ce que Bonap a vraiment accepté. Dis seulement ce que tu demandes (« Je les inverse. »).`;

/** Sépare la réponse de son bloc ```repas```, et ne garde que des actions bien formées sur des repas et recettes qui existent. */
export function parseRepas(raw: string, meals: Map<number, Meal>, recipes: Map<string, string>): { text: string; actions: RepasActions } {
  const actions: RepasActions = { update: [], add: [] };
  const m = /```repas\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```repas\s*[\s\S]*?```/gi, '').trim();
  if (!m) return { text, actions };
  let data: unknown;
  try { data = JSON.parse(m[1]!); } catch { return { text, actions }; }
  const o = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const recipe = (x: unknown) => (typeof x === 'string' ? recipes.get(x.trim().toLowerCase()) : undefined);
  const type = (x: unknown) => (typeof x === 'string' && (ENTRY_TYPES as readonly string[]).includes(x) ? x : undefined);
  for (const u of Array.isArray(o.update) ? o.update.slice(0, 10) : []) {
    const x = (u && typeof u === 'object' ? u : {}) as Record<string, unknown>;
    const id = typeof x.id === 'number' ? x.id : typeof x.id === 'string' && /^\d+$/.test(x.id) ? Number(x.id) : NaN;
    if (!meals.has(id)) continue;
    const c: MealChange = { id };
    if (typeof x.date === 'string' && DATE.test(x.date)) c.date = x.date;
    if (type(x.entryType)) c.entryType = type(x.entryType);
    const r = recipe(x.recipe);
    if (r) { c.recipeId = r; c.recipe = String(x.recipe).trim(); }
    if (Object.keys(c).length > 1) actions.update.push(c);
  }
  for (const a of Array.isArray(o.add) ? o.add.slice(0, 10) : []) {
    const x = (a && typeof a === 'object' ? a : {}) as Record<string, unknown>;
    if (typeof x.date !== 'string' || !DATE.test(x.date) || !type(x.entryType)) continue;
    const r = recipe(x.recipe);
    const title = typeof x.title === 'string' ? x.title.trim().slice(0, 200) : '';
    if (!r && !title) continue;
    actions.add.push(r ? { date: x.date, entryType: type(x.entryType)!, recipeId: r, recipe: String(x.recipe).trim() } : { date: x.date, entryType: type(x.entryType)!, title });
  }
  return { text, actions };
}

/** Le corps complet que Mealie attend pour réécrire un repas (PUT), avec les changements. */
export function mealBody(meal: Meal, c: MealChange) {
  return {
    id: meal.id, date: c.date ?? meal.date, entryType: c.entryType ?? meal.entryType, title: meal.title ?? '', text: meal.text ?? '',
    recipeId: c.recipeId ?? meal.recipeId ?? null, groupId: meal.groupId, userId: meal.userId,
  };
}

/** « Bœuf bourguignon (vendredi midi) » */
export const mealLabel = (name: string, date: string, entryType: string): string =>
  `${name} (${new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))} ${TYPE_FR[entryType] ?? entryType})`;

/** Fait les actions (`call` parle à Mealie) et renvoie la confirmation, d'après ce que Mealie a accepté. */
export async function runRepas(actions: RepasActions, meals: Map<number, Meal>, call: (method: string, path: string, body: unknown) => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  for (const c of actions.update) {
    const meal = meals.get(c.id)!, body = mealBody(meal, c);
    const before = meal.recipe?.name ?? meal.title ?? 'Repas';
    try {
      await call('PUT', `/api/households/mealplans/${c.id}`, body);
      lines.push(`Modifié : ${mealLabel(before, meal.date, meal.entryType)} → ${mealLabel(c.recipe ?? before, body.date, body.entryType)}`);
    } catch (e) { lines.push(`Pas fait : ${before} (${(e as Error).message})`); }
  }
  for (const a of actions.add) {
    const name = a.recipe ?? a.title ?? 'Repas';
    try {
      await call('POST', '/api/households/mealplans', { date: a.date, entryType: a.entryType, ...(a.recipeId ? { recipeId: a.recipeId } : { title: a.title }) });
      lines.push(`Ajouté : ${mealLabel(name, a.date, a.entryType)}`);
    } catch (e) { lines.push(`Pas fait : ${name} (${(e as Error).message})`); }
  }
  return lines.join('\n');
}
