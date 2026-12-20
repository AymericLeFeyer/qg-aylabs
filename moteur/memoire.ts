// « Souviens-toi », « retiens », « note que » : l'Archiviste retient tout de suite, sans session. Il n'a aucun outil :
// il termine sa réponse par un bloc ```memoire``` (JSON) ; le moteur l'écrit, puis confirme en une ligne.
//  - les notes : `~/Library/Application Support/qg-aylabs/notes-equipe.json` (source), recopiées pour les sessions dans
//    `~/.claude/memory/notes-equipe.md` (une ligne dans MEMORY.md) ;
//  - chaque note peut viser des agents (`pour`) : elle entre dans leurs consignes à chaque réponse (le Sysadmin la lit) ;
//  - un seuil d'alerte (`seuil`) : la ronde du Veilleur (Proxmox) n'alerte plus en dessous (`thresholdFor`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Seuil { cible: string; mesure: 'ram' | 'disque' | 'stockage'; pourcent: number }
export interface Note { id: string; note: string; pour: string[]; seuil?: Seuil; le: string }

const MESURES = new Set<Seuil['mesure']>(['ram', 'disque', 'stockage']);
const STORE = () => process.env.QG_NOTES || path.join(os.homedir(), 'Library/Application Support/qg-aylabs/notes-equipe.json');
const MEMORY_DIR = () => process.env.QG_MEMORY_DIR || path.join(os.homedir(), '.claude/memory');

/** Ce qu'Aymeric a déjà demandé de retenir avant que l'Archiviste sache le faire (le 19/12 à 23:02). */
export const SEMIS: Note[] = [{
  id: 'ha-ram-92', le: '2026-12-19',
  note: 'Home Assistant à 92 % de RAM, c’est normal (dit par Aymeric le 19/12) : ne pas le signaler comme un souci en dessous de 95 %.',
  pour: ['mecano', 'domoticien'], seuil: { cible: 'home assistant', mesure: 'ram', pourcent: 95 },
}];

export const MEMOIRE_RULES = `## Retenir (tu le peux vraiment, tout de suite)
Quand Aymeric dit « souviens-toi », « retiens », « note que », « n'oublie pas », « c'est normal, ne m'alerte plus » :
retiens-le maintenant, sans session. Termine ta réponse par un bloc
\`\`\`memoire
[{"note": "la phrase à retenir, claire et complète, avec la date si utile", "pour": ["mecano"],
  "seuil": {"cible": "home assistant", "mesure": "ram", "pourcent": 95}}]
\`\`\`
- "pour" : les identifiants des agents que ça concerne (l'annuaire) ; ils le liront à chaque réponse. [] = toute l'équipe.
  Ce qui touche une alerte, une ronde, Proxmox, le homelab : "mecano" (le Sysadmin, qui surveille).
- "seuil" (facultatif) : seulement si la note dit qu'un niveau est normal. "cible" = le nom de la machine, de la VM,
  du LXC ou du stockage tel qu'Aymeric le dit ; "mesure" = ram, disque ou stockage ; "pourcent" = le niveau en dessous
  duquel on n'alerte plus (un peu au-dessus de ce qu'il a dit : 92 % normal → 95).
- "remplace" (facultatif) : l'id d'une note déjà retenue (données « Ce que l'équipe retient ») qu'elle corrige.
Ta réponse : une seule ligne, « Retenu : … » ; ne dis pas toi-même que c'est écrit, le QG le confirme dessous.`;

const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'note';
/** Les noms qu'on donne à Home Assistant (la VM s'appelle souvent haos) : un seul nom pour comparer. */
const ALIAS: Record<string, string> = { ha: 'homeassistant', haos: 'homeassistant', hass: 'homeassistant' };
const norm = (s: string) => { const n = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); return ALIAS[n] ?? n; };

/** Les blocs ```memoire``` d'une réponse ; `ids` : les agents qui existent. */
export function parseMemoire(raw: string, ids: Set<string>, today: string): { text: string; notes: (Note & { remplace?: string })[]; errors: string[] } {
  const text = raw.replace(/```memoire\s*[\s\S]*?```/gi, '').trim();
  const notes: (Note & { remplace?: string })[] = [], errors: string[] = [];
  for (const m of raw.matchAll(/```memoire\s*([\s\S]*?)```/gi)) {
    let list: unknown;
    try { list = JSON.parse(m[1]!); } catch { errors.push('bloc memoire illisible'); continue; }
    for (const o of (Array.isArray(list) ? list : [list]) as Record<string, unknown>[]) {
      const note = typeof o?.note === 'string' ? o.note.trim().slice(0, 600) : '';
      if (!note) { errors.push('note vide'); continue; }
      const pour = (Array.isArray(o.pour) ? o.pour : []).map(String).filter((x) => ids.has(x)).slice(0, 8);
      const s = (o.seuil && typeof o.seuil === 'object' ? o.seuil : null) as Record<string, unknown> | null;
      const seuil = s && typeof s.cible === 'string' && s.cible.trim() && MESURES.has(s.mesure as Seuil['mesure'])
        && Number.isInteger(s.pourcent) && (s.pourcent as number) >= 50 && (s.pourcent as number) <= 100
        ? { cible: s.cible.trim().slice(0, 60), mesure: s.mesure as Seuil['mesure'], pourcent: s.pourcent as number } : undefined;
      if (s && !seuil) errors.push(`seuil ignoré (cible, mesure ram/disque/stockage, pourcent 50 à 100) pour « ${note.slice(0, 40)} »`);
      let id = `${today}-${slug(note)}`;
      for (let i = 2; notes.some((x) => x.id === id); i++) id = `${today}-${slug(note)}-${i}`;
      notes.push({ id, note, pour, le: today, ...(seuil ? { seuil } : {}), ...(typeof o.remplace === 'string' ? { remplace: o.remplace } : {}) });
    }
  }
  return { text, notes: notes.slice(0, 5), errors };
}

/** Toutes les notes (les semis compris, sauf si une note les remplace). */
export function readNotes(file = STORE()): Note[] {
  let list: Note[] = [];
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { list = []; }
  const gone = new Set(list.filter((n) => (n as Note & { retiree?: boolean }).retiree).map((n) => n.id));
  const kept = list.filter((n) => !(n as Note & { retiree?: boolean }).retiree);
  return [...SEMIS.filter((s) => !gone.has(s.id) && !kept.some((n) => n.id === s.id)), ...kept];
}

/** Écrit les notes (une note qui en remplace une autre la retire) et recopie la mémoire pour les sessions. */
export function saveNotes(add: (Note & { remplace?: string })[], file = STORE(), memoryDir = MEMORY_DIR()): string {
  let list: (Note & { retiree?: boolean })[] = [];
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { list = []; }
  const lines: string[] = [];
  for (const { remplace, ...n } of add) {
    if (remplace) { list = list.filter((x) => x.id !== remplace); if (SEMIS.some((s) => s.id === remplace)) list.push({ ...SEMIS.find((s) => s.id === remplace)!, retiree: true }); }
    // une autre note du même jour qui commence pareil : suffixe, pour ne pas l'écraser
    let id = n.id;
    for (let i = 2; list.some((x) => x.id === id && x.note !== n.note); i++) id = `${n.id}-${i}`;
    list = list.filter((x) => x.id !== id);
    list.push({ ...n, id });
    lines.push(`🧠 Retenu${n.pour.length ? ` (pour ${n.pour.join(', ')})` : ''} : ${n.note}${n.seuil ? ` Seuil d’alerte : ${n.seuil.mesure} de ${n.seuil.cible} à ${n.seuil.pourcent} %.` : ''}`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list, null, 2));
  mirror(readNotes(file), memoryDir);
  return lines.join('\n');
}

/** La copie lisible par toutes les sessions Claude Code (mémoire globale), avec sa ligne dans MEMORY.md. */
export function mirror(notes: Note[], memoryDir = MEMORY_DIR()): void {
  try {
    if (!fs.existsSync(memoryDir)) return;
    const body = `---\nname: notes-equipe\ndescription: Ce qu'Aymeric a demandé à l'équipe du QG de retenir (« souviens-toi »), tenu par l'Archiviste\nmetadata:\n  type: feedback\n---\n\nÉcrit par le moteur du QG (\`moteur/memoire.ts\`) : ne pas modifier à la main, le redire à l'Archiviste.\n\n${notes.map((n) => `- ${n.le} : ${n.note}${n.pour.length ? ` (pour ${n.pour.join(', ')})` : ''}${n.seuil ? ` [seuil ${n.seuil.mesure} ${n.seuil.cible} ${n.seuil.pourcent} %]` : ''}`).join('\n')}\n`;
    fs.writeFileSync(path.join(memoryDir, 'notes-equipe.md'), body);
    const index = path.join(memoryDir, 'MEMORY.md');
    const cur = fs.existsSync(index) ? fs.readFileSync(index, 'utf8') : '';
    if (!cur.includes('(notes-equipe.md)')) fs.writeFileSync(index, `${cur.replace(/\n*$/, '\n')}- [Notes de l'équipe](notes-equipe.md) — « souviens-toi » retenus par l'Archiviste (seuils d'alerte compris)\n`);
  } catch { /* la copie est un plus : la source reste le JSON */ }
}

/** Ce qu'un agent doit retenir, à mettre dans ses consignes ('' si rien). */
export function notesFor(agent: string, notes = readNotes()): string {
  const mine = notes.filter((n) => !n.pour.length || n.pour.includes(agent) || agent === 'archiviste');
  if (!mine.length) return '';
  return `## Ce que l'équipe retient (Aymeric l'a demandé : applique-le)\n${mine.map((n) => `- ${agent === 'archiviste' ? `[${n.id}] ` : ''}${n.note}`).join('\n')}`;
}

/** Même machine : même nom, ou l'un est l'autre suivi d'un numéro ou d'un suffixe (« aynas » ↔ « aynasproxmox »),
 *  jamais un nom générique (node, storage, local…) qui en couvrirait d'autres. */
const GENERIC = new Set(['node', 'storage', 'qemu', 'lxc', 'local', 'pve']);
const same = (k: string, c: string) => !GENERIC.has(k) && !GENERIC.has(c) && (k === c || (c.length >= 4 && k.startsWith(c)) || (k.length >= 4 && c.startsWith(k)));

/** Le seuil d'alerte (en %) pour une machine, une VM ou un stockage ; `fallback` sans note. */
export function thresholdFor(names: (string | undefined)[], mesure: Seuil['mesure'], fallback: number, notes = readNotes()): number {
  // « node/pve » ou « storage/minix/AyNAS » : on compare le nom et chaque morceau de l'id
  const keys = names.filter(Boolean).flatMap((n) => [n!, ...n!.split('/')]).map(norm).filter((k) => k.length >= 2);
  let best = fallback;
  for (const n of notes) {
    if (!n.seuil || n.seuil.mesure !== mesure) continue;
    const c = norm(n.seuil.cible);
    if (c && keys.some((k) => same(k, c))) best = Math.max(best, n.seuil.pourcent);
  }
  return best;
}
