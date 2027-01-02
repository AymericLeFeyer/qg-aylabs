// Les rappels de Cars (https://cars.lefeyer.fr) : chaque matin à RAPPELS_VOITURE (09:00 par défaut, heure de Paris, « off »
// pour couper), le moteur lit `GET /api/rappels` et envoie un mot par voiture dans le sujet Maison : les contrôles du jour
// (pression des pneus…), ce qui approche, ce qui est dépassé. Sans IA. Une ligne n'est redite que si son état change, ou
// toutes les semaines tant qu'un contrôle ou un entretien dépassé n'est pas fait (`rappels-voiture.json` dans le cache).
// Cars est joint par le tunnel Pangolin du Mac ; injoignable : nouvel essai toutes les 15 min jusqu'à 21 h, une ligne de log.
import fs from 'node:fs';
import path from 'node:path';

export interface RappelVoiture { id: string; carId: string; car: string; title: string; text: string; stage: 'a_faire' | 'bientot' | 'retard' | 'inconnu' }
/** Ligne → son état et le jour où on l'a dite ; `day` = le dernier matin réussi. */
export interface EtatVoitures { day?: string; dits: Record<string, { stage: string; day: string }> }

export const REDIRE_JOURS = 7;
export const CARS_URL = () => (process.env.CARS_URL || 'https://cars.lefeyer.fr').replace(/\/$/, '');
export const lienVoiture = (id: string) => `${CARS_URL()}/voiture/${encodeURIComponent(id)}/entretien`;
const jours = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** Ce qu'il faut dire ce matin : le neuf, ce qui a changé d'état, et chaque semaine ce qui attend toujours. */
export function aRappeler(list: RappelVoiture[], etat: EtatVoitures, today: string): RappelVoiture[] {
  return list.filter((r) => {
    const dit = etat.dits[r.id];
    if (!dit || dit.stage !== r.stage) return true;
    return (r.stage === 'a_faire' || r.stage === 'retard') && jours(dit.day, today) >= REDIRE_JOURS;
  });
}

const TITRES: [RappelVoiture['stage'], string][] = [['retard', '🔴 Dépassé'], ['a_faire', '🔧 À vérifier toi-même'], ['bientot', '🟠 Bientôt'], ['inconnu', '❔ À dater (je ne sais pas quand ça a été fait)']];
export function texteVoiture(car: string, list: RappelVoiture[]): string {
  const blocs = TITRES.flatMap(([stage, titre]) => {
    const l = list.filter((r) => r.stage === stage);
    return l.length ? [`${titre}\n${l.map((r) => `• ${r.title}${stage === 'retard' || stage === 'bientot' ? ` : ${r.text}` : ''}`).join('\n')}`] : [];
  });
  return [`🚗 ${car}`, ...blocs].join('\n\n');
}

export function lireEtat(file: string): EtatVoitures {
  try {
    const e = JSON.parse(fs.readFileSync(file, 'utf8')) as EtatVoitures;
    return { day: e.day, dits: e.dits && typeof e.dits === 'object' ? e.dits : {} };
  } catch { return { dits: {} }; }
}

export async function rappelsVoiture(): Promise<RappelVoiture[]> {
  const res = await fetch(`${CARS_URL()}/api/rappels`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000), redirect: 'manual' });
  if (!res.ok) throw new Error(`Cars a répondu ${res.status}`);
  const data = await res.json().catch(() => null) as unknown; // tunnel coupé : Pangolin renvoie une page, pas une liste
  if (!Array.isArray(data)) throw new Error('Cars : réponse inattendue (tunnel Pangolin du Mac coupé ?)');
  return data as RappelVoiture[];
}

/** Un passage : dit ce qu'il faut, voiture par voiture, et retient chaque message envoyé. */
export async function passage(list: RappelVoiture[], etat: EtatVoitures, day: string, send: (text: string, lien: { label: string; url: string }) => Promise<unknown>, save: () => void): Promise<number> {
  // ce qui n'est plus dans la liste est fait : la prochaine fois, ce sera un nouveau rappel
  const ids = new Set(list.map((r) => r.id));
  for (const id of Object.keys(etat.dits)) if (!ids.has(id)) delete etat.dits[id];
  const dire = aRappeler(list, etat, day);
  for (const carId of new Set(dire.map((r) => r.carId))) {
    const l = dire.filter((r) => r.carId === carId);
    await send(texteVoiture(l[0]!.car, l), { label: 'Ouvrir dans Cars', url: lienVoiture(carId) });
    for (const r of l) etat.dits[r.id] = { stage: r.stage, day };
    save();
  }
  etat.day = day; save();
  return dire.length;
}

const parisNow = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ') as [string, string];
const ESSAI = 15 * 60_000;
export function startRappelsVoiture(o: {
  cache: string; at: string; log: (m: string) => void;
  send: (text: string, lien: { label: string; url: string }) => Promise<unknown>;
}): void {
  const file = path.join(o.cache, 'rappels-voiture.json');
  let busy = false, next = 0;
  const tick = async () => {
    const [day, time] = parisNow();
    if (busy || Date.now() < next || time.slice(0, 5) < o.at || time.slice(0, 5) >= '21:00') return;
    const etat = lireEtat(file);
    if (etat.day === day) return;
    busy = true;
    try {
      const n = await passage(await rappelsVoiture(), etat, day, o.send, () => { fs.mkdirSync(o.cache, { recursive: true }); fs.writeFileSync(file, JSON.stringify(etat)); });
      o.log(`rappels voiture : ${n || 'rien à dire'}`);
    } catch (e) {
      next = Date.now() + ESSAI;
      o.log(`rappels voiture : ${(e as Error).message}`);
    } finally { busy = false; }
  };
  setInterval(() => void tick(), 60_000).unref();
}
