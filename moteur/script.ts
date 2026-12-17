// Le Scénariste modifie un script de Creator Studio, directement, sans tout réécrire : il rend des remplacements
// précis (un passage exact du HTML → son nouveau texte). Le moteur retrouve la vidéo, applique tout ou rien,
// garde l'ancienne version (« annule » la remet) et confirme ce qui a vraiment changé.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const STUDIO = 'https://aylabs-creator-studio.lefeyer.fr';
const BACKUPS = path.join(os.homedir(), 'Library/Caches/qg-aylabs/scripts');

export interface Production { id: string; title: string; status: string; plannedDate?: string | null; script?: string | null; channelName?: string | null }
export interface ScriptEdit { find: string; replace: string }
export interface ScriptActions { edits: ScriptEdit[]; undo: boolean }

async function studio<T>(method: string, p: string, body?: unknown): Promise<T> {
  const res = await fetch(`${STUDIO}${p}`, {
    method, signal: AbortSignal.timeout(30_000),
    headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Creator Studio ${res.status} ${(await res.text()).slice(0, 160)}`);
  return res.json() as Promise<T>;
}

/** Les vidéos pas encore sorties (celles dont on peut parler), sans leurs scripts. */
export async function openProductions(): Promise<Production[]> {
  const all = await studio<Production[] | { items: Production[] }>('GET', '/api/productions');
  return (Array.isArray(all) ? all : all.items).filter((p) => p.status !== 'done')
    .map((p) => ({ id: p.id, title: p.title, status: p.status, plannedDate: p.plannedDate ?? null, channelName: p.channelName ?? null }));
}
export const getProduction = (id: string) => studio<Production>('GET', `/api/productions/${encodeURIComponent(id)}`);

/** La consigne pour retrouver de quelle vidéo il parle (Claude Haiku, réponse = un id ou null). */
export function whichPrompt(list: Production[], request: string, conversation: string) {
  return {
    system: 'Tu retrouves de quelle vidéo Aymeric parle. Réponds uniquement par l\'id de la production, ou null si aucune ne correspond clairement ou s\'il ne parle pas d\'un script précis.',
    prompt: `Vidéos en cours :\n${list.map((p) => `- ${p.id} : ${p.title} (${p.status}${p.plannedDate ? `, prévue le ${p.plannedDate}` : ''})`).join('\n')}${conversation ? `\n\nConversation juste avant :\n${conversation}` : ''}\n\nSa demande :\n${request.slice(0, 2000)}`,
  };
}
export function parseWhich(raw: string, ids: string[]): string | null {
  const m = raw.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return m && ids.includes(m[0]) ? m[0] : null;
}

export const SCRIPT_RULES = `## Modifier le script dans Creator Studio
Le script de la vidéo t'est donné ci-dessus, en HTML (c'est ce qu'affiche le studio). Quand Aymeric demande de le changer
(« modifie », « change », « ajoute », « enlève », « remplace », « reformule », « intègre ça »), tu le modifies directement :
termine ta réponse par
\`\`\`actions
{"edits": [{"find": "<passage EXACT copié du HTML>", "replace": "<nouveau HTML>"}]}
\`\`\`
- find : copié caractère pour caractère depuis le HTML ci-dessus (balises, espaces, apostrophes comprises), assez long pour
  n'apparaître qu'une fois, assez court pour ne pas toucher au reste. Plusieurs petits remplacements valent mieux qu'un gros.
- Pour AJOUTER un passage : find = la fin exacte du paragraphe après lequel il va (ex. « …sa phrase.</span></p> »),
  replace = ce même texte + le nouveau HTML.
- replace : même HTML que le reste du script (<h1>, <p>, <em> pour les indications de plan, et les mêmes
  <span data-shot-angle=… data-shot-label=… data-shot-color=… style=…> que les paragraphes voisins pour l'angle de caméra).
- Écris à sa voix, selon son style ci-dessus. Ne touche à rien d'autre que ce qu'il demande.
- « Annule », « remets comme avant » : {"undo": true} remet la version d'avant ta dernière modification.
- S'il demande seulement ton avis ou des idées, ne modifie rien : propose.
Dans ta réponse, dis en une ou deux lignes ce que tu changes et où (section), puis le nouveau passage tel qu'il sera lu
(en texte, sans HTML). N'annonce pas « c'est enregistré » : le QG le confirme sous ta réponse.`;

export function parseScriptActions(raw: string): { text: string; actions: ScriptActions } {
  const actions: ScriptActions = { edits: [], undo: false };
  const m = /```actions\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```actions\s*[\s\S]*?```/gi, '').trim();
  if (!m) return { text, actions };
  let o: Record<string, unknown> = {};
  try { const d = JSON.parse(m[1]!); if (d && typeof d === 'object') o = d as Record<string, unknown>; } catch { return { text, actions }; }
  actions.undo = o.undo === true;
  for (const e of Array.isArray(o.edits) ? o.edits.slice(0, 20) : []) {
    const x = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
    if (typeof x.find === 'string' && x.find.length >= 8 && typeof x.replace === 'string' && x.find !== x.replace) actions.edits.push({ find: x.find, replace: x.replace.slice(0, 20_000) });
  }
  return { text, actions };
}

/** Tout ou rien : chaque passage doit être trouvé exactement une fois. */
export function applyEdits(html: string, edits: ScriptEdit[]): { html: string; missing: string[] } {
  let out = html;
  const missing: string[] = [];
  for (const e of edits) {
    const n = out.split(e.find).length - 1;
    if (n !== 1) { missing.push(`${n === 0 ? 'introuvable' : `trouvé ${n} fois`} : « ${plain(e.find).slice(0, 80)} »`); continue; }
    out = out.replace(e.find, () => e.replace);
  }
  return missing.length ? { html, missing } : { html: out, missing };
}

export const plain = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#39;|&apos;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function backup(id: string, html: string) {
  fs.mkdirSync(BACKUPS, { recursive: true });
  fs.writeFileSync(path.join(BACKUPS, `${id}-${Date.now()}.html`), html, { mode: 0o600 });
}
function lastBackup(id: string): { file: string; html: string } | null {
  if (!fs.existsSync(BACKUPS)) return null;
  const f = fs.readdirSync(BACKUPS).filter((x) => x.startsWith(`${id}-`)).sort().at(-1);
  return f ? { file: path.join(BACKUPS, f), html: fs.readFileSync(path.join(BACKUPS, f), 'utf8') } : null;
}

/** Applique ce que l'agent demande, sur la version du studio à cet instant ; rend la ligne de confirmation. */
export async function runScript(id: string, actions: ScriptActions): Promise<string> {
  const link = `${STUDIO}/production/${id}`;
  const current = await getProduction(id);
  const html = current.script ?? '';
  if (actions.undo) {
    const prev = lastBackup(id);
    if (!prev) return 'Pas fait : je n’ai pas de version précédente de ce script.';
    await studio('PATCH', `/api/productions/${encodeURIComponent(id)}`, { script: prev.html });
    fs.rmSync(prev.file, { force: true });
    return `Script remis comme avant dans le studio : ${link}`;
  }
  if (!actions.edits.length) return '';
  const { html: next, missing } = applyEdits(html, actions.edits);
  if (missing.length) return `Pas fait, rien n'a changé dans le studio (le script a pu bouger entre-temps) :\n${missing.map((m) => `• ${m}`).join('\n')}`;
  backup(id, html);
  await studio('PATCH', `/api/productions/${encodeURIComponent(id)}`, { script: next });
  return `Script modifié dans le studio (${actions.edits.length} changement${actions.edits.length > 1 ? 's' : ''}) : ${link}\nL'ancienne version est gardée : dis « annule » pour revenir en arrière.`;
}
