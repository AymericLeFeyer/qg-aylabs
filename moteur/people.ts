// Les visites dans People. Comme pour Todo, l'agent n'a aucun outil : il termine sa réponse par un bloc
// ```visites``` (JSON) ; le moteur ne garde que ce qui est permis et valide (ajouter une visite ou une prise de
// nouvelles, modifier une visite), le fait avec le jeton des agents, puis confirme ce qui a vraiment été fait.
// Jamais de suppression : People refuse d'ailleurs toute suppression à ce jeton.

export interface NewVisit { contactIds: number[]; date?: string; kind: 'visit' | 'news'; note?: string }
/** Une visite à modifier : retrouvée par le proche et sa date actuelle (People ne montre pas d'id aux agents). */
export interface VisitChange { contactId: number; date: string; newDate?: string; kind?: 'visit' | 'news'; note?: string | null }
export interface PeopleActions { add: NewVisit[]; update: VisitChange[] }

export const PEOPLE_RULES = `## Agir sur People (tes proches)
Tu peux noter une visite (vous vous êtes vus) ou une prise de nouvelles (appel, message), et modifier une visite déjà notée :
uniquement quand Aymeric le demande clairement (« note que j'ai vu Paul hier », « j'ai appelé maman », « c'était samedi, pas dimanche »).
Pour ça, termine ta réponse par :
\`\`\`visites
{"add": [{"contactIds": [12, 34], "date": "2026-12-17", "kind": "visit", "note": "Resto à Lille"}],
 "update": [{"contactId": 12, "date": "2026-12-17", "newDate": "2026-12-16", "note": "Resto à Lille, avec les enfants"}]}
\`\`\`
- contactIds : les id des proches de la liste People ci-dessus (plusieurs si vous étiez ensemble). En cas de doute entre deux proches
  (même prénom), demande au lieu d'agir.
- date : AAAA-MM-JJ, calculée d'après la date du jour (absente = aujourd'hui). kind : "visit" (vus en vrai) ou "news" (nouvelles à distance).
- note : courte, seulement ce qu'il a dit.
- update : le proche et la date actuelle de la visite, puis seulement ce qui change (newDate, kind, note ; "note": null l'efface).
Ne supprime jamais rien. N'annonce jamais toi-même le résultat : le QG confirme sous ta réponse ce que People a vraiment accepté.`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = new Set(['visit', 'news']);

/** Sépare la réponse de son bloc de visites, et ne garde que des visites bien formées sur des proches connus. */
export function parsePeopleActions(raw: string, contactIds: Set<number>): { text: string; actions: PeopleActions } {
  const actions: PeopleActions = { add: [], update: [] };
  const m = /```visites\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```visites\s*[\s\S]*?```/gi, '').trim();
  if (!m) return { text, actions };
  let data: unknown;
  try { data = JSON.parse(m[1]!); } catch { return { text, actions }; }
  const o = (data && typeof data === 'object' ? data : {}) as { add?: unknown; update?: unknown };
  for (const v of Array.isArray(o.add) ? o.add.slice(0, 10) : []) {
    const x = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const ids = (Array.isArray(x.contactIds) ? x.contactIds : [x.contactId]).filter((n): n is number => Number.isInteger(n) && contactIds.has(n as number));
    if (!ids.length) continue;
    const visit: NewVisit = { contactIds: [...new Set(ids)].slice(0, 20), kind: x.kind === 'news' ? 'news' : 'visit' };
    if (typeof x.date === 'string' && DATE.test(x.date)) visit.date = x.date;
    if (typeof x.note === 'string' && x.note.trim()) visit.note = x.note.trim().slice(0, 2000);
    actions.add.push(visit);
  }
  for (const v of Array.isArray(o.update) ? o.update.slice(0, 10) : []) {
    const x = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    if (!Number.isInteger(x.contactId) || !contactIds.has(x.contactId as number) || typeof x.date !== 'string' || !DATE.test(x.date)) continue;
    const c: VisitChange = { contactId: x.contactId as number, date: x.date };
    if (typeof x.newDate === 'string' && DATE.test(x.newDate)) c.newDate = x.newDate;
    if (typeof x.kind === 'string' && KINDS.has(x.kind)) c.kind = x.kind as VisitChange['kind'];
    if (x.note === null || typeof x.note === 'string') c.note = x.note === null ? null : (x.note as string).trim().slice(0, 2000);
    if (c.newDate !== undefined || c.kind !== undefined || c.note !== undefined) actions.update.push(c);
  }
  return { text, actions };
}

type Call = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** Fait les visites demandées ; renvoie la confirmation, d'après ce que People a vraiment accepté. */
export async function runPeople(call: Call, actions: PeopleActions, names: Map<number, string>): Promise<string> {
  const who = (ids: number[]) => ids.map((id) => names.get(id) ?? `#${id}`).join(', ');
  const what = (k: 'visit' | 'news') => (k === 'news' ? 'nouvelles' : 'visite');
  const lines: string[] = [];
  for (const v of actions.add) {
    try {
      await call('POST', '/api/visits', { contact_ids: v.contactIds, date: v.date ?? null, kind: v.kind, note: v.note ?? null });
      lines.push(`Noté dans People : ${what(v.kind)} avec ${who(v.contactIds)}${v.date ? `, le ${v.date}` : ', aujourd’hui'}${v.note ? ` (${v.note})` : ''}`);
    } catch (e) { lines.push(`Pas fait : ${what(v.kind)} avec ${who(v.contactIds)} (${(e as Error).message})`); }
  }
  for (const c of actions.update) {
    const name = who([c.contactId]);
    try {
      const { visits } = await call<{ visits: { id: number; date: string; kind: string; note: string | null }[] }>('GET', `/api/contacts/${c.contactId}`);
      const same = visits.filter((v) => v.date === c.date);
      if (same.length !== 1) { lines.push(`Pas fait : ${same.length ? 'plusieurs visites' : 'aucune visite'} avec ${name} le ${c.date}`); continue; }
      const cur = same[0]!;
      // People remplace date, note et type ensemble : on repart de la visite actuelle
      await call('PUT', `/api/visits/${cur.id}`, { date: c.newDate ?? cur.date, kind: c.kind ?? cur.kind, note: c.note === undefined ? cur.note : c.note });
      lines.push(`Modifié dans People : visite avec ${name} du ${c.date}${c.newDate ? ` → le ${c.newDate}` : ''}${c.note !== undefined ? (c.note ? `, note « ${c.note} »` : ', note effacée') : ''}${c.kind ? `, ${what(c.kind)}` : ''}`);
    } catch (e) { lines.push(`Pas fait : visite avec ${name} du ${c.date} (${(e as Error).message})`); }
  }
  return lines.join('\n');
}
