// Le planning de Creator Studio. Comme pour Todo, l'agent n'a aucun outil : il termine sa réponse par un bloc
// ```planning``` (JSON) ; le moteur ne garde que ce qui est permis et valide, le fait, puis confirme ce que
// Creator Studio a vraiment accepté. Permis : donner une heure à une tâche Todo (ou la retirer), déplacer un
// créneau de travail pas encore fait, poser un créneau sur une ligne de la pile. Jamais de suppression.
import { STUDIO } from './script.ts';

export interface PlaceTask { todoId: string; date: string; startTime: string; minutes: number }
export interface MoveSlot { slotId: string; date: string; startTime: string; endTime: string }
export interface PlaceItem { itemId: string; date: string; startTime: string; minutes?: number }
/** Un rendez-vous à poser dans l'agenda : « perso » (ton agenda Google), « couple » (Aymeric & Émilie). */
export interface Appointment { summary: string; date: string; startTime: string; endTime: string; calendar: 'perso' | 'couple'; description?: string }
export interface PlanningActions { place: PlaceTask[]; unplace: string[]; move: MoveSlot[]; work: PlaceItem[]; rdv: Appointment[] }
/** Les agendas où un rendez-vous peut aller (Creator Studio refuse les autres). */
export const AGENDAS: Record<Appointment['calendar'], string> = { perso: 'calendar.lefeyer_aymeric_gmail_com', couple: 'calendar.aymeric_emilie' };

/** Ce que le planning lu juste avant contient : seulement ces id sont acceptés. */
export interface PlanningKnown {
  tasks: Map<string, { title: string; dueDate: string | null; minutes: number | null }>;
  slots: Map<string, string>;
  items: Map<string, string>;
}

export const PLANNING_RULES = `## Agir sur ton planning (Creator Studio)
Tu peux organiser la journée d'Aymeric dans le planning de Creator Studio, uniquement quand il le demande
(« place mes todo », « mets l'appel à 15 h », « décale le tournage à 14 h », « cale le montage cet aprèm ») :
- place : donner une heure à une tâche Todo de l'agenda ci-dessus (son id). minutes : sa durée (celle de la tâche, sinon une estimation raisonnable, 5 à 720).
  Une date autre que son échéance déplace aussi l'échéance dans Todo.
- unplace : retirer l'heure d'une tâche (elle reste sous son jour).
- move : déplacer un créneau de travail pas encore fait (son id) : date, startTime et endTime.
- work : poser un créneau sur une ligne de la pile de travail (son id) : date, startTime, minutes.
- rdv : poser un RENDEZ-VOUS dans son agenda (resto, appel, rendez-vous médical, sortie : à une heure fixe, avec
  quelqu'un ou ailleurs) : summary, date, startTime, endTime (1 h si rien n'est dit), calendar « perso » (par défaut)
  ou « couple » (ce qu'il fait avec Émilie), description facultative. Un rendez-vous va dans l'agenda, PAS dans Todo :
  Todo, c'est pour les choses à faire. Un rendez-vous posé ne se retire qu'à la main : vérifie la date et l'heure.
Respecte les rendez-vous de l'agenda et les heures de travail ; ne fais pas se chevaucher les blocs. Termine ta réponse par :
\`\`\`planning
{"place": [{"todoId": "<id>", "date": "2026-12-18", "startTime": "15:00", "minutes": 60}],
 "unplace": ["<id>"],
 "move": [{"slotId": "<id>", "date": "2026-12-18", "startTime": "14:00", "endTime": "16:00"}],
 "work": [{"itemId": "<id>", "date": "2026-12-18", "startTime": "14:00", "minutes": 180}],
 "rdv": [{"summary": "Resto avec Tristan et Jérôme", "date": "2026-12-18", "startTime": "19:30", "endTime": "21:30", "calendar": "perso"}]}
\`\`\`
Heures au format HH:MM, heure de Paris. Ne supprime jamais rien. N'annonce jamais toi-même le résultat :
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
  return k;
}

/** Sépare la réponse de son bloc de planning, et ne garde que des actions valides sur des id lus juste avant. */
export function parsePlanningActions(raw: string, known: PlanningKnown): { text: string; actions: PlanningActions } {
  const actions: PlanningActions = { place: [], unplace: [], move: [], work: [], rdv: [] };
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
  return { text, actions };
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
  return lines.join('\n');
}
