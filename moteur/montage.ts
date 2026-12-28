// Le Chef vidéo (et le Monteur, pour l'export) pilotent Montage Studio depuis Telegram ou le QG (API locale du Mac, http://127.0.0.1:3220) :
//  - transmettre une consigne à l'agent d'une étape (l'Animateur…) : POST /projets/:id/workflow/:etape/repondre ;
//  - lancer une étape : POST /projets/:id/workflow/:etape/lancer ;
//  - lancer le rendu (export DaVinci : « principal » = la vidéo YouTube en 2160p, ou un short) : POST /projets/:id/exports.
// Si l'agent ou DaVinci est occupé (409), la demande attend dans une file et part dès que c'est possible ;
// Aymeric est prévenu quand elle part ou si elle échoue. Le contexte `montage:` lui donne les projets et leurs étapes.
import fs from 'node:fs';
import path from 'node:path';

const API = (process.env.MONTAGE_URL || 'http://127.0.0.1:3220').replace(/\/$/, '') + '/api';
export const ETAPES = ['analyse', 'preparation', 'derush', 'habillage', 'animations', 'miniature', 'publication', 'export', 'diffusion'] as const;

export type MontageAction =
  | { projet: string; action: 'message'; etape: string; texte: string }
  | { projet: string; action: 'lancer'; etape: string; texte?: string }
  | { projet: string; action: 'rendu'; cibles: string[] };

export const MONTAGE_RULES = `## Piloter Montage Studio (tu le peux vraiment)
Tu peux agir dans Montage Studio pour Aymeric, sans session : transmettre une consigne à l'agent d'une étape (l'Animateur,
le Monteur, le Miniaturiste…), lancer une étape, ou lancer le rendu de la vidéo. Quand il te le demande (« dis à
l'Animateur de… », « lance un rendu en 4K », « relance le dérush »), fais-le : ajoute à la fin de ta réponse un bloc

\`\`\`montage
[{"projet": "<id du projet>", "action": "message", "etape": "animations", "texte": "la consigne complète, avec les liens"}]
\`\`\`
Actions : "message" (une consigne à l'agent de l'étape ; il reprend son travail avec), "lancer" (démarre l'étape, "texte"
facultatif), "rendu" avec "cibles": ["principal"] (la vidéo YouTube, en 4K / 2160p) ou l'id d'un short.
Étapes : ${ETAPES.join(', ')}. Le projet : l'id donné dans les données « Montage Studio » ; sans précision, celui en cours
(le premier de la liste). Si l'agent travaille encore ou si un rendu tourne déjà, ce n'est pas un problème : la demande
attend son tour et part toute seule, Aymeric est prévenu. Ne dis jamais que tu ne peux pas lancer : dis ce qui part.`;

const call = async <T>(method: string, p: string, body?: unknown): Promise<{ status: number; data: T | { error?: string } }> => {
  const res = await fetch(`${API}${p}`, {
    method, headers: { 'content-type': 'application/json', accept: 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({})) as T;
  return { status: res.status, data };
};
const errorOf = (d: unknown) => (d && typeof d === 'object' && 'error' in d ? String((d as { error?: unknown }).error ?? '') : '');

/** Montage Studio fermé : c'est l'état normal (Aymeric ne l'ouvre que pour monter), jamais un souci à remonter. */
export const MONTAGE_FERME = 'Montage Studio est fermé. C’est normal : Aymeric ne l’ouvre que quand il monte une vidéo. Ce n’est PAS un souci : n’en parle pas, sauf s’il te demande de lancer une étape ou un export (dis-lui alors de l’ouvrir). L’avancée des vidéos se lit dans le planning de Creator Studio, pas ici.';

/** Le contexte `montage:` : les projets les plus récents, leurs étapes et leur rendu ; fermé, il le dit simplement. */
export async function montageBrief(max = 5): Promise<string> {
  const r = await call<{ id: string; titre?: string; nom?: string }[]>('GET', '/projets').catch(() => null);
  if (!r || r.status !== 200 || !Array.isArray(r.data)) return MONTAGE_FERME;
  const data = r.data;
  const projets = await Promise.all(data.slice(0, max).map(async (p) => {
    const wf = await call<{ etapes: { id: string; statut: string; action?: string }[] }>('GET', `/projets/${encodeURIComponent(p.id)}/workflow`).catch(() => null);
    const ex = await call<{ principal?: { statut: string; progression?: number }; enCours?: boolean }>('GET', `/projets/${encodeURIComponent(p.id)}/exports`).catch(() => null);
    const etapes = wf && wf.status === 200 && 'etapes' in wf.data ? wf.data.etapes.map((e) => `${e.id} : ${e.statut}${e.action ? ` (${e.action.replace(/\s+/g, ' ').slice(0, 80)})` : ''}`) : [];
    const rendu = ex && ex.status === 200 && 'principal' in ex.data && ex.data.principal ? `${ex.data.principal.statut}${ex.data.enCours ? ', un rendu tourne' : ''}` : '?';
    return { id: p.id, titre: p.titre ?? p.nom ?? p.id, etapes, rendu };
  }));
  return JSON.stringify({ explication: 'Projets de Montage Studio, le plus récent en premier.', projets, fileDAttente: pending.map(label) });
}

/** Les blocs ```montage d'une réponse. */
export function parseMontage(raw: string): { text: string; actions: MontageAction[]; errors: string[] } {
  const text = raw.replace(/```montage\s*[\s\S]*?```/gi, '').trim();
  const actions: MontageAction[] = [], errors: string[] = [];
  for (const m of raw.matchAll(/```montage\s*([\s\S]*?)```/gi)) {
    let list: unknown;
    try { list = JSON.parse(m[1]!); } catch { errors.push('bloc montage illisible'); continue; }
    for (const o of (Array.isArray(list) ? list : [list]) as Record<string, unknown>[]) {
      const projet = typeof o.projet === 'string' ? o.projet.trim() : '';
      const etape = typeof o.etape === 'string' ? o.etape.trim() : '';
      const texte = typeof o.texte === 'string' ? o.texte.trim().slice(0, 4000) : '';
      if (!/^[\w-]{1,80}$/.test(projet)) { errors.push('projet manquant'); continue; }
      if (o.action === 'rendu') {
        const cibles = (Array.isArray(o.cibles) ? o.cibles : ['principal']).map(String).filter((c) => /^[\w-]{1,80}$/.test(c)).slice(0, 10);
        actions.push({ projet, action: 'rendu', cibles: cibles.length ? cibles : ['principal'] });
      } else if ((o.action === 'message' || o.action === 'lancer') && (ETAPES as readonly string[]).includes(etape)) {
        if (o.action === 'message' && !texte) { errors.push('consigne vide'); continue; }
        actions.push(o.action === 'message' ? { projet, action: 'message', etape, texte } : { projet, action: 'lancer', etape, ...(texte ? { texte } : {}) });
      } else errors.push(`action inconnue (${String(o.action)} / ${etape})`);
    }
  }
  return { text, actions: actions.slice(0, 5), errors };
}

export const label = (a: MontageAction) => a.action === 'rendu'
  ? `rendu ${a.cibles.includes('principal') ? 'de la vidéo en 4K' : a.cibles.join(', ')} (${a.projet})`
  : a.action === 'message' ? `consigne pour l’étape ${a.etape} (${a.projet})` : `lancement de l’étape ${a.etape} (${a.projet})`;

/** Essaie une action : 'fait', 'attend' (occupé : réessayer plus tard) ou une erreur. */
export async function tryAction(a: MontageAction): Promise<'fait' | 'attend' | { error: string }> {
  const id = encodeURIComponent(a.projet);
  const r = a.action === 'rendu' ? await call('POST', `/projets/${id}/exports`, { cibles: a.cibles })
    : a.action === 'message' ? await call('POST', `/projets/${id}/workflow/${a.etape}/repondre`, { texte: a.texte })
    // « lancer » avec une consigne : l'API la transmet par « répondre » (qui lance l'étape avec ce message)
    : await call('POST', `/projets/${id}/workflow/${a.etape}/${a.texte ? 'repondre' : 'lancer'}`, a.texte ? { texte: a.texte } : {});
  if (r.status >= 200 && r.status < 300) return 'fait';
  if (r.status === 409 && /travaill|en cours|déjà/i.test(errorOf(r.data))) return 'attend';
  return { error: errorOf(r.data) || `erreur ${r.status}` };
}

// ── la file : ce qui attend que l'agent ou DaVinci se libère ──
/** `from` : l'agent qui a lancé (Chef vidéo ou Monteur) ; c'est lui qui prévient quand ça part. */
type Pending = MontageAction & { from?: string };
let pending: Pending[] = [];
/** Les rendus partis : on prévient à la fin (3 h au plus de suivi). */
type Watch = { projet: string; from: string; since: number; cibles?: string[] };
let watching: Watch[] = [];
let file = '';
const save = () => { if (file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(pending)); fs.writeFileSync(file.replace(/\.json$/, '-rendus.json'), JSON.stringify(watching)); } };
const watch = (a: MontageAction, from: string) => { if (a.action === 'rendu') { watching = watching.filter((w) => w.projet !== a.projet); watching.push({ projet: a.projet, from, since: Date.now(), cibles: a.cibles }); save(); } };

/** Où en est le rendu des cibles lancées (« principal » ou l'id d'un short) : 'fini' (toutes), 'rate' (une en échec),
 *  'tourne', ou null si on ne sait pas. Statuts de Montage Studio : a-faire, en-attente, en-cours, fini, echec. */
export function renduState(d: unknown, cibles: string[] = ['principal']): 'fini' | 'rate' | 'tourne' | null {
  const x = (d && typeof d === 'object' ? d : {}) as { principal?: { statut?: string }; shorts?: Record<string, { statut?: string }>; enCours?: boolean };
  const st = cibles.map((c) => String((c === 'principal' ? x.principal : x.shorts?.[c])?.statut ?? ''));
  if (st.includes('echec')) return 'rate';
  if (x.enCours) return 'tourne';
  if (st.length && st.every((v) => v === 'fini')) return 'fini';
  return st.some(Boolean) ? 'tourne' : null;
}

/** Lance les actions maintenant, ou les met en file : renvoie ce qu'il faut dire à Aymeric. */
export async function runMontage(actions: MontageAction[], from = 'chef-video'): Promise<string> {
  const out: string[] = [];
  for (const a of actions) {
    const r = await tryAction(a).catch((e: Error) => ({ error: `Montage Studio injoignable (${e.message})` }));
    if (r === 'fait') { watch(a, from); out.push(`✅ Parti : ${label(a)}.${a.action === 'rendu' ? ' Je te préviens à la fin.' : ''}`); }
    else if (r === 'attend') { pending.push({ ...a, from }); save(); out.push(`⏳ En file : ${label(a)}. Ça part dès qu’il a fini, je te préviens.`); }
    else out.push(`⚠️ Pas parti : ${label(a)} — ${r.error}.`);
  }
  return out.join('\n');
}

export function startMontageQueue(cache: string, notify: (text: string, from: string) => Promise<unknown>, log: (m: string) => void): void {
  file = path.join(cache, 'montage-file.json');
  try { pending = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { pending = []; }
  try { watching = JSON.parse(fs.readFileSync(file.replace(/\.json$/, '-rendus.json'), 'utf8')); } catch { watching = []; }
  setInterval(() => void (async () => {
    // les rendus partis : un mot à la fin (ou en cas d'échec), oubliés après 3 h
    for (const w of [...watching]) {
      const r = await call('GET', `/projets/${encodeURIComponent(w.projet)}/exports`).catch(() => null);
      const st = r && r.status === 200 ? renduState(r.data, w.cibles) : null;
      if (st === 'fini') await notify(`🎬 Export terminé : ${(w.cibles ?? ['principal']).includes('principal') ? 'la vidéo' : 'le short de'} ${w.projet} ${(w.cibles ?? ['principal']).includes('principal') ? 'est rendue' : 'est rendu'}.`, w.from).catch(() => {});
      else if (st === 'rate') await notify(`⚠️ L’export de ${w.projet} a échoué : regarde Montage Studio.`, w.from).catch(() => {});
      if (st === 'fini' || st === 'rate' || Date.now() - w.since > 3 * 3600_000) watching = watching.filter((x) => x !== w);
    }
    save();
    if (!pending.length) return;
    const keep: Pending[] = [];
    for (const a of pending) {
      const r = await tryAction(a).catch(() => 'attend' as const);
      if (r === 'attend') keep.push(a);
      else if (r === 'fait') { watch(a, a.from ?? 'chef-video'); await notify(`✅ C’est parti : ${label(a)}.${a.action === 'rendu' ? ' Je te préviens à la fin.' : ''}`, a.from ?? 'chef-video').catch(() => {}); }
      else await notify(`⚠️ ${label(a)} n’a pas pu partir : ${r.error}.`, a.from ?? 'chef-video').catch(() => {});
    }
    pending = keep; save();
  })().catch((e: Error) => log(`montage : ${e.message}`)), 60_000).unref();
}
