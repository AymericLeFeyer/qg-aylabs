// Le Standardiste : la consigne qu'il reçoit et la lecture de sa réponse. Partagé par le serveur et les tests.
import { exists, type Agent, type Ask, type Turn } from './types.ts';

export const ROUTER_MODEL = 'claude-haiku-5-5';

/** Comment Aymeric parle à un agent, en clair pour le Standardiste. */
function how(a: Agent): string {
  if (!exists(a.state)) return 'pas encore en place : propose-le seulement si personne d’autre ne convient';
  if (a.work) return 'fait le travail tout seul : modifie l’appli, vérifie, commite, puis le Déployeur met en ligne';
  if (a.launch) return 'session Claude Code sur le Mac';
  if (a.open) return `dans une appli (${a.open.label})`;
  if (a.running === 'autonome') return 'tourne tout seul';
  return 'à part';
}

export interface Example { text: string; agent: string }

/** La consigne du Standardiste : l'annuaire, les corrections passées, le format de réponse. */
/** Les derniers échanges, à donner au Standardiste et à l'agent (du plus ancien au plus récent). */
export function conversation(history: Turn[]): string {
  return history.map((h) => `- Aymeric : ${h.text.slice(0, 600)}\n  ${h.agent ?? 'Le QG'} : ${h.answer.slice(0, 1500)}`).join('\n');
}

export function routingPrompt(agents: Agent[], examples: Example[], text: string, history: Turn[] = []): { system: string; prompt: string } {
  const directory = agents
    .filter((a) => a.kind !== 'standard')
    .map((a) => `- ${a.id} : ${a.name} (${a.role}). ${a.mission} [${how(a)}]`)
    .join('\n');
  const learned = examples.length
    ? `\n\nCe qu'Aymeric a choisi les fois précédentes (fais pareil pour des demandes semblables) :\n${examples.map((e) => `- « ${e.text.slice(0, 160)} » → ${e.agent}`).join('\n')}`
    : '';
  const system = `Tu es le Standardiste du QG AyLabs, l'équipe d'agents IA d'Aymeric. Tu ne fais jamais le travail toi-même : tu choisis l'agent qui doit s'occuper de la demande.

Annuaire (identifiant : nom, rôle, mission, [comment on lui parle]) :
${directory}${learned}

Modifier une appli d'Aymeric (son code, son interface, une page, un bouton, un texte, le labo et ses meubles, l'annuaire, le QG lui-même) : c'est le developpeur, même si l'appli appartient au domaine d'un autre agent (« dans la salle des serveurs du labo il y a une bibliothèque, enlève-la », « ajoute un bouton export dans Health », « corrige la faute sur la page d'accueil de Todo »). Une panne ou un service du homelab à redémarrer : le mecano. Exporter ou faire le rendu (en 4K ou non) : le chef-video ou le montage, les deux savent le lancer (une suite de conversation avec le Monteur reste au montage). Lancer ou relancer une autre étape de Montage Studio, donner une consigne à l'Animateur, « GO » pour la suite d'un montage : c'est le chef-video, jamais le montage (le Monteur ne lance que l'export) ; une suite de conversation avec le Monteur qui demande une telle action passe au chef-video. « Souviens-toi », « retiens », « note que », « n'oublie pas », « c'est normal, ne m'alerte plus » : l'archiviste (il retient tout de suite et le transmet à l'agent concerné), même si ça parle du homelab ou d'une alerte ; ajoute l'agent concerné en also seulement s'il y a aussi une question à lui poser. Une question sur l'état d'un agent ou de son appli (« il en est où l'agent montage ? », « Montage Studio tourne et un monteur analyse des rushs, non ? », « le Développeur a fini ? ») n'est PAS une demande de session : choisis l'agent concerné, il dit où il en est d'après ce que le QG voit (bulle, sessions en cours, dernier message). Une question sur des données (tâches, recettes, chiffres) : l'agent du domaine.

Agenda, rendez-vous et planning de la journée → le Stagiaire SEUL : « place mes todo dans le planning », « organise mon après-midi », « mets l'appel à 15 h », « j'ai un resto à 19 h 30 », « décale le tournage », même quand Aymeric cite le planning de Creator Studio. C'est le Stagiaire qui organise ce planning. Le Diffuseur ne s'occupe que des SORTIES de la chaîne (quand sort une vidéo, un short, un post) : ne l'ajoute pas pour l'agenda.
Dans "why", ne promets que ce que l'agent sait vraiment faire d'après sa fiche ; n'invente pas d'accès qu'il n'a pas.
Une demande peut concerner plusieurs agents (« ce soir on mange quoi, et rappelle-moi d'acheter du pain » : le Cuisinier et le Stagiaire) : "agent" prend la partie principale, "also" les autres, chacun pour sa partie (2 au plus). Si un seul agent suffit, "also" est vide : n'en ajoute pas pour rien.

Réponds uniquement par un objet JSON, sans texte autour :
{"agent": "<identifiant ou null si personne ne s'en occupe>", "also": ["<identifiants des agents qui doivent AUSSI s'occuper d'une partie, 0 à 2>"], "why": "<une phrase courte en français, adressée à Aymeric (tu)>", "others": ["<autres identifiants possibles, 0 à 2>"]}`;
  const before = history.length
    ? `Conversation en cours (du plus ancien au plus récent) :\n${conversation(history)}\n\nSi la nouvelle demande en est la suite (« modifie-la », « et demain ? », « oui vas-y », « plutôt lundi »), garde le même agent, sauf s'il ne sait pas faire ce qui est demandé (ex. le Veilleur signale, le Mécano répare). Une nouvelle question, même sur le même sujet, va à l'agent dont c'est la mission dans l'annuaire, même si un autre a répondu juste avant (ex. après une question d'argent à l'Analyste, « c'est quoi la prochaine vidéo ? » va au Diffuseur, qui tient le calendrier).\n\n`
    : '';
  return { system, prompt: `${before}Demande d'Aymeric :\n${text}` };
}

/** Lit la réponse du Standardiste ; un identifiant inconnu devient « personne ». */
export function parseRouting(raw: string, ids: string[]): { agent: string | null; why: string; others: string[]; also: string[] } {
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  let v: { agent?: unknown; why?: unknown; others?: unknown; also?: unknown };
  try { v = JSON.parse(json); } catch { throw new Error('Réponse du Standardiste illisible'); }
  const known = (x: unknown): x is string => typeof x === 'string' && ids.includes(x);
  const agent = known(v.agent) ? v.agent : null;
  const also = agent && Array.isArray(v.also) ? [...new Set(v.also.filter(known).filter((x) => x !== agent))].slice(0, 2) : [];
  const others = Array.isArray(v.others) ? v.others.filter(known).filter((x) => x !== agent && !also.includes(x)).slice(0, 2) : [];
  const why = typeof v.why === 'string' && v.why.trim() ? v.why.trim().slice(0, 300) : agent ? '' : 'Je ne vois personne dans l’équipe pour ça.';
  return { agent, why, others, also };
}

/**
 * Une demande restée sans réponse : session ou page proposée sur Telegram et jamais lancée, ou demande restée « routed »
 * (personne n'a cliqué) depuis plus de 10 minutes. Le journal et l'Améliorateur la comptent comme sans réponse.
 */
export function sansReponse(a: Pick<Ask, 'status' | 'at' | 'answer'>, now = Date.now()): boolean {
  return !a.answer && (a.status === 'proposed' || (a.status === 'routed' && now - Date.parse(a.at) > 10 * 60_000));
}
/** Le statut d'une demande, lisible (journal, Améliorateur). */
export function statutDemande(a: Pick<Ask, 'status' | 'at' | 'answer'>, now = Date.now()): string {
  if (sansReponse(a, now)) return 'sans réponse : session ou page proposée, pas lancée';
  if (a.status === 'proposed') return 'session ou page proposée, pas lancée';
  if (a.status === 'cut') return 'coupé (moteur redémarré pendant le travail)';
  return a.status;
}

/** La mémoire de la conversation : les 3 derniers échanges, oubliés après 12 h de silence (Telegram, le labo, « Demander »). */
export function remember(history: Turn[], turn: Turn, now = Date.now()): Turn[] {
  return [...fresh(history, now), { ...turn, text: turn.text.slice(0, 4000), answer: turn.answer.slice(0, 8000) }].slice(-5);
}
export function fresh(history: Turn[], now = Date.now()): Turn[] {
  const last = history.at(-1);
  return last && now - Date.parse(last.at) < 12 * 3600_000 ? history : [];
}
