// Le planning de Creator Studio. Comme pour Todo, l'agent n'a aucun outil : il termine sa réponse par un bloc
// ```planning``` (JSON) ; le moteur ne garde que ce qui est permis et valide, le fait, puis confirme ce que
// Creator Studio a vraiment accepté. Permis : donner une heure à une tâche Todo (ou la retirer), déplacer un
// créneau de travail pas encore fait, poser un créneau sur une ligne de la pile, poser un rendez-vous. Un rendez-vous
// déjà dans l'agenda (perso ou couple) se renomme, se déplace ou se supprime seulement si la demande d'Aymeric le dit
// (`askedFor`). Rien d'autre ne se supprime.
import { STUDIO } from './script.ts';

export interface PlaceTask { todoId: string; date: string; startTime: string; minutes: number }
export interface MoveSlot { slotId: string; date: string; startTime: string; endTime: string }
export interface PlaceItem { itemId: string; date: string; startTime: string; minutes?: number }
/** Un rendez-vous à poser dans l'agenda : « perso » (ton agenda Google), « couple » (Aymeric & Émilie). */
export interface Appointment { summary: string; date: string; startTime: string; endTime: string; calendar: 'perso' | 'couple'; description?: string }
/** Un rendez-vous déjà dans l'agenda, à renommer ou à déplacer (seuls les champs donnés changent). */
export interface EditEvent { eventId: string; summary?: string; date?: string; startTime?: string; endTime?: string }
export interface PlanningActions { place: PlaceTask[]; unplace: string[]; move: MoveSlot[]; work: PlaceItem[]; rdv: Appointment[]; edit?: EditEvent[]; remove?: string[]; skipped?: string[] }
/** Les agendas où un rendez-vous peut aller (Creator Studio refuse les autres). */
export const AGENDAS: Record<Appointment['calendar'], string> = { perso: 'calendar.lefeyer_aymeric_gmail_com', couple: 'calendar.aymeric_emilie' };

/** Ce que le planning lu juste avant contient : seulement ces id sont acceptés. */
export interface PlanningKnown {
  tasks: Map<string, { title: string; dueDate: string | null; minutes: number | null }>;
  slots: Map<string, string>;
  items: Map<string, string>;
  /** les rendez-vous des agendas perso et couple : uid → ce qu'il faut pour le retrouver */
  events?: Map<string, KnownEvent>;
}
export interface KnownEvent { uid: string; calendarId: string; summary: string; date: string; start: string | null; end: string | null }
const hm = (m: unknown) => (typeof m === 'number' ? `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : null);
/** Le libellé d'un agenda où le Stagiaire peut agir, ou null. */
export const agendaOf = (calendarId: string) => (Object.entries(AGENDAS).find(([, v]) => v === calendarId)?.[0] ?? null) as Appointment['calendar'] | null;

export const PLANNING_RULES = `## Agir sur ton planning (Creator Studio)
Tu peux organiser la journée d'Aymeric dans le planning de Creator Studio, uniquement quand il le demande
(« place mes todo », « mets l'appel à 15 h », « décale le tournage à 14 h », « cale le montage cet aprèm ») :
- place : donner une heure à une tâche Todo de l'agenda ci-dessus (son id). minutes : sa durée (celle de la tâche, sinon une estimation raisonnable, 5 à 720).
  Une date autre que son échéance déplace aussi l'échéance dans Todo.
- unplace : retirer l'heure d'une tâche (elle reste sous son jour).
- move : déplacer un créneau de travail pas encore fait (son id) : date, startTime et endTime.
- work : poser un créneau sur une ligne de la pile de travail (son id) : date, startTime, minutes.
- edit : renommer ou déplacer un rendez-vous DÉJÀ dans l'agenda perso ou couple (son id, donné dans l'agenda ci-dessus
  entre crochets) : summary (nouveau titre) et/ou date, startTime, endTime. Seulement s'il le demande (« renomme-le en
  test 3 », « décale le resto à 20 h »).
- remove : supprimer un rendez-vous de l'agenda perso ou couple (son id), SEULEMENT s'il le demande explicitement
  (« supprime », « annule le rendez-vous », « enlève-le de l'agenda »).
  Retrouve le bon : agenda, date, heure, titre (« le », « celui-là » = celui de la conversation). S'il y a un doute entre
  plusieurs rendez-vous, n'agis pas : pose la question en citant les candidats (date, heure, titre).
- rdv : poser un RENDEZ-VOUS dans son agenda (resto, appel, rendez-vous médical, sortie : à une heure fixe, avec
  quelqu'un ou ailleurs) : summary, date, startTime, endTime (1 h si rien n'est dit), calendar « perso » (par défaut)
  ou « couple » (ce qu'il fait avec Émilie), description facultative. Un rendez-vous va dans l'agenda, PAS dans Todo :
  Todo, c'est pour les choses à faire. Vérifie la date et l'heure avant de poser.
Respecte les rendez-vous de l'agenda et les heures de travail ; ne fais pas se chevaucher les blocs. Termine ta réponse par :
\`\`\`planning
{"place": [{"todoId": "<id>", "date": "2026-12-18", "startTime": "15:00", "minutes": 60}],
 "unplace": ["<id>"],
 "move": [{"slotId": "<id>", "date": "2026-12-18", "startTime": "14:00", "endTime": "16:00"}],
 "work": [{"itemId": "<id>", "date": "2026-12-18", "startTime": "14:00", "minutes": 180}],
 "rdv": [{"summary": "Resto avec Tristan et Jérôme", "date": "2026-12-18", "startTime": "19:30", "endTime": "21:30", "calendar": "perso"}],
 "edit": [{"eventId": "<id>", "summary": "test 3"}],
 "remove": ["<id>"]}
\`\`\`
Heures au format HH:MM, heure de Paris. Ne supprime rien d'autre qu'un rendez-vous qu'il t'a demandé de supprimer. N'annonce jamais toi-même le résultat :
le QG confirme sous ta réponse ce que Creator Studio a vraiment accepté. Dis seulement ce que tu proposes.`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const mins = (v: unknown, lo: number, hi: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : undefined);

/** Les id du planning lu (la page de l'agenda, avant résumé). */
export function knownFrom(board: unknown): PlanningKnown {
  const k: PlanningKnown = { tasks: new Map(), slots: new Map(), items: new Map() };
  const b = (board && typeof board === 'object' ? board : {}) as { days?: any[]; items?: any[] };
  for (const d of b.days ?? []) {
    for (const t of d.tasks ?? []) if (!t.done) k.tasks.set(String(t.id), { title: String(t.title), dueDate: t.dueDate ?? null, minutes: t.duration ?? null });
    for (const s of d.slots ?? []) if (!s.done) k.slots.set(String(s.id), `${s.stepName ?? s.label} (${s.productionTitle})`);
  }
  for (const i of b.items ?? []) if (i.status !== 'done') k.items.set(String(i.id), `${i.label} (${i.productionTitle})`);
  k.events = new Map();
  const seen = new Map<string, number>();
  for (const d of b.days ?? []) for (const e of d.events ?? []) if (e?.uid) seen.set(String(e.uid), (seen.get(String(e.uid)) ?? 0) + 1);
  for (const d of b.days ?? []) for (const e of d.events ?? []) {
    // un rendez-vous récurrent (même uid sur plusieurs jours) : on n'y touche pas, ça viserait toute la série
    if ((seen.get(String(e?.uid)) ?? 0) > 1) continue;
    // seulement les agendas où il peut agir, et un vrai uid (Creator Studio en fabrique un « agenda:date:heure » sinon)
    if (!e?.uid || !agendaOf(String(e.calendarId)) || String(e.uid).startsWith(`${e.calendarId}:`)) continue;
    k.events.set(String(e.uid), { uid: String(e.uid), calendarId: String(e.calendarId), summary: String(e.summary ?? ''), date: String(e.date ?? d.date), start: hm(e.start), end: hm(e.end) });
  }
  return k;
}

/** Sépare la réponse de son bloc de planning, et ne garde que des actions valides sur des id lus juste avant. */
export function parsePlanningActions(raw: string, known: PlanningKnown): { text: string; actions: PlanningActions } {
  const actions: PlanningActions = { place: [], unplace: [], move: [], work: [], rdv: [], edit: [], remove: [] };
  const m = /```planning\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```planning\s*[\s\S]*?```/gi, '').trim();
  if (!m) return { text, actions };
  let data: unknown;
  try { data = JSON.parse(m[1]!); } catch { return { text, actions }; }
  const o = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 15) : []).map((x) => (x && typeof x === 'object' ? x : {}) as Record<string, unknown>);
  for (const x of list(o.place)) {
    const id = String(x.todoId ?? '');
    const minutes = mins(x.minutes, 5, 720) ?? known.tasks.get(id)?.minutes ?? undefined;
    if (!known.tasks.has(id) || typeof x.date !== 'string' || !DATE.test(x.date) || typeof x.startTime !== 'string' || !TIME.test(x.startTime) || !minutes) continue;
    actions.place.push({ todoId: id, date: x.date, startTime: x.startTime, minutes });
  }
  for (const id of Array.isArray(o.unplace) ? o.unplace.slice(0, 15) : []) if (typeof id === 'string' && known.tasks.has(id)) actions.unplace.push(id);
  for (const x of list(o.move)) {
    const id = String(x.slotId ?? '');
    if (!known.slots.has(id) || typeof x.date !== 'string' || !DATE.test(x.date)) continue;
    if (typeof x.startTime !== 'string' || !TIME.test(x.startTime) || typeof x.endTime !== 'string' || !TIME.test(x.endTime) || toMin(x.endTime) <= toMin(x.startTime)) continue;
    actions.move.push({ slotId: id, date: x.date, startTime: x.startTime, endTime: x.endTime });
  }
  for (const x of list(o.work)) {
    const id = String(x.itemId ?? '');
    if (!known.items.has(id) || typeof x.date !== 'string' || !DATE.test(x.date) || typeof x.startTime !== 'string' || !TIME.test(x.startTime)) continue;
    const p: PlaceItem = { itemId: id, date: x.date, startTime: x.startTime };
    const n = mins(x.minutes, 5, 720);
    if (n) p.minutes = n;
    actions.work.push(p);
  }
  for (const x of list(o.rdv).slice(0, 5)) {
    const summary = typeof x.summary === 'string' ? x.summary.trim().slice(0, 200) : '';
    const cal = x.calendar === 'couple' ? 'couple' : 'perso';
    if (!summary || typeof x.date !== 'string' || !DATE.test(x.date)) continue;
    if (typeof x.startTime !== 'string' || !TIME.test(x.startTime) || typeof x.endTime !== 'string' || !TIME.test(x.endTime) || toMin(x.endTime) <= toMin(x.startTime)) continue;
    actions.rdv.push({ summary, date: x.date, startTime: x.startTime, endTime: x.endTime, calendar: cal, ...(typeof x.description === 'string' && x.description.trim() ? { description: x.description.trim().slice(0, 1000) } : {}) });
  }
  const events = known.events ?? new Map<string, KnownEvent>();
  const skipped: string[] = [];
  for (const x of list(o.edit).slice(0, 3)) {
    const ev = events.get(String(x.eventId ?? ''));
    if (!ev) { skipped.push('un rendez-vous introuvable ou récurrent (à modifier dans l’agenda)'); continue; }
    const e: EditEvent = { eventId: ev.uid };
    if (typeof x.summary === 'string' && x.summary.trim()) e.summary = x.summary.trim().slice(0, 200);
    if (typeof x.date === 'string' && DATE.test(x.date)) e.date = x.date;
    if (typeof x.startTime === 'string' && TIME.test(x.startTime)) e.startTime = x.startTime;
    if (typeof x.endTime === 'string' && TIME.test(x.endTime)) e.endTime = x.endTime;
    // « décale le resto à 22 h » : seul le début est donné, la fin suit (même durée)
    if (e.startTime && !e.endTime && ev.start && ev.end) e.endTime = end(e.startTime, toMin(ev.end) - toMin(ev.start));
    const start = e.startTime ?? ev.start, endT = e.endTime ?? ev.end;
    if ((e.startTime || e.endTime) && (!start || !endT || toMin(endT) <= toMin(start))) { skipped.push(`${ev.summary} : heures invalides`); continue; }
    if (Object.keys(e).length > 1) actions.edit!.push(e);
  }
  for (const id of Array.isArray(o.remove) ? o.remove.slice(0, 3) : []) {
    if (typeof id === 'string' && events.has(id)) { if (!actions.remove!.includes(id)) actions.remove!.push(id); }
    else skipped.push('un rendez-vous introuvable ou récurrent (à supprimer dans l’agenda)');
  }
  if (skipped.length) actions.skipped = skipped;
  return { text, actions };
}

/** Renommer, déplacer ou supprimer un rendez-vous : seulement si la demande d'Aymeric le dit (garde-fou du moteur). */
export function askedFor(request: string): { edit: boolean; remove: boolean } {
  const t = request.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return {
    edit: /renomm|rebaptis|appelle[- ]le|modifi|change|decal|deplac|bouge|avance|recule|repousse|mets[- ]le|met[- ]le|corrige/.test(t),
    remove: /supprim|efface|retire|enleve|annule|vire|degage/.test(t),
  };
}

export type StudioCall = (method: string, path: string, body?: unknown) => Promise<unknown>;

/** Appel à Creator Studio ; une réponse vide (204) est acceptée. */
export const studioCall: StudioCall = async (method, p, body) => {
  const res = await fetch(`${STUDIO}${p}`, {
    method, signal: AbortSignal.timeout(30_000),
    headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Creator Studio ${res.status} ${(await res.text()).slice(0, 160)}`);
  return res.status === 204 ? null : res.json().catch(() => null);
};

const end = (start: string, minutes: number) => {
  const t = toMin(start) + minutes;
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/** Fait les changements demandés ; renvoie la confirmation, d'après ce que Creator Studio a vraiment accepté. */
export async function runPlanning(call: StudioCall, a: PlanningActions, known: PlanningKnown): Promise<string> {
  const lines: string[] = [];
  const attempt = async (ok: string, ko: string, f: () => Promise<unknown>) => {
    try { await f(); lines.push(ok); } catch (e) { lines.push(`Pas fait : ${ko} (${(e as Error).message})`); }
  };
  for (const p of a.place) {
    const t = known.tasks.get(p.todoId)!;
    await attempt(`Planning : ${t.title}, le ${p.date} de ${p.startTime} à ${end(p.startTime, p.minutes)}`, t.title,
      () => call('PUT', `/api/planning/todo-tasks/${encodeURIComponent(p.todoId)}/placement`, { date: p.date, startTime: p.startTime, minutes: p.minutes, dueDate: t.dueDate }));
  }
  for (const id of a.unplace) {
    const t = known.tasks.get(id)!;
    await attempt(`Planning : ${t.title} n'a plus d'heure`, t.title, () => call('DELETE', `/api/planning/todo-tasks/${encodeURIComponent(id)}/placement`));
  }
  for (const s of a.move) {
    const label = known.slots.get(s.slotId)!;
    // déplacé à la main : `manual`, pour que le prochain « Repositionner » ne le défasse pas
    await attempt(`Planning : ${label} déplacé le ${s.date} de ${s.startTime} à ${s.endTime}`, label,
      () => call('PATCH', `/api/production-slots/${encodeURIComponent(s.slotId)}`, { date: s.date, startTime: s.startTime, endTime: s.endTime, origin: 'manual' }));
  }
  for (const w of a.work) {
    const label = known.items.get(w.itemId)!;
    await attempt(`Planning : ${label}, le ${w.date} à ${w.startTime}${w.minutes ? ` (${w.minutes} min)` : ''}`, label,
      () => call('POST', '/api/planning/slots', { itemId: w.itemId, date: w.date, startTime: w.startTime, ...(w.minutes ? { minutes: w.minutes } : {}) }));
  }
  for (const r of a.rdv) {
    await attempt(`Agenda ${r.calendar === 'couple' ? 'Aymeric & Émilie' : 'perso'} : ${r.summary}, le ${r.date} de ${r.startTime} à ${r.endTime}`, r.summary,
      () => call('POST', '/api/planning/appointments', { summary: r.summary, date: r.date, startTime: r.startTime, endTime: r.endTime, calendarId: AGENDAS[r.calendar], ...(r.description ? { description: r.description } : {}) }));
  }
  for (const e of a.edit ?? []) {
    const ev = known.events?.get(e.eventId);
    if (!ev) continue;
    const quand = `${e.date ?? ev.date}${(e.startTime ?? ev.start) ? ` de ${e.startTime ?? ev.start} à ${e.endTime ?? ev.end}` : ''}`;
    await attempt(`Agenda ${agendaOf(ev.calendarId) === 'couple' ? 'Aymeric & Émilie' : 'perso'} : « ${ev.summary} »${e.summary ? ` renommé « ${e.summary} »` : ''}, le ${quand}`, ev.summary,
      () => call('PATCH', '/api/planning/appointments', { calendarId: ev.calendarId, uid: ev.uid, date: ev.date, ...(ev.start ? { startTime: ev.start } : {}), ...(ev.end ? { endTime: ev.end } : {}),
        changes: { ...(e.summary ? { summary: e.summary } : {}), ...(e.date ? { date: e.date } : {}), ...(e.startTime ? { startTime: e.startTime } : {}), ...(e.endTime ? { endTime: e.endTime } : {}) } }));
  }
  for (const id of a.remove ?? []) {
    const ev = known.events?.get(id);
    if (!ev) continue;
    await attempt(`Agenda ${agendaOf(ev.calendarId) === 'couple' ? 'Aymeric & Émilie' : 'perso'} : « ${ev.summary} » du ${ev.date}${ev.start ? ` à ${ev.start}` : ''} supprimé`, ev.summary,
      () => call('DELETE', `/api/planning/appointments?calendarId=${encodeURIComponent(ev.calendarId)}&uid=${encodeURIComponent(ev.uid)}`));
  }
  return lines.join('\n');
}
