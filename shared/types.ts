// Types partagés par le serveur et l'interface : outils, agents, état calculé.

/** Où vit un outil. */
export type Where = 'homelab' | 'mac' | 'nas' | 'cloud' | 'ailleurs';
/** Hôte sondé pour savoir si l'outil répond (adresse lue dans la configuration du serveur). */
export type ProbeHost = 'homelab' | 'mac' | 'nas' | 'ha';

export interface Tool {
  id: string;
  name: string;
  /** ce que c'est, en une ligne */
  what: string;
  where: Where;
  /** sondage TCP : l'outil est « en ligne » si le port répond */
  probe?: { host: ProbeHost; port: number };
  /** adresse publique (Pangolin) */
  url?: string;
  /** dossier du dépôt dans ~/Git */
  repo?: string;
  /** un agent peut-il déjà s'y brancher par MCP ? */
  mcp: 'oui' | 'prevu' | 'non';
}

export type Access = 'lecture' | 'ecriture';
/** Comment l'agent atteint l'outil ; `a-faire` = il manque le branchement (MCP ou API à écrire). */
export type Via = 'mcp' | 'api' | 'fichiers' | 'scripts' | 'a-faire';

export interface Grant { tool: string; access: Access; via: Via; note?: string }

/** Aymeric est le chef de tout le monde ; sous lui, un `chef` par domaine mène son équipe (et parle pour elle sur Telegram). */
export type Kind = 'standard' | 'chef' | 'agent';

/** Domaines de l'organigramme : une équipe, son chef, son sujet Telegram (et ses pièces du labo). */
export type TeamId = 'video' | 'infra' | 'business' | 'maison' | 'projets' | 'loisirs';
export const TEAM_LABEL: Record<TeamId, string> = { video: 'Vidéo', infra: 'Tech', business: 'Business', maison: 'Maison', projets: 'Projets', loisirs: 'Loisirs' };
export const TEAMS: TeamId[] = ['video', 'infra', 'business', 'maison', 'projets', 'loisirs'];

/**
 * Tenue d'un personnage. Aymeric la décrit à Claude (« mets une casquette rouge au Monteur »), qui la change ici.
 * Toutes les couleurs sont en hexadécimal.
 */
export interface Look {
  /** couvre-chef */
  hat?: { kind: 'casquette' | 'casquette-envers' | 'bonnet' | 'chapeau' | 'beret' | 'couronne' | 'casque-audio'; color: string };
  /** lunettes */
  glasses?: { kind: 'rondes' | 'carrees' | 'soleil'; color: string };
  /** t-shirt (le bas du corps), avec un motif éventuel */
  shirt?: { color: string; motif?: 'uni' | 'rayures' | 'logo' | 'eclair' | 'coeur'; motifColor?: string };
  /** autour du cou */
  neck?: { kind: 'cravate' | 'noeud-pap' | 'echarpe' | 'collier'; color: string };
  /** couleur des chaussures (debout seulement) */
  shoes?: string;
  /** couleur de la bague (main droite) */
  ring?: string;
  /** couleur de l'antenne, si elle doit différer du corps */
  antenna?: string;
}
/** Un LLM que des agents peuvent utiliser : dans le cloud (Claude) ou en local sur le Mac (Ollama). */
export interface Llm {
  id: string;
  name: string;
  /** nom court pour les pastilles (« Opus 5.5 ») */
  short: string;
  vendor: string;
  where: 'cloud' | 'local';
  /** où il tourne vraiment */
  runs: string;
  color: string;
  /** ce qu'il apporte, en une ligne */
  strength: string;
  /** identifiant du modèle chez le fournisseur */
  model: string;
  note?: string;
}

export interface AgentDef {
  /** identifiant technique fixe : droits, mémoire, historique et coûts s'y rattachent, jamais au nom */
  id: string;
  /** nom par défaut, remplacé par celui que choisit Aymeric */
  name: string;
  role: string;
  mission: string;
  kind: Kind;
  /** agent au-dessus dans l'organigramme */
  chef?: string;
  /** équipe (colonne de l'organigramme) */
  team?: TeamId;
  /** couleur du personnage */
  color: string;
  /** sa tenue */
  look?: Look;
  /** LLM utilisé (id de LLMS) */
  llm: string;
  /** sort-il sur internet pour son travail ? */
  internet: boolean;
  grants: Grant[];
  /** mémoire de projet (dossier ~/.claude/projects/…) ; la mémoire globale est commune à tous */
  memory?: string;
  schedules?: { label: string; when: string }[];
  with?: string[];
  /** ce qui tourne déjà aujourd'hui pour ce rôle */
  today?: string;
  /**
   * Comment le Standardiste le lance : une session Claude Code ouverte sur le Mac dans ce dossier
   * (`~` = dossier personnel). `mcp: 'app-claude'` lui donne les serveurs MCP de l'app Claude (Home Assistant…).
   */
  /** guard 'homelab' : session sous garde-fou (hook qui bloque le destructif, chaque commande soumise à Aymeric) */
  launch?: { cwd: string; mcp?: 'app-claude'; guard?: 'homelab' };
  /**
   * Travail autonome (Développeur) : le moteur choisit le dépôt de l'appli dans ~/Git, y lance Claude Code seul
   * (`claude -p`, garde-fou `moteur/guards/dev-guard.py`), qui modifie, vérifie et commite ; puis le Déployeur
   * met en ligne avec `ship`. Le compte rendu revient dans « Demander », le labo et Telegram.
   */
  work?: 'code';
  /** Pour un agent qui vit dans une appli : la page où le Standardiste t'envoie. */
  open?: { url: string; label: string };
  /**
   * Réponse directe, sans session : le moteur du Mac lit ces pages (lecture seule, adresses fixées ici,
   * jamais par le QG) et l'agent répond en un message, sans aucun outil. Pour les questions, pas pour agir.
   * `context: []` : il répond avec ce qu'il sait (idées, titres, brouillons), sans données.
   * `actions: 'todo'` : il peut aussi ajouter ou cocher des tâches dans Todo ; c'est le moteur qui les fait, après vérification.
   */
  /** actions : 'todo' (Stagiaire), 'homelab' (Mécano : redémarrer, redéployer), 'repas' (Cuisinier : planning de Bonap), 'montage' (Chef vidéo, Monteur), 'memoire' (Archiviste : « souviens-toi ») */
  /** relay : les collègues à qui il peut passer la main (le QG les lance sur la même demande) */
  /** `mcp` : les outils d'un serveur MCP, seulement pour un agent `llm: 'local'` (le moteur les appelle sur le Mac, moteur/ollama.ts) ;
   * adresse dans MCP_<SERVEUR>_URL du .env du Mac ; `tools` = noms permis (exacts ou préfixes `ha_get_*`), jamais supprimer ;
   * `params` = pour un outil, les seuls paramètres montrés au modèle (les autres sont retirés de l'appel). */
  reply?: { context: ReplyContext[]; actions?: 'todo' | 'homelab' | 'script' | 'projets' | 'repas' | 'montage' | 'memoire'; relay?: string[]; mcp?: { server: string; tools?: string[]; params?: Record<string, string[]> } };
  /** déjà autonome (tourne seul) ou déjà au travail en session Claude Code avec Aymeric */
  running?: 'autonome' | 'appli' | 'session' | 'demande';
}

/**
 * État d'un agent :
 * - autonome : il tourne déjà seul (tâche planifiée) ;
 * - appli : il vit dans une de tes applis (Creator Studio, Fine Print…), qui l'appelle quand tu t'en sers ;
 * - session : il existe, mais travaille avec Aymeric dans une session Claude Code ;
 * - demande : il répond quand tu lui écris (Telegram ou « Demander »), sans session ;
 * - a-brancher : rôle proposé, pas encore créé ; ses outils sont prêts ;
 * - a-outiller : rôle proposé, pas encore créé ; il lui manque au moins un branchement (MCP ou API).
 */
export type State = 'autonome' | 'appli' | 'session' | 'demande' | 'a-brancher' | 'a-outiller';

export const STATE_LABEL: Record<State, string> = {
  autonome: 'Autonome',
  appli: 'Dans une appli',
  session: 'En session',
  demande: 'À la demande',
  'a-brancher': 'Proposé',
  'a-outiller': 'Proposé · outils à faire',
};
/** L'agent existe-t-il déjà, ou n'est-il qu'un rôle proposé ? */
export const exists = (s: State): boolean => s === 'autonome' || s === 'appli' || s === 'session' || s === 'demande';
export const STATE_HELP: Record<State, string> = {
  autonome: 'Il tourne déjà tout seul.',
  appli: 'Il vit dans une de tes applis, qui l’appelle quand tu t’en sers.',
  session: 'Il existe déjà, mais travaille avec toi dans une session Claude Code.',
  demande: 'Il répond quand tu lui écris, sur Telegram ou dans « Demander ».',
  'a-brancher': 'Rôle proposé : il n’existe pas encore, mais les outils dont il a besoin sont prêts.',
  'a-outiller': 'Rôle proposé : il n’existe pas encore, et il lui manque au moins un outil (MCP ou API).',
};
export const VIA_LABEL: Record<Via, string> = { mcp: 'MCP', api: 'API', fichiers: 'Fichiers', scripts: 'Scripts', 'a-faire': 'À faire' };
export const WHERE_LABEL: Record<Where, string> = { homelab: 'Homelab', mac: 'Mac mini', nas: 'NAS', cloud: 'Cloud', ailleurs: 'Ailleurs' };

/** Agent tel que l'interface l'affiche : définition + nom choisi + état calculé. */
export interface Agent extends AgentDef {
  defaultName: string;
  phrase: string;
  state: State;
}

/** `blind` : le QG ne peut pas joindre cette machine d'où il tourne (ex. le homelab depuis le Mac) ; on ne sait pas si l'outil va bien. */
export interface Probe { up: boolean; ms: number | null; at: string; blind?: boolean }

export interface Team { agents: Agent[]; tools: Tool[]; llms: Llm[]; probes: Record<string, Probe> }

/** Une demande passée au Standardiste. */
/** Une page qu'un agent lit avant de répondre (lue par le moteur du Mac). */
export interface ReplyContext {
  label: string;
  /** `{today}`, `{in:N}`, `{ago:N}`, `{yearStart}` ; `mealie:/api/…` = Mealie (adresse et jeton dans le .env du Mac) ; `homelab:` = état de Dockhand et logs de ce qui va mal ; `file:~/…` = un fichier du Mac ; `studio-script:` = la vidéo dont il parle et son script */
  url: string;
  /** ne garder que l'utile ; exécuté sur le Mac, absent de ce que reçoit le navigateur */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pick?: (data: any) => unknown;
}

/** Un échange récent sur Telegram : la conversation suit d'un message à l'autre (3 derniers). */
/** Un agent au travail en ce moment, d'où que vienne la demande (labo, « Demander », fiche, Telegram). */
/** Une session Claude Code active dans un dépôt de ~/Git (lue par le moteur du Mac). */
export interface Chantier { dossier: string; depot: string; session: string; depuis: number; quoi: string }

/** `crew` : un sous-agent du Tech lead (« developpeur », « testeur ») ; le labo le dessine comme un membre de son équipe. */
export interface Working { agent: string; ask: string; text: string; step: string | null; since: string; crew?: string }

export interface Turn { text: string; answer: string; agent: string | null; at: string }

export interface Ask {
  id: string;
  text: string;
  at: string;
  /** l'agent qu'il a choisi (null : personne ne s'en occupe) */
  agent: string | null;
  why: string;
  /** autres agents possibles (à sa place) */
  others: string[];
  /** les agents qui s'occupent AUSSI d'une partie de la demande (2 au plus) : ils répondent avec lui */
  also: string[];
  /** les réponses de chacun quand plusieurs agents ont répondu (`answer` les réunit) */
  answers?: { agent: string; text: string }[] | null;
  /** l'agent qu'Aymeric a finalement lancé (une correction s'il diffère de `agent`) */
  chosen: string | null;
  /** working : un travail autonome est en cours (Développeur, puis Déployeur) ; `steps` dit où il en est.
   *  proposed : Telegram a proposé une session ou une page, pas encore lancée (une demande sans réponse) */
  /** cut = travail autonome coupé (moteur redémarré pendant le travail) */
  status: 'routed' | 'proposed' | 'launched' | 'opened' | 'working' | 'answered' | 'cut' | 'error';
  /** les étapes d'un travail autonome, dans l'ordre : qui fait quoi */
  steps?: Step[] | null;
  error?: string | null;
  /** d'où vient la demande : la page « Demander », Telegram ou Ayko (outil MCP du QG) */
  via: 'qg' | 'telegram' | 'ayko';
  /** la réponse directe de l'agent, s'il a répondu sans session */
  answer?: string | null;
}

/** Une étape d'un travail autonome (« Le Déployeur met en ligne »). */
export interface Step { at: string; agent: string; text: string }

/** Ce qu'on peut faire d'un agent proposé : répondre directement, ouvrir une session, ouvrir sa page. */
export interface AskCard { id: string; name: string; role: string; reply: boolean; launch: boolean; open: { url: string; label: string } | null }

/** Le moteur du Mac, vu du QG. */
export interface MoteurStatus { connected: boolean; since: string | null; host: string | null }
